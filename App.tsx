import { List, Text, View, effect, keymap, mount, signal, token } from "nsh";
import { Menu, MenuItem, ResizablePanel, ResizablePanelGroup, Tooltip } from "nsh/base";
import { Application, currentWindow } from "nsh/desktop";
import {
  addPaths,
  applyTheme,
  clearAll,
  confirmState,
  deleteTask,
  dragOver,
  engine,
  finishedTasks,
  formatGpu,
  handlePaste,
  notice,
  requestClear,
  searchQuery,
  snap,
  tasks,
  toggleModel,
  waitingTasks,
} from "./src/store";
import { TaskCard } from "./src/pages/TaskCard";
import { PreviewPane } from "./src/pages/PreviewPane";
import { ConfirmDialog, IconButton, NoticeDialog, SearchField } from "./src/ui/controls";
import { Icon } from "./src/ui/Icon";
import { THEME_IDS, THEME_LABELS, isThemeId } from "./src/ui/themes";
import type { ThemeId } from "./src/ui/themes";

function ThemeMenu() {
  return (
    <Menu
      placement="bottom"
      align="end"
      popupClass="rounded-[10px] border border-border bg-popover p-1 shadow-lg"
      trigger={
        <View
          accessibilityLabel="切换主题"
          tooltip={
            <Tooltip class="rounded-[6px] bg-popover px-2 py-1 shadow-md">
              <Text class="text-xs text-popover-foreground">切换主题</Text>
            </Tooltip>
          }
          class="items-center justify-center rounded-[10px] p-1 hover:bg-accent active:bg-accent"
        >
          <Icon name="palette" size={16} label="切换主题" />
        </View>
      }
    >
      {THEME_IDS.map((id) => (
        <MenuItem
          class="flex-row items-center"
          checked={snap().theme === id}
          role="menuitemradio"
          indicator={
            <Icon name="check" size={14} label="当前主题" tint={token("accent-foreground")} />
          }
          indicatorClass="flex w-[18px] self-stretch items-center justify-center opacity-0 checked:opacity-100"
          onSelect={() => applyTheme(id as ThemeId)}
          accessibilityLabel={THEME_LABELS[id as ThemeId]}
        >
          <View class="flex-row items-center py-1.5">
            <Text class="text-sm text-popover-foreground">
              {THEME_LABELS[id as ThemeId]}
            </Text>
          </View>
        </MenuItem>
      ))}
    </Menu>
  );
}

function Sidebar() {
  const height = signal(600);
  const running = () =>
    tasks().some((task) => task.status === "running");
  const modelLabel = () => {
    if (snap().busy) return snap().loaded ? "卸载中…" : "加载中…";
    return snap().loaded
      ? `卸载模型 · GPU ${formatGpu(snap().gpuBytes)}`
      : "加载模型";
  };
  return (
    <View
      onLayout={(e) => height.set(e.bounds.size.height)}
      onFileDragEnter={() => dragOver.set(true)}
      onFileDragLeave={() => dragOver.set(false)}
      onFileDrop={(e) => {
        dragOver.set(false);
        void addPaths(e.uris);
      }}
      class={
        dragOver()
          ? "h-full flex-col border-2 border-dashed border-drag-border bg-drop-target"
          : "h-full flex-col bg-sidebar"
      }
    >
      <ResizablePanelGroup
        axis="vertical"
        handleClass="h-[3px] w-full bg-sidebar-border hover:bg-accent-foreground/60"
        handleAccessibilityLabel="调整 Tasks 与 Completed 高度"
      >
        <ResizablePanel
          size={height() * snap().splitRatio}
          minSize={height() * 0.3}
          onResize={({ size }) => {
            if (height() > 0) engine.setSplitRatio(size / height());
          }}
        >
          <View class="min-h-0 flex-1 flex-col">
            <View
              class="flex-row items-center gap-1 px-4 pb-2"
              style={{ paddingTop: 42 }}
            >
              <Text class="min-w-0 flex-1 text-sm font-semibold text-sidebar-foreground">
                Tasks
              </Text>
              <IconButton
                icon={snap().loaded ? "power" : "download"}
                label={modelLabel()}
                tint={
                  snap().loaded
                    ? token("accent-foreground")
                    : token("foreground")
                }
                disabled={
                  snap().busy || (snap().loaded && running())
                }
                onPress={() => void toggleModel()}
              />
              <IconButton
                icon="x"
                label="清空任务列表"
                disabled={tasks().length === 0}
                onPress={() => requestClear()}
              />
              <ThemeMenu />
            </View>
            <View class="px-3 pb-2">
              <SearchField
                value={() => searchQuery()}
                onChange={(value) => searchQuery.set(value)}
                placeholder="搜索文件名"
                label="搜索文件名"
              />
            </View>
            <List
              each={waitingTasks()}
              estimatedItemSize={68}
              keyExtractor={(task) => task.id}
              contentClass="gap-2 px-3 pb-2"
              class="min-h-0 flex-1"
              empty={
                <View class="px-4 py-2">
                  <Text class="text-sm text-muted-foreground">
                    {searchQuery().trim() ? "没有匹配的任务" : "暂无任务"}
                  </Text>
                </View>
              }
            >
              {(item) => <TaskCard task={item} />}
            </List>
          </View>
        </ResizablePanel>
        <ResizablePanel minSize={height() * 0.3}>
          <View class="min-h-0 flex-1 flex-col">
            <Text class="px-4 pb-1 pt-2 text-xs font-semibold text-muted-foreground">
              Completed
            </Text>
            <List
              each={finishedTasks()}
              estimatedItemSize={68}
              keyExtractor={(task) => task.id}
              contentClass="gap-2 px-3 pb-2"
              class="min-h-0 flex-1"
              empty={
                <View class="px-4 py-2">
                  <Text class="text-sm text-muted-foreground">
                    {searchQuery().trim()
                      ? "没有匹配的已完成任务"
                      : "暂无已完成任务"}
                  </Text>
                </View>
              }
            >
              {(item) => <TaskCard task={item} />}
            </List>
          </View>
        </ResizablePanel>
      </ResizablePanelGroup>
    </View>
  );
}

