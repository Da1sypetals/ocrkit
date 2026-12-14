import { afterAll, beforeAll, expect, open, test } from "nsh/test";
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

test("搜索按文件名过滤任务，Escape 清空并失焦，列表按创建时间倒序", async () => {
  const engine = new Engine();
  engine.saveTasks(
    JSON.stringify({
      version: 1,
      selectedId: "search-a",
      tasks: [
        {
          id: "search-a",
          name: "Alpha 计划",
          kind: "pdf",
          size: 1,
          status: "done",
          createdAt: 1000,
        },
        {
          id: "search-b",
          name: "beta 报告",
          kind: "pdf",
          size: 1,
          status: "done",
          createdAt: 3000,
        },
        {
          id: "search-c",
          name: "Gamma 计划",
          kind: "pdf",
          size: 1,
          status: "done",
          createdAt: 2000,
        },
      ],
    }),
  );
  const app = await open("./App.tsx");
  await app.waitFor("Alpha 计划");
  await app.waitFor("beta 报告");
  const ordered = app
    .texts()
    .filter(
      (text) =>
        text === "Alpha 计划" || text === "beta 报告" || text === "Gamma 计划",
    );
  expect(ordered).toEqual(["beta 报告", "Gamma 计划", "Alpha 计划"]);
  await app.type("搜索文件名", "  ALPHA ");
  await app.waitFor("beta 报告", { state: "gone" });
  await app.waitFor("Gamma 计划", { state: "gone" });
  await app.keyboard.press("escape");
  await app.waitFor("beta 报告");
  await app.waitFor("Gamma 计划");
  // 失焦后继续按键不改变查询，全部任务保持可见。
  await app.keyboard.press("z");
  await app.wait(300);
  await app.waitFor("beta 报告");
});

test(
  "复制 Markdown 成功后短暂显示已复制反馈",
  async () => {
    const engine = new Engine();
    const stamp = `${Date.now()}`;
    const dir = `${engine.outputsRoot()}/copytest-${stamp}`;
    try {
      await engine.loadModel();
      const res = await engine.processFile("fixtures/hello.png", dir);
      engine.saveTasks(
        JSON.stringify({
          version: 1,
          selectedId: "copy-a",
          tasks: [
            {
              id: "copy-a",
              name: "复制任务",
              kind: "image",
              size: 1,
              status: "done",
              outputDir: dir,
              markdownPath: res.markdownPath,
            },
          ],
        }),
      );
      const app = await open("./App.tsx");
      await app.setViewport(1220, 800);
      await app.waitFor("复制任务");
      await app.press("复制 Markdown >> nth=1");
      await app.waitFor("已复制");
      await app.waitFor("复制 Markdown");
    } finally {
      Engine.deleteOutput(dir);
      await engine.unloadModel();
    }
  },
  600000,
);

test("已完成任务右键菜单含 Reveal in Finder，Escape 退出菜单", async () => {
  const engine = new Engine();
  engine.saveTasks(
    JSON.stringify({
      version: 1,
      selectedId: "ctx-a",
      tasks: [
        {
          id: "ctx-a",
          name: "菜单任务",
          kind: "pdf",
          size: 1,
          status: "done",
          outputDir: "fixtures",
          createdAt: 4000,
        },
      ],
    }),
  );
  const app = await open("./App.tsx", { platform: "macos" });
  await app.waitFor("菜单任务");
  await app.rightClick("菜单任务");
  await app.waitFor("Reveal in Finder");
  await app.keyboard.press("escape");
  await app.waitFor("Reveal in Finder", { state: "gone" });
  await app.waitFor("菜单任务");
});

test("删除确认弹窗可经取消按钮关闭（无头驱动不支持向弹窗投递 Escape）", async () => {
  const engine = new Engine();
  engine.saveTasks(
    JSON.stringify({
      version: 1,
      selectedId: "dlg-a",
      tasks: [
        {
          id: "dlg-a",
          name: "弹窗任务",
          kind: "pdf",
          size: 1,
          status: "done",
          outputDir: "fixtures",
          createdAt: 5000,
        },
      ],
    }),
  );
  const app = await open("./App.tsx", { platform: "macos" });
  await app.waitFor("弹窗任务");
  await app.press("删除任务");
  await app.waitFor("删除任务？");
  await app.press("取消");
  await app.waitFor("删除任务？", { state: "gone" });
  await app.waitFor("弹窗任务");
});

test("点击任务卡片使搜索框失焦", async () => {
  const engine = new Engine();
  engine.saveTasks(
    JSON.stringify({
      version: 1,
      selectedId: "blur-a",
      tasks: [
        {
          id: "blur-a",
          name: "Alpha 计划",
          kind: "pdf",
          size: 1,
          status: "done",
          createdAt: 1000,
        },
        {
          id: "blur-b",
          name: "beta 报告",
          kind: "pdf",
          size: 1,
          status: "done",
          createdAt: 3000,
        },
      ],
    }),
  );
  const app = await open("./App.tsx", { platform: "macos" });
  await app.waitFor("Alpha 计划");
  await app.type("搜索文件名", "ALPHA");
  await app.waitFor("beta 报告", { state: "gone" });
  // 点击任务卡片（搜索框外）使输入框失焦；失焦后按键不再写入查询。
  await app.press("Alpha 计划");
  await app.keyboard.press("z");
  await app.wait(300);
  await app.waitFor("Alpha 计划");
  await app.waitFor("beta 报告", { state: "gone" });
});

test(
  "已完成卡片复制按钮复制全部 Markdown 到剪贴板",
  async () => {
    const engine = new Engine();
    const stamp = `${Date.now()}`;
    const dir = `${engine.outputsRoot()}/cardcopy-${stamp}`;
    try {
      await engine.loadModel();
      const res = await engine.processFile("fixtures/hello.png", dir);
      engine.saveTasks(
        JSON.stringify({
          version: 1,
          selectedId: "cardcopy-a",
          tasks: [
            {
              id: "cardcopy-a",
              name: "卡片复制任务",
              kind: "image",
              size: 1,
              status: "done",
              outputDir: dir,
              markdownPath: res.markdownPath,
              createdAt: 6000,
            },
          ],
        }),
      );
      const app = await open("./App.tsx", { platform: "macos" });
      await app.waitFor("卡片复制任务");
      await app.press("复制 Markdown >> nth=0");
      await app.waitFor("已复制");
      expect(app.clipboard()).toBe(res.markdown);
    } finally {
      Engine.deleteOutput(dir);
      await engine.unloadModel();
    }
  },
  600000,
);

test("关闭按钮只隐藏窗口，应用继续运行", async () => {
  const app = await open("./App.tsx", { platform: "macos" });
  await app.waitFor("切换主题");
  const win = app.window("main");
  await win.pressClose();
  await app.waitUntil(() => win.state()?.visible === false);
  expect(win.state()).not.toBeNull();
});
