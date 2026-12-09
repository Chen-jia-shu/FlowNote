<p align="center">
  <img src="apps/desktop/public/flownote.svg" alt="FlowNote Logo" width="76" height="76" />
</p>

<h1 align="center">FlowNote</h1>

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

---

## Windows 下载与安装（推荐普通用户）

> 支持 **Windows 10 / 11（64 位）**，系统已内置 WebView2，下载即用，无需安装 Node.js 或 Rust。

前往 [**GitHub Releases 最新版本页**](https://github.com/Chen-jia-shu/FlowNote/releases/latest) 下载以下任一包：

| 版本类型 | 文件名示例 | 适合人群 |
| :--- | :--- | :--- |
| **绿色便携版（推荐）** | `FlowNote-Portable-win-x64-v2.7.23.zip` | 解压后双击 `FlowNote.exe` 直接运行，免安装、方便放 U 盘或工作目录，内置应用内自动覆盖更新 |
| **标准安装包** | `FlowNote_2.7.23_x64-setup.exe` / `.msi` | 希望创建开始菜单与桌面快捷方式的用户，按向导一键安装 |

> **下载来源与完整性核验（首次运行防踩坑）**：
> - **唯一官方来源**：仅从本仓库 [`Chen-jia-shu/FlowNote/releases`](https://github.com/Chen-jia-shu/FlowNote/releases/latest) 下载；每次发版均由 GitHub Actions 自动构建并附带 `SHA256SUMS.txt`。
> - **一行校验文件完整性**（在下载目录打开终端 / PowerShell，对比输出与 `SHA256SUMS.txt` 是否一致）：
>   ```powershell
>   certutil -hashfile FlowNote-Portable-win-x64-v2.7.23.zip SHA256
>   ```
> - **SmartScreen 提示说明**：独立开源软件未购买商业签名证书，首次运行若弹出 Windows SmartScreen，确认来自官方发布页且哈希一致后，点击「更多信息 → 仍要运行」即可。
> - **旧版用户过渡提示**：若当前使用的是 **`v2.7.18` 及更早版本** 且点击一键更新遇到旧更新器误报，请从上方官方发布页**手动下载便携包覆盖升级一次**，从 `v2.7.19+` 起已改用 Rust 原生 SHA-256 校验，后续均可一键更新。

---

## 核心亮点

- **Time Flow 时间流 + 每日自动足迹**：按周展开的桌面时间流；日常琐事随手记在下方，在长任务里勾选完成、标记推进中或写进展手记时，会自动归集到当天的「长任务今日推进」中，支持双向勾选与一键跳回原条目。
- **课题与长任务并行分类看板**：大课题支持按近 7 / 28 天真实推进活跃度自动分为「最活跃任务 / 一般活跃任务 / 待启动」，也支持自定义列、整卡跨列拖拽排序、点击列标题内联改名、拖拽边界无极调列宽与高度，以及「全展 / 滚动」模式切换与 `🔍` 关键字筛选。
- **行级随记 + 一键汇总 + 周期周报**：每条大纲均可挂载行级「随记」与时间轴记录，支持贴图、公式（KaTeX）、代码块与表格；在课题页可一键「汇总长任务」或「AI 梳理课题」，在「周期周报」与「每日笔记」中一键生成本周/上周/近两周汇报。
- **贴边悬浮 + 23 套磨砂主题 + 双端自适应字号**：支持靠屏幕左/右/顶边缘自动贴边折叠与 `Alt + Shift + N` 全局唤起；内置 23 套流光/臻彩/素雅主题、`0–100%` 无极磨砂质感，以及「界面字号」与「笔记字号」的小窗/全屏双端独立自适应。
- **全量本地标准 Markdown**：所有每日记录、课题、长任务与图片附件全部以明文 Markdown 与相对路径 `assets/` 存在你的本地目录，无任何云端绑定，天然兼容 Obsidian / VS Code / Git / 网盘同步。

---

## 30 秒上手：该记在哪儿？

记住这一句话，就不会纠结内容该放哪儿：

> **临时琐事记 `Time Flow` · 跨天项目建 `课题 / 长任务` · 过程参数与细节记 `行级随记`**

1. **打开即试 30 秒示范工作区**：首次打开空白工作区（或点击右上角齿轮 **`设置 → 新手快速上手`**），可一键加载示范工作区体验完整动效，用完随时一键「清理示例」，不留残留。
2. **日常短事务 → `Time Flow`**：会议、待办、临时想法直接写在当天日期下；复选框点击在 `未开始 → 推进中 → 已完成` 间循环。
3. **跨天复杂事项 → `课题 / 长任务`**：点 `+ 新建` 创建「课题」收纳同类长任务，在长任务大纲中拆解多级步骤（最高 10 级，支持编号与待办自由组合），推进任意一步都会自动留痕到当天的 Time Flow。
4. **过程细节与输出 → `行级随记 / 汇总 / 周期周报`**：每条任务行悬停可写行级随记与贴图；到周末点左侧 **`✦ 周期周报`** 或课题页 **`汇总长任务`**，几秒产出可复制、可导出的 Markdown 汇报。

---

## 数据保管、便携版升级与换机恢复

FlowNote 将**程序本身**与**你的笔记数据**彻底分开存放：

- **默认数据目录**：`%USERPROFILE%\FlowNote`（可在 `设置 → 数据与安全` 一键查看、打开或更改至 OneDrive / 坚果云等同步目录）。
- **目录结构一览**：
  - `daily/YYYY-MM-DD.md`：每日待办与当日随记
  - `projects/<id>.md`：课题与长任务大纲、行级随记、进展手记与任务笔记
  - `assets/`：粘贴保存的图片附件（笔记内使用相对路径 `assets/img_xxx.png` 引用）
  - `.flownote/backups/` & `.flownote/trash/`：每日自动快照（保留 14 份）与 30 天回收站
- **便携版升级会不会丢数据？**
  不会。在软件内点 `设置 → 检查更新 → 下载并覆盖更新`，或手动用新版 ZIP 覆盖旧版 `FlowNote.exe` 所在目录，均不会动到你的数据目录。
- **换新电脑怎么完整迁移？**
  1. 从旧电脑把整个数据文件夹（如 `FlowNote` 文件夹）完整拷贝到新电脑（或通过网盘同步过去）；
  2. 在新电脑打开 FlowNote → `设置 → 数据与安全 → 更改目录…` → 选中该文件夹并点 **「直接挂载已有」**，全部笔记、行级随记、每日足迹与图片即刻原样恢复。
- **误删课题或长任务怎么办？**
  进入 `设置 → 数据与安全 → 回收站` 可在 30 天内一键恢复。软删除会同步保留该课题/长任务在 `footprints.json` 中的时间流足迹且不触碰 `assets/` 图片，恢复时按项目精准合并回时间流，不会覆盖其他课题的记录。

---

## AI 汇总与数据隐私边界

FlowNote 坚持**离线优先**，绝不私自上传你的笔记，所有功能按以下三档清晰划分：

1. **完全本地离线（默认，零联网）**：日常记录、搜索、课题「本地直汇」、每日笔记本地提炼与「周期周报（本地智能整理）」全部在本机运行，**不向任何外部服务器发送任何字节**。
2. **可选 AI 润色/梳理（仅在你主动配置并点击时触发）**：在 `设置 → 扩展与关于 → 接入 AI 助手` 中填写你自己的 OpenAI 兼容 API（如智谱 GLM、DeepSeek、通义千问、硅基流动等）后，**仅在你手动点击「AI 梳理 / AI 周报 / AI 总结」时**，才把当前选定的笔记片段发往你指定的接口地址；如果改配**本地 Ollama**，AI 整理同样可以 100% 离线完成。
3. **本地 MCP 协议接入（Codex CLI / Claude / Cursor）**：MCP 服务端运行在你自己的本机进程上，直接读写本地数据目录，**支持设置环境变量 `FLOWNOTE_READONLY=true` 开启严格只读模式**（不写入任何索引或文件）。
   - *说明*：在 `FLOWNOTE_READONLY=true` 严格只读冷启动场景下，为了不刷屏误报历史日期，MCP 不会在磁盘落盘摘要索引；如果你曾手动回填过旧日期任务、手记或任务笔记中的显式日期标题，`get_changes_since` 都会在变动长任务条目中通过 `datedFootprintDates` 完整透出对应历史日期，配合 `get_day_full(date)` 即可准确读取。

---

## 版本更新记录

- **v2.7.23（当前版本）**：全新打磨 **「水泽节 · 悬链金泽」全透明底应用图标**——上方保留灵动弯曲的蓝色坎卦水波（☵），下方精简为一条自然垂坠的金色悬链线承托兑泽意象（☱），同步重绘全套矢量 SVG、多分辨率透明 PNG 与 Windows 多尺寸 `.ico` / 网页 `favicon.ico`，深浅任务栏下均通透清晰。
- **v2.7.22**：补齐 MCP 全部 6 项项目级结构管理工具（`create_topic`、`create_project`、`archive_project`、`delete_project`、`move_task_to_topic`、`manage_topic_queues`），支持 AI 完整建课题/建长任务/归档/软删入 30 天回收站（同步保留足迹并解绑子任务）/移入课题/调整泳道分类，桌面端新增 `.flownote/settings.json` 外部改动热监听实现看板泳道实时刷新，全库共 28 个标准 MCP 工具。
- **v2.7.21**：彻底修复 MCP 增量同步（`get_changes_since`）与只读冷启动 `datedFootprintDates` 漏扫「任务笔记（`## 任务笔记`）中手写旧日期标题」的边界问题（完整跳过 `` ``` `` 与 `~~~` 代码块、普通正文不误报），补齐对应自动化回归测试；同时在 README 补充官方来源说明、`certutil` 一行 SHA-256 核验命令与旧版手动升级提示。
- **v2.7.20**：全新升级 **「流金潮迹」金色打底应用图标**（全套 SVG / 多分辨率 PNG / Windows `.ico` / 网页 `favicon.ico`），并新增面向普通用户与 AI Agent 协作的 [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) 简明使用说明。
- **v2.7.19**：根治应用内「下载并覆盖更新」在 Windows PowerShell 5.1 缺少 `Get-FileHash` / `Expand-Archive` 模块时误报 SHA256 失败的问题——改用 **Rust 原生流式 SHA-256 校验**、分阶段明确报错（清单下载失败 / 清单缺项 / 计算异常 / 哈希不一致）以及 **`.NET ZipFile` → `tar.exe` → `Expand-Archive` 三级免模块解压兜底**；「更改目录 → 迁移数据过去」补全 `.flownote/trash/` 与 `.flownote/backups/` 完整迁移并支持 `FLOWNOTE_CONFIG_PATH` 隔离测试入口；设置子窗监听主窗删除事件实时刷新「回收站 (N)」计数。
- **v2.7.18**：修复误删课题/长任务后从回收站恢复时时间流足迹（如「笔记更新」与「看笔记」回跳）丢失的问题——软删除时在 `.flownote/trash/` 同步保存该项对应的足迹快照，恢复时按日期与项目 ID 精准合并回 `footprints.json`（绝不覆盖其他课题记录），并在 Windows CI 新增 Rust 单元测试与多课题并发非覆盖回归验证。
- **v2.7.17**：重构面向公开发布的 README 首页（直达下载、便携版 vs 安装包说明、4 步上手、便携升级与换机恢复、AI 三档隐私边界）；在「设置 → 数据与安全 / 接入 AI 助手 / 新手快速上手」关键按钮补充悬停提示（不增加界面冗余文案）；新增便携数据恢复与 MCP 只读冷启动历史补记回归测试。
- **v2.7.16**：界面字号与笔记字号双端独立自适应（小窗/全屏各自可设且平滑插值）；全面升级 30 秒示范工作区与设置内「新手快速上手」指南；修复窄窗下时间流足迹折叠按钮重叠。
- **v2.7.15**：课题悬停抽屉同步自定义分类；顶栏地名与经纬度响应式自适应；全界面侧栏/浮层/右键菜单接入无极字号缩放；课题看板全屏按比例铺满；长任务页新增「同课题速切 ▾」与看板可折叠 `🔍` 搜索；构建体积代码分包优化。
- **v2.7.14**：新增「界面字号」无极调节与窗口自适应缩放，全站 500+ 处界面尺寸统一采用 `rem` / `em` 缩放体系。
- **v2.7.13**：根治大字号下按钮/标签字比框大的样式覆盖问题，全窗口统一 UI 与正文字体栈。
- **v2.7.12**：重绘课题分类看板（单行工具栏、圆环进度、内联改名、悬停操作条、隐形列宽分割线与极简配色圆块）。

<details>
<summary>展开查看更早版本演进记录（v2.7.11 — v2.1.6）</summary>

- **v2.7.11**：重做课题内长任务分类，按推进记录自动分为「最活跃任务 / 一般活跃任务 / 待启动」，支持指针拖拽跨类排序、手动锁定与恢复自动分类、拖拽调列宽与 12 色课题标记色，并更新「潮迹」应用图标。详见 [docs/CODEX_RELEASE_v2.7.11.md](docs/CODEX_RELEASE_v2.7.11.md)。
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

### 3. 常用 MCP 工具一览

- `get_server_info`：核验 MCP 版本、实际加载路径与当前生效的 `FLOWNOTE_DIR`
- `get_day_full`：读取某天的 Time Flow 待办大纲、长任务当日推进足迹、迁出留痕与 `## 当日随记`
- `get_changes_since`：按 ISO 游标拉取增量变更（含 `datedFootprintDates`、`bundleSha256`、`deletedItems` 与 `migrations`）
- `verify_assets`：校验全库图片与文件附件存在性及 SHA-256 指纹
- `get_week_notes` / `list_archived_weeks` / `get_note_by_date` / `list_note_dates` / `search_notes`：周/日读取与全文检索
- `append_note` / `append_subtask` / `toggle_todo` / `update_note_line` / `append_daily_note`：日常待办与随记写入
- `list_projects` / `get_project` / `add_project_item` / `update_project_item` / `set_project_item_memo` / `delete_project_item` / `append_project_log` / `append_project_note`：读写课题与长任务大纲、行级随记、进展手记与任务笔记
