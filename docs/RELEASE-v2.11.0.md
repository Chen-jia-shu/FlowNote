# FlowNote `v2.11.0` 正式发布记录

- **正式标签**：[`v2.11.0`](https://github.com/Chen-jia-shu/FlowNote/releases/tag/v2.11.0)（GitHub `releases/latest`，非预发布、非草稿）
- **标签提交 SHA**：`e083b1dec679e98c41406d4d38d3d3903005671d`
- **发布时间**：`2026-12-28`（UTC+08:00）
- **构建与发布 CI**：
  - 候选测试包构建（仅 Artifact）：[Actions #52282974854](https://github.com/Chen-jia-shu/FlowNote/actions/runs/52282974854)（成功）
  - 正式版发布构建：[Actions #52290337747](https://github.com/Chen-jia-shu/FlowNote/actions/runs/52290337747)（3m50s，全部步骤通过，含 Windows CI 内 `cargo test --lib`）

---

## 一、核心更新摘要（大小窗全局布局与视觉和谐重整）

1. **三级纯净表面与去套娃**：将 `TopicSwimlanePool` 从课题抬头卡片完全解耦（消除多余套娃边框），主画布 `12–14px` → 单层卡片 `10px` → 控件 `6px` 同心圆角。
2. **严格双字体分工**：UI 骨架（顶栏、侧栏、按钮、徽标、计数）统一采用现代 UI 无衬线字体（`--fn-font-chrome`）+ `tabular-nums` 等宽数字；正文、标题、随记与白板卡片保留用户所选书卷/楷体字体（`--fn-font-content`）及 `Ctrl+滚轮` 三分区阅读缩放。
3. **小窗高密度便签态（`< 560px`）**：自动模式融合单行 `36px` 顶栏导航（保留手动 `topbar` 偏好）；课题看板低频操作收纳进 `整理 ▾` 弹窗；泳道在窄窗自动全宽纵向堆叠，标题与卡片零截断；分段舞台标签自动切换精简短词（`看板 | 白板 | 手记`）。
4. **宽屏黄金比例工作台（`>= 1024px`）**：课题/任务抬头压缩为单行右侧 `144px` 紧凑分段进度条；宽泳道（`>= 560px`）自动切换为响应式多列网格并支持二维网格指针拖拽排序；泳道未手动定制高度时按内容自然伸缩；`Time Flow`、长任务大纲与手记启用居中 `max 54rem` 黄金阅读版心。
5. **分段舞台切换与满屏白板**：课题与长任务页新增「任务看板/任务大纲 | 白板 | 手记 + 分屏」，按项目记忆；切到白板独享全高画布（`630px` @ `860px` 视口）；搜索跳转、行跳转与汇总总结自动路由至对应舞台。
6. **上下文顶栏、按需悬浮格式胶囊与单一同步微点**：周切换箭头仅在 `Time Flow` 页面显示，其余页面展示上下文位置胶囊；底部格式栏改为仅在聚焦大纲/笔记编辑区时浮出的 `.fn-format-capsule`，失焦或切页自动收起零占地（保留 `v2910-search.test.mjs` 全部防裁剪 CSS 契约）；合并左下与右下重复的 `已保存` 为侧栏单一静默同步状态微点。独立项目/课题窗口顶栏风格同步统一。

---

## 二、发布资产与校验核对

全部 4 项正式资产均已下载并与 GitHub Release API `digest` 及 `SHA256SUMS.txt` 逐一核验一致：

| 文件名 | 大小（bytes） | SHA-256 |
|---|---|---|
| `FlowNote-Portable-win-x64-v2.11.0.zip` | `7642579` | `0894a28f5c16305ef7ba25f3cc3fc76eb4280f7445b10c8107651774c1fbbd03` |
| `FlowNote_2.11.0_x64-setup.exe` | `6268664` | `055bab4127327f54342f00d207a036d58f158a89eb267c6727a31cced3c92cb0` |
| `FlowNote_2.11.0_x64_en-US.msi` | `7536640` | `59b61fbcdb243af8bd2e72fc9e9de7cc6e28a3b8e92331a8a75c2fb8407fd9a2` |
| `SHA256SUMS.txt` | `299` | `4f21d85d69d7ede58a1fdce060935cbe86b8807954a5b358e3c4ec078ee52f8b` |

- 解压正式便携包验证包含 `FlowNote.exe`、`WebView2Loader.dll`、`flownote-mcp.mjs`、`setup-codex-mcp.ps1`；
- 内置 `flownote-mcp.mjs` 版本确认 `MCP_VERSION = "2.11.0"`，SHA-256 为 `7239223090abb2638df216fec84c0d02d83d7c1753d564c30dffa60c2e090f72`。

---

## 三、自动化与实测边界说明

- **已验证**：
  - `npm run test:all`：**141 / 141 全绿**（MCP **40/40** + `tsc && vite build` 零错误 + 桌面端 **101/101**，含新增 `v211-layout-harmony.test.mjs`、`standalone-windows-guard.test.mjs` 与 `v2910-search.test.mjs`）；
  - Playwright 无头 Chromium 核验宽屏 `1360×860`（浅/深色）、窄窗 `410×760`（单层 `36px` 顶栏、全宽堆叠泳道、`整理 ▾` 弹窗）与极窄 `375×740 @ 130%` 缩放（向上调色板零裁剪、零横向溢出、应用控制台 0 报错）；
  - 候选 CI 与正式 CI 内 Rust 单元测试及全部打包步骤通过。
- **未在本次会话实测项（用户已明确确认直接正式发布）**：
  - Windows 真机 WebView2 GUI 手工点击、无边框原生拖拽/八向缩放手感、独立项目/课题窗口联动及 Setup/MSI 安装升级流程。后续若在 Windows 实机使用中发现任何视觉/交互微调点，可直接反馈快速迭代修补。
