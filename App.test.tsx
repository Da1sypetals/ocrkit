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
