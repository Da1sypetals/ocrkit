import { open, test } from "nsh/test";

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
