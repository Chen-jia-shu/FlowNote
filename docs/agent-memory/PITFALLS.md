# 历史踩坑与防复发档案（PITFALLS）

> 本档案记录 FlowNote 演进中反复出现或代价较高的技术与体验坑点。每次触及相同模块时，必须先对照本清单自检，杜绝「同类问题再踩第二次」。

---

## 坑 1：新增 Tauri 独立悬浮窗「四连漏」（已踩 2 次，现已有守卫）

- **复发记录**：
  - 第 1 次：`v2.8.1` → `v2.8.4`（常用片段 `snippets` 窗口先后暴露：无法跨屏拖动、点击拦断拖动、四角假圆角黑框、缺少缩放手柄）。
  - 第 2 次：`v2.9.0` → `v2.9.1`（灵感池 `inspiration` 窗口复发：无法拖动、无法改变大小、点右上角图标误关主界面、边缘透字重影）。
- **根因**：
  1. 漏在 `apps/desktop/src-tauri/capabilities/default.json` 的 `windows` 数组里授权新窗口 label；
  2. 标题栏只写了 CSS 或 `data-tauri-drag-region`，未配合显式 `getCurrentWindow().startDragging()`（或被外层 `mousedown` 拦断）；
  3. 漏加四边四角 8 方向 `startNativeResize` 手柄，或根容器留透明外边距导致重影与假圆角；
  4. Rust 后端窗口命令（`toggle_maximize_window` / `minimize_window` / `set_always_on_top`）未传 `window_label` 时曾硬编码默认操作 `"main"`，导致子窗点按钮误控主窗。
- **防复发铁律与守卫**：
  - 后端命令默认作用域已永久改为调用方窗口 `caller.label()`；
  - 每次新增独立窗口必须同步通过自动化回归守卫 [`apps/desktop/tests/standalone-windows-guard.test.mjs`](../../apps/desktop/tests/standalone-windows-guard.test.mjs)（`npm run test:all` 自动执行），检查：capabilities 授权、8 方向缩放手柄、标题栏双保险拖动、右上角按钮自作用域、字号缩放联动。

---

## 坑 2：Windows WebView2 中 HTML5 `draggable` 静默失效（已踩 3 次）

- **复发记录**：
  - `v2.1.3` → `v2.1.4`：顶部长任务标签栏拖动调序在 Windows WebView2 无效；
  - `v2.8.3` → `v2.8.4`：左侧边栏长任务拖动排序在 Windows 实机无反应；
  - `v2.8.5`：剪贴板分类与卡片拖动排序。
- **根因**：Windows WebView2 对原生 HTML5 `draggable` / `dragstart` / `drop` 事件链路存在系统级拦截与焦点丢失问题。
- **防复发铁律**：
  - **严禁在桌面端 UI 中使用 HTML5 `draggable` 实现任何排序或卡片拖动**；统一使用 **Pointer Events**（`onPointerDown` / `window pointermove` / `pointerup` + 悬浮幽灵卡片 + 落位指示线）。
  - 本地文件拖入应用（外部资源管理器 → FlowNote）则必须使用 **Tauri v2 原生拖放 API**（`onDragDropEvent`，直接拿本地路径零 Base64 入库，见 `v2.8.6`）。

---

## 坑 3：多行 `<textarea>` 上强行叠加自定义 `SmoothCaret` 光标漂移

- **复发记录**：`v2.8.0` → `v2.8.3` → `v2.8.4`（小窗窄宽度下光标看不清、位置错位）；`v2.8.5`（预览区删字后光标跳回段末）；`v2.8.6`（相邻待办行按 ↑/↓ 光标卡在行首且 → 移不动）。
- **根因**：
  1. 多行 `<textarea>` 的镜像 `div` 测量层在中英混排、中文标点断行、折行图片链接下与浏览器真实排版存在像素误差；
  2. 预览区受控编辑器每次 `onChange` 重跑 `useEffect` 误把选区重置到末尾；
  3. 大纲行 `contentEditable` 在元素外边界产生非法选区，导致方向键卡死。
- **防复发铁律**：
  - 多行笔记/随记 `<textarea>` 一律使用高对比主题色**原生光标**，仅单行大纲 `EditableLine` 保留 `SmoothCaret`；
  - 预览块进入编辑时仅在「首次聚焦」定位光标，编辑过程中绝不重置选区；
  - 大纲跨行方向键切换统一规范化为文本节点内部合法偏移并保留横向列位置。

---

## 坑 4：预览区样式选择器与实际 DOM 脱节（首行缩进踩 2 次）

- **复发记录**：`v2.9.0` 修复「首行缩进」后，`v2.9.1` 用户实测依旧不生效。
- **根因**：CSS 规则写了 `.prose > p`，但 `LiveMarkdownPreview` 实际渲染结构是 `.fn-block-body > p` 以及原地编辑时的 `textarea.fn-block-paragraph-ta`，选择器根本没命中。
- **防复发铁律**：
  - 修改任何预览区/富文本 CSS 前，必须对照 JSX 实际输出层级核对，并检查「预览态 + 原地编辑态 + 图片/公式豁免态」三者同时生效，同时补单测校验 DOM/CSS 规则。

---

## 坑 5：悬停浮层隐形走廊遮挡相邻热区

