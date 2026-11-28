# Timeflow

> CJS 的科研桌面时间流与长任务工作台 — 面向「Codex CLI + Obsidian + Notion」科研知识库体系，**彻底取代 Notion 位置**的轻量离线桌面工作台

极简、离线优先的 Windows 桌面置顶时间流工具，集 **「Time Flow 每周工作流」**、**「每日自动提炼与随记」**、**「时间线精简卡片总览」** 与 **「长任务进度大纲 + Notion 风格 Markdown 科研笔记」** 于一体，全量本地标准 Markdown 落盘，支持与 Codex CLI 通过 MCP 实时双向读写协作。

> 📖 **完整项目初衷、历代演进与开发者 / Agent 无缝交接长文档**：见 [`docs/HANDOFF.md`](docs/HANDOFF.md)

## 最新版本

- **v2.1.8**：重磅上线 **`Time Flow` 每日双模块架构（长任务推进自动归集 + 日常短事务独立分区）**——贴合「科研全是长任务，开会/党务是日常短事务」的真实工作流：每天上方 **「◈ 长任务今日推进」** 自动按课题分类汇总当天在各长任务中勾选完成、标为运行中、新增步骤、进展手记与任务笔记更新（支持在每日视图**双向点击复选框直接修改原长任务进度**、一键跳转定位原条目、同日误点回到原状态自动净零消除、无科研变动日自动隐藏，且不向 `daily/*.md` 重复抄写正文防止 Obsidian/Codex 双重计数）；下方 **「✎ 日常短事务」** 清爽承载会议、党务教务与临时备忘。
- **v2.1.7**：全面上线多级待办 **圆角连贯 Tree 树状导轨（方案 A）**——采用 `24px` 固定列对齐彻底消除有无折叠箭头导致的勾选框错位；完整绘制跨代连续竖脊 `│`、分支 `├─` 与最末子项圆角收口 `╰─`；鼠标悬停或光标输入时自动点亮单条「根 → 父 → 当前行」族谱路径，并支持点击任意位置竖线一键折叠父任务。
- **v2.1.6**：行末文字右侧增设约 3 字宽（`44px`）点光标安全缓冲带防止误触悬停升降级按钮；并面向 Codex 知识库日更链路落地四项可追溯性升级（任务迁移留痕、全量无截断原任务关联、增量标明归档与删除、附件独立哈希验收）。详见 [v2.1.6 Codex 交接与验收说明](docs/CODEX_RELEASE_v2.1.6.md)。
- 便携版接入与 MCP 路径核验说明见 [v2.1.2 发布与 Agent 交接说明](docs/CODEX_RELEASE_v2.1.2.md)。

## 核心特性

- **三核心固定标签页（`Time Flow` | `每日笔记` | `时间线总览`）**：
  - **Time Flow（每日双模块）**：上方自动按课题归集长任务当日推进足迹（支持双向勾选与一键跳回原课题），下方独立记录日常会议/党务短事务；支持滚动周/自然周切换、圆角 Tree 树状导轨、按天及子树持久化折叠、往周自动归档、实时经纬度时钟与秒级计时；
  - **每日笔记**：顶部日期时间线切换，有活动的日期**自动提炼并预填至下方可编辑 Markdown 随记区**；上方提供 **「↻ 重新提炼」**（3 套非机械科研叙事视角轮换并覆盖）与多步 **「↶ 一键还原」**，以及「↙ 追加融入」；与当天待办同存 `daily/YYYY-MM-DD.md` 并通过锚点严格隔离；
  - **时间线总览**：当月 7 列日历卡片默认展示约 **4 字智能精简总结**（如 `算束缚能` / `装Yambo` / `开会`，无进度自动显示 `休息`），鼠标**悬浮预览**当天完整待办/随记/长任务进展，并支持点 `✎` 或右键**自定义任意日期卡片内容**；支持自由切换「近两周 / 近30天 / 全部记录」。
- **独立长任务进度页 + Notion 风格 Markdown 科研笔记 + 一键导入 `.md`**：
  - 顶部标签页支持新建长任务、左右拖拽自由调整标签顺序（持久化保存）、拖出窗外或点 `↗` 弹出为独立置顶窗口、**右键标签页快捷归档或二次确认删除**，以及 **`导入MD` 一键导入本地或 Notion 导出的 Markdown 任务清单**（自动识别标题、中文日期、`#` 章节分组、多级列表与复选框）；
  - 上半区：三态勾选框（`[ ]` 未开始 → `[-]` 运行中 → `[x]` 已完成）、自动聚合矩阵速览、标题与逐项开始/更新时间标记、时间线进展手记；
  - 下半区：**A1 风格 Markdown 笔记区**——内置 `/` 斜杠菜单 + 快捷工具栏 + `编辑 / 分屏 / 预览` 三态切换，完整支持 **仿 Notion Callout 提示框（`> [!NOTE]` / `<aside>`）、KaTeX 离线数学公式（`$...$` / `$$...$$`）、代码块语法高亮与一键复制、GFM 表格、`Ctrl+V` 贴图存本地 `assets/`、单段 `Tab` 智能首行缩进两格与整篇「首行缩进」开关、一键「专注笔记」写作**。
