# ocrkit 设计约定

## 设计系统

- 主题令牌来自 epostit 的四套主题（`morganite` 默认、`forest`、`dawn`、`nocturne`），数值见 `REQUIREMENTS.md` 第 3 节与 `src/ui/themes.ts`。
- 字体：`JetBrains Mono`，中文回退 `Source Han Serif CN`、`Source Han Serif SC`、`Noto Serif SC`、`Songti SC`。正文 15px，次级信息小字号 muted 色。
- 圆角：常规 10px，窗口外框 28px。边框 1px 低透明度前景色。
- 组件只从 `src/ui/` 层组合，页面代码负责布局与状态传递。

## 动效清单

| 状态变化 | 工具 | 参数 |
| --- | --- | --- |
| 图标按钮悬停、按下 | 状态样式 | 悬停显示 accent 背景，按下加深，120ms |
| 任务卡片悬停、选中 | 状态样式 | 悬停显示 list-hover 背景，选中显示 list-active 背景与 accent 描边 |
| 分段控件切换「预览 / Markdown」 | 状态样式 | 选中段显示 accent 背景 |
| 弹窗打开与关闭 | Dialog 组件动画 | fade，350ms 以内 |
| 主题菜单打开 | Menu 组件动画 | 弹出动画，快速完成 |
| 文件拖入左栏 | 状态样式 | 拖放边框与半透明填充立即切换 |
| 任务运行中 | Progress 组件 | 不确定进度条动画 |
| 任务完成移动到 Completed | 列表布局变化 | 无额外位移动画，状态文字与分组变化表达结果 |

全部动效遵守系统减少动态效果设置：系统开启减少动态效果时，动画时长归零处理由 NSH 组件原生完成。
