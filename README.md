# Timeflow

> CJS 的科研桌面时间流与长任务工作台 — 轻量离线、置顶贴边、与 Codex CLI 实时互通

极简、离线优先的 Windows 桌面置顶时间流工具，集 **「Time Flow 每周工作流」** 与 **「长任务进度大纲 + Notion 风格 Markdown 科研笔记」** 于一体，支持与 Codex CLI 通过 MCP 实时读写协作。

## 核心特性

- **Time Flow 每周工作流 & 实时经纬度时钟**：顶栏中央实时显示当地经纬度与秒级时钟；支持「滚动周 / 自然周」切换、**按天一键折叠**与**含子任务树一键折叠**（折叠状态重启持久化记忆）；上一周结束后自动折叠归档，且支持整块隐藏/展开。
- **独立长任务进度页 + Notion 风格 Markdown 科研笔记**：
  - 顶部标签页在 `Time Flow` 与多个独立长任务页之间自由切换，支持拖出窗外或点 `↗` 弹出为独立置顶窗口；
  - 上半区：三态勾选框（`[ ]` 未开始 → `[-]` 运行中 → `[x]` 已完成）、自动聚合矩阵速览、标题与逐项开始/更新时间标记、时间线进展手记；
  - 下半区：**A1 风格 Markdown 笔记区**——内置 Notion 同款 `/` 斜杠插入菜单 + 快捷工具栏 + `编辑 / 分屏 / 预览` 三态切换，完整支持 **KaTeX 离线数学公式（`$...$` / `$$...$$`）、代码块语法高亮与一键复制、GFM 表格、`Ctrl+V` 贴图自动存至本地 `assets/`、一键「专注笔记」全页写作模式**。
- **Notion 风格全局二维拖拽 & 跨行多选批量操作**：悬停 `⋮⋮` 上下左右拖拉调序与调 L1–L10 层级（智能防吞噬、按 `Alt` 单行抽离、`Alt+Shift+↑/↓` 微调）；支持跨行扫选 / `Shift` 连选 / `Ctrl` 多选，底部浮动操作栏一键转入长任务或指定日期（可选「保留原处」或移出原区域）。
- **跨日会议日程识别与 Windows 桌面提醒**：自动识别中文日期/时间，支持「↪ 移至 MM.DD」整棵子树一键挪至目标日期、顶部「近期日程」3 日速览条、以及会前 Windows 原生 Toast 桌面弹窗提醒。
- **Windows 原生贴边置顶体验（Tauri v2）**：
  - 无边框毛玻璃窗口、自由调节长宽、一键始终置顶（`Always on Top`）；
  - **靠屏幕左 / 右 / 顶边缘自动折叠**为窄色条，鼠标移入自动滑出展开、移开自动收起（正在输入时不误收）；
  - 系统托盘常驻 + 全局快捷键 `Alt + Shift + N` 随时唤起/隐藏。
- **书法字体库 + 英数默认新罗马字体 + 10 套高级预设主题**：
  - 离线内置 5 套开源书法 WOFF2 字体（黄庭坚行书风、毛体狂草风、欧阳询楷书风、龙藏行草、瘦金书卷风）+ 兰亭行楷风 + 6 款经典日常字体；
  - 所有内置书法字体仅作用于汉字范围（CJK `unicode-range`），**英文与数字默认以 `Times New Roman`（新罗马字体）渲染**；
  - 支持直接把任意本地 `.ttf` / `.otf` 书法字体拖入 `%USERPROFILE%\FlowNote\fonts\` 自动识别加载；
  - 10 套预设主题 + 内置 2D HSV 调色盘（顶栏/背景任意调色、毛玻璃透明度、自定义背景图）。
- **部分或全部导出 Markdown**：支持按周、按天或按单条自由勾选，实时预览并复制或下载标准缩进 `.md`。
- **Codex CLI 完全读写接入（MCP Server）**：
  - 所有便签实时以标准 Markdown 原子落盘至 `%USERPROFILE%\FlowNote\daily\YYYY-MM-DD.md`（Windows 与 WSL2 共享同一目录）；
  - 桌面端内置文件监听，Codex 通过 MCP 追加记录、追加子待办、修改行或勾选完成时，桌面便签毫秒级热刷新并高亮提示。

---

## 快速在 Windows 上编译与使用

### 前置依赖（Windows 10 / 11）
- [Node.js 22+](https://nodejs.org/)
- [Rustup](https://rustup.rs/)（含 MSVC Build Tools；Windows 10/11 已自带 WebView2）
- *(若不想在本地装 Rust，也可以手动触发 `.github/workflows/build-windows.yml` 云端直接产出 `.exe` 安装包！)*

### 1. 一键编译 Windows 桌面应用 & MCP Server

在 PowerShell 中进入项目目录执行：

```powershell
.\build-windows.ps1
```

### 2. 一键接入 Codex CLI

```powershell
.\setup-codex-mcp.ps1
```

如果你在 **WSL2** 中运行 Codex，只需在 WSL2 的 `~/.codex/config.toml` 加入：

```toml
[mcp_servers.flownote]
command = "node"
args = ["/mnt/c/Users/<你的用户名>/path/to/flow-todo/packages/mcp-server/dist/index.js"]

[mcp_servers.flownote.env]
FLOWNOTE_DIR = "/mnt/c/Users/<你的用户名>/FlowNote"
```

### 3. Codex 可用 MCP 工具一览
- `get_week_notes`：读取整周 7 天便签（带行号）
- `list_archived_weeks`：读取往周自动归档列表及未完成待办数
- `get_note_by_date` / `list_note_dates` / `search_notes`：按日读取与全文搜索
- `append_note` / `append_subtask` / `toggle_todo` / `update_note_line`：追加主记录、在任意层级下追加子待办（每级 2 空格缩进，最高支持 10 级）、勾选完成、更新指定行（每次写入自动留痕至 `.flownote/history.log`）
