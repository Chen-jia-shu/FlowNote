# FlowNote v2.11.4｜正式发布与 Windows 实机验收

**正式 Latest [v2.11.4](https://github.com/Chen-jia-shu/FlowNote/releases/tag/v2.11.4)，2026-12-29。三项交互已实现，候选、用户已安装同字节版本及正式完整便携包均通过验收。**

正式标签与 RC2 指向相同源码提交 `a4c587be2af58308776d15d31cdc2671c4355706`。[正式 Windows CI #124](https://github.com/Chen-jia-shu/FlowNote/actions/runs/52472319113) 全部成功；本页在正式包重新下载、校验与实测后结案。

[候选下载](https://github.com/Chen-jia-shu/FlowNote/releases/tag/v2.11.4-rc.2) · [Windows CI #123](https://github.com/Chen-jia-shu/FlowNote/actions/runs/52467194101) · [已测试提交](https://github.com/Chen-jia-shu/FlowNote/commit/a4c587be2af58308776d15d31cdc2671c4355706)

| 操作 | 实际结果 |
|---|---|
| 编辑文本，选中一段，把指针移到底部 A 色条，再移入色盘 | 色盘展开且保持；悬停本身不改正文，点击颜色作用于原选区；移开、Esc 取消；键盘仍可打开。125% 缩放下已验证常规及窄窗（1360×860、860×760 视口）。加粗等无附加选项的按钮仍靠点击。 |
| 在日常短事务的复选框悬停或右键，选择状态 | 六种状态可点；键盘 ↓ 打开、方向键与 Enter 可选，Esc 不改记录。原有单击循环保留；重启后，选中的状态仍对应同一条的原 ID；普通短事务不产生作业运行记录。 |
| 在白板已有卡片使用「⋯」或右键 →「调整上级笔记」 | 可直接从旧父级改到新父级，再恢复独立；校验原子树、正文、稳定 ID、附件内容的 SHA-256、已有任务关联与位置不变。主窗口与独立窗均走通，重启可读回。自身、后代不可作为父级。 |

**回归验证。** 40 项 MCP 与 132 项桌面测试通过（合计 172），另有 11 项 Rust 测试通过。Windows 完整候选包只在合成资料目录中运行，复验空白日期新增→续写→清空无误报；两实例修改同一行保留冲突副本、安全重试后才提交，修改不同行均保留。未修改现有安装及正式笔记，未回放历史冲突副本。

**交付边界。** 没有把第三方静态扫描的其他建议并入此次改动。NSIS、MSI 和便携包均完成构建与哈希核对；实际启动并进行交互验收的是便携包，未运行覆盖安装。此前 RC2 与用户已安装的同字节包均经过实机复验；正式包另行实机验收。

## 候选 RC2 下载文件校验（SHA-256，历史证据）

- `FlowNote_2.11.4_x64_en-US.msi`：`8adde518830ec666e092a3898685df5f79ae07c4b5150e70fc911ab7569fcc02`
- `FlowNote_2.11.4_x64-setup.exe`：`c07c54b4c0e2c33fba5b4e38e723a7eb7bdf5c23d27a38189ce6e3da05665cbf`
- `FlowNote-Portable-win-x64-v2.11.4-rc.2.zip`：`cd80ed124198546ad9c5871f44c979f1ae006d4711277a51e2b967f8c43eaa3c`
- `SHA256SUMS.txt`：`21373c5fa49e9bf3c50beaece21fed054f15b373bb118aa2213fd280b61c40ca`
- `FlowNote.exe`：`ff395713816a30909b1f7b2034fad77dd3b07be520134d75b4af63ba33e7d85c`

## 正式版下载文件校验（SHA-256）

- `FlowNote_2.11.4_x64_en-US.msi`：`800d78803d2d02b9eba7a807f6157e3af560461e7f2ea7d9581e4fd8d13fbbf3`
- `FlowNote_2.11.4_x64-setup.exe`：`6ec64cfdf7076eca837896a27da378fe2ccefd2aba186ed6f425a61c22653df8`
- `FlowNote-Portable-win-x64-v2.11.4.zip`：`0863abc17805fbd1562978028a46a09bc0f2d358725f8500c036483bc3ddb5f0`
- `SHA256SUMS.txt`：`71543d91c71f69fcb335826016594a359ccec4b85d71f7b604918cad1c48f313`
- `FlowNote.exe`：`ccff45abe7ca123d525cf724a9deefbc626a5d1bb803406915963ff9fe3841c9`

正式 CI 40 MCP + 132 desktop + 11 Rust；主界面与单独窗口来自正式便携包，非开发桥接。NSIS/MSI 已构建及校验，未覆盖安装。正式应用和实际笔记未由验收程序修改。
