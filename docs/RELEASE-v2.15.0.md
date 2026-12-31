# FlowNote v2.15.0 正式验收

- 发布：[v2.15.0](https://github.com/Chen-jia-shu/FlowNote/releases/tag/v2.15.0)
- 标签对应提交：`c4dbb0e66254e207076c67e10d53a261e76ef015`
- [候选 Windows CI #136](https://github.com/Chen-jia-shu/FlowNote/actions/runs/52905739197)；[正式 Windows CI #137](https://github.com/Chen-jia-shu/FlowNote/actions/runs/52906735424)

## 更新内容

1. 课题侧栏长任务可在本组置顶、取消置顶、调整置顶顺序。普通任务可在“设置 → 导航与窗口 → 侧栏任务排序”选择最近打开；手动原顺序独立保留。悬停、折叠、搜索预览不计打开。置顶按稳定任务 ID 保存，迁组后只在新组生效，归档项不出现在活动列表。
2. 归档与统计不再把普通路径和编号说明误作待办；勾选项与有明确状态的旧任务仍计数，说明和父级结构仍保留。
3. 撤回的运行事件返回空当前状态，保留旧状态、身份和版本，不影响同一任务的新运行。不会改写外部消费者已保存的历史文本。

## 验收

- 本地 `npm run test:all`：MCP 45、桌面 155，TypeScript/Vite 构建通过；正式 Windows CI Rust 11 项通过。
- 候选和正式便携包分别在独立合成工作区执行：56 项 Windows WebView2 新功能断言、18 项随包 MCP 断言、10 道历史原生/MCP 门禁全部通过。覆盖宽窄窗、重启保留、跨组、搜索预览、归档分类、撤回与新运行、历史作业、白板、搜索、迁移、锁保护及并发。
- 初次候选验收脚本漏展开设置折叠项；修正脚本后完整重跑通过，未改候选代码。正式笔记与已安装程序未被验收覆盖。
- 正式资产从 GitHub 重新下载并核对 SHA256；便携 EXE SHA256：`010849edbcfae2e6a18e58c82249419d1f2ff4c57043e8242d4ead59f4673009`。

| 正式资产 | SHA256 |
|---|---|
| FlowNote-Portable-win-x64-v2.15.0.zip | `00fca2ffa0c45cc390c97733d04affe261b171bc05de91da5c577e75aa412a97` |
| FlowNote_2.15.0_x64-setup.exe | `ee22760075676da1cd89e1520bc4c4323f02c596ab1ed0fcf4da1f02f0fbb4da` |
| FlowNote_2.15.0_x64_en-US.msi | `0fbd1d65f8df5d0bf09177c4fcf0dbfbc661ffc54b482323c659c94436ab1` |

安装器仅校验完整性，未覆盖现有安装。真实用户笔记不作为测试数据。