- **真正全屏 / 窗口最大化写作（`☐` / `❐` & `F11`）**：主窗口与独立长任务窗口均支持一键最大化全屏写作与双击顶栏切换，最大化时自动暂停贴边折叠并铺满屏幕。
- **Notion 风格全局二维拖拽 & 跨行多选/右键快捷操作**：悬停 `⋮⋮` 上下左右拖拉调序与调 L1–L10 层级（`└─` 树枝连线 + 原位缩进预览槽、`±18px` 磁吸死区、按 `Shift` 锁原层级、按 `Alt` 单行抽离、`Alt+Shift+↑/↓` 微调）；支持跨行扫选 / `Shift` 连选 / `Ctrl` 多选，底部浮动操作栏与**右键菜单**支持一键删除（含连同子项删除）、转入长任务或指定日期（可选「保留原处」或移出原区域，自动记录迁移留痕）。
- **跨日会议日程识别与 Windows 桌面提醒**：自动识别中文日期/时间，支持「↪ 移至 MM.DD」整棵子树一键挪至目标日期、顶部「近期日程」3 日速览条、以及会前 Windows 原生 Toast 桌面弹窗提醒。
- **Windows 原生贴边置顶体验（Tauri v2）**：
  - 无边框毛玻璃窗口、自由调节长宽、一键始终置顶（`Always on Top`）；
  - **靠屏幕左 / 右 / 顶边缘自动折叠**为窄色条，鼠标移入自动滑出展开、移开自动收起（正在输入或全屏最大化时不误收）；
  - 系统托盘常驻 + 全局快捷键 `Alt + Shift + N` 随时唤起/隐藏。
- **书法字体库 + 英数默认新罗马字体 + 10 套高级预设主题**：
  - 离线内置 5 套开源书法 WOFF2 字体（黄庭坚行书风、毛体狂草风、欧阳询楷书风、龙藏行草、瘦金书卷风）+ 兰亭行楷风 + 6 款经典日常字体；
  - 所有内置书法字体仅作用于汉字范围（CJK `unicode-range`），**英文与数字默认以 `Times New Roman`（新罗马字体）渲染**；
  - 支持直接把任意本地 `.ttf` / `.otf` 书法字体拖入 `%USERPROFILE%\FlowNote\fonts\` 自动识别加载；
  - 10 套预设主题 + 内置 2D HSV 调色盘（顶栏/背景任意调色、毛玻璃透明度、自定义背景图）。
- **部分或全部导出 Markdown**：支持按周、按天或按单条自由勾选，实时预览并复制或下载标准缩进 `.md`。
- **Codex CLI 完全读写接入（MCP Server v2 + 固定永不断连入口）**：
  - 所有便签实时以标准 Markdown 原子落盘至 `%USERPROFILE%\FlowNote\daily\YYYY-MM-DD.md`（Windows 与 WSL2 共享同一目录）；
  - `setup-codex-mcp.ps1` 自动将 MCP 同步至不随版本号变化的固定路径 `%USERPROFILE%\FlowNote\mcp\timeflow-mcp.mjs` 并自动更新 `~/.codex/config.toml`，以后升级便携版永不断连；
  - 桌面端内置文件监听，Codex 通过 MCP 追加记录、写入每日随记、更新长任务或勾选完成时，桌面便签毫秒级热刷新。

---

## 快速在 Windows 上编译与使用

### 前置依赖（Windows 10 / 11）
- [Node.js 22+](https://nodejs.org/)
- [Rustup](https://rustup.rs/)（含 MSVC Build Tools；Windows 10/11 已自带 WebView2）
- *(若不想在本地装 Rust，也可以手动触发 `.github/workflows/build-windows.yml` 云端直接产出 `.exe` 安装包与便携版 ZIP！)*

### 1. 一键编译 Windows 桌面应用 & MCP Server

在 PowerShell 中进入项目目录执行：

```powershell
.\build-windows.ps1
```

### 2. 一键接入 / 升级 Codex CLI（固定路径永不失效）

```powershell
.\setup-codex-mcp.ps1
```

如果你在 **WSL2** 中运行 Codex，只需在 WSL2 的 `~/.codex/config.toml` 加入：

```toml
[mcp_servers.flownote]
command = "node"
args = ["/mnt/c/Users/<你的用户名>/FlowNote/mcp/timeflow-mcp.mjs"]

[mcp_servers.flownote.env]
FLOWNOTE_DIR = "/mnt/c/Users/<你的用户名>/FlowNote"
```

### 3. Codex 可用 MCP 工具一览
- `get_server_info`：核验运行版本、实际 MCP 模块路径 `entryPath`、Node 启动脚本路径 `launcherPath`、数据目录及迁移/删除账本路径
- `get_day_full`：一次性读取某天的 Time Flow 待办大纲 + 迁出任务留痕 + `## 当日随记` 完整内容与最近修改时间
- `get_changes_since`：按 ISO 时间戳拉取该时刻之后所有发生改动的每日文件与长任务（含 `archived` 布尔值、`bundleSha256` 附件联合指纹、`deletedItems` 删除记录、`migrations` 迁移记录，支持 `include_archived` 与 `summary_only`）
- `verify_assets`：独立附件健康度与哈希验收（支持普通文件链接、含空格路径、归档长任务可读性及二进制 `sha256` 校验）
- `append_daily_note`：向某天的 `## 当日随记` 追加 Markdown 内容（严格不污染待办大纲）
- `get_week_notes` / `list_archived_weeks` / `get_note_by_date` / `list_note_dates` / `search_notes`：周/日读取（自动附带迁出留痕）、归档统计与全文检索（覆盖待办与随记）
- `append_note` / `append_subtask` / `toggle_todo` / `update_note_line`：追加主记录、在任意层级下追加子待办（最高 10 级）、勾选完成、更新指定行
- `list_projects` / `get_project` / `append_project_log` / `append_project_note`：读写独立长任务页的大纲、进展手记与任务笔记（每次写入自动留痕至 `.flownote/history.log`）