- **复发记录**：`v2.8.7` 上线同心 6 态扇形后，`v2.9.0` 发现扇形弹出时左侧折叠箭头（`>`）被隐形防误关走廊盖住点不了。
- **根因**：跨缝安全桥（pointer bridge）面积过大，覆盖了行首折叠按钮的点击热区。
- **防复发铁律**：凡做悬停弹出面板 + 跨缝走廊，必须精确扣除相邻高频按钮（折叠箭头、拖拽手柄、待办框）的 `pointer-events` 热区。

---

## 坑 6：父子任务状态联动遗漏入口与台账同步

- **复发记录**：`v2.9.1` 实现了子项全完成 → 父项完成、新增子项 → 父项回运行，但 `v2.9.2` 发现「子项从已完成改回进行中」时父项仍停留在已完成，且 `task-runs.json` 及今日视图快捷切换链路未同步。
- **根因**：状态修改存在多条写入入口（大纲左侧扇形、右侧抽屉、今日视图 `handleCycleProjectLineFromDaily`），rollup 逻辑只接了部分入口或遗漏「已完成 → 进行中/非完成」的逆向重算。
- **防复发铁律**：
  - 状态联动逻辑必须收敛为单一纯函数，在**所有**状态写入入口（大纲、抽屉、独立窗、今日视图）统一调用，并同步落盘 `task-runs.json` 推进历史。

---

## 坑 7：MCP 知识库时序归档的 6 类高频边界问题

- **复发记录**：先后经历 `v2.1.10`、`v2.3.3–v2.3.8`、`v2.7.21`、`v2.8.0`、`v2.8.6`、`v2.9.2` 六轮外部 Codex 实库复核。
- **典型坑点与已落地防线**：
  1. **裸章节号误判日期**：`3.1` / `4.1` 曾被解析为 3 月 1 日 / 4 月 1 日 → 严格要求有效年份或完整日期语境，过滤纯章节号；
  2. **重构/改父标题触发历史假增量**：修改父任务名或调序导致旧已完成行重新冒出 → 引入规范化内容签名与跨日状态隔离；
  3. **同日只改正文不点状态被漏报**：如把「排队中」改为「运行中」但没重选状态 → 文本编辑自动触发同日足迹同步并带 `textEdited` 标记；
  4. **同一作业重复回执与重提覆盖**：同一 job ID 多次回执记出多条成功、或重提覆盖旧号 → 按「作业提交维度」归并轨迹并保留 `continuedFromAttemptId` 重提血缘，严隔不同集群/数组索引；
  5. **勾选态 / 调度态 / 产物态混淆与伪造 0 分钟耗时**：无开始时间直接点完成曾伪造 `start === end` → 三轨解耦，冲突标「待核」，缺起点诚实留空不伪造耗时；
  6. **跨日增量与完整日视图口径不一致 / 同秒游标丢件**：`get_changes_since` 曾漏 `footprints.json` 与 `datedFootprintDates` 且秒级截断可能丢件 → 1:1 对齐日视图、日期唯一 `eventInstanceId`、提供可续读 `nextCursor`；同时更新旧尝试（`previousRunUpdate`）必须同步落盘 `statusHistory`。

---

## 坑 8：Windows 自动更新器、打包与版本号多点同步

- **复发记录**：`v2.7.1`（改名后更新器仍指旧仓库）、`v2.7.3`（`DETACHED_PROCESS` 标志冲突导致脚本未启动）、`v2.7.19`（PowerShell 校验/解压环境不稳定）。
- **防复发铁律**：
  - 更新校验与解压全部由 Rust 原生流式 SHA-256 + 三层解压兜底 + `Unblock-File` 完成，不依赖脆弱外部脚本环境；
  - 每次发版同步核对全部版本位点（`tauri.conf.json`、`Cargo.toml`、`Cargo.lock`、`storage.ts`、`AppearancePopover.tsx`、`packages/mcp-server/src/index.ts`、`apps/desktop/src/releaseNotes.ts`），并保持 `SHA256SUMS.txt` 与便携包/安装包 4 件套齐全。
  - **回收站恢复**必须无损恢复课题/长任务对应的 Time Flow 历史足迹（`v2.7.18` 教训），新增持久化文件必须接入自动备份、目录迁移与外部文件监听（watcher）。

---

## 坑 9：设置面板内硬编码 `px` 宽度导致宽屏/大字号下按钮文字出框

- **复发记录**：`v2.9.4` 新增「笔记时间戳格式」时，按钮组写了固定 `w-[178px]` + 等宽 `grid-cols-3`，用户宽屏字号放大（`uiFontScale > 100%`）搭配楷体后，「年月日时间」「干支年月日」直接撑破按钮框溢出。
- **根因**：设置面板整体宽度（`w-[21rem]`）与所有按钮字号（`text-[0.625rem]`）均采用 `rem` 随 `uiFontScale` 联动放大，唯独部分行内按钮组硬编码了固定 `px` 宽度，放大后容器不动、文字却变宽，且长短文案被等宽列强行平分。
- **防复发铁律与守卫**：
  - 设置面板内凡按钮组容器**严禁使用 `w-[NNNpx]` 固定像素宽度**，一律使用 `flex-1 min-w-0`（长短文案混排用比例列宽如 `grid-cols-[minmax(0,1.45fr)_minmax(0,1.15fr)_minmax(0,0.75fr)]`）或 `rem` 宽度（如 `w-[11.25rem]`）；
  - 已在 `apps/desktop/tests/v280-features.test.mjs` 加入静态回归守卫，且阶段 2 Chromium 实测必须在 **`uiFontScale = 100%` 与 `130%`（宽屏大字号）** 双档位下检查所有按钮 `scrollWidth <= clientWidth + 1`。

