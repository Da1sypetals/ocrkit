import { Clipboard, setColorScheme, setTheme, signal } from "nsh";
import { stat } from "fs/promises";
import { Engine } from "ocrkit/native";
import { THEMES, THEME_SCHEME, isThemeId } from "./ui/themes";
import { blurSearchFromOutside } from "./ui/controls";
import type { ThemeId } from "./ui/themes";

// 任务与运行队列由 TSX 持有，模型状态与配置由 Rust 持有。
// Rust 快照通过监听器镜像到 snap 信号。

export const engine = new Engine();
export const snap = signal(engine.snapshot);
engine.onChange((next) => snap.set(next));

// 应用配置文件中保存的主题在界面挂载前生效，外观固定为该主题的明暗，
// 不跟随系统外观切换。
{
  const saved = engine.snapshot.theme;
  if (isThemeId(saved)) {
    setTheme(THEMES[saved as ThemeId]);
    setColorScheme(THEME_SCHEME[saved as ThemeId]);
  } else {
    setColorScheme("light");
  }
}

export type TaskStatus = "waiting" | "running" | "done" | "failed";

export interface TaskRecord {
  id: string;
  name: string;
  kind: "pdf" | "image";
  size: number;
  sourcePath?: string;
  bytes?: Uint8Array;
  status: TaskStatus;
  createdAt: number;
  error?: string;
  outputDir?: string;
  markdownPath?: string;
  markdown?: string;
}

export const tasks = signal<TaskRecord[]>([]);
export const selectedId = signal<string | null>(null);
export const searchQuery = signal("");
export const dragOver = signal(false);
export const notice = signal<{ title: string; lines: string[] } | null>(null);
export const confirmState = signal<
  | { kind: "clear"; title: string; description: string }
  | { kind: "delete"; id: string; title: string; description: string }
  | null
>(null);

const IMAGE_EXTS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "bmp",
  "tif",
  "tiff",
]);

let sequence = 0;

function nextId(): string {
  sequence += 1;
  return `task-${Date.now()}-${sequence}`;
}

let lastCreatedAt = 0;

// 同一毫秒内连续创建的任务保持严格递增，列表倒序时后创建的任务排在前面。
function nextCreatedAt(): number {
  lastCreatedAt = Math.max(Date.now(), lastCreatedAt + 1);
  return lastCreatedAt;
}

