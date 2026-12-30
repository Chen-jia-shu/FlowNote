<p align="center">
  <img src="apps/desktop/public/flownote.svg" alt="FlowNote Logo" width="76" height="76" />
</p>

<h1 align="center">FlowNote</h1>

> 开发分支候选：[v2.13.0 大纲状态筛选、统一足迹日历与阅读现场](docs/CANDIDATE-v2.13.0.md)。不是正式发布。

<p align="center">
  <strong>离线优先的 Windows 桌面时间流与长任务笔记工作台</strong><br />
  贴边悬浮、随手记录、本地标准 Markdown 落盘、自由接入 AI 汇总与 MCP 知识库
</p>

<p align="center">
  <a href="https://github.com/Chen-jia-shu/FlowNote/releases/latest"><strong>立即下载 Windows 最新版 ↗</strong></a> ·
  <a href="docs/USER_GUIDE.md"><strong>简明使用说明（含 AI 接管模板）</strong></a> ·
  <a href="#30-秒上手该记在哪儿">30 秒上手</a> ·
  <a href="#数据保管便携版升级与换机恢复">数据与换机</a> ·
  <a href="#ai-汇总与数据隐私边界">隐私边界</a>
</p>

设置中的全局字体可独立选择中文字体与英文字母/数字字体；普通界面使用一致字族，代码、公式与明确的富文本样式保留其语义。

[最新 v2.12.0 正式验收说明](docs/RELEASE-v2.12.0.md) · 白板自由组织与弹润、搜索返回现场、批量搬运修复 · [版本更新日志](CHANGELOG.md)

---

## Windows 下载与安装（推荐普通用户）

> 支持 **Windows 10 / 11（64 位）**，系统已内置 WebView2，下载即用，无需安装 Node.js 或 Rust。

