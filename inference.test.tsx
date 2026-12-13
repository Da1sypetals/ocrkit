import { expect, test } from "nsh/test";
import { Engine } from "ocrkit/native";

// 端到端推理验证：加载真实模型，处理 fixtures 中的图片与 PDF，
// 检查返回的 Markdown 全文与落盘文件。输出写到真实输出根目录下后删除。
test(
  "真实推理生成 Markdown",
  async () => {
    const engine = new Engine();
    const stamp = `${Date.now()}`;
    const dirs: string[] = [];
    try {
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