function createdAtFromId(id: string): number {
  const match = /^task-(\d+)-/.exec(id);
  return match ? Number(match[1]) : 0;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = units[0];
  for (const next of units) {
    unit = next;
    if (value < 1024) break;
    value /= 1024;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${unit}`;
}

export function formatGpu(bytes: number): string {
  if (bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}

function statusLabel(status: TaskStatus): string {
  switch (status) {
    case "waiting":
      return "等待中";
    case "running":
      return "运行中";
    case "done":
      return "已完成";
    case "failed":
      return "失败";
  }
}

export function taskStatusLabel(task: TaskRecord): string {
  return statusLabel(task.status);
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function stemOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

function extOf(path: string): string {
  const name = baseName(path).toLowerCase();
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1) : "";
}

function fileUriToPath(uri: string): string {
  if (uri.startsWith("file://")) {
    return decodeURIComponent(uri.slice("file://".length));
  }
  return uri;
}

function patchTask(id: string, patch: Partial<TaskRecord>): void {
  tasks.update((list) =>
    list.map((task) => (task.id === id ? { ...task, ...patch } : task)),
  );
  persistTasks();
}

export function selectedTask(): TaskRecord | undefined {
  const id = selectedId();
  if (!id) return undefined;
  return tasks().find((task) => task.id === id);
}

// 查询文本去除首尾全部空白字符后按大小写不敏感规则匹配文件名。
function matchesQuery(name: string, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return name.toLowerCase().includes(needle);
}

export function waitingTasks(): TaskRecord[] {
  const query = searchQuery();
  return tasks()
    .filter(
      (task) =>
        (task.status === "waiting" || task.status === "running") &&
        matchesQuery(task.name, query),
    )
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function finishedTasks(): TaskRecord[] {
  const query = searchQuery();
  return tasks()
    .filter(
      (task) =>
        (task.status === "done" || task.status === "failed") &&
        matchesQuery(task.name, query),
    )
    .sort((a, b) => b.createdAt - a.createdAt);
}

function shortId(): string {
  const uuid = globalThis.crypto?.randomUUID?.() ?? "";
  if (uuid) return uuid.slice(0, 8);
  return Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, "0");
}

async function reserveOutputDir(name: string): Promise<string> {
  const root = engine.outputsRoot();
  const stem = stemOf(name);
  for (;;) {
    const candidate = `${root}/${stem}-${shortId()}`;
    try {
      await stat(candidate);
    } catch {
      return candidate;
    }
  }
}

async function runTask(id: string): Promise<void> {
  const task = tasks().find((entry) => entry.id === id);
  if (!task) return;
  patchTask(id, { status: "running", error: undefined });
  try {
    const outDir = task.outputDir ?? (await reserveOutputDir(task.name));
    patchTask(id, { outputDir: outDir });
    // 处理期间定时镜像 Rust 快照，使进度与 GPU 占用持续刷新。
    const timer = setInterval(() => {
      snap.set(engine.snapshot);
    }, 200);
    try {
      const result = task.bytes
        ? await engine.processImageBytes(task.bytes, task.name, outDir)
        : await engine.processFile(task.sourcePath ?? "", outDir);
      patchTask(id, {
        status: "done",
        markdown: result.markdown,
        markdownPath: result.markdownPath,
        outputDir: outDir,
      });
    } finally {
      clearInterval(timer);
      snap.set(engine.snapshot);
    }
  } catch (error) {
    patchTask(id, { status: "failed", error: errorMessage(error) });
  }
}

let pumping = false;

async function pump(): Promise<void> {
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      const next = tasks().find((task) => task.status === "waiting");
      if (!next) break;
      if (!snap().loaded) {
        try {
          await engine.loadModel();
        } catch (error) {
          notice.set({ title: "模型加载失败", lines: [errorMessage(error)] });
          break;
        }
      }
      await runTask(next.id);
    }
  } finally {
    pumping = false;
  }
}

export async function addPaths(uris: readonly string[]): Promise<void> {
  const rejected: string[] = [];
  const created: TaskRecord[] = [];
  for (const uri of uris) {
    const path = fileUriToPath(uri);
    const name = baseName(path);
    const ext = extOf(path);
    try {
      if (ext === "pdf") {
        const pages = await Engine.pdfPages(path);
        if (pages > 100) {
          rejected.push(`${name}：超过 100 页（共 ${pages} 页）`);
          continue;
        }
        created.push({
          id: nextId(),
          name,
          kind: "pdf",
          size: Engine.fileSize(path),
          sourcePath: path,
          status: "waiting",
          createdAt: nextCreatedAt(),
        });
      } else if (IMAGE_EXTS.has(ext)) {
        Engine.imageInfo(path);
        created.push({
          id: nextId(),
          name,
          kind: "image",
          size: Engine.fileSize(path),
          sourcePath: path,
          status: "waiting",
          createdAt: nextCreatedAt(),
        });
      } else {
        rejected.push(`${name}：不支持的文件类型`);
      }
    } catch (error) {
      rejected.push(`${name}：${errorMessage(error)}`);
    }
  }
  if (created.length > 0) {
    tasks.update((list) => [...list, ...created]);
    selectedId.set(created[created.length - 1].id);
    persistTasks();
    void pump();
  }
  if (rejected.length > 0) {
    notice.set({ title: "以下文件未添加", lines: rejected });
  }
}

function clipboardStamp(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

export async function addClipboardImage(): Promise<boolean> {
  let bytes: Uint8Array;
  try {
    const image = await Clipboard.readImage();
    if (!image) return false;
    const response = await fetch(image.url);
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch {
    return false;
  }
  if (bytes.length === 0) return false;
  const name = `clipboard-${clipboardStamp()}.png`;
  const task: TaskRecord = {
    id: nextId(),
    name,
    kind: "image",
    size: bytes.length,
    bytes,
    status: "waiting",
    createdAt: nextCreatedAt(),
  };
  tasks.update((list) => [...list, task]);
  selectedId.set(task.id);
  persistTasks();
  void pump();
  return true;
}

export async function handlePaste(): Promise<void> {
  const files = await Clipboard.readFiles().catch(() => [] as string[]);
  if (files.length > 0) {
    await addPaths(files);
    return;
  }
  await addClipboardImage();
}

export async function toggleModel(): Promise<void> {
  if (snap().busy) return;
  try {
    if (snap().loaded) {
      await engine.unloadModel();
    } else {
      await engine.loadModel();
      void pump();
    }
  } catch (error) {
    notice.set({ title: "模型操作失败", lines: [errorMessage(error)] });
  }
}

export function selectTask(id: string): void {
  blurSearchFromOutside();
  selectedId.set(id);
  persistTasks();
  const task = tasks().find((entry) => entry.id === id);
  if (task) void loadMarkdown(task);
}

export function revealTask(task: TaskRecord): void {
  if (task.outputDir) {
    engine.revealInFinder(task.outputDir);
  }
}

export function requestDelete(task: TaskRecord): void {
  if (task.status === "running") return;
  if (task.status === "done") {
    confirmState.set({
      kind: "delete",
      id: task.id,
      title: "删除任务？",
      description: `“${task.name}”的任务记录与输出目录将一并删除，此操作无法撤销。`,
    });
    return;
  }
  void deleteTask(task.id);
}

export async function deleteTask(id: string): Promise<void> {
  const task = tasks().find((entry) => entry.id === id);
  if (!task || task.status === "running") return;
  if (task.outputDir) {
    try {
      Engine.deleteOutput(task.outputDir);
    } catch (error) {
      notice.set({ title: "删除输出失败", lines: [errorMessage(error)] });
      return;
    }
  }
  tasks.update((list) => list.filter((entry) => entry.id !== id));
  if (selectedId() === id) {
    const rest = tasks();
    selectedId.set(rest.length > 0 ? rest[rest.length - 1].id : null);
  }
  persistTasks();
}

export function requestClear(): void {
  if (tasks().length === 0) return;
  confirmState.set({
    kind: "clear",
    title: "清空任务列表？",
    description: "全部任务记录与对应的输出目录将被删除，此操作无法撤销。",
  });
}

export async function clearAll(): Promise<void> {
  const current = tasks();
  for (const task of current) {
    if (task.status !== "running" && task.outputDir) {
      try {
        Engine.deleteOutput(task.outputDir);
      } catch {
        // 输出目录删除失败时继续清理其余任务记录。
      }
    }
  }
  // 正在运行的任务保留记录，其输出目录与记录在运行结束后按单个任务删除处理。
  const remaining = current.filter((task) => task.status === "running");
  tasks.set(remaining);
  const selected = selectedId();
  if (selected !== null && !remaining.some((task) => task.id === selected)) {
    selectedId.set(remaining.length > 0 ? remaining[0].id : null);
  }
  persistTasks();
}

export function retryTask(id: string): void {
  const task = tasks().find((entry) => entry.id === id);
  if (!task) return;
  tasks.update((list) => [
    ...list.filter((entry) => entry.id !== id),
    {
      ...task,
      status: "waiting",
      error: undefined,
      createdAt: nextCreatedAt(),
    },
  ]);
  selectedId.set(id);
  persistTasks();
  void pump();
}

// 任务记录持久化：写入 Application Support/OcrKit/tasks.json，重启后恢复。
// Markdown 全文不写入该文件，恢复后从输出文件懒加载。
interface PersistedTask {
  id: string;
  name: string;
  kind: "pdf" | "image";
  size: number;
  sourcePath?: string;
  status: TaskStatus;
  createdAt?: number;
  error?: string;
  outputDir?: string;
  markdownPath?: string;
  bytesB64?: string;
}

const B64_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += B64_CHARS[a >> 2];
    out += B64_CHARS[((a & 3) << 4) | (b === undefined ? 0 : b >> 4)];
    out += b === undefined ? "=" : B64_CHARS[((b & 15) << 4) | (c === undefined ? 0 : c >> 6)];
    out += c === undefined ? "=" : B64_CHARS[c & 63];
  }
  return out;
}

function base64ToBytes(text: string): Uint8Array {
  const clean = text.replace(/=+$/, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let oi = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64_CHARS.indexOf(clean[i]);
    const b = B64_CHARS.indexOf(clean[i + 1] ?? "A");
    const c = i + 2 < clean.length ? B64_CHARS.indexOf(clean[i + 2]) : 0;
    const d = i + 3 < clean.length ? B64_CHARS.indexOf(clean[i + 3]) : 0;
    if (oi < out.length) out[oi++] = (a << 2) | (b >> 4);
    if (i + 2 < clean.length && oi < out.length) {
      out[oi++] = ((b & 15) << 4) | (c >> 2);
    }
    if (i + 3 < clean.length && oi < out.length) {
      out[oi++] = ((c & 3) << 6) | d;
    }
  }
  return out;
}

function persistTasks(): void {
  try {
    const data = {
      version: 1,
      selectedId: selectedId(),
      tasks: tasks().map((task) => ({
        id: task.id,
        name: task.name,
        kind: task.kind,
        size: task.size,
        sourcePath: task.sourcePath,
        status: task.status,
        createdAt: task.createdAt,
        error: task.error,
        outputDir: task.outputDir,
        markdownPath: task.markdownPath,
        bytesB64:
          task.bytes && task.status !== "done"
            ? bytesToBase64(task.bytes)
            : undefined,
      })),
    };
    engine.saveTasks(JSON.stringify(data));
  } catch {
    // 持久化失败时保持当前界面状态，之后每次变更都会重试写入。
  }
}

async function loadMarkdown(task: TaskRecord): Promise<void> {
  if (!task.markdownPath || task.markdown) return;
  try {
    const text = Engine.readText(task.markdownPath);
    patchTask(task.id, { markdown: text });
  } catch (error) {
    patchTask(task.id, {
      status: "failed",
      error: `输出文件读取失败：${errorMessage(error)}`,
    });
  }
}

export function restoreTasks(): void {
  const raw = engine.loadTasks();
  if (!raw) {
    // 首次启动：输出根目录中已有的处理结果恢复为已完成任务。
    const stubs = engine.existingOutputs();
    if (stubs.length === 0) return;
    const restored: TaskRecord[] = stubs.map((stub, index) => {
      let size = 0;
      try {
        size = Engine.fileSize(stub.markdownPath);
      } catch {
        size = 0;
      }
      return {
        id: `restored-${index}`,
        name: stub.stem,
        kind: "pdf",
        size,
        status: "done",
        createdAt: index,
        outputDir: stub.dir,
        markdownPath: stub.markdownPath,
      };
    });
    tasks.set(restored);
    const chosen = restored[restored.length - 1];
    selectedId.set(chosen.id);
    persistTasks();
    void loadMarkdown(chosen);
    return;
  }
  try {
    const data = JSON.parse(raw) as {
      selectedId?: string | null;
      tasks?: PersistedTask[];
    };
    const restored: TaskRecord[] = (data.tasks ?? []).map((saved) => ({
      id: saved.id,
      name: saved.name,
      kind: saved.kind,
      size: saved.size,
      sourcePath: saved.sourcePath,
      status: saved.status === "running" ? "failed" : saved.status,
      error:
        saved.status === "running"
          ? "应用在处理期间终止，任务已中断，可重新运行。"
          : saved.error,
      outputDir: saved.outputDir,
      markdownPath: saved.markdownPath,
      createdAt: saved.createdAt ?? createdAtFromId(saved.id),
      bytes: saved.bytesB64 ? base64ToBytes(saved.bytesB64) : undefined,
    }));
    tasks.set(restored);
    const chosen =
      restored.find((entry) => entry.id === data.selectedId) ??
      restored[restored.length - 1];
    selectedId.set(chosen ? chosen.id : null);
    persistTasks();
    if (chosen && chosen.status === "done") void loadMarkdown(chosen);
    if (restored.some((entry) => entry.status === "waiting")) void pump();
  } catch {
    // 持久化文件损坏时从空列表开始。
  }
}

restoreTasks();

export const copiedTaskId = signal<string | null>(null);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

export async function copyTask(task: TaskRecord): Promise<void> {
  if (await copyTaskMarkdown(task)) {
    copiedTaskId.set(task.id);
    if (copiedTimer !== undefined) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => copiedTaskId.set(null), 1600);
  }
}

export async function copyTaskMarkdown(task: TaskRecord): Promise<boolean> {
  if (task.status !== "done") return false;
  if (!task.markdown && task.markdownPath) {
    await loadMarkdown(task);
  }
  const fresh = tasks().find((entry) => entry.id === task.id);
  if (!fresh?.markdown) return false;
  await Clipboard.writeText(fresh.markdown);
  return true;
}

export function applyTheme(id: ThemeId): void {
  setTheme(THEMES[id]);
  setColorScheme(THEME_SCHEME[id]);
  engine.setTheme(id);
}
