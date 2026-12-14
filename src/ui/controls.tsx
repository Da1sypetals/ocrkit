import { Text, View, keymap, token } from "nsh";
import type { InputRef, ViewRef } from "nsh";
import { Button, Dialog, Input, Tooltip } from "nsh/base";
import { Icon } from "./Icon";
import type { IconName } from "./Icon";

// 应用样式层：全部按钮、弹窗与分段控件的样式只在此文件与
// Icon.tsx 中定义，页面代码只组合这些组件。

export function IconButton(props: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  small?: boolean;
  tint?: string;
}) {
  const size = props.small ? 14 : 16;
  return (
    <Button
      onPress={() => {
        blurSearchNow();
        props.onPress();
      }}
      disabled={props.disabled ?? false}
      accessibilityLabel={props.label}
      tooltip={
        <Tooltip class="rounded-[6px] bg-popover px-2 py-1 shadow-md">
          <Text class="text-xs text-popover-foreground">{props.label}</Text>
        </Tooltip>
      }
      hitSlop={2}
      class="items-center justify-center rounded-[10px] p-1 hover:bg-accent active:bg-accent disabled:opacity-40"
    >
      <Icon name={props.icon} size={size} tint={props.tint} label={props.label} />
    </Button>
  );
}

// 当前搜索输入框的失焦回调与最近一次在搜索框内的按下时间戳，
// 供应用根视图在外部按下时失焦（刚在搜索框内按下时不失焦）。
let blurActiveSearch: (() => void) | null = null;
let lastSearchPressAt = 0;

export function blurSearchFromOutside(): void {
  if (Date.now() - lastSearchPressAt < 80) return;
  blurActiveSearch?.();
}

function blurSearchNow(): void {
  blurActiveSearch?.();
}

export function SearchField(props: {
  value: () => string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
}) {
  let inputRef: InputRef | null = null;
  let focused = false;
  const clearAndBlur = () => {
    props.onChange("");
    inputRef?.blur();
  };
  // 搜索框聚焦时 Escape 清空文本并失焦；未聚焦时不处理该按键。
  // when 为 always：文本编辑状态下同样接收该按键。
  keymap.bind(
    "escape",
    () => {
      if (focused) clearAndBlur();
    },
    { when: "always" },
  );
  return (
    <View
      class="flex-row items-center gap-1.5 rounded-[10px] border border-input bg-background px-2 py-1.5"
      onPressDown={() => {
        lastSearchPressAt = Date.now();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") clearAndBlur();
      }}
    >
      <Icon name="search" size={14} label="搜索" tint={token("muted-foreground")} />
      <Input
        ref={(node) => {
          inputRef = node;
          blurActiveSearch = node ? () => node.blur() : null;
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") clearAndBlur();
        }}
        onFocus={() => {
          focused = true;
        }}
        onBlur={() => {
          focused = false;
        }}
        value={props.value()}
        onChange={(e) => props.onChange(e.value)}
        placeholder={props.placeholder}
        accessibilityLabel={props.label}
        autoCapitalize="none"
        autoCorrect={false}
        class="min-w-0 flex-1 text-sm text-foreground"
      />
    </View>
  );
}

export function SegmentedControl(props: {
  options: readonly { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <View class="flex-row items-center gap-0.5 rounded-full bg-tab-segmented p-0.5">
      {props.options.map((option) => (
        <Button
          onPress={() => {
            blurSearchNow();
            props.onChange(option.id);
          }}
          accessibilityLabel={option.label}
          class={
            props.value === option.id
              ? "rounded-full bg-accent px-3 py-1"
              : "rounded-full px-3 py-1 hover:bg-accent/60"
          }
        >
          <Text
            class={
              props.value === option.id
                ? "text-sm text-foreground"
                : "text-sm text-muted-foreground"
            }
          >
            {option.label}
          </Text>
        </Button>
      ))}
    </View>
  );
}

export function ConfirmDialog(props: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  // alertdialog 角色下 Escape 默认不关闭，显式允许并经 onCancel 收口；
  // 弹窗打开时把键盘焦点移到按钮行容器，使 Escape 按键到达弹窗内容。
  let boxRef: ViewRef | null = null;
  return (
    <Dialog
      open={props.open}
      role="alertdialog"
      closeOnEscape
      accessibilityLabel={props.title}
      accessibilityDescription={props.description}
      animation="fade"
      backdropClass="bg-overlay"
      onOpen={() => boxRef?.focus()}
      onCancel={() => props.onClose()}
      onOpenChange={(e) => {
        if (!e.open) props.onClose();
      }}
      class="m-auto w-[360px] gap-3 rounded-[10px] bg-popover p-5"
    >
      <Text class="text-base font-semibold text-popover-foreground">
        {props.title}
      </Text>
      <Text class="text-sm leading-6 text-muted-foreground">
        {props.description}
      </Text>
      <View
        ref={(node) => {
          boxRef = node;
        }}
        focusable
        class="mt-1 flex-row justify-end gap-2"
        onKeyDown={(e) => {
          if (e.key === "Escape") props.onClose();
        }}
      >
        <Button
          onPress={props.onClose}
          accessibilityLabel="取消"
          class="rounded-[10px] bg-secondary px-4 py-2 hover:bg-accent"
        >
          <Text class="text-sm text-secondary-foreground">取消</Text>
        </Button>
        <Button
          onPress={props.onConfirm}
          accessibilityLabel={props.confirmLabel}
          class="rounded-[10px] bg-destructive px-4 py-2 hover:bg-destructive/85"
        >
          <Text class="text-sm text-destructive-foreground">
            {props.confirmLabel}
          </Text>
        </Button>
      </View>
    </Dialog>
  );
}

export function NoticeDialog(props: {
  open: boolean;
  title: string;
  lines: readonly string[];
  onClose: () => void;
}) {
  let boxRef: ViewRef | null = null;
  return (
    <Dialog
      open={props.open}
      role="alertdialog"
      closeOnEscape
      accessibilityLabel={props.title}
      animation="fade"
      backdropClass="bg-overlay"
      onOpen={() => boxRef?.focus()}
      onCancel={() => props.onClose()}
      onOpenChange={(e) => {
        if (!e.open) props.onClose();
      }}
      class="m-auto w-[420px] gap-3 rounded-[10px] bg-popover p-5"
    >
      <Text class="text-base font-semibold text-popover-foreground">
        {props.title}
      </Text>
      <View class="gap-1">
        {props.lines.map((line) => (
          <Text class="text-sm leading-6 text-muted-foreground">
            {line}
          </Text>
        ))}
      </View>
      <View
        ref={(node) => {
          boxRef = node;
        }}
        focusable
        class="mt-1 flex-row justify-end"
        onKeyDown={(e) => {
          if (e.key === "Escape") props.onClose();
        }}
      >
        <Button
          onPress={props.onClose}
          accessibilityLabel="知道了"
          class="rounded-[10px] bg-primary px-4 py-2 hover:bg-accent-foreground"
        >
          <Text class="text-sm text-primary-foreground">知道了</Text>
        </Button>
      </View>
    </Dialog>
  );
}
