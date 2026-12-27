# FlowNote 项目交接与演进长文档（人机双读版）

> **v2.10.0 优先阅读**　[课题与长任务默认白板、总结笔记、旧数据与写入规则](CODEX_RELEASE_v2.10.0.md) · [验收说明](RELEASE-v2.10.0.md)。上一轮白板尚未上线的描述是历史记录。旧版不要写入新白板项目。

> **v2.9.11 专项交接**　[笔记大纲的决策、问题、修复与剩余工作](CODEX_RELEASE_v2.9.11.md) · [更新说明与发布核验](RELEASE-v2.9.11.md)。先核对大纲、行级随记与白板的范围，再安排下一轮。

> **文档目的**：无论你是项目作者（CJS），还是未来接手本仓库的任意一位 AI Agent / 开发者，阅读本文档后都应在 5 分钟内彻底理解 **FlowNote（曾用名 Timeflow）为什么诞生、每一步为何这样迭代、系统架构与不可破坏的数据红线是什么、以及如何无缝继续下一代开发**。

> **v2.7.11 专项交接**：[课题内长任务分类与「潮迹」图标](CODEX_RELEASE_v2.7.11.md)。接手续修前先看活跃度规则、旧布局兼容、拖动复现和 Windows 验收边界。

---

## 一、项目初衷与核心定位（North Star）

### 1.1 为什么开发 Timeflow？
在个人科研知识库工作流 **「Codex CLI + Obsidian + Notion」** 三件套中：
- **Obsidian** 负责长期沉淀的结构化本地 Markdown 知识库；
- **Codex CLI** 负责科研计算、脚本调试、文献与实验数据分析、以及自动汇总复盘；
- **Notion** 原本承担「日常任务看板、每周工作流、长任务进度追踪、每日随记与日历总览」的角色。

但 Notion 在日常科研中存在明显痛点：
1. **云端依赖与卡顿**：打开慢、离线不可用、受限于网络环境；
2. **数据割裂**：私有云数据库格式，无法以干净的本地 `.md` 文件直接与 Obsidian 和 Codex CLI 实时共享读写；
3. **桌面体验沉重**：无法像轻量便签一样置顶贴边常驻屏幕边缘、随手记录一条计算进度或会议安排；
4. **操作成本高**：科研场景高频需要的「多级子任务折叠、跨日会议挪移、独立长任务进度窗、公式/代码块/Callout 提示框、一键复盘」在 Notion 中过于笨重。

**Timeflow 的核心使命：在「Codex + Obsidian + Notion」科研知识库系统中，彻底取代 Notion 的位置。**

