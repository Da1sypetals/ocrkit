import { Image, Scroll, Text, View, signal, token } from "nsh";
import { Button, Editor, TextView, Tooltip } from "nsh/base";
import {
  copyTaskMarkdown,
  errorMessage,
  notice,
  retryTask,
  selectedTask,
  snap,
} from "../store";
import { SegmentedControl } from "../ui/controls";
import { Icon } from "../ui/Icon";

export const previewMode = signal<"preview" | "markdown">("preview");

const TEXTVIEW_CLASSES = {
  heading: "text-foreground",
  heading1: "text-[28px] font-bold leading-9 mt-6 mb-3",
  heading2: "text-[22px] font-bold leading-8 mt-5 mb-2",
  heading3: "text-lg font-semibold leading-7 mt-4 mb-2",
  heading4: "text-base font-semibold leading-7 mt-3 mb-1",
  heading5: "text-base font-semibold leading-7 mt-3 mb-1",
  heading6: "text-base font-semibold leading-7 mt-3 mb-1",
  paragraph: "my-2 text-[15px] leading-7 text-foreground",
  codeBlock: "bg-muted border border-border rounded-[10px] my-3",
  codeBlockCode: "font-mono text-[13px] leading-6 text-foreground p-3",
  code: "font-mono text-[13px] bg-accent text-accent-foreground rounded-[4px] px-1",
  link: "text-link underline",
  table: "border border-border rounded-[10px] my-3",
  tableHead: "bg-muted",
  tableCell: "px-3 py-2 border-t border-border text-sm text-foreground",
  tableHeaderCell: "px-3 py-2 text-sm font-semibold text-foreground",
  quote: "border-l-2 border-accent-foreground/50 pl-3 my-2 text-muted-foreground",
  list: "my-2",
  listItem: "text-[15px] leading-7 text-foreground",
  image: "rounded-[10px]",
};

function MarkdownImage(props: { src: string; alt: string }) {
  const size = signal<{ width: number; height: number } | null>(null);
  return (
    <Image
      src={props.src}
      accessibilityLabel={props.alt}
      class="w-full rounded-[10px]"
      style={{
        aspectRatio: size()
          ? `${size()?.width ?? 1} / ${size()?.height ?? 1}`
          : undefined,
      }}
      onLoad={(e) => size.set(e.size)}
    />
  );
}

