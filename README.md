# Timeflow

> CJS 的科研桌面时间流与长任务工作台 — 轻量离线、置顶贴边、与 Codex CLI 实时互通

极简、离线优先的 Windows 桌面置顶时间流工具，集 **「Time Flow 每周工作流」** 与 **「长任务进度大纲 + Notion 风格 Markdown 科研笔记」** 于一体，支持与 Codex CLI 通过 MCP 实时读写协作。

## 核心特性

- **三核心固定标签页（`Time Flow` | `每日笔记` | `时间线总览`）**：
  - **Time Flow**：每周工作流，支持滚动周/自然周切换、按天及子树折叠（持久化记忆）、往周自动归档、实时经纬度时钟与秒级计时；
  - **每日笔记**：顶部日期时间线切换，上方自动从当天待办与当日变动的长任务中提炼非机械式的「当日脉络提炼 & 待办摘要」（切换历史日期时直接展示当天待办摘要），一键 `↙ 融入下方笔记`；下方为完整 A1 科研 Markdown 随记区，与当天待办同存 `daily/YYYY-MM-DD.md` 并通过锚点严格隔离；
  - **时间线总览**：默认展示「当月总览」7 列月历表格，并支持自由切换「近两周 / 近30天 / 全部记录」时间线视图，一目了然浏览每日完成度、随记字数与主题摘要，单击直达当日笔记或待办。
- **独立长任务进度页 + Notion 风格 Markdown 科研笔记 + 一键导入 `.md`**：
  - 顶部标签页支持新建长任务、拖出窗外或点 `↗` 弹出为独立置顶窗口，以及 **`导入MD` 一键导入本地或 Notion 导出的 Markdown 任务清单**（自动识别标题、中文日期、`#` 章节分组、多级列表与复选框）；
  - 上半区：三态勾选框（`[ ]` 未开始 → `[-]` 运行中 → `[x]` 已完成）、自动聚合矩阵速览、标题与逐项开始/更新时间标记、时间线进展手记；
  - 下半区：**A1 风格 Markdown 笔记区**——内置 `/` 斜杠菜单 + 快捷工具栏 + `编辑 / 分屏 / 预览` 三态切换，完整支持 **仿 Notion Callout 提示框（`> [!NOTE]` / `<aside>`）、KaTeX 离线数学公式（`$...$` / `$$...$$`）、代码块语法高亮与一键复制、GFM 表格、`Ctrl+V` 贴图存本地 `assets/`、单段 `Tab` 智能首行缩进两格与整篇「首行缩进」开关、一键「专注笔记」写作**。
- **真正全屏 / 窗口最大化写作（`☐` / `❐` & `F11`）**：主窗口与独立长任务窗口均支持一键最大化全屏写作与双击顶栏切换，最大化时自动暂停贴边折叠并铺满屏幕。
- **Notion 风格全局二维拖拽 & 跨行多选批量操作**：悬停 `⋮⋮` 上下左右拖拉调序与调 L1–L10 层级（智能防吞噬、按 `Alt` 单行抽离、`Alt+Shift+↑/↓` 微调）；支持跨行扫选 / `Shift` 连选 / `Ctrl` 多选，底部浮动操作栏一键转入长任务或指定日期（可选「保留原处」或移出原区域）。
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
- `get_day_full`：一次性读取某天的 Time Flow 待办大纲 + `## 当日随记` 完整内容与最近修改时间
- `get_changes_since`：按 ISO 时间戳拉取该时刻之后所有发生改动的每日文件与长任务（晚上复盘跨天修改零遗漏）
- `append_daily_note`：向某天的 `## 当日随记` 追加 Markdown 内容（严格不污染待办大纲）
- `get_week_notes` / `list_archived_weeks` / `get_note_by_date` / `list_note_dates` / `search_notes`：周/日读取、归档统计与全文检索（覆盖待办与随记）
- `append_note` / `append_subtask` / `toggle_todo` / `update_note_line`：追加主记录、在任意层级下追加子待办（最高 10 级）、勾选完成、更新指定行
- `list_projects` / `get_project` / `append_project_log` / `append_project_note`：读写独立长任务页的大纲、进展手记与任务笔记（每次写入自动留痕至 `.flownote/history.log`）
