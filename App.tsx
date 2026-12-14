import { List, Text, View, effect, keymap, mount, signal, token, untracked } from "nsh";
import type { ViewRef } from "nsh";
import { Popover, ResizablePanel, ResizablePanelGroup, Tooltip } from "nsh/base";
import { Application, currentWindow, displays } from "nsh/desktop";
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
import {
  ConfirmDialog,
  IconButton,
  NoticeDialog,
  SearchField,
  blurSearchFromOutside,
} from "./src/ui/controls";
import { Icon } from "./src/ui/Icon";
import { THEME_IDS, THEME_LABELS, isThemeId } from "./src/ui/themes";
import type { ThemeId } from "./src/ui/themes";

function ThemeMenu() {
  // 用 Popover 自绘菜单行：Menu 内部的 items 滚动容器指示器在重开时会
  // 以残留状态画出灰条；自绘行没有滚动容器，该指示器不存在。
  const open = signal(false);
  let pendingFocus: number | null = null;
  const triggerFocused = signal(false);
  const openFromTrigger = (index: number) => {
    if (!triggerFocused() || open()) return;
    pendingFocus = index;
    open.set(true);
  };
  keymap.bind("enter", () => openFromTrigger(0));
  keymap.bind("space", () => openFromTrigger(0));
  keymap.bind("down", () => openFromTrigger(0));
  keymap.bind("up", () => openFromTrigger(THEME_IDS.length - 1));
  const rowRefs: (ViewRef | null)[] = [];
  const focusRow = (index: number) => {
    const next = Math.max(0, Math.min(THEME_IDS.length - 1, index));
    rowRefs[next]?.focus();
  };
  const choose = (id: ThemeId) => {
    applyTheme(id);
    open.set(false);
  };
  return (
    <Popover
      placement="bottom"
      align="end"
      open={open()}
      onOpenChange={(e) => open.set(e.open)}
      onOpen={() => {
        if (pendingFocus !== null) {
          focusRow(pendingFocus);
          pendingFocus = null;
        }
      }}
      popupClass="rounded-[10px] border border-border bg-popover shadow-lg"
      trigger={
        <View
          focusable
          onFocus={() => triggerFocused.set(true)}
          onBlur={() => triggerFocused.set(false)}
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
      <View class="flex-col">
        {THEME_IDS.map((id, index) => (
          <View
            ref={(node) => {
              rowRefs[index] = node;
            }}
            focusable
            role="menuitemradio"
            accessibilityState={{ checked: snap().theme === id }}
            accessibilityLabel={THEME_LABELS[id as ThemeId]}
            class="flex-row items-center hover:bg-accent focus:bg-accent"
            onMouseMove={() => focusRow(index)}
            onPress={() => choose(id as ThemeId)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                focusRow(index + 1);
              } else if (e.key === "ArrowUp") {
                focusRow(index - 1);
              } else if (e.key === "Home") {
                focusRow(0);
              } else if (e.key === "End") {
                focusRow(THEME_IDS.length - 1);
              } else if (e.key === "PageDown") {
                focusRow(THEME_IDS.length - 1);
              } else if (e.key === "PageUp") {
                focusRow(0);
              } else if (e.key === "Enter" || e.key === " ") {
                choose(id as ThemeId);
              } else if (e.key.length === 1) {
                const letter = e.key.toLowerCase();
                for (let step = 1; step <= THEME_IDS.length; step++) {
                  const next = (index + step) % THEME_IDS.length;
                  const label = THEME_LABELS[THEME_IDS[next] as ThemeId];
                  if (label.toLowerCase().startsWith(letter)) {
                    focusRow(next);
                    break;
                  }
                }
              }
            }}
          >
            <View
              class={
                snap().theme === id
                  ? "flex w-[18px] self-stretch items-center justify-center"
                  : "flex w-[18px] self-stretch items-center justify-center opacity-0"
              }
            >
              <Icon name="check" size={14} label="当前主题" tint={token("accent-foreground")} />
            </View>
            <View class="flex-row items-center px-2 py-1">
              <Text class="text-sm text-popover-foreground">
                {THEME_LABELS[id as ThemeId]}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </Popover>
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
      onPressDown={() => blurSearchFromOutside()}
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
                icon="power"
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
              scrollbar={false}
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
              scrollbar={false}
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
    // 框架把窗口居中到首个显示器；虚拟显示器排第一时窗口落在物理屏幕之外，
    // 挂载时与下一帧检查：窗口不在主显示器上时居中到主显示器。之后的用户拖动不受影响。
    const centerOnPrimary = () => {
      untracked(() => {
        const primary = displays().find((d) => d.primary);
        const state = win.state();
        if (primary && state?.display && state.display.id !== primary.id) {
          win.center({ display: primary.id });
        }
      });
    };
    centerOnPrimary();
    requestAnimationFrame(centerOnPrimary);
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
    <View
      class="h-full flex-1 flex-row bg-background font-sans"
      onPressDown={() => blurSearchFromOutside()}
    >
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
      <View
        desktop={{ windowDrag: true }}
        onPress={() => blurSearchFromOutside()}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: win.titleBar().height,
        }}
      />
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