function Shell() {
  keymap.bind("mod+v", () => {
    void handlePaste();
  });
  const win = currentWindow();
  effect(() => {
    win.set({
      titleBar: { style: "hidden", controlsOffset: { x: 14, y: 12 } },
      closeOnPress: false,
    });
    // 关闭按钮只隐藏窗口（应用留在程序坞）；Cmd+Q 与程序坞退出经 quitRequest 真正退出。
    win.on("closePress", () => {
      win.hide();
    });
    Application.on("quitRequest", () => {
      Application.quit();
    });
    win.setBounds({ size: { width: 1220, height: 800 } });
    // 框架在窗口创建后应用 nsh.json 内置主题，覆盖初始化时的 setTheme；
    // 挂载时、下一帧与窗口获得焦点时重新应用保存的主题，使其最终生效。
    const savedTheme = engine.snapshot.theme;
    if (isThemeId(savedTheme)) {
      applyTheme(savedTheme);
    }
    requestAnimationFrame(() => {
      const theme = snap().theme;
      if (isThemeId(theme)) {
        applyTheme(theme);
      }
    });
    win.on("focusChange", (event) => {
      if (!event.focused) return;
      const theme = snap().theme;
      if (isThemeId(theme)) {
        applyTheme(theme);
      }
    });
  });
  const confirm = () => confirmState();
  const info = () => notice();
  return (
    <View class="h-full flex-1 flex-row bg-background font-sans">
      <ResizablePanelGroup
        axis="horizontal"
        handleClass="h-full w-[3px] bg-sidebar-border hover:bg-accent-foreground/60"
        handleAccessibilityLabel="调整左栏宽度"
        class="flex-1"
      >
        <ResizablePanel
          size={snap().sidebarWidth}
          minSize={240}
          maxSize={420}
          onResize={({ size }) => engine.setSidebarWidth(size)}
        >
          <Sidebar />
        </ResizablePanel>
        <ResizablePanel>
          <PreviewPane />
        </ResizablePanel>
      </ResizablePanelGroup>
      <ConfirmDialog
        open={confirm() !== null}
        title={confirm()?.title ?? ""}
        description={confirm()?.description ?? ""}
        confirmLabel="确认"
        onClose={() => confirmState.set(null)}
        onConfirm={() => {
          const state = confirm();
          confirmState.set(null);
          if (!state) return;
          if (state.kind === "clear") {
            void clearAll();
          } else {
            void deleteTask(state.id);
          }
        }}
      />
      <NoticeDialog
        open={info() !== null}
        title={info()?.title ?? ""}
        lines={info()?.lines ?? []}
        onClose={() => notice.set(null)}
      />
    </View>
  );
}

mount(Shell);
