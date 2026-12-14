import { Shader, Text, View, token } from "nsh";
import { ContextMenu, MenuItem } from "nsh/base";
import {
  copiedTaskId,
  copyTask,
  formatSize,
  requestDelete,
  revealTask,
  selectTask,
  selectedId,
  taskStatusLabel,
} from "../store";
import type { TaskRecord } from "../store";
import { IconButton } from "../ui/controls";

function statusColor(status: TaskRecord["status"]): string {
  switch (status) {
    case "running":
      return token("accent-foreground");
    case "done":
      return token("success-foreground");
    case "failed":
      return token("error");
    default:
      return token("muted-foreground");
  }
}

// 运行中卡片的背景 Shader：对角渐变随时间流动，圆角以外透明。
const RUNNING_SHADER_SOURCE = `
struct Uniforms {
  colorA: vec4f,
  colorB: vec4f,
  radius: f32,
}

fn shade(uv: vec2f) -> vec4f {
  let size = nsh.size;
  let p = uv * size;
  let half = size * 0.5;
  let r = uniforms.radius;
  let q = abs(p - half) - (half - vec2f(r));
  let d = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
  let coverage = 1.0 - smoothstep(-0.75, 0.75, d);
  if (coverage <= 0.0) {
    return vec4f(0.0);
  }
  let sweep = uv.x * 1.3 + uv.y * 0.7;
  let wave = 0.5 + 0.5 * sin((sweep * 2.0 - nsh.time * 0.4) * 6.28318);
  let col = mix(uniforms.colorA, uniforms.colorB, wave);
  return vec4f(col.rgb, col.a * coverage);
}
`;

function shaderColor(tokenValue: string, alpha: number): number[] {
  const hex = tokenValue.replace(/^#/, "");
  const channel = (start: number) =>
    Number.parseInt(hex.slice(start, start + 2), 16) / 255;
  const rgb = [channel(0), channel(2), channel(4)];
  if (rgb.some((value) => Number.isNaN(value))) {
    return [0.6, 0.6, 0.6, alpha];
  }
  return [...rgb, alpha];
}

function RunningBackground() {
  return (
    <Shader
      source={RUNNING_SHADER_SOURCE}
      uniforms={{
        colorA: shaderColor(token("accent"), 0.5),
        colorB: shaderColor(token("list-active"), 0.8),
        radius: 10,
      }}
      accessibilityElementsHidden
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
    />
  );
}

// 组件主体只运行一次：全部取值写在 JSX 绑定表达式中读取 props.task() 与信号，
// 列表单元格被复用、选中状态变化时按当前任务重新求值。
export function TaskCard(props: { task: () => TaskRecord }) {
  return (
    <ContextMenu
      disabled={props.task().status !== "done"}
      popupClass="min-w-[180px] rounded-[10px] border border-border bg-popover p-1 shadow-lg"
      trigger={
        <View
          onPress={() => selectTask(props.task().id)}
          accessibilityLabel={props.task().name}
          class="w-full rounded-[10px] border px-3 py-2 hover:bg-list-hover"
          style={{
            backgroundColor:
              selectedId() === props.task().id ? token("list-active") : undefined,
            borderColor:
              selectedId() === props.task().id
                ? token("accent-foreground")
                : token("border"),
            opacity:
              props.task().status === "waiting" && selectedId() !== props.task().id
                ? 0.72
                : 1,
            overflow: "hidden",
          }}
        >
          {props.task().status === "running" ? <RunningBackground /> : null}
          <View class="flex-row items-start justify-between gap-2">
            <Text
              style={{ numberOfLines: 1 }}
              tooltip={props.task().name}
              class={`min-w-0 flex-1 text-sm ${
                props.task().status === "waiting" &&
                selectedId() !== props.task().id
                  ? "text-muted-foreground"
                  : "text-foreground"
              }`}
            >
              {props.task().name}
            </Text>
            <Text
              class="shrink-0 text-xs"
              style={{ color: statusColor(props.task().status) }}
            >
              {taskStatusLabel(props.task())}
            </Text>
          </View>
          <View class="mt-0.5 flex-row items-end justify-between">
            <Text class="text-xs text-muted-foreground">
              {formatSize(props.task().size)}
            </Text>
            <View class="flex-row items-center gap-1">
              {props.task().status === "done" ? (
                <IconButton
                  small
                  icon={
                    copiedTaskId() === props.task().id ? "check" : "copy"
                  }
                  label={
                    copiedTaskId() === props.task().id
                      ? "已复制"
                      : "复制 Markdown"
                  }
                  tint={
                    copiedTaskId() === props.task().id
                      ? token("accent-foreground")
                      : token("muted-foreground")
                  }
                  onPress={() => void copyTask(props.task())}
                />
              ) : null}
              <IconButton
                small
                icon="trash"
                label="删除任务"
                disabled={props.task().status === "running"}
                tint={token("muted-foreground")}
                onPress={() => requestDelete(props.task())}
              />
            </View>
          </View>
        </View>
      }
    >
      <MenuItem
        class="hover:bg-accent focus:bg-accent"
        accessibilityLabel="Reveal in Finder"
        onSelect={() => revealTask(props.task())}
      >
        <View class="flex-row items-center px-2 py-1.5">
          <Text class="text-sm text-popover-foreground">Reveal in Finder</Text>
        </View>
      </MenuItem>
    </ContextMenu>
  );
}
