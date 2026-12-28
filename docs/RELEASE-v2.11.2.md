# v2.11.2｜正式发布与验收
正式 Latest v2.11.2（非草稿、非预发布；2026-12-28 22:43 北京时间发布）。候选重点：真实冲突按原失败快照重试而非当前预览；移动前解析绝对日程并保存与日期措辞绑定的锚定元数据；全局字体使用同一个可调中文/拉丁字族。

本地第一轮全量自动化：MCP 40 项、桌面 118 项全部通过，TypeScript / Vite 成功。Windows CI 构建及候选原生 GUI 验收待补。正式发布前需独立验证。

候选 1（ea10bf1 / 52313703556）Windows 原生发现：真正的冲突解除并已写盘时，文件监听改变显示对象会让旧横幅继续停留；从双实例首次创建 settings.json 的真实竞争中，主窗新字体未落盘导致新独立窗读旧设置。第二候选补齐这两条状态/设置回归守卫。未发布候选 1。

## 最终发布闸门与独立实机结果
- 通过的候选 2 与正式 tag 均指向同一提交 64dc0b46009f9765ab6ead123444f43c3fa86c2c；main 从 33fa526 无覆盖快进。
- 全量 npm 校验：MCP 40/40、Desktop 119/119（159 项全部通过）；TypeScript/Vite 成功。
- [候选 CI #52315692619](https://github.com/Chen-jia-shu/FlowNote/actions/runs/52315692619) 与 [正式 CI #52317316891](https://github.com/Chen-jia-shu/FlowNote/actions/runs/52317316891) 均成功，包括 Rust 单元测试及 Windows 安装/便携构建。
- 候选实际 Windows x64 WebView2，125% DPI，真实 EXE 隔离库：空白日停顿续写、清空再写、绝对日程迁移后重启、目标拒写保留源/无虚假审计、同条待办真实冲突和恢复、不同条并发合并、CRLF 及外部删除保护均通过；设置实时切换与落盘、真实 glyph（KaiTi/Times New Roman → FangSong/Arial）、侧栏/任务卡/统计/设置预览/白板/搜索/独立窗，540×756 窄窗、约1480×931 宽窗、2048×1104 最大化均通过。
- 正式发布包 EXE 字节与候选构建不同，额外启动正式包重复空日/跨日失败保护/同条冲突保留及真正重试写盘/不同条合并/字体双配置/独立窗新开与已开实时更新/重启持久化和窄窗，全部通过。
- [正式版](https://github.com/Chen-jia-shu/FlowNote/releases/tag/v2.11.2) 与 releases/latest 已核验一致；EXE 与内置 MCP 版本均 2.11.2。三个分发包同时核对 SHA256SUMS.txt；四项资产全部与 GitHub API digest 完全一致。
- 未安装 Setup/MSI、未操作用户生产资料；安装包仅做构建及哈希验收。跨日拖拽、批量发送的独立 GUI 入口未逐一复点，系统通知未等到触发。极窄窗且编辑格式胶囊聚焦时横幅可能暂被遮挡，退出编辑/键盘可继续恢复；记录观察，勿误报全部边界已覆盖。
| 正式资产 | SHA-256 |
|---|---|
| FlowNote-Portable-win-x64-v2.11.2.zip | `90953de415f0c0e62bb4f71b86f6d5a39403c1aefc753e65f77956a82e6050b3` |
| FlowNote_2.11.2_x64-setup.exe | `268f742f237915c102199bcbc1d82058cb761518bb93bf3ed709d7bd6689e63f` |
| FlowNote_2.11.2_x64_en-US.msi | `0957a08a83b3c8e55daa7866904088794e1de473af732f0ddbc08821b16ac33a` |
| SHA256SUMS.txt | `2994b60c839f8cdcc7437d2d9a8ee6961823c42204f39fb8a5de56b5eefa5774` |
