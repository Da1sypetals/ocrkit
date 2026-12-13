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

export function TaskCard(props: { task: () => TaskRecord }) {
  const task = props.task();
  const selected = selectedId() === task.id;
  return (
    <View
      onPress={() => selectTask(task.id)}
      accessibilityLabel={task.name}
      class="w-full rounded-[10px] border px-3 py-2 hover:bg-list-hover"
      style={{
        backgroundColor: selected ? token("list-active") : undefined,
        borderColor: selected
          ? token("accent-foreground")
          : token("border"),
      }}
    >
      <View class="flex-row items-start justify-between gap-2">
        <Text
          style={{ numberOfLines: 1 }}
          tooltip={task.name}
          class="min-w-0 flex-1 text-sm text-foreground"
        >
          {task.name}
        </Text>
        <Text
          class="shrink-0 text-xs"
          style={{ color: statusColor(task.status) }}
        >
          {taskStatusLabel(task)}
        </Text>
      </View>
      <View class="mt-0.5 flex-row items-end justify-between">
        <Text class="text-xs text-muted-foreground">
          {formatSize(task.size)}
        </Text>
        <IconButton
          small
          icon="trash"
          label="删除任务"
          disabled={task.status === "running"}
          tint={token("muted-foreground")}
          onPress={() => requestDelete(task)}
        />
      </View>
    </View>
  );
}
