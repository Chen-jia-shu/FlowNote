# FlowNote v2.10.1 ｜ 白板增量同步统一与作业/历史足迹隔离校准

[开发时间线](agent-memory/timeline/2026-12-28.md) · [上一版白板说明](RELEASE-v2.10.0.md)

## 一、本次修复与增强

1. **P0 — 白板单项目读取与增量全文只读出口统一**
   - `get_project` 与 `get_changes_since`（`summary_only=false`）统一经过同一只读白板解析与呈现管线（`presentProjectContent`），主笔记正文、活跃子笔记与已保存总结笔记各输出一次，未保存的实时概览占位不自动转为正文。
   - 默认增量与单读输出不再包含原始 `boardV1=` 令牌、可解码的原始编码、已归档卡片正文或仅存在于归档卡片中的附件路径；父卡归档而子卡活跃时按桌面端规则保留活跃子卡，不带出隐藏父卡内容。
   - 当 `boardV1` 元数据损坏时返回项目 ID 与明确只读告警，不回传原始编码，不将空数据写回原文件；所有只读查询前后磁盘项目文件逐字节不变。
2. **P1-1 — 调度依赖参数与带计量单位数值不再误计为新提交作业**
   - 解析作业编号前屏蔽调度依赖表达式（如 `#SBATCH --dependency=afterok:...`、`afterany`、多依赖、`-d`、`depend=`）、常见数值选项与带计量单位数值（含可选空格的 `维`、`次`、`态` 等），同时保留显式提交回执（`Submitted batch job`、`JobID`）与计算上下文中的裸作业号；同一行同时含新提交回执与前置依赖引用时仅提取新提交编号。
   - 读取既有台账时对无独立调度回执的旧界面勾选引用记录按原行语义重分类，教程示例行保留学习完成足迹且不再计入已登记作业数，其他项目中的同号真实作业不受影响。
3. **P1-2 — 历史日视图日末截止隔离与单次「待核」提示**
   - `get_day_full` / `getDayProjectFootprints` 对勾选态、调度运行态、产物态与冲突判定统一以目标日末（`<= date`）为截止，次日完成勾选不再回染前一日历史记录；缺少历史勾选时间戳的旧快照返回未知勾选态并另附当前实时状态供详情参考。
   - 统一原因码与展示层前缀去重，「待核」在同一提示行中仅输出一次。
4. **P2 — 白板卡片级增量摘要 `changedCards` 与关联待办溯源**
   - `get_changes_since`（`summary_only=true`）在项目条目上新增可选 `changedCards`（稳定卡 ID、卡片类型、父卡、关联待办、变更类型 `added/updated/archived/restored`、版本号与正文 SHA-256）及 `boardLayoutChanged` / `boardLayoutOnly` 标识：纯拖动坐标不产生科研进度事件；修改单张子卡仅标识该卡；归档发出不含正文的撤回信号；从 `v2.10.0` 索引平滑升级不重复导入未改动的旧白板项目。
   - 白板卡片关联待办在正文与增量元数据中输出关联 ID、来源（直接关联 / 跨项目迁移唯一匹配）与当前状态；未匹配或重号消歧失败时标记「关联待核」且不自动推断完成。

## 二、MCP 固定入口同步提示

若使用固定路径的独立 MCP 入口（`<数据目录>/mcp/flownote-mcp.mjs`），解压新版便携包后可运行包内 `setup-codex-mcp.ps1`（或启动新版桌面端自动同步），随后通过 `get_server_info` 确认返回版本为 `2.10.1`。

## 三、2026-12-28 正式发布验收

- **构建与发布基线**：[正式构建 #110](https://github.com/Chen-jia-shu/FlowNote/actions/runs/52235424118) 成功；GitHub `releases/latest` 指向 [v2.10.1](https://github.com/Chen-jia-shu/FlowNote/releases/tag/v2.10.1)（`prerelease: false`、`draft: false`），标签固定于提交 [`c532745`](https://github.com/Chen-jia-shu/FlowNote/commit/c532745e6dc3a0e6a14bd4b83b90df998539d05a)。
- **自动化与隔离验收**：`npm run test:all` 共 **135 项测试全绿**（MCP 40 项含新增 P0/P1-1/P1-2/P2 隔离与跨进程 stdio 回归、桌面端 95 项含独立窗守卫与 `outlineJobId` 依赖/单位隔离单测、TypeScript 与 Vite 生产构建、Windows CI 内 Rust 单元测试 `cargo test --lib` 及 Chromium DOM 零报错核验）。
- **资产与摘要校验**：四份正式发布资产全部下载并与 GitHub API `digest` 及 `SHA256SUMS.txt` 逐一核对一致；解压正式便携包实测内置 `flownote-mcp.mjs` 启动后 `get_server_info` 返回 `2.10.1`（`FlowNote.exe` SHA-256 为 `30d890ceb7feb59b0bba4b2bd592668684251ec419f08c050741d72adbb22957`，`flownote-mcp.mjs` SHA-256 为 `889441d87f1d6288cc49717e9ada52f736d117492634f30052d222a4755fc275`）。
- **未验证边界说明**：本轮在云端 Linux 环境与 Windows CI 构建验证，未执行 Windows 真机 GUI 手工点击或 Setup/MSI 安装器向导安装，未触碰或替换用户本机程序与个人资料库。

### 正式包 SHA-256

~~~
b02140d3cefb3362af01d1b4072d3ab0a95e5e84dc8d88fae120ba63e6bd3463  FlowNote_2.10.1_x64_en-US.msi
004abea4ad4f158aeed572a6f357e555d7e31323fb641475d52e3d0e72d2e726  FlowNote_2.10.1_x64-setup.exe
3fb0fc28958d7e7be6ca08306b2346f2866e594740c2fdd7f262af9c1e807d96  FlowNote-Portable-win-x64-v2.10.1.zip
~~~