### 1.2 四条核心产品原则（后续所有迭代必须围绕展开）
1. **纯本地、离线优先、标准 Markdown 落盘**：所有核心数据原子写入 `%USERPROFILE%\FlowNote\`，天然兼容 Obsidian 与 Codex CLI（通过 MCP Server 实时双向读写，毫秒级热刷新）。
2. **极简置顶贴边 + 沉浸全屏双态自如**：平时贴边折叠在屏幕边缘、鼠标划过即出；需要深度写作或复盘时一键 `F11` 全屏最大化。
3. **Notion 级顺滑交互，去 Notion 化冗余负担**：支持二维拖拽调级、跨行多选批量转入/删除、右键快捷操作、`/` 斜杠命令、Callout 提示框、KaTeX 公式、一键导入 Notion 导出的 `.md` 清单。
4. **审美与低视觉噪音**：支持书法字体 + 英数默认 Times New Roman（新罗马）、中国印章式完成标记、毛玻璃主题；在总览与列表视图中避免冗长截断文本，保持信息高密度且清爽。

---

## 二、历代版本演进全记录（Why / What / Solved）

项目早期代号为 **FlowNote**，自 `v1.7.0` 起正式更名为 **Timeflow**（底层磁盘目录 `%USERPROFILE%\FlowNote\` 与 MCP 协议保持向后兼容，老用户升级零迁移成本）。

| 版本 | 日期 | 核心主题 | 为什么迭代（痛点） | 迭代了什么（核心改动） | 解决了什么问题 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Initial → v1.2.2** | 2026-11-23 | 桌面置顶便签雏形 + 主题字体 + 自动打包 CI | 需要一个比 Notion 轻、能置顶贴边且本地落盘 Markdown 的桌面工作流入口 | 建立 Tauri v2 + React + MCP Server Monorepo；实现每周时间流、贴边自动折叠、书法字体与 10 套预设主题、自定义文字颜色；新增 `.github/workflows/build-windows.yml` 自动产出便携 ZIP + NSIS/MSI | 打通“本地桌面便签 ↔ Markdown 文件 ↔ Codex MCP ↔ 云端自动打包发版”的最小完整闭环 |
| **v1.3.0** | 2026-11-23 | 局部选中文字着色 + 独立外观窗口 | 整行同色无法突出重点；外观浮层遮挡主编辑区 | 支持选中任意片段文字单独上色并持久化到 Markdown；外观调色面板拆分为可拖动的独立子窗口 `appearance` | 实现科研重点标注能力，且调色时可实时对照便签效果 |
| **v1.3.1** | 2026-11-23 | 修复 Windows WebView2 子窗口死锁 | Windows 上同步打开外观窗口会卡死 WebView2 主线程 | 将打开/切换外观窗口的 Tauri 命令改为 `async`，优化底栏同步状态提示 | 彻底消除 Windows 端弹窗死锁问题（成为后续所有多窗口命令的编写规范） |
| **v1.3.2** | 2026-11-23 | 印章式完成标记替代删除线 | 传统删除线降低已办内容可读性且缺乏仪式感 | 移除删除线，新增 3 套中式印章完成标记（方印/椭圆印/勾印）与 3 种印泥色（翡翠/松绿/朱砂） | 完成任务既清晰醒目又不影响回看科研记录 |
| **v1.3.3 – v1.3.5** | 2026-11-24 ~ 25 | 跨日来源邮戳 + 完成时间戳 | 科研任务常跨天顺延，容易忘记任务最初何时提出、何时完成 | 跨日挪移自动记录原始日期与时间，升级为独立视觉印章/邮戳（`OriginStamp`），统一中文与数字基线；勾选完成自动记录 `doneAt` 时间戳（支持次行/合并布局） | 让每一条任务自带完整生命周期追溯能力 |
| **v1.4.0** | 2026-11-25 | 独立长任务页 + 三态复选框 + 独立弹窗 | 计算/脚本等跨周课题会被周归档冲散；“未做/已做”二态无法表达“正在跑/推进中” | 新增独立长任务页（`projects/*.md`），支持三态复选框（`[ ]` 未开始 → `[-]` 运行中 → `[x]` 已完成）、自动聚合矩阵速览、进展手记、以及拖出/点击 `↗` 弹出为独立置顶窗口 `proj-*` | 补齐 Notion 中“Project 项目页”的核心能力，同时支持把多个课题独立钉在桌面 |
| **v1.5.0** | 2026-11-25 | Notion 风格全局二维拖拽 & 长任务时间线 | 纯键盘调序与调整多级缩进繁琐，长任务缺乏逐项更新时间 | 新增 `outlineDrag.ts`：悬停 `⋮⋮` 支持上下调序 + 左右调 L1–L10 层级、智能防吞噬、`Alt` 单行抽离、`Alt+Shift+↑/↓` 微调，并支持把周待办直接拖到顶部长任务标签并入；长任务逐项记录创建/更新时间 | 达到接近 Notion 的流畅大纲编辑手感 |
| **v1.6.0** | 2026-11-25 | 建议日期标签可关闭 + 跨行多选批量流转 | 路径中的数字易被误识别为日期；批量整理多条待办到长任务或另一天很麻烦 | 修复路径日期误报、允许关闭“↪ 移至 MM.DD”标签；新增跨行扫选 / `Shift` / `Ctrl` 多选及底部浮动操作栏 `SelectionActionBar`（一键转入长任务或指定日期，可选保留原处/移出） | 实现每日零碎记录向长任务页的高效流转与整理 |
| **v1.7.0 – v1.7.1** | 2026-11-25 | 正式更名 Timeflow + A1 科研 Markdown 笔记 + 经纬度时钟 + 全面折叠 | 长任务缺富文本科研笔记（公式/代码/表格/贴图）；长列表需要按天与按子树持久化折叠 | 品牌正式更名 **Timeflow**；新增 `ProjectNotesEditor`（`/` 斜杠菜单、编辑/分屏/预览、KaTeX 离线公式、代码高亮、GFM 表格、`Ctrl+V` 贴图存 `assets/`、首行缩进开关）；新增 `HeaderGeoClock` 顶栏经纬度实时时钟；支持按天/子树/往周归档持久化折叠 | 完整具备替代 Notion 科研笔记页的硬核能力 |
| **v2.0.0** | 2026-11-25 | 每日笔记 + 时间线总览 + 全屏写作 + 一键导入 MD + Callout + MCP v2 固定入口 | 缺每日复盘与全局时间线视角；Notion 旧任务清单迁移困难；便携版升级常导致 Codex MCP 路径失效 | 确立顶部三核心固定标签（`Time Flow` \| `每日笔记` \| `时间线总览`）；新增 `DailyNotesView` 与 `dailyDigest.ts`（每日随记经 `<!-- flownote:day-note -->` 严格隔离）；新增 `TimelineOverviewView`；支持主窗与长任务窗真正全屏最大化（`F11`）；支持一键 `导入MD`（兼容 Notion 导出格式）与仿 Notion Callout 提示框；`setup-codex-mcp.ps1` 将 MCP 固定同步至 `%USERPROFILE%\FlowNote\mcp\timeflow-mcp.mjs` | 正式完成从“桌面待办便签”向“替代 Notion 的完整个人科研工作台”的跃迁 |
| **v2.1.0** | 2026-11-25 | 右键多选/标签删除 + 时间线悬浮预览与自定义卡片 + 每日笔记自动提炼/重提炼/一键还原 + 经纬度定位根因修复 | ① 多选待办与顶部长任务缺乏右键快捷删除；② 时间线日历格内截断两行原文杂乱难看；③ 每日笔记打开为空需手动点导入且重复提炼机械单一；④ 顶栏经纬度一直卡在「定位中…」 | ① 新增统一主题右键菜单 `ContextMenu.tsx`，支持周视图/长任务页多选与单行右键删除（含底栏删除按钮）及顶部长任务标签右键归档/二次确认删除；② 重构 `TimelineOverviewView.tsx`：默认显示约 4 字离线智能精简总结（无进度显示「休息」，未来留白）、悬浮毛玻璃预览完整内容、支持点 `✎` 或右键自定义卡片文案（持久化至 `settings.json`）；③ 升级 `DailyNotesView.tsx` & `dailyDigest.ts`：有活动日期自动预填可编辑笔记，新增「↻ 重新提炼」（3 套非机械科研叙事视角轮换并覆盖）与多步「↶ 一键还原」；④ 根治 `HeaderGeoClock.tsx` 的 `useEffect` cleanup 竞态锁死 bug，并在 Rust 后端新增无 CORS、自动走系统代理的原生定位命令 `detect_local_coordinates`；⑤ 新增本交接长文档 `docs/HANDOFF.md` | 打磨核心高频交互体验，彻底扫清日常使用的主要卡点，并建立面向人与 Agent 的持久化项目记忆 |
| **v2.1.1** | 2026-11-26 | 浏览旧日零写盘 + MCP 归档增量/版本核验升级 + 去删除线统一印章 + 安装脚本防覆盖 | 响应 Codex 管理员对 `v2.1.0` 的源码复核：① 打开旧日自动写盘会污染 `mtime` 触发虚假增量；② `setup-codex-mcp.ps1` 可能静默覆盖用户自定义的自动选版脚本；③ `list_projects`「手记 0 条」易误判无项目笔记；④ `get_changes_since` 缺结构化去重指纹与附件清单；⑤ 当日随记摘要与时间线悬浮预览仍出现删除线 | ① `DailyNotesView` 自动提炼改为纯内存可编辑草稿（`自动草稿 · 未写盘`），仅在编辑/保存/重提炼时落盘；② `setup-codex-mcp.ps1` 覆盖前打印原 `args` 并确认（支持 `-Force`）；③ MCP Server 升级至 `2.1.1`，新增 `get_server_info`、`list_projects` 区分 `进展日志` 与 `项目笔记` 字数、`get_changes_since` 支持 `summary_only` + `sha256` + `assetPaths`；④ 当日随记待办摘要与时间线悬浮预览统一移除 `line-through` 改用 `<DoneStamp>` 印章；⑤ 新增面向 Codex 的改动与验收文档 [`docs/CODEX_RELEASE_v2.1.1.md`](CODEX_RELEASE_v2.1.1.md) | 彻底打通 Timeflow ↔ Codex ↔ Obsidian 增量归档的可信闭环，并保持桌面视觉风格 100% 统一 |
| **v2.1.2** | 2026-11-26 | MCP 启动路径与模块路径分别回报 | 自动选版启动器通过动态 import 加载 MCP，原 entryPath 指向启动器 | entryPath 使用实际模块 URL 转成文件路径，新增 launcherPath；同步桌面与 MCP 版本号 | [v2.1.2 发布与验收](CODEX_RELEASE_v2.1.2.md) |
| **v2.1.3** | 2026-11-26 | 顶栏三档宽度自适应折叠 + 底栏防溢出 + 顶部长任务拖动调序初版 | 窗口拉窄成贴边小便签时顶栏时钟折行并把右侧按钮挤出边界；顶部多个长任务标签无法按优先级拖拽调序 | ① 实现顶栏三档响应式折叠（宽窗 `≥680px` 全展示；标准 `440–679px` 中间仅留 `HH:mm`、右侧留 `⋯`+贴边+最大化+`×`；极窄 `<440px` 左留 `+`/`📅`、中留拖拽空白、右留 `⋯`+最大化+`×`，低频项收进 `⋯` 菜单且极窄模式顶部展示实时经纬度时钟与翻周）；② 底栏 `<420px` 自动将状态文字缩为绿点；③ 在 `settings.json` 中新增 `projectTabOrder` 排序持久化（初版误用 HTML5 `draggable`，在 Windows WebView2 下被拦截） | 贴边窄便签任意宽度下清爽不拥挤 |
| **v2.1.4** | 2026-11-26 | 改用 Pointer Events 彻底修复 Windows 顶部长任务标签拖动调序 | Tauri v2 Windows WebView2 默认开启原生文件拖放拦截（`dragDropEnabled: true`），会吞掉 HTML5 `draggable` 元素的 `dragover`/`drop` 事件，导致 `v2.1.3` 顶部长任务标签在 Windows 上无法拖动换序 | ① 彻底移除 HTML5 `draggable` / `onDrag*`，改用与 `outlineDrag.ts` 一致的 Pointer Events（`onPointerDown` + `window` `pointermove`/`pointerup` + `setPointerCapture` + `getBoundingClientRect` 命中计算）；② 新增主题色高对比度竖向插入指示线、跟随指针的悬浮胶囊预览（拖出窗外切换为「↗ 松手弹出独立小窗」提示）、边缘自动横滚与 `Esc` 取消；③ 同步将 `SelectionActionBar`、`ProjectView`、`DailyNotesView`、`TimelineOverviewView` 中的长任务列表统一按 `sortedProjects` 自定义顺序展示 | Windows 桌面端顶部长任务标签左右拖动调序丝滑生效并持久化至 `settings.json`，同时与拖出独立小窗及周待办拖入长任务 100% 互不冲突 |
| **v2.1.5** | 2026-11-27 | 多级子任务树枝落点预览与防抖磁吸 + 全屏就近折叠布局 + 修复回车新增不跳光标 | ① 多级子任务上下拖动时 `15px` 横向步长过窄易手滑串级，且全屏下横线过长、归属胶囊远在最右侧看不清落点；② 全屏时折叠胶囊 `[▾ x/y]` 与 `[+子项]` 被 `flex-1` 推到屏幕最右端，鼠标横跨半屏极不方便；③ 长任务页在待办后敲 `Enter` 只新增待办、光标不自动跳到新行 | ① 升级 `outlineDrag.ts` & `DragOverlay.tsx`：横向步长加宽至 `28px` 并设 `±18px` 原层级磁吸死区，支持按住 `Shift` 锁死原层级；用「`└─` 父子树枝虚线引导 + `L1..Ln` 档位标尺 + 左侧原位缩进虚线预览槽」取代全屏长细线，并在每行悬停新增一键 `←升级` / `→降级` 按钮；② 统一重构 `ProjectView.tsx` 与 `App.tsx` 行布局（方案 A）：行首复选框旁加 `▾/▸` 零距离折叠按钮，`[▾ x/y]` 与 `[←升级][→降级][+子项]` 紧贴文字末尾（点击空白仍聚焦行尾），时间戳与印章保留靠右；③ 修复 `ProjectView.tsx` 在 `setState(prev => ...)` 回调内给局部变量 `newId` 赋值导致的 React 19 异步批处理丢焦点 Bug，并统一 `focusLineEl` 的 `requestAnimationFrame` + `Range` 落焦 | 多级科研计算子任务改级/调序指哪打哪、全屏折叠零距离触达、回车连续录入丝滑无断档 |
| **v2.1.6** | 2026-11-27 | 行末点光标防误触缓冲带 + Codex 日更链路四项可追溯性升级 | ① 文字紧贴悬停 `←升级`/`→降级` 按钮导致在行末点光标输入时偶发误触改级；② 响应 Codex 知识库管理员日更排查：任务迁入长任务后原日期漏项/次日重复统计、每日随记摘要截断任务数量与作业号、增量接口缺明确归档状态与文件删除记录、带空格或普通链接的附件漏检且替换二进制内容不触发指纹变化 | ① `.line-editor` 增设 `44px`（约 3 汉字宽）纯输入点光标安全缓冲带（`cursor: text`），悬停操作胶囊外移不再抢占行末点击；② 任务持久化固定 `<!-- id:... -->` 与来源 `<!-- from:... -->` 注释（复制 Markdown 时自动剥离），跨日/转长任务自动记入 `.flownote/migrations.jsonl` 并在 `get_day_full`/`get_note_by_date`/`get_changes_since` 返回 `migratedOut`；③ `dailyDigest.ts` 移除全部条目 `.slice(...)` 丢弃与 `34` 字截断，保留完整父子路径（`父项 › 子项`）与作业号（如 `102521`）并附带 `<!-- ref:... -->` 原任务锚点（按用户决策不增加手动验收状态区分）；④ Rust 删除长任务或清空每日文件自动写入 `.flownote/deletions.jsonl`，`get_changes_since` 显式返回长任务 `archived` 布尔值、`deletedItems` 与 `migrations`；⑤ 全面升级 `extractAssetPaths`（兼容普通文件链接、含空格路径、`<...>`、`%20`、WikiLinks）、新增 `bundleSha256`（附件原地替换即变且纳入 `mtime` 增量扫描）及独立 `verify_assets` 工具 | 行末点光标零误触，彻底消除 Codex 日更归档漏项、截断、已归档/已删误判与附件静默失真 |
| **v2.1.7** | 2026-11-27 | 多级待办圆角连贯 Tree 树状导轨 + 族谱路径点亮 + 点击竖线随处折叠 + 固定列对齐 | ① 原先每行仅画断开的短 `border-l`，缺跨代连续主干 `│` 与收尾 `└─`；② 有子项父行多出的 `16px` `▾` 折叠箭头把勾选框往右挤，导致 L3 有子项行的勾选框与 L4 无子项行几乎重叠错位 | ① 新增 [`OutlineTreeGuides.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/OutlineTreeGuides.tsx) 并接入 `ProjectView.tsx` 与 `App.tsx`：采用 `24px` 固定缩进步长与绝对定位折叠小三角（`OutlineFoldChevron`），确保任意层级无论有无子项勾选框均 100% 垂直对齐；② 默认启用方案 A 圆角连贯 Tree（`│ + ├─ + ╰─`，自动适应折行多行父项并在最末子项精准封口）；③ 支持鼠标悬停或光标落焦时自动将单条「根 → 父 → 当前行」族谱链路点亮为主题色；④ 支持点击任意一级竖脊线直接一键折叠/展开对应父任务；⑤ 外观面板新增 `圆角树枝 / 极简竖轨 / 直角Tree / 关闭` 四态切换（存 `settings.json`，零污染 `.md`） | 多级科研计算大纲层次如 Linux `tree` 般一眼分明，兼具纸质书法便签的温润美感与长列表随处点线折叠效率 |
| **v2.1.8** | 2026-11-27 | `Time Flow` 每日双模块架构（长任务今日推进自动归集 + 日常短事务独立分区） + 双向勾选联动 | 引入长任务后科研工作全在独立长任务页推进，每日 `Time Flow` 只剩零星开会/党务或干脆空白，无法一眼回看“今天在哪些课题推进了哪一步”，而手动抄写又会导致 Obsidian/Codex 重复统计 | ① 将 `Time Flow` 每天拆分为上下双模块：**上模块「◈ 长任务今日推进」**（[`DailyProjectFootprintCard.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/DailyProjectFootprintCard.tsx)）按长任务来源自动分组展示当天勾选完成、标为运行中、新增步骤、进展手记及 `## 任务笔记` 更新摘要（无长任务变动的日期自动零高度隐身）；**下模块「✎ 日常短事务」** 专注记录开会、党务教务与临时备忘；② 新增 [`projectFootprints.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/projectFootprints.ts) 净变化追踪引擎并持久化至 `.flownote/footprints.json`（严格不污染 `daily/YYYY-MM-DD.md` 正文杜绝重复计数；同日误点回到初始状态自动净零抵消，跨日状态演进保留各自当天历史足迹，纯改错别字不刷屏，并兼容旧日期时间戳与笔记日期标题回溯）；③ 支持在 `Time Flow` 上模块直接点击三态复选框**双向联动**修改原长任务状态与顶栏 `%` 进度，点击课题或条目一键跳转原长任务页对应行并高亮闪烁；④ 同步打通 `每日笔记`、`时间线总览` 与 Codex MCP `get_day_full` / `append_project_note` | 完美契合“科研全是长任务、行政开会是短事务”的真实科研心智模型，零重复录入即可在每日视图俯瞰全天科研推进足迹 |
| **v2.1.9** | 2026-11-27 | 长任务今日推进模块升级为去重树状合并结构（消除重复灰色长前缀） | `v2.1.8` 初版用 `灰色父路径 › 子任务` 面包屑平铺展示多级科研子项，导致同一长父标题下多个子任务把几十宇的灰色前缀重复印多遍、大片发灰且挤占横向空间 | 重构 [`projectFootprints.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/projectFootprints.ts) 与 [`DailyProjectFootprintCard.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/DailyProjectFootprintCard.tsx)：① 按原长任务大纲顺序构建**去重剪枝子树（`treeRows`）**，共用父任务仅在上方出现 1 次，子任务在其下方缩进挂载且兄弟层级保持一致；② 全面接入 `OutlineTreeGuides` 圆角 Tree 树枝（`│ + ├─ + ╰─`）、悬停族谱路径点亮及点击 `▾` / 竖脊线折叠子分支；③ 取消 `opacity-60` 发灰前缀，全部采用正常高对比度清晰文字展示 | 彻底消除重复灰色长串父标题，让每日长任务推进卡片与长任务主页拥有一致、清爽的圆角树状层级视觉 |
| **v2.1.10** | 2026-11-29 | 根治跨日状态串日/改字误判完成 + 增量纳入长任务每日足迹 + 增量感知附件删除 | 响应 Codex 知识库日更复查出的三项边界问题：① 28 日创建、29 日标运行中的任务在两天都显示 29 日状态，且旧完成任务仅修改文字（触发 `updated`）会被误算作当日新完成；② 仅更新长任务每日足迹而未触碰 `daily/*.md` 时 `get_changes_since` 增量清单漏报当天；③ 正文未动、仅在硬盘删除被引用的附件文件时增量接口漏报 | ① 引入独立 `<!-- doing:... -->` 状态时间戳，完成态 `[x]` 严格只认 `doneAt`（绝不用改字 `updatedAt` 冒充完成日），运行态优先认 `doingAt`（回退取单一 `updated \|\| created` 杜绝 `\|\|` 双日命中），桌面端历史日期复选框严格展示当日快照状态（配 `· 现运行中` / `· 现已完` 轻提示）；② `footprints.json` 增加毫秒级 `updatedAtMs`（含同日净零撤销留痕），`get_changes_since` 同步扫描足迹日期并返回 `changeReason: "project_footprint"` 及 `projectFootprints`（哪怕当天尚无 `daily/*.md` 文件）；③ 新增 `.flownote/asset-index.json` 快照与目录 `mtime` 缺失检测，附件被删且正文未改时立即上报 `changeReason: "asset_missing"` 并更新 `bundleSha256` | 彻底闭环跨日历史准确性、足迹增量完整性与附件误删秒级告警 |
| **v2.2.0** | 2026-11-29 | 顶部长任务栏右键/外观双入口尺寸与样式定制 + 多风格有序标题大纲 + 行内/右键一键复制纯文本与路径值 | ① 顶部多个长任务标签默认小号且横滚截断，无法快速调大、放宽标题或切换多行折行与进度底条样式；② 集合类长任务（如技能拓展、章节课题）的一级项本身是独立项目/章节而非待办复选框，手打 `1.` 会污染待办总数分母且拖动后不自动重排；③ 长任务中的脚本路径、集群目录与作业号需频繁复制到终端，鼠标拖选效率低且易漏选 | ① 顶部长任务栏新增双入口设置（右键标签或空白区弹出 [`ProjectBarContextMenu.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/ProjectBarContextMenu.tsx) 实时调节，同时在 [`AppearancePopover.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/AppearancePopover.tsx) 同步管理，存入 `settings.json`）：支持标签尺寸（`紧凑 S / 标准 M / 宽松 L`）、标题宽度（`短 ~7字 / 适中 12字 / 完整`）、排布（`单行横滚 / 自动多行折行`）与样式（`经典胶囊 / 底进度条 / 极简下划线`）；② 新增 [`numberStyles.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/numberStyles.ts) 与 `type: "numbered"` 有序标题类型，支持 `1.`、`一、`、`❶`、`I.`、`a.`、`(1)` 共 6 种自动编号样式，不计入待办分母且展示子项进度胶囊（完成全绿 `✓`），支持项目级工具栏切换与一键统一转换（自动剥离手写前缀）、单行右键/点序号切换、`1. `/`一、` 输入快捷转换及 `Enter`+`Tab` 自动转子待办，底层以标准 `1. ` Markdown 落盘并同步兼容 Codex MCP 面包屑解析；③ 长任务与 Time Flow 每行悬停按钮组首位新增一键 **`复制`**（点后变绿 **`✓ 已复制`** 1.4 秒），右键菜单首位提供 **`复制纯文本内容`**，含路径/URL/`标签：值` 时额外提供 **`仅复制值：...`** 快捷项 | 顶栏多课题一眼尽览、集合类长任务层次与进度统计精准清爽、路径与命令一键复制到终端零失误 |
| **v2.3.0** | 2026-11-29 | 「课题 → 长任务 → 10 级待办」三级归类体系 + 悬停课题树状抽屉 + 分栏进度卡片墙 + 细色条标识 + `v2.2.0` 两项细节修复 | ① 顶栏长任务增多后缺乏按大课题归类收纳机制，同时用户希望光标移到大课题时像抽屉一样展开长任务树且默认只显一级、可手动逐级展开或双态全展开/全收起；② `v2.2.0` 中光标停在某条待办时点右上角「有序标题」未立即转换当前光标行；③ 树状导轨父行起始竖线固定 `top: 21px` 会划穿遮挡 `1.` / `一、` 有序标题序号 | ① 明确「**课题（`kind=topic`） → 长任务（`topic=<id>`） → 10 级大纲**」三层模型，文件仍平铺 `projects/<id>.md` 零搬迁不断链；顶栏右侧改为 **`+ 新建 ▾`** 二选一（`新建课题` / `新建长任务`），每个课题配专属**细色条 `▎`**（6 色可选）；② 新增 [`TopicHoverDrawer.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/TopicHoverDrawer.tsx)：悬停顶栏课题标签丝滑滑出树状抽屉，默认严格只显示直属长任务，点长任务左侧 `▸` 以圆角树状导轨逐级展开其内部最高 10 级待办/标题（点击任意行直达并高亮定位），右上角 **`全展开 / 全收起`** 点一次全展开、点二次收回，内置实时搜索与 `+ 新建长任务`；③ 点课题本身进入**课题总览页**，展示响应式**分栏进度卡片墙**（细色条 + 进度条 + 运行数 + `归入已有长任务`），同时保留课题可选总纲与总体笔记；进入课题下长任务时顶部显示可点面包屑与 `← 课题总览`；④ `Time Flow` 上模块 [`DailyProjectFootprintCard.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/DailyProjectFootprintCard.tsx) 与 Codex MCP 同步按课题细色条归组并汇总进度；⑤ 修复 `ProjectView.tsx` 点右上角有序标题/待办按钮立即转换当前光标行，并修复 [`OutlineTreeGuides.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/OutlineTreeGuides.tsx) 起始竖线自适应字号避让有序序号 | 顶栏瞬间清爽减负、悬停抽屉秒览 10 级细节、课题分栏卡片全局掌控科研进度、有序标题排版与树状导轨完美无遮挡 |
| **v2.3.1** | 2026-11-29 | 精简课题总览页 + `Time Flow` 左侧细色条连续多周时间流 + 长任务一键全折叠/全展开 + `→降级` 置灰原因提示 | ① 课题页保留空白「任务大纲」占位区显得多余；② `Time Flow` 一次只展示当前单周，前后补录或提前排期不便；③ 长任务多级大纲较深时缺少一键全折叠/全展开；④ 首子项因防跳级规则隐藏 `→降级` 按钮易让用户误以为漏显 | ① 在 [`ProjectView.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/ProjectView.tsx) 中对课题页（`isTopic`）隐藏「任务大纲」区并区分课题/长任务底栏文案；② 在 [`App.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/App.tsx) 中将 `Time Flow` 升级为默认展开**前 2 周 + 本周 + 后 2 周（共 5 周）**、左侧 `3.5px` **细色条**区分往周/本周/后续周、支持无限前后延展的连续多周时间流；③ 在长任务大纲工具栏新增 **`▸ 全折叠` / `▾ 全展开`** 快捷按钮；④ 长任务与 `Time Flow` 悬停条中的 `→降级` 在不可降级时改为保留置灰并悬停提示具体原因 | 课题页纯粹紧凑、`Time Flow` 前后多周无缝读写、深层大纲收放自如、缩进规则一目了然 |
| **v2.3.2** | 2026-11-29 | `Time Flow` 有序标题同步展示 + 吸顶定位今日/跳转日期导航条 + 课题与课题内长任务两级一键折叠/展开 | ① 长任务内已转为 `❶` / `1.` 有序标题的条目在 `Time Flow` 推进树中仍显示空复选框 `☐`；② 多周滚动后缺少常驻的「一键定位今日」与「任意日期跳转」入口；③ 当天推进多个课题及多个长任务时缺少「课题级」与「课题内长任务级」两级一键折叠/展开 | ① 在 [`projectFootprints.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/projectFootprints.ts) 与 [`DailyProjectFootprintCard.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/DailyProjectFootprintCard.tsx) 中同步计算并渲染 `orderedMarker`（`❶`/`1.`/`一、`）及加粗标题；② 在 [`App.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/App.tsx) `Time Flow` 顶部新增毛玻璃吸顶快捷导航条（`◎ 定位今日` + `📅 跳转日期 ▾` 日期选择器与前后周快捷跳转）；③ 在 `◈ 长任务今日推进` 总栏新增 **`▸ 折叠课题 / ▾ 展开课题`** 与 **`▸ 折叠全部长任务 / ▾ 展开全部长任务`**，每个课题分组头同步支持单独折叠与右侧 **`▸ 折叠长任务 / ▾ 展开长任务`** | `Time Flow` 视觉与长任务 100% 一致，多周定位与多课题浏览效率大幅提升 |
| **v2.3.3** | 2026-11-30 | 历史足迹快照不可变性修复 + 消除旧笔记正文提及日期误报 + `Time Flow` 默认待办框与无框行一键恢复 | 响应 Codex `v2.3.2` 自查与用户日常反馈：① 当天修改任务名后，旧日足迹也被覆写为新名字；② 旧笔记普通正文提及某日期就会误报为当天更新过笔记；③ `Time Flow` 点击日期默认新建圆点而非待办框，且行首退格降为纯文本后缺少一键恢复待办框入口 | ① 双端修复 [`store.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/packages/mcp-server/src/store.ts) 与 [`projectFootprints.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/projectFootprints.ts)：历史足迹严格优先返回当时快照 `label` / `leafText` / `ancestorPath` 与 `projectTitle`，后续改名通过 `currentLabel` / `currentProjectTitle` 与桌面悬停提示另行提供；② 彻底废弃 `ln.includes(date)` 全文扫描，`noteUpdate` 优先取真实事件（`source: "event"`），旧笔记兼容回退严格收敛至显式带日期 Markdown 标题 / 结构化时间戳抬头（`source: "dated_heading"`）并跳过代码块，新增 MCP `v2.3.3` 专项回归测试（7/7）；③ [`App.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/App.tsx) `activateDay` / `addQuickLineToToday` 默认创建 `type: "todo"`，并支持点击无框行左侧或右键 **`☐ 转为待办`** 一键切换 | 历史足迹时间与文字严格一致、零虚假笔记更新事件、`Time Flow` 随手新建即待办框 |
| **v2.3.4** | 2026-12-01 | 封堵旧 mtime 附件改字节/恢复增量漏报 + 兼容波浪号（`~~~`）代码围栏 | 响应 Codex `v2.3.3` 隔离自查：① 附件改字节但保留原大小和旧 mtime，或删除后以旧 mtime 恢复且游标越过缺失时间，增量会漏报且索引静默更新；② `~~~` 波浪号代码围栏内的日期标题仍被旧笔记回退误判为笔记更新 | ① 升级 [`store.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/packages/mcp-server/src/store.ts) `evaluateAssets`：附件 SHA-256 变化记录观测事件时间 `contentChangedAtMs`，缺失→恢复跃迁记录独立观测事件时间 `restoredAtMs`，二者任一落入 `>= sinceMs` 均必报 `asset_modified` 且支持重叠轮询复读；② 双端（[`store.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/packages/mcp-server/src/store.ts) & [`projectFootprints.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/projectFootprints.ts)）按 CommonMark 规范同时识别反引号（`` ``` ``）与波浪号（`~~~`）围栏；③ 新增 MCP `v2.3.4` 专项回归测试（8/8 全部通过） | 彻底消灭保留旧时间戳导致的附件静默漏报与 `~~~` 代码块假笔记更新 |
| **v2.3.5** | 2026-12-02 | 统一全库 `verify_assets` 与增量状态迁移 + 消除无关编辑重带旧日足迹 + 区分旧任务「重新纳入」与「当日新增」 | 响应 Codex `v2.3.4` 自查三项发现：① 全库 `verify_assets` 覆盖 `asset-index.json` 时未写入 `contentChangedAtMs`/`restoredAtMs`，导致「校验→增量」吃掉旧 mtime 改字节/恢复事件；② 编辑项目无关正文时，增量扫描把游标之前已完成的旧状态戳用整个项目 `mtime` 抬高并重新带出旧日期；③ 历史创建的旧任务重新纳入当日足迹时 `baselineState === "absent"` 被标成「当日新增」 | ① 在 [`store.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/packages/mcp-server/src/store.ts) 中让全库 `verifyAssets` 与 `getChangesReportSince` 共用完全一致的 `contentChangedAtMs`/`restoredAtMs` 状态迁移写入逻辑；② `getChangesReportSince` 改为解析完整 `YYYY-MM-DD HH:mm` 状态时间戳并与 `sinceMs` 精确比较，不再把早于游标的旧日期用项目 `mtime` 抬高重报；③ 双端（[`store.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/packages/mcp-server/src/store.ts) & [`projectFootprints.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/projectFootprints.ts) & [`DailyProjectFootprintCard.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/DailyProjectFootprintCard.tsx)）结合原 `createdAt` 区分 `isReentered: true`（桌面显示 **`↺ 重纳`** 与原创建时间 tooltip）和真正的 `isNewlyAdded`，新增 MCP `v2.3.5` 回归测试（9/9 通过） | 校验与增量任意顺序均不漏报、无关编辑绝不重带旧日、旧任务重纳语义精准不误导 |
| **v2.3.6** | 2026-12-03 | 切回 `Time Flow` 自动定位今天 + 全层级有序标题与「序号+待办组合」+ 吸顶/行内/右键三重就近切换 + 序号字体跟随正文 | ① 从课题/长任务切回 `Time Flow` 时停在两周前顶部；② 二级及以上子项同样需要有序标题，且常希望同时兼具编号与勾选框（`1. ☐`）；③ 长篇幅切换有序标题需要翻回顶部不便；④ `五、` 等有序序号用了 `font-ui` 未跟随用户书法字体 | ① 在 [`App.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/App.tsx) 中让每次切回 `Time Flow` 自动滚动定位至 `day-block-${todayYMD}`（带 `scroll-mt-12` 避开吸顶栏）；② 扩展 [`utils.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/utils.ts)、[`numberStyles.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/numberStyles.ts) 与 [`ProjectView.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/ProjectView.tsx) 支持 L1–L10 全层级三种形态（`☐ 纯待办` / `1. 纯有序` / `1. ☐ 序号+待办组合`，以 `- [ ] ... <!-- num:style -->` 落盘零破坏 MCP）并同步接入 `DailyProjectFootprintCard` 与 `TopicHoverDrawer`；③ 保留三重就近切换：毛玻璃吸顶大纲栏（含 `⇢ 同步同级`）+ 行内悬停 `# 样式 ▾` 浮层 + 右键批量切换；④ 移除序号的 `font-ui` 覆盖使其完全同步用户所选字体 | 切回 Time Flow 一步到位、多级复杂科研大纲排版与进度兼得、长文档零翻页、序号与书法正文字体浑然一体 |
| **v2.3.7** | 2026-12-03 | 修复待办复选框（含 `1. ☐` 组合）在大字号/书法字体下垂直偏上问题 | `TriStateCheckbox` 使用固定像素 `mt-[4px]` / `mt-[4.5px]`，在大字号与书法字体行高下复选框相对序号与汉字明显偏上 | 移除 [`TriStateCheckbox.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/TriStateCheckbox.tsx) 的硬编码顶部偏移，在 [`ProjectView.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/ProjectView.tsx)、[`App.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/App.tsx) 与 [`DailyProjectFootprintCard.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/DailyProjectFootprintCard.tsx) 中改为与首行等高的 `items-center` 垂直居中锚点容器 | 任意字号、行高与字体下，复选框、有序序号与首行文字严格中线对齐 |
| **v2.3.8** | 2026-12-03 | 修复直接 Markdown 回填旧日期漏进日清单 + 历史「重纳」标签随当前行删除回跳为「当日新增」 | 响应 Codex `v2.3.7` 隔离自查两项边界：① 直接在项目 `.md` 中补写旧日期完成项且无独立 `footprints.json` 事件时，`get_changes_since` 只列项目不列该旧日期；② 移除项目中的当前任务行后，旧任务的历史足迹因仅从当前行读 `createdAt` 而重新显示为「当日新增」 | ① 在 [`store.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/packages/mcp-server/src/store.ts) 中新增 `.flownote/footprint-digest-index.json`，按 `(projectId, date)` 记录带日期状态/手记行摘要与 `lineCreatedAt`：无关正文编辑摘要不变绝不重报旧日，真正回填/修改旧日期时精准触发对应日期的 `project_footprint` 增量；② 在 [`types.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/types.ts)、[`projectFootprints.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/projectFootprints.ts) 与 [`store.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/packages/mcp-server/src/store.ts) 中将 `createdAt` 与 `isReentered` 持久化写入 `footprints.json` 快照，并在读取时优先使用快照与索引（保留只读红线）；③ 新增 MCP `v2.3.8` 回归测试（10/10 全部通过） | 旧日期回填自动进入日增量且零误报，历史「重纳」语义彻底独立于当前行生死 |
| **v2.3.9** | 2026-12-03 | 多级大纲键盘编辑三项体验升级：空行 `Backspace` 一步直删 + `Shift+Tab`/空行 `Enter` 防吞并安全升级 + `↑`/`↓` 视觉行无缝跨行 | ① 子项删空后按 `Backspace` 逐级退缩进会把下方兄弟项误吞成子项并一路拖走；② 用 `Shift+Tab` 升级非末尾子项时也会因原地降缩进把下方非子项吞为子项；③ `↑`/`↓` 仅在字符首/尾才跨行，单行待办按一次上下键只在同行内跳动 | ① 在 [`ProjectView.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/ProjectView.tsx) 与 [`App.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/App.tsx) 中将空行 `Backspace` 改为一步直接删除（仅平稳上提自身子项），有字行首不再误升级；② 实现 `outdentSubtreeSafely` / `outdentDaySubtreeSafely`：当 `Shift+Tab` / `←升级` / 空缩进行 `Enter` 升级非末尾子项时自动将当前项及自身子树移至原父项末尾再降缩进，原父项下方兄弟项 100% 纹丝不动；③ 在 [`EditableLine.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/EditableLine.tsx) 中改用视觉行边界（`getClientRects` + 行高）判断 `ArrowUp`/`ArrowDown`，单行待办按一次上下键直接跨行，多行折行仍自然行内移动 | 多级科研大纲键盘编辑零误吞、删行一步到位、上下键如 Notion/Obsidian 般顺滑 |
| **v2.4.0** | 2026-12-03 | 内置 3 套编号主题（`1`/`2`/`3` × 浅/深）+ 外观面板与全站文案去注释精简 + 更换瘦金体字体包 + 来源戳统一为 `from` 虚线胶囊 | 早期零散堆砌导致外观偏杂、设置项和标题存在大量说明书式注释文案，且原瘦金体字体包（`ZCOOLXiaoWei`）并非瘦金笔锋 | ① 在 [`themes.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/themes.ts) 与 [`AppearancePopover.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/AppearancePopover.tsx) 中内置 3 套精选外观（仅编号 `1`/`2`/`3` + `浅色/深色`），移除自定义调色盘与自定义背景图上传；② 合并字体为单一区块并仅显示纯字体名，将瘦金体字体包替换为免费开源细楷 `YanShiYouRanXiaoKai-Regular.woff2`；③ 在 [`OriginStamp.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/OriginStamp.tsx) 中统一为虚线胶囊 `from 11.23 周一 14:30`；④ 精简全站注释式标题（`外观`、`大纲`、`进展手记` 等）并保持已完成项无删除线 | 界面配色层次与设置面板大幅提纯，瘦金体观感更贴切，全站文案普适简洁 |
| **v2.4.1** | 2026-12-03 | 1:1 落地外框底壳 + 左侧极简导航栏 + 右侧悬浮圆角画布空间架构（取消顶部重色条） | `v2.4.0` 仅替换了主题色值，仍沿用旧版重色实心顶栏与贴边平铺结构，未真正呈现预览中的空间纵深与克制高级感 | ① 新增 [`AppSidebar.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/AppSidebar.tsx)（集成核心视图、课题与长任务树、进度比、新建/导入与底部 MCP/外观入口），宽窗常驻且支持 `☰` 一键收放，贴边窄窗自动转为滑出抽屉；② 在 [`themes.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/themes.ts) 与 [`App.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/App.tsx) 中实现 `getCuratedThemeTokens`（`1`/`2`/`3` × 浅/深完整底壳、悬浮圆角画布、极细 `1px` 描边与轻弥散阴影），彻底移除顶部重色条；③ 保持已完成项无删除线与全功能向后兼容 | 整套界面与定稿预览 1:1 对齐，兼具全屏高定质感与贴边悬浮轻盈体验 |
| **v2.6.6（当前）** | 2026-12-04 | 彻底根治「检查更新无法连接 GitHub Release」：无限流直连回退 + 三重网络栈兜底 + 解压自动 `Unblock-File` | 共享 VPN/代理出口极易触发 `api.github.com` 60 次/小时匿名 403 限流，且 PowerShell 5.1 单栈在部分 PAC/SOCKS5 代理或 TLS 1.3 下失败导致无法检查更新 | ① [`lib.rs`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src-tauri/src/lib.rs) `check_github_update` 增加无限流的 `github.com/.../releases/latest` JSON 兜底、TLS 1.2/1.3 与 Windows 内置 `curl.exe` 双传输；② [`storage.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/storage.ts) 增加 WebView2 Chromium 原生 `fetch` 第三层兜底；③ `download_and_install_update` 增加 `curl.exe` 下载兜底与 `Unblock-File` 消除 SmartScreen 锁定标记；④ [`AppearancePopover.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/AppearancePopover.tsx) 报错时附带 `打开发布页 ↗` | 代理/VPN 环境下稳定检出并一键覆盖升级，更新后零 SmartScreen 下载锁定 |
| **v2.6.5** | 2026-12-04 | Codex v2.6.2 自查三项整改（规范可见足迹摘要消除 `updated` 误报 + 清空墓碑幂等重读 + 安装器四级目录同步）+ 字体精简至 3 款（楷体 / 仿宋 / 行楷） | 响应 Codex 知识库管理员 v2.6.2 隔离自查：① 仅改已完成旧任务的 `<!-- updated:... -->` 会改变原行摘要导致旧日假增量；② 移除旧日仅剩的最后一条兼容足迹后直接删索引且过滤无实体日文件，导致重试丢事件或纯聚合旧日漏报；③ `setup-codex-mcp.ps1` 仍默认旧 `FlowNote` 且不更新 `FLOWNOTE_DIR`；④ 用户希望进一步精简内置字体至楷体、仿宋、行楷 | ① [`store.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/packages/mcp-server/src/store.ts) `footprint-digest-index.json` 升级 `schemaVersion: 2`，改用规范可见字段（行序、ID、状态、权威时间、面包屑）生成摘要，并持久化 `cleared: true` 清空墓碑及 `footprintCleared: true` 放行无实体日文件通知，新增 [`test.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/packages/mcp-server/src/test.ts) 第 11/12 组回归测试（12/12）；② [`setup-codex-mcp.ps1`](file:///home/antigravity/Chen-jia-shu/Timeflow/setup-codex-mcp.ps1) 四级解析真实数据根并同步更新 `args` 与 `FLOWNOTE_DIR`；③ [`themes.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/themes.ts) 精简保留 `楷体 / 仿宋 / 行楷` 并删除 `YanShiYouRanXiaoKai-Regular.woff2` | Codex 日更零 `updated` 误报、足迹清空可幂等重读、安装器零旧目录残留、安装包更轻盈 |
| **v2.6.4** | 2026-12-04 | 同级目录样式与序号智能耦合 + AI 配置「测试连接 / 确认并刷新」+ 每日笔记分类「✦ AI 总结」 | ① 子级同级目录使用 `1. ☐` 阿拉伯数字组合时，新增同级项未继承同级样式且转换时错误回退到顶层 `rootNumberStyle`（中文序号 `六、`）；② 设置面板填完 AI 模型参数后缺少明确的确认刷新与连通性测试按钮；③ 每日笔记需要支持按「精简摘要 / 详细总结 / 复盘计划」分类调用 AI 提炼 | ① [`numberStyles.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/numberStyles.ts) 新增 `inferSiblingTemplate` / `inferSiblingNumberStyle`，[`ProjectView.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/ProjectView.tsx) 与 [`App.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/App.tsx) 在 Enter、+子项、+新增项、空行退级与样式菜单全路径自动延续同级样式并续接序号；② [`AppearancePopover.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/AppearancePopover.tsx) 新增「测试连接」与「确认并刷新」；③ [`DailyNotesView.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/DailyNotesView.tsx) 新增「✦ AI 总结 ▾」下拉面板（精简摘要 / 详细总结 / 复盘与明日计划、覆盖/追加切换、自动入还原栈） | 同级编号丝滑顺延零跳变、AI 接口所填即验即生效、每日笔记按需一键 AI 总结 |
| **v2.6.3** | 2026-12-04 | 设置窗仅浮于 Timeflow 上端 + 修复检查更新 `解析更新信息失败` + AI 周报预设突出免费模型与本地 Ollama 免 Key | ① 设置窗硬编码全局 `always_on_top(true)` 会挡住浏览器等其他应用；② PowerShell 5.1 stdout 80 列折行截断长 Release Notes 导致更新 JSON 解析失败；③ AI 接口默认预填付费 DeepSeek，缺少免费模型直达提示与本地 Ollama 免 Key 支持 | ① [`lib.rs`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src-tauri/src/lib.rs) 为 `appearance` 设置窗绑定 `.parent(&main_win)` 并随主窗同步置顶状态；② `check_github_update` 改为 `Invoke-WebRequest` 原始字节流落临时文件读取（剥离 UTF-8 BOM）彻底绕开 stdout 折行；③ [`storage.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/storage.ts)、[`AppearancePopover.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/AppearancePopover.tsx) 与 [`ExportModal.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/ExportModal.tsx) 将免费智谱 `glm-4-flash` 置首并新增硅基流动（免费）与本地 Ollama（免 Key） | 设置窗层叠自然不扰民、应用内检查更新稳定可用、零成本免费模型开箱即选 |
| **v2.6.2** | 2026-12-04 | 设置中心四组卡片重排 + 精简至 6 款经典字体 + 顶栏地名与经纬度视觉对齐 + 周期周报双引擎（本地智能整理 + 可接入 AI API） | ① 内置字体冗余且安装包偏大；② 设置面板信息平铺冗长、主题色点偏角；③ 顶栏地名视觉偏小、经纬度与时钟字重不匹配；④ 周期周报入口隐蔽，旧版按原始层级平铺重复长前缀且机械，需要本地智能去噪与可选直连 AI API 润色 | ① [`themes.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/themes.ts) 与 `public/fonts/` 精简保留 6 款经典字体（减重 ~8.5 MB）；② [`AppearancePopover.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/AppearancePopover.tsx) 重排为 4 组圆角卡片（主题/字体默认折叠回显、主题色点几何居中、胶囊开关、内置 OpenAI 兼容 AI API 配置与 MCP 入口）；③ [`HeaderGeoClock.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/HeaderGeoClock.tsx) 经纬度改为加粗 Times New Roman，中文地名按书法/标准字体光学匹配字号与字重；④ [`AppSidebar.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/AppSidebar.tsx) 新增 `✦ 周期周报` 入口，[`ExportModal.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/ExportModal.tsx) 与 [`lib.rs`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src-tauri/src/lib.rs) `call_ai_chat_completion` 提供 `本地智能整理`（导语 + 按阶段去重聚合 + 编号细项折叠）与 `✦ AI 智能整理`（3 风格 + 可编辑输出 + 无 CORS 原生代理 + 零 Key 复制给网页 AI） | 设置极简清爽、顶栏观感和谐、周报直达且兼具离线人性化整理与一键 AI 润色 |
| **v2.6.1** | 2026-12-04 | 全局「设置」中心 + 一键下载覆盖自动重启更新 + 周期周报 + 30 秒通用示范工作区 + 60fps 贴边/滑出丝滑动效 + 今日精准顶格聚焦 + 任务栏唤起贴边自动展开 | 迈向公开通用版：去除单一学科痕迹；将「外观」升级为全局「设置」并折叠收纳 AI 助手接入；提供新用户 30 秒示范工作区与周期周报；仓库公开后打通应用内直接覆盖本机文件更新；消除贴边/滑出/全屏跳变卡顿 | [`lib.rs`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src-tauri/src/lib.rs) 新增 `download_and_install_update`（SHA256 校验 + 便携版直接替换现存 exe / 安装版 `/S` 覆盖 + 自动重启）与 `glide_window_pos`（Win32 `SWP_NOSIZE` 无重排 60fps 四次缓出滑动）；[`ExportModal.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/ExportModal.tsx) 重构为主题自适应双标签「周期周报 / 原始笔记导出」；[`demoWorkspace.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/demoWorkspace.ts) 提供一键加载/清理通用示范工作区；[`AppearancePopover.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/AppearancePopover.tsx) 升级为全局「设置」并新增 `▸ 接入 AI 助手` 折叠箱 | 通用易懂、更新一步到位、贴边与全屏过渡顺滑高级 |
| **v2.5.0** | 2026-12-04 | P0 科研公开底座：自定义云同步目录 + 软删除回收站 + 每日自动快照 + 大纲 Ctrl+Z 撤销栈 + 应用内检查更新 + SHA256 校验 | 面向其他科研人公开使用时存在三大门槛：数据路径写死难以双机云同步；缺回收站/自动备份/结构撤销；每次发版需手动检查更新 | [`lib.rs`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src-tauri/src/lib.rs) 与 [`store.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/packages/mcp-server/src/store.ts) 统一 `~/.timeflow-config.json` 四级目录解析（新用户默认 `~/Timeflow`，老用户自动沿用 `~/FlowNote`），新增 `pick_data_dir` / `switch_data_dir`（热重启监听+放行 `asset_protocol_scope`）、软删除回收站（30天）、每日快照（14份）、`check_github_update`；[`App.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/App.tsx) 与 [`ProjectView.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/ProjectView.tsx) 新增 40 步结构撤销/重做栈；[`AppearancePopover.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/AppearancePopover.tsx) 集成同步目录/备份/回收站/更新 UI；CI 自动生成 `SHA256SUMS.txt` | 满足双机同步、防误删、一键更新与完整性校验四大科研生产级需求 |
| **v2.4.5** | 2026-12-04 | 导航栏三态循环（自动/侧栏/顶栏）+ 外观统一「导航栏」设置区块 + 点 `×` 联动关闭外观窗 + 新定制应用图标 | 顶部标签与全屏侧边栏切换边界模糊，宽窗收起侧栏会冒出顶栏；外观面板中顶部标签设置与侧边栏脱节；点主窗右上角 `×` 时独立「外观」窗未同步隐藏 | [`App.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/App.tsx) 新增 `navLayoutMode` 三态循环（大窗 ≥720px 自动侧栏、小/中窗自动顶栏，宽窗 `☰` 纯专注收起）；[`AppearancePopover.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/AppearancePopover.tsx) 与 [`AppSidebar.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/AppSidebar.tsx) 统一「导航栏」区块（模式、共用尺寸 S/M/L、侧栏宽度、顶栏样式）；[`lib.rs`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src-tauri/src/lib.rs) 将 `hide_to_tray` 改为 `async` 并在主窗 `CloseRequested`/`Destroyed` 中同步关闭 `appearance` | 导航切换边界清晰、设置统一无冗余、关闭主窗时外观窗同步收起 |
| **v2.4.3** | 2026-12-03 | 13 套命名主题 + Win11 真大圆角 + 外观面板随主题 + 顶栏时钟字体跟随设置 + 文案精修 | 用户反馈：主题编号 1/2/3 不直观且需更多高级主题；外观窗固定黑底与浅色主题割裂；系统 DWM 阴影导致大圆角失效；顶栏地名时钟字体不随设置；跑中/运行中等文案不雅 | [`themes.ts`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/themes.ts) 以 `CURATED_THEMES` 定义 13 套主题（旧 `"1"/"2"/"3"` 自动映射）；[`AppearancePopover.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/AppearancePopover.tsx) 改用 `--ap-*` 主题变量；`tauri.conf.json` / `lib.rs` 关闭 `shadow`，[`App.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/App.tsx) 浮窗外壳 `absolute inset-[10px] rounded-[22px]` + CSS 投影；[`HeaderGeoClock.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/HeaderGeoClock.tsx) 使用 `buildClockFontFamily`（Times New Roman + 所选中文字体） | 主题可读可选、圆角自然、外观面板与整体一致 |
| **v2.4.2** | 2026-12-03 | 同心圆角精修 + 去套娃边框 + 吸顶条去串色 + 左侧栏一键全折/全展课题 + 全新高定应用图标 | 实机截图暴露四处质感瑕疵：① 内圆角（`14px`）大于 Windows 11 外窗圆角且底栏留在画布外造成断层；② `Time Flow` 内叠了 6 层套娃边框且 `定位今日` 硬编码暖米色串色漏字；③ 左侧栏课题较多时缺一键全折/全展；④ 旧版应用图标简陋 | ① 在 [`App.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/App.tsx) 与 [`DailyProjectFootprintCard.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/DailyProjectFootprintCard.tsx) 中将外窗/内画布统一为同心圆角（宽窗 `10px` / 窄窗 `8px`），把底栏内嵌进主画布底部，吸顶条改为全宽无缝 `tokens.canvasBg` 磨砂条，并剥离周块/推进区/课题的 3 层冗余外框；② 在 [`AppSidebar.tsx`](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/components/AppSidebar.tsx) 的「课题与长任务」旁新增持久化 **`▸ 全折 / ▾ 全展`** 按钮；③ 重新生成曜石黑琉璃超椭圆时间流图标并导出全套多分辨率 `icon.ico` / `icon.png` | 实机宽窄双窗圆角自然、界面通透无套娃、课题导航收放自如、桌面与任务栏图标高级辨识度拉满 |

---

## 三、系统架构与代码地图（Agent 无缝接手必读）

### 3.1 目录结构
```text
Timeflow/
├── apps/desktop/                    # Tauri v2 + React 19 + TypeScript + Tailwind v4 + Vite 6
│   ├── src/
│   │   ├── App.tsx                  # 主窗口核心状态、顶部标签栏、Time Flow 双模块周视图、多选/拖拽/右键菜单调度
│   │   ├── types.ts                 # 核心类型定义（NoteLine, ProjectTask, ProjectFootprintsMap, AppSettings 等）
│   │   ├── storage.ts               # Tauri invoke/event 封装 + Web 预览模式 localStorage 降级
│   │   ├── utils.ts                 # 日期计算、Markdown 序列化/反序列化、DAY_NOTE_ANCHOR 隔离解析
│   │   ├── projectFootprints.ts     # 长任务每日推进足迹净变化追踪、同日净零抵消与历史时间戳融合引擎
│   │   ├── dailyDigest.ts           # 每日非机械脉络提炼（3 套视角）+ 时间线 ~4 字智能精简引擎
│   │   ├── projectUtils.ts          # 长任务 Markdown 协议、Notion MD 一键导入解析、进度矩阵计算
│   │   ├── outlineDrag.ts           # Notion 风格二维拖拽与跨行多选范围算法
│   │   ├── dateParser.ts            # 中文跨日日程识别与桌面提醒提取
│   │   ├── markdownRender.ts        # marked + highlight.js + KaTeX + Callout 提示框离线渲染
│   │   └── components/
│   │       ├── DailyProjectFootprintCard.tsx # Time Flow 每日上模块：长任务推进足迹卡片（分组折叠、双向勾选、一键定位）
│   │       ├── DailyNotesView.tsx       # 每日笔记页（自动提炼、重新提炼覆盖、一键还原、Markdown 随记）
│   │       ├── TimelineOverviewView.tsx # 时间线总览（~4 字卡片、悬浮预览、自定义标签）
│   │       ├── ProjectView.tsx          # 长任务页（大纲 + 进展手记 + 科研 Markdown 笔记 + 外部定位闪烁）
│   │       ├── ProjectWindowApp.tsx     # 独立弹出长任务窗口入口（label: proj-<id>，同步记录每日足迹）
│   │       ├── ProjectNotesEditor.tsx   # A1 风格 Markdown 编辑器（/ 菜单、贴图、分屏、首行缩进）
│   │       ├── OutlineTreeGuides.tsx    # 多级待办圆角 Tree 导轨、族谱路径点亮、点竖线折叠与固定列对齐引擎
│   │       ├── HeaderGeoClock.tsx       # 顶栏经纬度与秒级实时时钟
│   │       ├── SelectionActionBar.tsx   # 跨行多选底部浮动操作栏（转长任务/转日期/复制/删除）
│   │       ├── ContextMenu.tsx          # 全局统一毛玻璃右键上下文菜单（支持视口防裁切与内置二次确认）
│   │       └── EditableLine.tsx         # IME 安全的 contentEditable 单行大纲编辑器
│   └── src-tauri/
│       ├── Cargo.toml / Cargo.lock  # Rust 依赖与版本号
│       ├── tauri.conf.json          # Tauri 窗口、安全策略、版本号与打包配置
│       └── src/lib.rs               # 文件读写/监听、多窗口管理、边缘贴边、Toast 提醒、原生经纬度定位
├── packages/mcp-server/             # Codex CLI MCP Server v2（Node ESM）
│   └── src/
│       ├── index.ts                 # MCP 工具注册入口（get_day_full, get_changes_since, verify_assets 等）
│       ├── store.ts                 # 与桌面端完全一致的 Markdown 文件读写与足迹/迁移/删除/附件核验引擎
│       └── test.ts                  # Node 原生单元测试（npm run test:mcp）
├── docs/
│   ├── HANDOFF.md                   # 本文档（项目初衷、历代演进、架构与接手指南）
│   ├── CODEX_RELEASE_v2.1.6.md      # v2.1.6 Codex 知识库管理员协议变更与验收说明
│   └── codex-setup.md               # Codex MCP 接入说明
├── setup-codex-mcp.ps1              # 一键同步固定路径 MCP 到 %USERPROFILE%\FlowNote\mcp\ 并更新 config.toml
├── build-windows.ps1                # 本地 Windows 一键构建脚本
└── .github/workflows/build-windows.yml  # GitHub Actions 云端自动构建 Windows 安装包 + 便携 ZIP + Release
```

### 3.2 本地磁盘数据协议与绝对不可破坏的红线（Invariants）
所有用户数据存放于 `%USERPROFILE%\FlowNote\`（可通过环境变量 `FLOWNOTE_DIR` 覆盖，WSL2 与 Windows 共享同一目录）：

```text
%USERPROFILE%\FlowNote\
├── daily\YYYY-MM-DD.md           # 每日文件（仅存日常短事务大纲 + 下半区每日随记，严禁复制长任务正文以防重复计数）
├── projects\<id>.md              # 独立长任务文件（大纲 + 进展手记 + ## 任务笔记，唯一真相源）
├── assets\img_*.png              # 粘贴的截图与科研附件（Markdown 中以相对路径 assets/... 引用）
├── fonts\*.ttf|*.otf             # 用户自定义导入的本地书法字体
├── mcp\timeflow-mcp.mjs          # 固定路径 MCP 入口（升级便携版永不断连）
├── .flownote\footprints.json     # 长任务每日推进净变化足迹索引（含 updatedAtMs 供增量同步感知足迹变动）
├── .flownote\asset-index.json    # 附件存在性与哈希快照账本（供增量同步精准发现仅删除附件、正文未变的缺失事件）
├── .flownote\history.log         # MCP 写入审计留痕日志
├── .flownote\migrations.jsonl    # 跨日/转长任务迁出留痕账本（防止旧日漏项与次日重复统计）
├── .flownote\deletions.jsonl     # 长任务删除与空日期文件移除事件账本（供增量同步感知删除）
└── settings.json                 # 纯 UI 状态与偏好（主题、字体、折叠态、标签顺序、时间线自定义标签）
```

> **红线 1 — `daily/YYYY-MM-DD.md` 锚点隔离**：
> 每日待办大纲与每日随记通过 `<!-- flownote:day-note -->` 严格隔离（见 [utils.ts](file:///home/antigravity/Chen-jia-shu/Timeflow/apps/desktop/src/utils.ts) 与 [store.ts](file:///home/antigravity/Chen-jia-shu/Timeflow/packages/mcp-server/src/store.ts)）。**任何新功能严禁把纯 UI 状态塞进 `.md` 文件可见正文**；跨日可追溯元数据（`<!-- id:... -->`、`<!-- from:... -->`、`<!-- ref:... -->`）仅允许作为行尾标准 HTML 注释存在且复制出剪贴板时自动剥离，像 `collapsedDays`、`timelineCustomLabels`、`projectTabOrder` 等纯 UI 状态必须存放在 `settings.json` 中。
>
> **红线 2 — 双端协议一致性**：
> 只要修改了 `daily/*.md` 或 `projects/*.md` 的解析/序列化格式，**必须同步检查 `apps/desktop/src/utils.ts` / `projectUtils.ts` 与 `packages/mcp-server/src/store.ts`**，并运行 `npm run test:mcp` 验证通过。

---

## 四、已踩过的关键坑点与防回退准则

1. **IME 中文输入法光标保护（`syncVersion`）**：
   `EditableLine.tsx` 仅在 `line.syncVersion` 变化（如外部 MCP 更新、回车拆行、程序化修改）时才覆写 DOM `innerHTML`。普通用户输入过程中绝不能递增 `syncVersion`，否则会打断拼音输入法组词或让光标跳回行首。
2. **Windows WebView2 子窗口命令必须 `async`**：
   在 `src-tauri/src/lib.rs` 中凡是创建/操作其他 WebView 窗口或执行阻塞网络/命令的操作（如 `open_appearance_window`、`open_project_window`、`detect_local_coordinates`），**必须声明为 `async`（耗时操作放入 `tauri::async_runtime::spawn_blocking`）**，否则会在 Windows WebView2 上引发死锁或界面假死。
3. **边缘自动贴边与拖拽保护**：
   `spawn_edge_dock_settler` 依赖 Windows `GetAsyncKeyState` 检测鼠标左键释放后再判定是否贴边，且在窗口最大化（`is_maximized`）时完全暂停折叠。修改窗口事件时切勿破坏 `internal_move_until` 防抖保护。
4. **React `useEffect` 一次性异步守卫陷阱（`HeaderGeoClock` 教训）**：
   **严禁**把触发一次性初始化请求的 `state`（如 `attemptedAuto`）放进同一个 `useEffect` 的依赖数组里并在 effect 内立刻 `setAttemptedAuto(true)`——这会立即触发 cleanup 把 `active = false`，丢弃异步结果并让 loading 状态永久卡死（`v2.0.0` 曾因此永久卡在 `定位中…`）。一次性守卫必须使用 `useRef`，并在 `try / finally` 中保证重置 loading 状态。
5. **Windows 桌面端网络请求（CORS & 代理）**：
   WebView2 前端 `fetch` 受 CORS 和混合内容限制，且国内环境下海外 IP 接口不稳定；联网定位应优先走 Rust 原生命令 `detect_local_coordinates`（无 CORS、自动继承 Windows 系统代理、支持 `http://ip-api.com/json/?lang=zh-CN` 中文城市名与多路兜底），前端并发竞速仅作降级兜底。
6. **破坏性操作分级保护**：
   - 待办条目多选/单行删除：高频操作，右键/底栏一键直接删除，并自动 `normalizeLineIndents` 保持多级缩进合法；
   - 顶部长任务标签删除：会删除整份 `projects/<id>.md` 文件，必须在右键菜单内经过一次轻量二次确认；
   - 每日笔记重新提炼覆盖：覆盖前必须将原内容压入撤销栈，确保随时可以「↶ 一键还原」。
7. **禁止在 Tauri v2 Windows WebView2 中使用 HTML5 原生 `draggable` / `onDrag*`（`v2.1.3 → v2.1.4` 教训）**：
   Tauri v2 窗口默认启用原生文件拖放拦截（`dragDropEnabled: true`），会在 Windows WebView2 层吞掉 DOM 的 `dragover`/`drop` 事件，导致 HTML5 `draggable` 在浏览器预览里正常、打包到 Windows 桌面端后彻底失效。**本仓库内任何拖拽交互（大纲调序、周待办拖入长任务、顶部长任务标签调序与拖出成窗）必须统一采用 Pointer Events（`onPointerDown` + `window` `pointermove`/`pointerup`/`pointercancel` + `setPointerCapture` + `getBoundingClientRect` 命中计算 + 悬浮预览层）**。
8. **禁止在 React 19 的 `setState(prev => ...)` 回调内给外部局部变量赋值并同步读取（`v2.1.5` 教训）**：
   React 18/19 会异步批处理并延后执行函数式 updater，若写成 `let newId = ""; mutateLines(prev => { newId = uid(); ... }); if (newId) focusLineEl(newId);`，同步执行到 `if (newId)` 时 updater 尚未运行，`newId` 必为空字符串导致回车新行不跳光标。**必须在调用 `setState` / `mutateLines` 之前提前生成 `const newId = uid()`（或从 `ref.current` 快照计算目标行 ID），并在 `requestAnimationFrame` 中显式设置折叠 `Range` 落焦**。

---

## 五、下一任 Agent 快速接手与发版 SOP

### 5.1 接手新需求前必读的 5 个文件
1. `docs/HANDOFF.md`（本文档）
2. `README.md`
3. `apps/desktop/src/types.ts` & `apps/desktop/src/storage.ts`
4. `apps/desktop/src/App.tsx`（先 `rg` 定位目标模块，避免盲目通读 4000 行）
5. 若涉及文件格式/MCP：`packages/mcp-server/src/store.ts` & `packages/mcp-server/src/index.ts`

### 5.2 本地构建与验证命令
```bash
# 1. 安装依赖
npm ci

# 2. 校验 TypeScript 类型并构建桌面前端
npm run build:web

# 3. 构建并运行 Codex MCP Server 单元测试
npm run test:mcp
```

### 5.3 发版标准流程（云端自动编译 Windows 安装包）
1. 同步更新以下 4 处版本号（保持一致，如 `2.1.5`）：
   - `apps/desktop/src-tauri/tauri.conf.json` (`"version"`)
   - `apps/desktop/src-tauri/Cargo.toml` (`version = "..."`)
   - `apps/desktop/src-tauri/Cargo.lock`（`name = "flownote-desktop"` 下的 `version`）
   - `packages/mcp-server/src/index.ts` (`MCP_VERSION`)
2. 同步补充本文档 `docs/HANDOFF.md` 的版本演进表与 `README.md` 核心特性摘要。
3. 提交代码至 `main` 并打上对应标签（如 `git tag v2.1.5 && git push origin main --tags`）。
4. GitHub Actions（`.github/workflows/build-windows.yml`）会自动在 `windows-latest` 上编译并发布：
   - `Timeflow-Portable-win-x64-vX.Y.Z.zip`（含 `Timeflow.exe`、`flownote-mcp.mjs`、`setup-codex-mcp.ps1`）
   - `Timeflow_X.Y.Z_x64-setup.exe`（NSIS 安装包）
   - `Timeflow_X.Y.Z_x64_en-US.msi`（MSI 安装包）