前往 [**GitHub Releases 最新版本页**](https://github.com/Chen-jia-shu/FlowNote/releases/latest) 下载以下任一包：

| 版本类型 | 文件名示例 | 适合人群 |
| :--- | :--- | :--- |
| **绿色便携版（推荐）** | `FlowNote-Portable-win-x64-v2.12.0.zip` | 解压后双击 `FlowNote.exe` 直接运行，免安装、方便放 U 盘或工作目录，内置应用内自动覆盖更新 |
| **标准安装包** | `FlowNote_2.12.0_x64-setup.exe` / `.msi` | 希望创建开始菜单与桌面快捷方式的用户，按向导一键安装 |

> **下载来源与完整性核验（首次运行防踩坑）**：
> - **唯一官方来源**：仅从本仓库 [`Chen-jia-shu/FlowNote/releases`](https://github.com/Chen-jia-shu/FlowNote/releases/latest) 下载；每次发版均由 GitHub Actions 自动构建并附带 `SHA256SUMS.txt`。
> - **一行校验文件完整性**（在下载目录打开终端 / PowerShell，对比输出与 `SHA256SUMS.txt` 是否一致）：
>   ```powershell
>   certutil -hashfile FlowNote-Portable-win-x64-v2.12.0.zip SHA256
>   ```
> - **SmartScreen 提示说明**：独立开源软件未购买商业签名证书，首次运行若弹出 Windows SmartScreen，确认来自官方发布页且哈希一致后，点击「更多信息 → 仍要运行」即可。
> - **旧版用户过渡提示**：若当前使用的是 **`v2.7.18` 及更早版本** 且点击一键更新遇到旧更新器误报，请从上方官方发布页**手动下载便携包覆盖升级一次**，从 `v2.7.19+` 起已改用 Rust 原生 SHA-256 校验，后续均可一键更新。

---

## 核心亮点

- **Time Flow 时间流 + 每日简明足迹**：按周展开的桌面时间流，日期与星期头更清晰醒目；「长任务今日推进」默认以紧凑汇总行呈现、点击再展开细节；隔日唤醒自动推进至真实今日并触发每日备份。
- **课题与长任务并行分类看板 + 独立窗口**：大课题支持按近 7 / 28 天真实推进活跃度自动分列，也支持自定义列、整卡跨列拖拽排序、点列标题内联改名、拖拽无极调列宽与高度，以及 **课题与长任务全支持拖出/弹出为独立置顶窗口**（课题独立窗内可自由切入子任务并返回课题总览）。
- **类 Notion 即时预览编辑 + 丝滑光标 + 附件脚本直存**：任务笔记、课题笔记、每日笔记与专注随记全部支持「编辑态单块即点即改、失焦即渲染图片/公式/表格/附件卡片」与可拖拽分屏宽；内置类 Word 丝滑平滑光标、支持直接附带 `.py/.sh/.pdf` 等文件脚本（预览源码/系统打开/定位文件）以及单篇笔记一键导出 `.md` / `.pdf`。
- **随手剪贴板 / 常用片段库（`Alt+Shift+C`）**：支持彩色分组标签、搜索、置顶、敏感信息脱敏遮罩、点击复制、一键插入当前光标位置、顺序连续复制模式及窗口悬停置顶。
- **多模型 API 独立记忆 + 30 个标准 MCP 工具 + 计算作业台账**：各 AI 厂商（智谱 / DeepSeek / 通义 / 硅基流动 / OpenAI / Ollama 等）独立记忆 API Key、Base URL 与模型，切换绝不互相覆盖；MCP 完整支持课题/任务全生命周期管理、严谨日期标题解析、不依赖父标题/顺序的增量事件指纹以及结构化计算/实验运行台账（`record_task_run` / `get_task_runs`）。
- **全量本地标准 Markdown**：所有每日记录、课题、长任务、图片与脚本附件全部以明文 Markdown 与相对路径 `assets/` 存在你的本地目录，无任何云端绑定，天然兼容 Obsidian / VS Code / Git / 网盘同步。

---

## 30 秒上手：该记在哪儿？

记住这一句话，就不会纠结内容该放哪儿：

> **临时琐事记 `Time Flow` · 跨天项目建 `课题 / 长任务` · 过程参数与截图记 `行级随记`**

1. **打开即试 30 秒示范工作区**：首次打开空白工作区（或点击右上角齿轮 **`设置 → 新手快速上手`**），可一键加载示范工作区体验完整动效，用完随时一键「清理示例」，不留残留。
2. **日常短事务 → `Time Flow`**：会议、待办、临时想法直接写在当天日期下；复选框点击在 `未开始 → 推进中 → 已完成` 间循环。
3. **跨天复杂事项 → `课题 / 长任务`**：点 `+ 新建` 创建「课题」收纳同类长任务，在长任务大纲中拆解多级步骤（最高 10 级，支持编号与待办自由组合），推进任意一步都会自动留痕到当天的 Time Flow；点 `↗` 或拖出标签页即可弹出独立窗口。
4. **过程细节与输出 → `行级随记 / 随手片段 / 导出中心`**：每条任务行悬停可写行级随记（弹窗紧邻按钮且可拖动，专注随记支持边缘缩放与全屏）；按 **`Alt + Shift + C`** 随时呼出常用指令/SSH/路径片段库；点左侧 **`✦ 周期周报`** 可一键生成周报或精准勾选某课题下的指定长任务导出为 `.md` / `.pdf`。

---

## 数据保管、便携版升级与换机恢复

FlowNote 将**程序本身**与**你的笔记数据**彻底分开存放：

- **默认数据目录**：`%USERPROFILE%\FlowNote`（可在 `设置 → 数据与安全` 一键查看、打开或更改至 OneDrive / 坚果云等同步目录）。
- **目录结构一览**：
  - `daily/YYYY-MM-DD.md`：每日待办与当日随记
  - `projects/<id>.md`：课题与长任务大纲、行级随记、进展手记与任务笔记
  - `assets/` & `assets/files/`：粘贴保存的图片与上传的文件/脚本附件（均采用相对路径引用）
  - `.flownote/snippets.json` & `.flownote/task-runs.json`：常用片段库与结构化计算/实验运行台账
  - `.flownote/backups/` & `.flownote/trash/`：每日自动快照（保留 14 份）与 30 天回收站
- **便携版升级会不会丢数据？**
  不会。在软件内点 `设置 → 检查更新 → 下载并覆盖更新`，或手动用新版 ZIP 覆盖旧版 `FlowNote.exe` 所在目录，均不会动到你的数据目录。
- **换新电脑怎么完整迁移？**
  1. 从旧电脑把整个数据文件夹（如 `FlowNote` 文件夹）完整拷贝到新电脑（或通过网盘同步过去）；
  2. 在新电脑打开 FlowNote → `设置 → 数据与安全 → 更改目录…` → 选中该文件夹并点 **「直接挂载已有」**，全部笔记、行级随记、常用片段、运行台账、每日足迹与图片附件即刻原样恢复。
- **误删课题或长任务怎么办？**
  进入 `设置 → 数据与安全 → 回收站` 可在 30 天内一键恢复。软删除会同步保留该课题/长任务在 `footprints.json` 中的时间流足迹且不触碰 `assets/` 附件，恢复时按项目精准合并回时间流，不会覆盖其他课题的记录。

---

## AI 汇总与数据隐私边界

FlowNote 坚持**离线优先**，绝不私自上传你的笔记，所有功能按以下三档清晰划分：

1. **完全本地离线（默认，零联网）**：日常记录、搜索、课题「本地直汇」、每日笔记本地提炼与「周期周报（本地智能整理）」全部在本机运行，**不向任何外部服务器发送任何字节**。
2. **可选 AI 润色/梳理（仅在你主动配置并点击时触发）**：在 `设置 → 扩展与关于 → 接入 AI 助手` 中填写你自己的 OpenAI 兼容 API（如智谱 GLM、DeepSeek、通义千问、硅基流动等；每个接口独立保存配置、切回自动恢复，绝不互相覆盖或串台），**仅在你手动点击「AI 梳理 / AI 周报 / AI 总结」时**，才把当前选定的笔记片段发往你指定的接口地址；如果改配**本地 Ollama**，AI 整理同样可以 100% 离线完成。
3. **本地 MCP 协议接入（Codex CLI / Claude / Cursor）**：MCP 服务端运行在你自己的本机进程上，直接读写本地数据目录，**支持设置环境变量 `FLOWNOTE_READONLY=true` 开启严格只读模式**（不写入任何索引或文件）。
   - *说明*：MCP 内置严谨日期标题解析器与结构化增量事件摘要（不因重排父标题或兄弟顺序产生假阳性），并支持 `record_task_run` / `get_task_runs` 结构化记录计算作业尝试历史，配合 `get_changes_since` 与 `get_day_full(date)` 即可高可靠自动归档知识库。

---

## 版本更新记录

- **v2.9.10（当前版本）**：搜索白底/深色适配、稳定行和原文精准定位高亮、Ctrl+滚轮三分区阅读字号（90%–130%）、窄窗及高 DPI 布局修复。113 项自动化、候选/正式便携包各 21 项 Windows 原生验收通过，详见 [v2.9.10 说明](docs/RELEASE-v2.9.10.md)。
- **v2.9.9**：通用任务阶段一致性、改名/跨项目迁移稳定身份与历史接续、删除增量及归档去重；零额外操作，真实外部回执与手动任务状态分离。详见 [v2.9.9 说明](docs/RELEASE-v2.9.9.md)。
- **v2.9.8**：修复常用语基线和窄窗提示、多级大纲父项完成联动；保留 v2.9.7 并发保护及附件备份。
- **v2.8.0**：年度大版本全栈升级，一次性落地 20 项核心体验与工程加固：
  - **编辑与视觉体验**：全面上线 **类 Notion 即时预览编辑**（任务/课题/每日笔记/专注随记均支持单块即点即改、失焦即渲染）与 **类 Word 丝滑平滑光标**（支持中文 IME 与设置开关）；`✎ 随记` 悬停卡片升级为完整 Markdown/图片渲染，弹窗紧邻按钮且可拖动；专注随记支持边缘缩放与一键全屏；分屏编辑支持拖拽自由调宽；同步换装全新定制应用图标。
  - **效率工具与附件导出**：内置 **随手剪贴板 / 常用片段库**（`Alt+Shift+C`，彩色标签、搜索、置顶、隐私脱敏、一键插入光标、顺序连贴、可拖动置顶）；支持 **📎 文件与脚本附件**（自动存 `assets/files/`，文本脚本支持弹窗源码预览/复制，系统打开/定位文件）；单篇笔记一键导出 **`.md` / `.pdf`**；导出中心升级为**带滑块横滚课题栏**并新增**「课题与长任务笔记」精准勾选子任务导出**。
  - **窗口、时间流与数据安全**：**课题完整支持独立窗口**（拖出/右键/总览按钮打开，窗内自由进出子任务并返回课题）；主窗与独立窗补齐独立 **最小化 `—` 按钮**（区分 `×` 收进托盘）；Time Flow 日期与星期头加粗放大、「长任务今日推进」默认紧凑折叠可点击展开；修复**隔日唤醒「回到今天」仍停留在旧日期**的问题；全局补强 `flushAllPendingSaves` 切页/最小化/关闭前强制落盘；顶栏坐标支持周期自动刷新（默认 3 分钟）。
  - **多 API 记忆与知识库 MCP 整改**：修复多 AI 模型切换覆盖 API Key 的问题，各厂商独立记忆且防串台；MCP 升级至 **30 个标准工具**，落地严格日期标题解析与静默清理（消除误判）、不依赖父标题/兄弟顺序的细粒度增量事件摘要，以及结构化运行台账 `record_task_run` / `get_task_runs`（桌面端同步呈现紧凑 `⚙ #jobId · N次` 徽标与实时热刷新抽屉）。
- **v2.7.23**：全新打磨 **「水泽节 · 悬链金泽」全透明底应用图标**，同步重绘全套矢量 SVG、多分辨率透明 PNG 与 Windows 多尺寸 `.ico` / 网页 `favicon.ico`。
- **v2.7.22**：补齐 MCP 全部 6 项项目级结构管理工具（`create_topic`、`create_project`、`archive_project`、`delete_project`、`move_task_to_topic`、`manage_topic_queues`），桌面端新增 `.flownote/settings.json` 热监听实时刷新泳道。
- **v2.7.21**：修复 MCP 增量同步与只读冷启动 `datedFootprintDates` 漏扫「任务笔记中手写旧日期标题」的边界问题，补充 README 官方来源与 SHA-256 校验命令。
- **v2.7.20**：升级金色打底图标并新增 [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) 简明使用说明。
- **v2.7.19**：改用 Rust 原生流式 SHA-256 校验与三级免模块解压兜底；迁移目录补全回收站与备份迁移。
- **v2.7.18**：修复误删课题/长任务后从回收站恢复时时间流足迹丢失的问题，补充 Rust 单元测试。

<details>
<summary>展开查看更早版本演进记录（v2.7.17 — v2.1.6）</summary>

- **v2.7.12 – v2.7.17**：重构课题分类看板（圆环进度、内联改名、隐形列宽分割线、极简配色圆块）、全站 `rem`/`em` 无极字号与小窗/全屏双端独立自适应、升级 30 秒示范工作区与公开发布首页。
- **v2.7.11**：重做课题内长任务分类，按推进记录自动分为「最活跃任务 / 一般活跃任务 / 待启动」，支持指针拖拽跨类排序与 12 色课题标记色。详见 [docs/CODEX_RELEASE_v2.7.11.md](docs/CODEX_RELEASE_v2.7.11.md)。
- **v2.7.10**：上线课题内并行泳道看板雏形与 0–100% 无极磨砂玻璃滑块。
- **v2.7.4 – v2.7.9**：完善行级随记与时间轴、课题一键汇总 / AI 梳理、流光/臻彩/素雅 23 套主题与完成印章预览、修复 Windows 应用内下载覆盖更新重启流程。
- **v2.7.0 – v2.7.3**：品牌升级为 **FlowNote**（零迁移继承原数据目录），落地固定 MCP 路径防移动断连、足迹时间戳来源显式标注、只读历史回填日期 `datedFootprintDates` 透出与每日笔记后续新进展提醒。
- **v2.6.1 – v2.6.6**：全局「设置」中心、周期周报双引擎（本地智能整理 + OpenAI 兼容 API / Ollama）、每日笔记分类 AI 总结、30 秒示范工作区、60fps 原生贴边动效、大纲同级样式序号耦合、内置 3 款经典中文字体精简、以及 GitHub 更新检查三重网络栈兜底。
- **v2.5.0**：自定义数据目录与多机云盘同步、30 天回收站、每日自动快照备份、40 步大纲撤销/重做与 `SHA256SUMS.txt` 发布校验。
- **v2.3.0 – v2.4.5**：三层「课题 → 长任务 → 10 级大纲」架构、悬停树状抽屉、连续多周 Time Flow、全层级编号+待办自由组合、空行 Backspace/Shift+Tab 大纲编辑重构、空间圆角壳层与三态导航栏。
- **v2.1.6 – v2.2.0**：Time Flow 每日双模块自动归集、圆角连贯 Tree 导轨、多风格有序标题大纲与 Codex MCP 增量一致性保障。

</details>

---

## 开发者指南（本地编译与 MCP 接入）

> 📖 完整架构设计、历代演进与开发者 / Agent 交接文档见 [`docs/HANDOFF.md`](docs/HANDOFF.md)

### 1. 本地编译前置依赖（Windows 10 / 11）

- [Node.js 22+](https://nodejs.org/)
- [Rustup](https://rustup.rs/)（含 MSVC Build Tools）
- *(若不想在本地装 Rust，也可以通过 `.github/workflows/build-windows.yml` 在 GitHub Actions 云端自动构建产出安装包与便携版 ZIP)*

在 PowerShell 中进入仓库根目录执行：

```powershell
.\build-windows.ps1
```

### 2. 一键接入 Codex CLI / Claude / Cursor（MCP Server）

桌面端会在启动与切换数据目录时自动将 MCP 入口同步至固定路径 `<数据目录>/mcp/flownote-mcp.mjs`，也可运行脚本一键写入 Codex 配置：

```powershell
.\setup-codex-mcp.ps1
```

若在 **WSL2** 中运行 Codex，可在 `~/.codex/config.toml` 中添加（如需严格只读，取消 `FLOWNOTE_READONLY` 注释即可）：

```toml
[mcp_servers.flownote]
command = "node"
args = ["/mnt/c/Users/<你的用户名>/FlowNote/mcp/flownote-mcp.mjs"]

[mcp_servers.flownote.env]
FLOWNOTE_DIR = "/mnt/c/Users/<你的用户名>/FlowNote"
# FLOWNOTE_READONLY = "true"
```

### 3. 常用 MCP 工具一览（共 30 个）

- `get_server_info`：核验 MCP 版本、实际加载路径与当前生效的 `FLOWNOTE_DIR`
- `get_day_full`：读取某天的 Time Flow 待办大纲、长任务当日推进足迹、迁出留痕与 `## 当日随记`
- `get_changes_since`：按 ISO 游标拉取增量变更（含细粒度 `events`、`datedFootprintDates`、`bundleSha256`、`deletedItems` 与 `migrations`）
- `verify_assets`：校验全库图片与文件附件存在性及 SHA-256 指纹
- `get_week_notes` / `list_archived_weeks` / `get_note_by_date` / `list_note_dates` / `search_notes`：周/日读取与全文检索
- `append_note` / `append_subtask` / `toggle_todo` / `update_note_line` / `append_daily_note`：日常待办与随记写入
- `create_topic` / `create_project` / `archive_project` / `delete_project` / `move_task_to_topic` / `manage_topic_queues`：课题与长任务全生命周期结构管理
- `list_projects` / `get_project` / `add_project_item` / `update_project_item` / `set_project_item_memo` / `delete_project_item` / `append_project_log` / `append_project_note`：读写课题与长任务大纲、行级随记、进展手记与任务笔记
- `record_task_run` / `get_task_runs`：结构化记录与查询长任务条目的计算/实验作业尝试台账（`jobId / status / exitCode / script / note`，自动同步 `.flownote/task-runs.json`）
