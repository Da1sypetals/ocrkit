import { Text, View, token } from "nsh";
import { formatSize, requestDelete, selectTask, selectedId, taskStatusLabel } from "../store";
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

// 组件主体只运行一次：全部取值写在 JSX 绑定表达式中读取 props.task() 与信号，
// 列表单元格被复用、选中状态变化时按当前任务重新求值。
export function TaskCard(props: { task: () => TaskRecord }) {
  return (
    <View
      onPress={() => selectTask(props.task().id)}
      accessibilityLabel={props.task().name}
      class="w-full rounded-[10px] border px-3 py-2 hover:bg-list-hover"
      style={{
        backgroundColor:
          selectedId() === props.task().id
            ? token("list-active")
            : undefined,
        borderColor:
          selectedId() === props.task().id
            ? token("accent-foreground")
            : token("border"),
      }}
    >
      <View class="flex-row items-start justify-between gap-2">
        <Text
          style={{ numberOfLines: 1 }}
          tooltip={props.task().name}
          class="min-w-0 flex-1 text-sm text-foreground"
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
  );
}
