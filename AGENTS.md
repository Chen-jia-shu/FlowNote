# FlowNote 工程与发布铁律（AGENTS.md）

> **最高红线（严禁违反）**：
> **每次的更新内容都必须经过实际的测试，确认没有任何问题后才能正式发布（GitHub Release / 正式版 `v*` Tag）。严禁做出未经实测、带有明显缺陷的更新。**

---

## 一、发布前强制两阶段测试闸门

任何功能新增、交互改动或 Bug 修复，在正式发布前必须完整通过以下两阶段验证，缺一不可：

### 阶段 1：自动化构建与回归守卫（100% 通过）
每次提交和发布前必须运行完整校验命令：
```bash
npm run test:all
```
包含：
1. `npm run test:mcp` — Codex MCP 服务端全部单元测试；
2. `npm run build:web` — 桌面端 TypeScript 类型检查与 Vite 生产构建；
3. `npm run test:desktop` — 桌面端全部单元测试，包含强制的**独立窗口回归守卫**（`apps/desktop/tests/standalone-windows-guard.test.mjs`）。

> **新增功能必须同步补测**：不得只写业务代码不写测试。凡涉及新数据结构、状态流转、快捷键、窗口能力或文件持久化的改动，必须补齐对应自动化用例。

### 阶段 2：真实交互实测（核心路径逐项走通）
自动化测试只能兜底逻辑与配置，**不能替代真实界面与 Windows 桌面交互测试**。

1. **凡涉及独立窗口（`appearance` / `proj-*` / `snippets` / `inspiration` 或任何新增窗口），必须逐项核验**：
   - `apps/desktop/src-tauri/capabilities/default.json` 的 `windows` 数组已授权该窗口 label，且所需窗口权限齐全；
   - 标题栏支持原生跨屏拖动（`data-tauri-drag-region` + `getCurrentWindow().startDragging()`）；
   - 四边四角支持原生缩放（`startNativeResize`），根容器贴边无多余透明外框、无异常透字重影；
   - 右上角按钮（置顶、最小化、最大化/还原、关闭）**全部仅作用于该窗口自身**，绝不影响主窗口；
   - 主窗口最小化/隐藏时，独立悬浮窗行为符合设计预期，跨窗口数据与事件同步正常。
2. **凡涉及核心业务流（如灵感池、随记、长任务状态、大纲编辑、转移、导出、AI/MCP 同步）**：
   - 必须走通「新建 → 编辑 → 状态变更/归属/提醒 → 刷新/重启持久化 → 跳转联动」完整闭环；
   - 不得只做静态代码审查就宣称可用。
3. **无 Windows 真机时的先测后发流程**：
   - 若当前操作环境（如 Linux 云端 VM）无法直接启动 Windows GUI：
     - 必须先运行全部自动化测试 + 真实前端页面/组件交互检查；
     - **先产出测试构建包**（通过 GitHub Actions `workflow_dispatch` 不填 `release_tag` 仅上传 Artifact，或发布为 `prerelease` 测试包，**不触发正式版自动更新弹窗**）；
     - 等真机实测全部通过、用户明确确认无误后，再打正式 `vX.Y.Z` Tag 发布正式 Release。
   - **禁止**在未经真机实测的情况下，擅自推送带有未验证 GUI/窗口改动的正式版 Release。

---

## 二、桌面端关键工程约束（不可违背）

- **WebView2 拖拽**：禁止在 WebView2 内依赖 HTML5 `draggable`，统一使用 Pointer Events 或 Tauri 原生窗口拖拽 API。
- **已完成待办样式**：禁止为已完成任务添加删除线（`line-through`）。
- **后端窗口命令防呆**：`toggle_maximize_window`、`minimize_window`、`set_always_on_top` 等 Tauri 命令在未显式指定 `window_label` 时，必须默认作用于调用方窗口 `caller.label()`，禁止硬编码默认操作 `"main"`。
- **数据安全**：任何新增持久化文件（如 `.flownote/*.json`）必须同步接入自动备份、数据目录迁移与外部文件监听（watcher）。

---

## 三、Agent 永久记忆维护规范（`docs/agent-memory/`）

为避免跨会话失忆、偏好漂移与重复踩坑，仓库内设有 Agent 永久记忆库 [`docs/agent-memory/INDEX.md`](docs/agent-memory/INDEX.md)，由 Agent 自主整理与维护：

1. **会话开始必读**：设计方案或修改代码前，先读取 `docs/agent-memory/INDEX.md`、`PREFERENCES.md`、`PITFALLS.md`，必要时查阅近期 `timeline/YYYY-MM-DD.md` 与 `ROADMAP.md`。
2. **对话/迭代同步沉淀**：每次重要讨论、功能落地或发版后，按北京时间（UTC+08:00）更新对应的 `docs/agent-memory/timeline/YYYY-MM-DD.md` 并刷新 `INDEX.md` 时间线索引；若提炼出新偏好、新踩坑教训或新方案进展，同步更新 `PREFERENCES.md`、`PITFALLS.md` 或 `ROADMAP.md`。
3. **提炼而非流水账**：记录「用户目标、选型理由、踩坑根因与防复发规则」，确保后续 Agent 在几秒内就能完整接续上下文。


4. **发布结案与唯一稳定基线**：每次候选转正式后，读取 GitHub Releases/latest 和实际 tag/SHA，补充自动化、Windows 原生隔离、CI/资产验收及未验证项；同步 INDEX 与 ROADMAP。候选不得写为正式，历史候选记录追加结论而非覆盖。用户的私人材料、目录及片段不进入仓库。
5. **通用阶段状态契约**：FlowNote 不是实时作业监控或操作流水账。零额外点击、必填、弹窗和例行核验；以稳定行 ID 和阶段净状态去重，普通任务人工确认可记录，实际外部回执/产物验收另有独立证据。改名、迁移、删除、恢复不得制造新成果或抹去已验收事实；已删除内容不得通过旧备份自动引回工作台。归档按 occurredDate、eventInstanceId/version、迁移血缘增量合并；归档截点后的更正作可溯源修订，不伪造缺失历史。
