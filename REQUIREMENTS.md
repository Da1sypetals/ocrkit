# ocrkit 需求文档

## 1. 软件目标

ocrkit 是一款运行于 macOS 的文档识别软件。用户将 PDF 或图片文件拖入窗口，或把剪贴板图片粘贴到窗口，软件调用本地推理模型生成 Markdown 文档与图片目录，并在右侧预览区显示识别结果。

## 2. 框架与工程结构

### 2.1 界面框架

- 使用 [Native Shell（NSH）](https://nsh.dev/) 编写界面。NSH 支持 TSX 与 Rust 两种写法，TSX 界面运行于原生视图之上，macOS 平台使用 AppKit 视图与 CoreText 文本系统。
- 实现阶段先安装 NSH Agent Skill 并阅读随附指南：
  - Skill 仓库：`longbridge/nsh`，安装命令为 `npx skills add longbridge/nsh`，入口文件为 `skills/nsh/SKILL.md`，随附 Coding Guide、Design Guide 与完整应用示例。
  - Agent 文档入口：`https://nsh.dev/llms.txt` 与 `llms-full.txt`，每页文档同时提供 `.md` 纯文本版本。
  - 工具链使用单个 `nsh` 命令，包含 `init`、`run`、`check`、`test`、`package` 全部操作。
- 应用模式选用 TSX 与 Rust 混合模式，即 `nsh init --template mixed`。界面组件使用 TSX 编写，推理调用与文件校验使用 Rust 扩展，Rust 代码存放于 `ext/` 目录并通过 `nshm` crate 引入。
- 目标平台限定为 macOS。推理代码依赖 MLX、Apple Neural Engine 与 PDFium，三者均为 macOS 专属组件。

### 2.2 需要使用的 NSH 组件

以下组件已经确认存在于 `nsh/base`：

- `Dialog`：应用自定义样式弹窗，支持 `closeOnEscape` 与 `onCancel`，用于全部二次确认与提示场景。
- `TextView`：Markdown 与 HTML 文档渲染组件，支持标题、列表、表格、代码块、图片、公式与脚注。
- `Editor`：代码编辑器组件，支持语法着色、行号与查找替换，用于 Markdown 源码模式。
- `ResizablePanelGroup` 与 `ResizablePanel`：可拖拽分隔的面板容器。
- `Button`、`Scrollbar`、`Toast`、`Tooltip`：按钮、滚动条、轻提示与工具提示。
- 系统原生样式的 `AlertDialog` 超出需求范围，全部弹窗使用 `Dialog` 加应用样式绘制。

### 2.3 推理仓库与检查点

- 将 https://github.com/Da1sypetals/paddle-ocr-core-mac 作为 git submodule 引入当前项目。该仓库与本地参考目录 `/Users/daisy/develop/dockit/paddle-ocr-core` 来源相同，本地目录只用于参考，后续代码不依赖该本地路径。
- 拉取 submodule 时递归拉取，包含嵌套的 `vendor/mlx-rs`。
- `lib/libpdfium.a` 被该仓库的 `.gitignore` 排除，clone 之后单独放入该文件，缺少该文件时编译失败。
- 在项目根目录新建 `Checkpoints` 目录，只搬运推理实际使用的三个检查点：
  - `Checkpoints/PaddleOCR-VL-1.8-8bit-MLX/`：来源为 `/Users/daisy/develop/dockit/checkpoints/PaddleOCR-VL-1.8-8bit-MLX/`，包含 `model.safetensors`、`config.json`、`tokenizer.json` 等文件。目录内的 `.ane_cache` 属于运行时生成的 ANE 编译产物，搬运时排除，加载模型时自动重建。
  - `Checkpoints/PP-DocLayoutV4-MLX/`：来源为同级目录，包含 `model.safetensors` 与 `config.json`。
  - `Checkpoints/doc_postprocess_models/`：来源为同级目录，包含 `graph`、`graphic`、`headings`、`paragraph-runtime`、`parents`、`spans`、`tables` 子目录。
- 以下检查点不搬运：
  - `/Users/daisy/develop/dockit/checkpoints/PaddleOCR-VL-1.8-bf16/`，推理代码使用 8bit MLX 版本。
  - `/Users/daisy/develop/dockit/checkpoints/PP-DocLayoutV3-MLX/`，服务层使用 V4 版面模型。
- Hugging Face 仓库中的其余文件不搬运。
- 推理接口使用仓库现有的 `OcrService`，包含 `load()`、`unload()`、`process_image_document()`、`process_pdf()`、`process_pdf_to_dir()` 与 `memory_stats()`。
- 检查点目录的运行时解析顺序：优先使用安装目录 `~/Library/Application Support/OcrKit/Checkpoints/`；该目录不存在时使用仓库根目录的 `Checkpoints/`，供开发运行模式使用。ANE 编译缓存写入检查点目录内部，因此安装模式使用用户可写目录。

### 2.4 建议的仓库布局

```text
ocrkit/
  App.tsx
  nsh.json
  tsconfig.json
  src/
    ui/                 应用样式组件层与主题令牌
  ext/                  Rust 扩展，封装 OcrService
  paddle-ocr-core-mac/  git submodule，推理核心
  Checkpoints/          三个模型检查点目录
  assets/icons/         本地 SVG 图标文件
```

## 3. UI 设计规范（参考 epostit）

UI 设计风格与配色参考 `/Users/daisy/develop/epostit`。epostit 使用 GPUI Kit 的主题 JSON 令牌系统，NSH 的 `nsh/base` 与 GPUI Kit 属于同一设计来源。参考方式为搬运主题令牌数值并映射到 NSH 的语义主题令牌，界面组件使用 NSH `nsh/base` 加应用 `ui` 层样式实现，样式 token 的取值以本节表格为准。

### 3.1 字体

- UI 字体与等宽字体使用 `JetBrains Mono`。
- 中文字符按顺序回退到 `Source Han Serif CN`、`Source Han Serif SC`、`Noto Serif SC`、`Songti SC`。
- 关闭全部连字特性，文本按输入原样渲染。epostit 在字体特性中逐项关闭 `calt`、`liga`、`clig`、`dlig`、`hlig`。
- 预览正文字号参考 epostit 编辑区字号 15px。任务标题、文件名使用正常字重，文件大小、状态文字等次级信息使用小字号并取 muted 前景色。
- Markdown 预览标题使用加粗字重，代码块与行内代码使用等宽字体。

### 3.2 圆角、边框与动效

- 常规圆角为 10px，大圆角为 28px。任务卡片、弹窗、菜单与预览代码块使用常规圆角，窗口外框使用大圆角。
- 边框统一使用前景色的低透明度颜色，宽度为 1px。
- 悬停与按下状态通过背景色变化表达。图标按钮悬停时显示 accent 背景色。
- 工具提示延迟 1 秒显示，内容为按钮功能名称。

### 3.3 主题令牌

epostit 包含四套主题，默认主题为 `morganite`。四套主题的令牌结构完全相同，颜色数值如下。

主色令牌：

| 令牌 | morganite（浅色，玫红） | forest（浅色，绿色） | dawn（浅色，暖黄） | nocturne（深色，灰蓝） |
| --- | --- | --- | --- | --- |
| `background` | `#fdf7f8` | `#f4faf5` | `#fbf7ec` | `#1c1e20` |
| `foreground` | `#3b282c` | `#25392c` | `#3e3627` | `#e3e6e8` |
| `muted.foreground` | `#93737b` | `#6f8577` | `#8d7f66` | `#9aa1a8` |
| `sidebar.background` | `#f8edef` | `#ecf5ee` | `#f5eedd` | `#232629` |
| `accent.background` | `#f3dde2` | `#dbeee0` | `#f0e2c4` | `#2e3236` |
| `accent.foreground` | `#9c5a6b` | `#4e7d5d` | `#96733f` | `#8b98a3` |
| `border` | `#3b282c14` | `#25392c14` | `#3e362714` | `#e3e6e814` |
| `list.active.background` | `#dda0ae` | `#93c4a2` | `#d9b57e` | `#4d545e` |
| `list.hover.background` | `#3b282c0d` | `#25392c0d` | `#3e36270d` | `#e3e6e80d` |
| `selection.background` | `#e3aeb8` | `#aad6b6` | `#dfc294` | `#4a5056` |
| `popover.background` | `#ffffff` | `#ffffff` | `#fffdf6` | `#26292c` |
| `overlay` | `#3b282c4d` | `#25392c4d` | `#3e36274d` | `#00000066` |

功能色令牌：

| 令牌 | morganite | forest | dawn | nocturne |
| --- | --- | --- | --- | --- |
| `primary.background` | `#3b282c` | `#25392c` | `#3e3627` | `#e3e6e8` |
| `primary.foreground` | `#fdf7f8` | `#f4faf5` | `#fbf7ec` | `#1c1e20` |
| `danger.background` 及 `info.background` | `#9c5a6b` | `#4e7d5d` | `#96733f` | `#8b98a3` |
| `success.background` | `#e3aeb8` | `#aad6b6` | `#dfc294` | `#4a5056` |
| `warning.background` | `#ffda7f` | `#ecc25c` | `#e8b94f` | `#d9b45c` |
| `progress.bar.background` | `#9c5a6b` | `#4e7d5d` | `#96733f` | `#8b98a3` |
| `link` | `#9c5a6b` | `#4e7d5d` | `#96733f` | `#8b98a3` |
| 错误色（highlight.error） | `#df2225` | `#d64541` | `#d64541` | `#e0645f` |
| 焦点环 `ring` | `#9c5a6b66` | `#4e7d5d66` | `#96733f66` | `#8b98a366` |
| 滚动条滑块（hover 时加深） | `#9c5a6b59` 至 `#9c5a6b8c` | `#4e7d5d59` 至 `#4e7d5d8c` | `#96733f59` 至 `#96733f8c` | `#8b98a359` 至 `#8b98a38c` |
| 拖放目标背景 | `#9c5a6b47` | `#4e7d5d47` | `#96733f47` | `#8b98a347` |

状态与语义约定：

- 主按钮使用 `primary.background` 填充，文字使用 `primary.foreground`。主按钮悬停时切换为 accent 前景色填充，按下状态继续加深。
- 删除、卸载等危险操作在确认弹窗中使用 `danger.background` 填充的确认按钮，取消按钮使用次级按钮样式。
- 任务完成状态使用 success 相关颜色，运行状态使用 accent 前景色，失败状态与错误信息使用错误色。失败仅发生在错误信息区域，界面主色保持主题 accent 色。
- 选中任务卡片使用 `list.active.background` 背景并取 `accent.foreground` 左边框或描边，悬停时使用 `list.hover.background`。
- 文件拖入提示使用 `drag.border` 描边与 `drop_target.background` 半透明填充。
- 弹窗遮罩使用 `overlay` 颜色，弹窗卡片使用 `popover.background` 背景与常规圆角。

### 3.4 代码高亮令牌

Markdown 源码模式与预览代码块共用以下高亮取值，来源为 epostit 主题的 `highlight` 部分：

- 编辑器背景取 `background`，前景取 `foreground`，行号取 muted 前景色的低透明度版本，当前行号取 `foreground`，当前行背景取前景色 3% 透明度填充。
- 注释取 muted 前景色并使用斜体。
- 关键字、函数、类型、标签与运算符取 accent 前景色（各主题的 accent 色值见上表）。
- 字符串、数字、布尔值、常量取 accent 前景色的加深版本。morganite 为 `#8a4a5a`，forest 为 `#3f694d`，dawn 为 `#7f6134`，nocturne 为 `#a0adb8`。
- 标题取 `foreground` 并使用加粗字重。
- 链接文字取 accent 前景色，链接地址取 accent 前景色并使用斜体。

### 3.5 图标规范

- 图标使用本地 SVG 文件存放于 `assets/icons/` 目录，写法参考 epostit：图标文件随项目进入版本控制，界面通过图标组件按前景色渲染。
- 图标来源首选 [Tabler Icons](https://github.com/tabler/tabler-icons)，备选图库站点 https://icons8.com/icons/set/<query>。同一界面只使用同一来源的图标，保证线条样式与视觉尺寸统一。
- 尺寸约定参考 epostit：工具栏图标按钮使用 16px 图标加总计 8px 内边距，行内操作按钮使用 14px 图标。按钮的宽度与高度在普通、悬停、按下、禁用状态下保持不变。
- 图标颜色约定：普通状态取 `foreground`，悬停状态背景取 `accent.background`，激活状态取 `accent.foreground`，次级文字区域取 `muted.foreground`。
- 每个图标按钮提供工具提示，提示延迟 1 秒。
- 需要的图标包括：加载、卸载、清空、删除、复制、关闭。删除按钮为无边框图标按钮，仅显示图标本身。

### 3.6 组件行为参考

以下行为参考 epostit `src/ui/root.rs` 的实现方式，在 NSH 中以对应组件复刻：

- 侧边栏容器使用 `sidebar.background` 背景与 1px 右边框，顶部为标题栏区域，列表区域纵向滚动。
- 条目高度固定，标题单行省略截断，次级信息显示为小号 muted 文字。行内操作按钮仅在鼠标悬停时显示。
- 滚动条轨道透明，滑块使用 accent 前景色低透明度填充，悬停时加深。
- 删除确认弹窗的结构参考 epostit：标题说明操作，描述文字说明影响范围，取消按钮与危险色确认按钮并排。ocrkit 使用自定义 `Dialog` 绘制相同结构。
- Escape 按键逐层退出的顺序参考 epostit：先取消弹窗与临时编辑状态，再退出搜索一类临时界面状态。

## 4. 窗口布局

- 窗口结构为左右分栏，左侧为任务栏，右侧为预览区，整体比例沿用草图。窗口外框使用大圆角，背景取 `background`。
- 窗口顶部使用透明标题栏样式，标题栏区域不显示标题文字，内容区背景与标题栏背景连续。
- 左上角显示 macOS 红绿灯按钮，包含关闭、最小化与全屏按钮，位置为左栏顶部。epostit 隐藏了红绿灯按钮，ocrkit 保留系统红绿灯按钮。
- 左栏与右栏之间的分界线支持左右拖拽，拖拽手柄按照 `ResizablePanelGroup` 的手柄样式绘制，悬停时通过手柄背景色变化显示可拖拽状态。左栏宽度范围为 240px 至 420px，宽度选择写入配置文件，重启后恢复。
- 右侧顶部为标题栏：左侧显示当前选中任务的文件名，右侧包含「预览」与「Markdown」模式切换控件，以及复制按钮。复制按钮将当前选中任务的 Markdown 全文写入剪贴板，仅在任务运行完成时可用，图标使用复制图标，按钮为无边框图标按钮。

## 5. 左侧任务栏

### 5.1 顶部按钮区

- 任务栏上半区顶部显示「Tasks」标题，标题右侧放置三个图标按钮，位置对应草图中的 `Load` 与 `X`，并增加主题按钮：
  - 模型按钮为切换按钮：模型未加载时显示加载图标，工具提示为「加载模型」，点击调用 `OcrService::load()`；模型已经加载时显示卸载图标，工具提示为「卸载模型」，点击调用 `OcrService::unload()`。工具提示同时显示模型加载状态与 GPU 占用。
  - 清空按钮显示关闭图标，工具提示为「清空任务列表」，列表为空时按钮禁用。点击后打开二次确认弹窗，确认后清除全部任务记录并删除全部任务输出目录。
  - 主题按钮显示调色盘图标，工具提示为「切换主题」，点击打开主题菜单。菜单列出四套主题名称，当前主题带有选中标记，选择结果写入配置文件，重启后恢复，默认主题为 `morganite`。
- 界面文案在实现阶段全部替换为图标，草图中的字母与文字只表示位置。图标按钮使用 16px 图标并提供工具提示。
- 界面文字使用中文。分区标题「Tasks」与「Completed」沿用草图写法，模型名称与文件格式名称保留英文原名。
- 模型加载、卸载属于耗时操作，执行期间按钮禁用并显示忙碌状态，操作完成后刷新按钮状态。任务运行期间卸载按钮禁用。

### 5.2 任务卡片

- 每个任务使用一张卡片显示，Tasks 与 Completed 中的卡片结构相同：
  - 左上方显示文件名。文件名过长时在尾部省略截断，鼠标悬停在文件名上时显示完整名称。
  - 左下方显示文件大小，使用人类可读格式，自动换算为合适的单位，例如 `B`、`KB`、`MB`、`GB`。
  - 右下角显示删除图标按钮，无边框。删除行为：等待运行与运行失败的任务点击后直接移除记录并删除输出目录，输出目录尚未生成时没有文件需要删除；运行完成的任务点击后打开二次确认弹窗，确认后移除记录并删除输出目录；正在运行的任务删除按钮禁用，清空任务列表同样保留正在运行的任务。
- 卡片具有选中态与悬停态，颜色取值见第 3.3 节。
- 卡片点击后切换右侧预览的选中任务。卡片上的删除按钮点击不触发卡片选中切换。

### 5.3 Tasks 与 Completed 分界

- 左栏上半部分显示「Tasks」，包含等待运行与正在运行的任务。
- 左栏下半部分显示「Completed」，包含运行完成与运行失败的任务。失败卡片显示失败状态，选中失败任务时预览区显示错误信息与「重新运行」按钮，点击后任务移回 Tasks 队尾重新执行。
- 分界线可以上下拖拽，拖拽范围为两侧各占左栏高度至少 30%。实现方式为依据左栏实际高度计算面板尺寸下限。
- 任意一侧内容超出可视高度时区域内部滚动，滚动条样式见第 3.3 节。
- 任务完成之后自动从 Tasks 移动到 Completed。

### 5.4 弹窗规则

- 清空任务列表需要二次确认，确认范围为全部任务记录与对应的输出目录。弹窗内容包括操作标题、影响说明、取消按钮与确认按钮。确认按钮使用 `danger.background` 填充。
- 全部弹窗（包含二次确认、页数超限提示、类型不支持提示、推理错误提示）遵守两个统一规则：
  - 使用应用自定义样式界面，结构与配色参考第 3.6 节，禁止使用系统原生 Alert 界面。
  - 按 Escape 键取消操作，取消后保持原状态不变。`Dialog` 组件已确认原生支持该行为。
- 弹窗打开后焦点移入弹窗，关闭后焦点返回原控件。

## 6. 文件拖入、粘贴与校验

- 文件拖入左栏区域后创建任务。拖入过程中左栏显示高亮边框，样式取 `drag.border` 描边与 `drop_target.background` 填充。
- 允许的文件类型为 PDF 与图片。图片扩展名范围为 `png`、`jpg`、`jpeg`、`gif`、`webp`、`bmp`、`tif`、`tiff`。校验同时检查扩展名与实际解码结果，无法解码的文件按类型不支持处理。HEIC 等当前解码器无法处理的格式拒绝创建任务。
- PDF 在创建任务之前读取页数，页数超过 100 页时拒绝该文件。图片不设置文件大小上限。
- 一次拖入多个文件时，每个通过校验的文件按拖入顺序创建任务。被拒绝的文件逐项汇总到一个自定义提示弹窗中，弹窗逐行列出文件名与拒绝原因，类型不支持时注明类型，页数超限时注明实际页数。
- 窗口获得焦点时触发粘贴操作（Cmd+V），剪贴板包含图片数据时新建图片任务：
  - 图片字节作为任务输入，任务名由生成时刻构成，例如 `clipboard-20261213-140200.png`，文件大小取图片字节数，输出目录主干与任务名相同。
  - 图片任务与拖入的图片任务使用相同队列与输出结构，创建后自动选中并进入运行流程。
- 剪贴板包含文件路径（例如在 Finder 中复制文件后粘贴）时，按本节文件校验规则逐个创建任务。
- 剪贴板仅包含文本时粘贴不创建任务。预览区处于只读状态，文本粘贴不会修改预览内容。

## 7. 任务队列、状态与自动选中规则

- 任务状态分为四种：等待运行、正在运行、运行完成、运行失败。
- `OcrService` 为单实例可变对象，任务按队列顺序串行执行。任务卡片显示当前状态文字：等待中、运行中、已完成、失败。
- 模型未加载时新建任务，模型按钮自动执行加载，加载完成后队列开始运行。加载失败时任务停留在等待状态并显示错误弹窗，用户点击模型按钮重试加载。
- 新建任务之后自动选中新建的任务，右侧预览立即切换到该任务。
- 选中任务正在运行时，该任务运行完毕后自动移动到 Completed，选中状态跟随该任务移动，右侧预览继续显示该任务的输出。
- 手动点击 Tasks 或 Completed 中的任意卡片时，右侧预览切换到对应任务的输出。
- 正在运行的任务不提供删除与取消操作，删除按钮与卸载按钮在运行期间禁用。推理服务没有取消接口，运行中的推理调用持续占用推理线程，完成或失败之后队列继续处理下一项任务。卸载模型时等待队列保持不变，重新加载模型后继续执行。

## 8. 输出目录

- 每个任务生成一个独立输出目录，目录结构如下：

```text
<output-root>/<文件名主干>/
  <文件名主干>.md
  imgs/
    <提取的图片>
```

- 该结构与推理代码现有的 `write_pdf_output` 输出一致，Markdown 中的图片引用使用 `imgs/` 相对路径。
- 输出根目录为 `~/Documents/ocrkit/`，任务输出目录直接位于该根目录下。同名文件重复拖入时追加序号后缀，例如第二个同名任务的目录名为 `<主干>-2`，已有输出保持原样。
- 图片任务与 PDF 任务使用同一输出结构。图片任务输出单页文档对应的 Markdown 与提取图片。

## 9. 右侧预览区

### 9.1 两种模式

- 「预览」模式渲染 Markdown 文档，使用 `TextView` 组件显示。文本可选择、可复制，不可编辑。
- 「Markdown」模式显示 Markdown 源文本，使用 `Editor` 组件显示，包含背景高亮、行号与语法着色，组件处于只读状态，文本可选择、可复制，不可编辑。
- 两种模式均为只读模式，界面不提供任何文本修改入口，任务输出写入磁盘之后保持不变。
- 模式切换控件为分段控件，控件背景取 `tab_bar.segmented.background`，选中段取 `accent.background`，未选中文字取 `muted.foreground`。

### 9.2 预览渲染要求

- `TextView` 需要正确处理标题、正文、粗体、斜体、列表、引用、表格、图片、链接与代码块。各元素的颜色与字重按照第 3.4 节的主题令牌映射到 `TextView` 的各组成部分样式。
- 图片路径为相对路径 `imgs/...`。实现阶段验证 `TextView` 依据 Markdown 所在目录解析相对路径的能力，无法解析时通过自定义图片渲染函数处理。
- 代码块按照语言着色，着色取值参考第 3.4 节。Markdown 源码模式的着色由 `Editor` 组件按照相同令牌提供。

### 9.3 三种任务状态下的显示

- 等待运行的任务：右侧显示文件名与「等待运行」状态说明，内容区保持空白。
- 正在运行的任务：右侧显示「正在识别」状态文字、加载指示与进度条，进度条填充色取 `progress.bar.background`。推理库通过回调回报完成比例：版面检测阶段占前 5%，逐块识别阶段占 5% 至 95%，组装完成时为 100%，界面同步显示百分比；尚无回报的时段（例如模型加载）显示不确定进度条。运行期间预览内容停留在状态提示，完成之后显示最终 Markdown。
- 运行完成的任务：右侧显示最终 Markdown 全文，图片按照文档位置显示。
- 运行失败的任务：右侧显示错误信息与「重新运行」按钮，错误文字使用错误色，内容来源为推理抛出的错误信息。

## 10. 推理集成

- Rust 扩展层封装 `OcrService` 的完整生命周期：
  - 加载操作调用 `load()`，卸载操作调用 `unload()`，两个操作耗时较长，在后台线程执行，界面按钮在操作期间禁用。
  - PDF 任务调用 `process_pdf()`，图片任务调用 `process_image_document()`，最终通过 `write_pdf_output` 写入任务输出目录。
  - 推理在后台线程执行，完成后通过信号更新任务列表与预览区，主线程保持响应。
  - ANE 编译缓存目录使用默认的 `<vlm_dir>/.ane_cache`，路径随 `Checkpoints` 目录移动。
- 模型内存状态通过 `memory_stats()` 查询，仅在模型按钮的工具提示中显示，例如「模型已加载 · GPU 占用 1.2 GB」。界面不设置常驻内存指标区域。

## 11. 默认行为汇总

以下行为按照桌面应用通用做法确定，正文各节已经包含对应条款：

1. 模型按钮切换加载与卸载。任务运行期间卸载按钮禁用，未加载模型时新建任务自动执行加载。
2. 清空任务列表清除全部任务记录并删除全部输出目录，执行前二次确认。单个任务的删除规则见第 5.2 节。
3. 复制按钮仅在任务运行完成时可用，复制内容为当前任务的 Markdown 全文。
4. 输出根目录为 `~/Documents/ocrkit/`，任务目录重名时追加序号后缀。
5. 界面文字使用中文，分区标题沿用草图的英文写法，模型名称与文件格式名称保留英文原名。
6. 失败任务进入 Completed，预览区提供「重新运行」入口，失败任务重新进入等待队列。
7. 多文件拖入逐个创建任务，被拒绝的文件汇总到一个弹窗中说明原因，通过校验的文件正常进入队列。
8. 剪贴板包含图片时按 Cmd+V 新建图片任务，两种预览模式均为只读。
9. 运行状态通过状态文字、进度条与百分比显示。完成比例为 0 时表示尚无回报，显示不确定进度条。
10. 主题切换入口为左栏标题行的调色盘图标按钮，选择写入配置文件。
11. 左栏宽度支持拖拽调节，范围为 240px 至 420px，选择写入配置文件。
12. 文件名过长时尾部省略，鼠标悬停显示完整名称。模型内存占用仅在模型按钮工具提示中显示。

## 12. 安装脚本

- 仓库根目录提供 `install.sh`。安装操作一律直接运行该脚本，运行形式为 `./install.sh`，不添加参数、前缀、环境变量、管道或重定向修饰。脚本需要的全部参数在脚本内部生成。
- 脚本直接把新版本安装到本机，完整流程为：
  1. 构建 macOS 应用包（`nsh package` 输出的 `.app`）。
  2. 停止正在运行的旧实例。
  3. 把新版 `.app` 复制到 `/Applications/`，目标仅允许为 `/Applications/OcrKit.app`，在该路径断言通过之后才允许删除旧版本。
  4. 同步 `Checkpoints/` 到 `~/Library/Application Support/OcrKit/Checkpoints/`，同步只处理新增与变化的文件。
  5. 刷新 LaunchServices 注册与图标缓存。
  6. 使用固定签名身份对安装后的 `.app` 签名。
  7. 启动安装完成的应用。
- 应用图标使用 `assets/icon.png`（1024×1024，原始素材为 `assets/image.png`）。主体按苹果图标模板处理：824×824 圆角主体居中放置于透明画布上，四周留白 100 像素，画面尺寸与系统图标一致。
- 固定签名做法参考 `/Users/daisy/develop/cockpit/scripts/signing.sh` 与其 `install.sh`：
  - 签名证书与私钥保存在独立钥匙串 `~/Library/Application Support/OcrKit/signing/ocrkit-signing.keychain-db` 中，钥匙串密码由脚本生成并保存在同目录的 `password` 文件中，权限为 600。`scripts/signing.sh` 负责准备该钥匙串并输出签名身份名称 `OcrKit Signing`，`install.sh` 每次自行解锁，全程不需要人工输入密码或确认对话框。
  - 应用 Bundle ID 固定写入 `nsh.json`，全部版本保持相同。
  - 系统按照 Bundle ID 与签名身份识别应用并记录权限授权。构建产物使用固定证书签名之后，重新安装新版本沿用已经授予的权限，不需要重新授权。临时签名（adhoc）每次构建指纹变化，授权随之失效，禁止使用临时签名安装。
- 脚本任意一步失败时立即终止并以非零状态退出，输出失败步骤。
