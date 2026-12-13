import { Clipboard, setTheme, signal } from "nsh";
import { stat } from "fs/promises";
import { Engine } from "ocrkit/native";
import { THEMES, isThemeId } from "./ui/themes";
import type { ThemeId } from "./ui/themes";

// 任务与运行队列由 TSX 持有，模型状态与配置由 Rust 持有。
// Rust 快照通过监听器镜像到 snap 信号。

export const engine = new Engine();
export const snap = signal(engine.snapshot);
engine.onChange((next) => snap.set(next));

// 应用配置文件中保存的主题在界面挂载前生效。
{
  const saved = engine.snapshot.theme;
  if (isThemeId(saved)) {
    setTheme(THEMES[saved as ThemeId]);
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
  error?: string;
  outputDir?: string;
  markdownPath?: string;
  markdown?: string;
}

export const tasks = signal<TaskRecord[]>([]);
export const selectedId = signal<string | null>(null);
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
}

export function selectedTask(): TaskRecord | undefined {
  const id = selectedId();
  if (!id) return undefined;
  return tasks().find((task) => task.id === id);
}

export function waitingTasks(): TaskRecord[] {
  return tasks().filter(
    (task) => task.status === "waiting" || task.status === "running",
  );
}

export function finishedTasks(): TaskRecord[] {
  return tasks().filter(
    (task) => task.status === "done" || task.status === "failed",
  );
}

async function reserveOutputDir(name: string): Promise<string> {
  const root = engine.outputsRoot();
  const stem = stemOf(name);
  let candidate = `${root}/${stem}`;
  let suffix = 2;
  for (;;) {
    try {
      await stat(candidate);
    } catch {
      return candidate;
    }
    candidate = `${root}/${stem}-${suffix}`;
    suffix += 1;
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
  };
  tasks.update((list) => [...list, task]);
  selectedId.set(task.id);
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
  selectedId.set(id);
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
}

export function retryTask(id: string): void {
  const task = tasks().find((entry) => entry.id === id);
  if (!task) return;
  tasks.update((list) => [
    ...list.filter((entry) => entry.id !== id),
    { ...task, status: "waiting", error: undefined },
  ]);
  selectedId.set(id);
  void pump();
}

export async function copyTaskMarkdown(task: TaskRecord): Promise<void> {
  if (task.status !== "done" || !task.markdown) return;
  await Clipboard.writeText(task.markdown);
}

export function applyTheme(id: ThemeId): void {
  setTheme(THEMES[id]);
  engine.setTheme(id);
}