function resolveImageSrc(outputDir: string | undefined, src: string): string {
  if (/^(https?:|data:|file:)/.test(src)) return src;
  if (!outputDir) return src;
  const clean = src.replace(/^\.\//, "");
  const rel = clean.includes("/") ? clean : `imgs/${clean}`;
  return `file://${outputDir}/${rel}`;
}

function StatusBody(props: { title: string; detail?: string }) {
  return (
    <View class="flex-1 items-center justify-center gap-3 px-8">
      <Text class="text-base text-foreground">{props.title}</Text>
      {props.detail ? (
        <Text class="text-center text-sm leading-6 text-muted-foreground">
          {props.detail}
        </Text>
      ) : null}
    </View>
  );
}

export function PreviewPane() {
  const current = () => selectedTask();
  const copied = signal(false);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  const copyCurrent = async () => {
    const task = current();
    if (!task) return;
    try {
      if (await copyTaskMarkdown(task)) {
        copied.set(true);
        if (copiedTimer !== undefined) clearTimeout(copiedTimer);
        copiedTimer = setTimeout(() => copied.set(false), 1600);
      }
    } catch (error) {
      notice.set({ title: "复制失败", lines: [errorMessage(error)] });
    }
  };
  return (
    <View class="h-full min-w-0 flex-1 flex-col bg-background">
      <View class="h-12 flex-row items-center gap-2 border-b border-border px-4">
        <Text
          style={{ numberOfLines: 1 }}
          tooltip={current()?.name ?? ""}
          class="min-w-0 flex-1 text-sm text-foreground"
        >
          {current()?.name ?? "未选择任务"}
        </Text>
        <SegmentedControl
          options={[
            { id: "preview", label: "预览" },
            { id: "markdown", label: "Markdown" },
          ]}
          value={previewMode()}
          onChange={(id) =>
            previewMode.set(id === "markdown" ? "markdown" : "preview")
          }
        />
        <Button
          onPress={() => void copyCurrent()}
          accessibilityLabel={copied() ? "已复制" : "复制 Markdown"}
          tooltip={
            <Tooltip class="rounded-[6px] bg-popover px-2 py-1 shadow-md">
              <Text class="text-xs text-popover-foreground">
                {copied() ? "已复制" : "复制 Markdown"}
              </Text>
            </Tooltip>
          }
          disabled={!current() || current()?.status !== "done"}
          class="flex-row items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 hover:bg-accent active:bg-accent disabled:opacity-40"
        >
          {copied() ? (
            <Icon
              name="check"
              size={14}
              label="已复制"
              tint={token("accent-foreground")}
            />
          ) : (
            <Icon name="copy" size={14} label="复制 Markdown" />
          )}
          <Text class="text-sm text-foreground">
            {copied() ? "已复制" : "复制 Markdown"}
          </Text>
        </Button>
      </View>
      {!current() ? (
        <StatusBody
          title="暂无选中任务"
          detail="将 PDF 或图片拖入左侧任务栏，或按 Cmd+V 粘贴剪贴板图片，创建第一个任务。"
        />
      ) : current()?.status === "waiting" ? (
        <StatusBody title="等待运行" detail={current()?.name} />
      ) : current()?.status === "running" ? (
        <View class="flex-1 items-center justify-center gap-4 px-8">
          <Text class="text-base text-foreground">正在识别</Text>
          <View
            accessibilityLabel="正在识别"
            class="h-1.5 w-56 rounded-full bg-muted"
          >
            <View
              class="h-full rounded-full bg-progress-bar"
              style={{
                width: `${Math.min(100, Math.round(snap().progress * 100))}%`,
              }}
            />
          </View>
          {snap().progress > 0 ? (
            <Text class="text-sm text-muted-foreground">
              {`${Math.min(100, Math.round(snap().progress * 100))}%`}
            </Text>
          ) : null}
          <Text class="text-sm text-muted-foreground">{current()?.name}</Text>
        </View>
      ) : current()?.status === "failed" ? (
        <View class="flex-1 items-center justify-center gap-3 px-8">
          <Text class="text-base text-error">识别失败</Text>
          <Text class="text-center text-sm leading-6 text-muted-foreground">
            {current()?.error ?? "未知错误"}
          </Text>
          <Button
            onPress={() => {
              const task = current();
              if (task) retryTask(task.id);
            }}
            accessibilityLabel="重新运行"
            class="mt-1 rounded-[10px] bg-primary px-4 py-2 hover:bg-accent-foreground"
          >
            <View class="flex-row items-center gap-2">
              <Icon name="refresh" size={14} label="重新运行" />
              <Text class="text-sm text-primary-foreground">重新运行</Text>
            </View>
          </Button>
        </View>
      ) : previewMode() === "markdown" ? (
        <Editor
          value={current()?.markdown ?? ""}
          readOnly
          language="markdown"
          softWrap={true}
          lineNumbers
          activeLine={false}
          fontSize={13}
          lineHeight={20}
          classes={{ selection: "bg-accent" }}
          class="min-h-0 flex-1"
        />
      ) : (
        <Scroll class="min-h-0 flex-1">
          <TextView
            markdown={current()?.markdown ?? ""}
            selectable
            links="open"
            class="px-6 py-5 text-[15px] leading-7 text-foreground"
            classes={TEXTVIEW_CLASSES}
            renderImage={(image) => (
              <MarkdownImage
                src={resolveImageSrc(current()?.outputDir, image.src)}
                alt={image.alt || image.src}
              />
            )}
          />
        </Scroll>
      )}
    </View>
  );
}
