# FlowNote v2.9.9 · 通用阶段性记录（正式版）

- 同日误点后回退、同日改名回到原文不会冒充新的时间流推进；阶段快照与操作流水分开。
- 手动父子联动同步既有手动状态观察，独立作业回执不被普通勾选覆盖。普通学习、写作、会议、笔记按用户确认及内容记录即可，不增加必填或点击。
- 移动沿用稳定行 ID 及原历史，复制是新行；独立窗记录移交。行离开工作台通过现有日桶/增量事件表示，不等同实际计算取消或结果撤回。
- 归档 Agent：读取 get_project、get_day_full 和 get_changes_since 的 version/eventInstanceId、migrations 与 lifecycle。只将独立作业回执计为成功/验收；用户确认的普通事项按手动阶段记录。不要根据标题、迁移、误点或恢复计新成果。已有旧日志原样保留，不凭空回填缺失状态或重新引入已删除材料。
- 升级前关闭旧版桌面窗口及旧 MCP 实例，保留原数据目录与备份；测试未覆盖正式数据。

**隔离验收通过（2026-12-26）**：`npm run test:all` 全通过，MCP 36/36、桌面 70/70（合计 106/106），TypeScript/Vite 构建通过；候选提交 `872a83420e9528eac87dee1a43a42353d0011250`、源码树 `887145a22720aa67615179370dd654e382fe4e0c` 对应 [Windows CI #99](https://github.com/Chen-jia-shu/FlowNote/actions/runs/51892582647) 成功，Rust 单元测试、MSI/NSIS 及便携包构建、候选校验表与 3 个二进制分发包 SHA-256 核验通过。合成库上的真实 Windows 打包程序与自带 MCP 通过 9/9 项原生交互，包括父子状态、独立证据保护、净零、改名、独立窗迁移、删除及重启持久化；未读写正式工作数据。旧版本缺失的中间历史不自动补造；任务删除不等同外部事实撤销。

**正式发布结案（2026-12-26）**：用户批准后以 tag `v2.9.9` 指向 `8499e7da1ef36ed8b65b058d3cf0cd68d60a314d`（候选后仅更新 5 个验收文档、构建源码完全一致）。[正式 CI #100](https://github.com/Chen-jia-shu/FlowNote/actions/runs/51894816139) 成功；从发布页下载的 4 个资产与 GitHub SHA-256 摘要全部相符，清单内 3 个分发包逐一校验通过。正式便携包 EXE 版本 2.9.9，因重建产生不同二进制哈希，另以正式包重新执行 9/9 Windows 原生/MCP 隔离验收，0 失败；自带 MCP、启动脚本、WebView2Loader 与候选逐字节相同。已确认发布页为 [v2.9.9](https://github.com/Chen-jia-shu/FlowNote/releases/tag/v2.9.9) Latest。正式程序、数据及剪贴板未被测试修改。

### 分发资产

| 正式资产 | SHA-256 |
|---|---|
| [FlowNote-Portable-win-x64-v2.9.9.zip](https://github.com/Chen-jia-shu/FlowNote/releases/download/v2.9.9/FlowNote-Portable-win-x64-v2.9.9.zip) | `9f116e4c7782700fadd440a21022dc5b6a8687d5e2c1bb9fbc79b994f4f2d3df` |
| [FlowNote_2.9.9_x64-setup.exe](https://github.com/Chen-jia-shu/FlowNote/releases/download/v2.9.9/FlowNote_2.9.9_x64-setup.exe) | `ebed8a4b01a56aae21d455af6b039b7c0772d4690ab827431f7eec80bd6bc272` |
| [FlowNote_2.9.9_x64_en-US.msi](https://github.com/Chen-jia-shu/FlowNote/releases/download/v2.9.9/FlowNote_2.9.9_x64_en-US.msi) | `48c85acb2d311dd5aef129cfdc4ad690d7074ad0fb7b56b399dece1bfa541ef2` |
| [SHA256SUMS.txt](https://github.com/Chen-jia-shu/FlowNote/releases/download/v2.9.9/SHA256SUMS.txt) | `13a96404291babfc19bbf1401187091dc31f0f333821cf287989c11930f95c61` |


