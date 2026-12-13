import { afterAll, beforeAll, open, test } from "nsh/test";
import { Engine } from "ocrkit/native";

// 界面测试从空任务列表开始；测试结束后恢复原有任务持久化文件。
let savedTasks = "";
beforeAll(() => {
  const engine = new Engine();
  savedTasks = engine.loadTasks();
  engine.saveTasks(JSON.stringify({ version: 1, selectedId: null, tasks: [] }));
});
afterAll(() => {
  new Engine().saveTasks(savedTasks);
});

test("主界面显示任务区与预览区", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("Tasks");
  await app.waitFor("Completed");
  await app.waitFor("暂无选中任务");
  await app.waitFor("暂无任务");
  await app.press("Markdown");
  await app.waitFor("暂无选中任务");
  await app.press("预览");
  await app.waitFor("暂无选中任务");
});

test("主题菜单列出四套主题", async () => {
  const app = await open("./App.tsx");
  await app.press("切换主题");
  await app.waitFor("Morganite");
  await app.waitFor("Forest");
  await app.waitFor("Dawn");
  await app.waitFor("Nocturne");
  await app.press("Forest");
});

test(
  "点击任务卡片切换预览任务",
  async () => {
    const engine = new Engine();
    const stamp = `${Date.now()}`;
    const dirA = `${engine.outputsRoot()}/seltest-a-${stamp}`;
    const dirB = `${engine.outputsRoot()}/seltest-b-${stamp}`;
    try {
      await engine.loadModel();
      const resA = await engine.processFile("fixtures/hello.png", dirA);
      const resB = await engine.processFile("fixtures/hello.pdf", dirB);
      engine.saveTasks(
        JSON.stringify({
          version: 1,
          selectedId: "sel-a",
          tasks: [
            {
              id: "sel-a",
              name: "甲任务",
              kind: "image",
              size: 1,
              status: "done",
              outputDir: dirA,
              markdownPath: resA.markdownPath,
            },
            {
              id: "sel-b",
              name: "乙任务",
              kind: "pdf",
              size: 1,
              status: "done",
              outputDir: dirB,
              markdownPath: resB.markdownPath,
            },
          ],
        }),
      );
      const app = await open("./App.tsx");
      await app.waitFor("甲任务");
      await app.press("乙任务");
      await app.waitFor("Hello OcrKit");
    } finally {
      Engine.deleteOutput(dirA);
      Engine.deleteOutput(dirB);
      await engine.unloadModel();
    }
  },
  600000,
);
