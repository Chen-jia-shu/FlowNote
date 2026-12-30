# FlowNote v2.13.0｜正式验收与使用入口

**正式发布时间：2026-12-30 16:48:07 北京时间** · [GitHub Release](https://github.com/Chen-jia-shu/FlowNote/releases/tag/v2.13.0) · [Windows 便携版](https://github.com/Chen-jia-shu/FlowNote/releases/download/v2.13.0/FlowNote-Portable-win-x64-v2.13.0.zip)

| 你想做什么 | 入口与实际行为 |
| --- | --- |
| 只看当前正在做的任务 | 进入任一长任务 → **大纲 → 状态 → 进行中**。范围可切本课题全部长任务。待推进只含未开始与失败/阻塞；排队独立。灰色「上级」交代脉络，不计入匹配数。点击事项回原处编辑或看作业历史。 |
| 看某天是否留有记录 | 顶部迷你月历。便签、每日笔记、实际课题足迹任一来源有记录即一颗点；悬停看来源，不把排队或持续计算填满整月，不把迁移当作新完成。 |
| 回到刚才读的位置 | 普通切换日期、任务或笔记后，回到相同页面依段落和滚动位置恢复；记忆手动选择的阅读模式。搜索命中与显式导航优先，不移动输入光标。 |

## 如何验证

- 代码与正式标签：`4240efa2904bb22cb2586d066e5968d58aed33ac`；[候选构建 #132](https://github.com/Chen-jia-shu/FlowNote/actions/runs/52713342628)，[正式构建 #133](https://github.com/Chen-jia-shu/FlowNote/actions/runs/52714518582)。两次的 Windows EXE 与内置 MCP 均从各自下载的便携包单独运行，不拿 Web 预览替代。
- 自动化：每次 43 个 MCP + 147 个桌面 JavaScript 测试，合计 190；TypeScript 与 Vite 生产构建成功；Windows Rust 11 项通过、0 失败。
- 新功能：真实宽窗 1520 和窄窗 720，125% DPI。用方向键选择，切当前任务/课题，看同名不同 ID、父行不重复计数、排队独立、点击回原行；筛选视图按撤销/删除不会修改隐藏行。日历实测仅便签、仅每日笔记、仅课题记录、三者同日和空日。70 源行附近的 2600 px，切出、切回、重启后均恢复 2600 px。合成库 9 个业务文件前后 SHA-256 不变。
- 上一版防回退：白板挂接/解除/子树/撤销、Esc 保存和锁文件重试；搜索回结果列表；同文不同 ID 的旧日批量搬运，目标锁/来源锁重试不重复；独立窗控件、同卡并发；父项勾选、移动归属和 MCP 作业历史的失败/重交均保真；MCP 增量回执不重复。
- 文件核验：以下正式资产从本次 Release 重新下载，对照 GitHub 摘要和 `SHA256SUMS.txt`。便携 EXE 实跑；Setup/MSI 仅核对完整性，未覆盖安装。未修改用户现有安装、配置或实际笔记。正式 ZIP 与候选 ZIP 由不同构建生成，勿混用哈希。

| 正式资产 | SHA-256 |
| --- | --- |
| `FlowNote_2.13.0_x64_en-US.msi` | `cdd41ceaa4d7eabe2e55f21876a52b4c3f40541612e9e02b78e2ebe4065ae176` |
| `FlowNote_2.13.0_x64-setup.exe` | `2eee08ec0ea2223cecfc0c9e54e6c6d58009787e11fa3ffb10664ca8ddf03c0d` |
| `FlowNote-Portable-win-x64-v2.13.0.zip` | `3c191d29fa6489bcf608ed791343a3db0a95803968215080174aa1d611337eb9` |
| `SHA256SUMS.txt` | `240755ce2eb7871dfa3108712af00b5d70b343abf8c85618cc9365da2241832d` |

正式便携包内 `FlowNote.exe`：`7ea767ff8c3b4dc4c8632fffe51d1fcc7489de5c08dcc58cc1a3d85b1ec53680`。
