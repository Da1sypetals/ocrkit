import { expect, test } from "nsh/test";
import { Engine } from "ocrkit/native";
import { addPaths, clearAll, deleteTask, tasks } from "./src/store";

// 端到端推理验证：加载真实模型，处理 fixtures 中的图片与 PDF，
// 检查返回的 Markdown 全文与落盘文件。输出写到真实输出根目录下后删除。
test(
  "真实推理生成 Markdown",
  async () => {
    const engine = new Engine();
    const stamp = `${Date.now()}`;
    const dirs: string[] = [];
    try {
      // 加载模型之前连续两次统计页数，覆盖绑定初始化后的再次调用。
      expect(await Engine.pdfPages("fixtures/hello.pdf")).toBe(1);
      expect(await Engine.pdfPages("fixtures/hello.pdf")).toBe(1);

      await engine.loadModel();
      expect(engine.snapshot.loaded).toBe(true);

      const fixtures = ["hello.png", "hello.pdf"];
      for (let i = 0; i < fixtures.length; i += 1) {
        const name = fixtures[i];
        const outDir = `${engine.outputsRoot()}/e2e-${stamp}-${i}`;
        dirs.push(outDir);
        const source = `fixtures/${name}`;
        const result = await engine.processFile(source, outDir);

        expect(result.markdown.length).toBeGreaterThan(0);
        expect(result.markdown).toMatch(/ocrkit/i);
        expect(result.markdownPath.startsWith(outDir)).toBe(true);

        expect(Engine.fileSize(result.markdownPath)).toBeGreaterThan(0);
      }

      // PDF 已由推理库渲染过，再次统计页数仍须成功。
      expect(await Engine.pdfPages("fixtures/hello.pdf")).toBe(1);

      // 处理结束后进度复位为 0。
      expect(engine.snapshot.progress).toBe(0);
    } finally {
      for (const dir of dirs) {
        try {
          Engine.deleteOutput(dir);
        } catch {
          // 输出目录不存在时无需清理。
        }
      }
      await engine.unloadModel();
    }
  },
  900000,
);

async function waitUntil(predicate: () => boolean): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < 600000) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("等待任务完成超时");
}

test(
  "删除任务同步删除输出目录",
  async () => {
    try {
      await addPaths(["fixtures/hello.png"]);
      await waitUntil(
        () => tasks().length === 1 && tasks()[0].status === "done",
      );
      const task = tasks()[0];
      const dir = task.outputDir as string;
      expect(Engine.fileSize(dir)).toBeGreaterThan(0);

      // 改为失败状态，验证失败任务删除时同样清理输出目录。
      tasks.update((list) =>
        list.map((entry) =>
          entry.id === task.id ? { ...entry, status: "failed" as const } : entry,
        ),
      );
      await deleteTask(task.id);
      expect(tasks().length).toBe(0);
      expect(() => Engine.fileSize(dir)).toThrow();
    } finally {
      await clearAll();
    }
  },
  900000,
);

test(
  "清空任务列表同步删除全部输出目录",
  async () => {
    try {
      await addPaths(["fixtures/hello.png", "fixtures/hello.pdf"]);
      await waitUntil(
        () =>
          tasks().length === 2 &&
          tasks().every((entry) => entry.status === "done"),
      );
      const dirs = tasks().map((entry) => entry.outputDir as string);
      for (const dir of dirs) {
        expect(Engine.fileSize(dir)).toBeGreaterThan(0);
      }

      const pdf = tasks().find((entry) => entry.kind === "pdf") as {
        id: string;
      };
      tasks.update((list) =>
        list.map((entry) =>
          entry.id === pdf.id ? { ...entry, status: "failed" as const } : entry,
        ),
      );
      await clearAll();
      expect(tasks().length).toBe(0);
      for (const dir of dirs) {
        expect(() => Engine.fileSize(dir)).toThrow();
      }
    } finally {
      await clearAll();
    }
  },
  900000,
);
