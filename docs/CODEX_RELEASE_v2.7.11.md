# FlowNote v2.7.11 交接：课题内长任务分类与「潮迹」图标

> 面向接手此模块的开发者与 agent。范围是 v2.7.10 → v2.7.11；后续版本请以各自代码和测试为准。

- **入口**：打开一项「课题」，查看「长任务分类」。打开单条长任务的编辑页面，不会看到这块看板。
- **证据**：[正式发布](https://github.com/Chen-jia-shu/FlowNote/releases/tag/v2.7.11) · [代码差异](https://github.com/Chen-jia-shu/FlowNote/compare/v2.7.10...v2.7.11) · [Windows 构建](https://github.com/Chen-jia-shu/FlowNote/actions/runs/48048470402)
- **发布源码**：`d7c7279283b4c5698da50198e6146b9bcc144a05`。本报告是发布后补写的文档，不改变这个标签或已发安装包。

## 1. 原问题 → 修复 → 预期行为

| v2.7.10 的问题或缺口 | v2.7.11 的改变 | 怎么确认 |
| --- | --- | --- |
| 「队列」听起来像待办排队；用户需要按推进节奏组织长任务 | 界面改叫「分类」。无有效旧布局的课题默认显示「最活跃任务」「一般活跃任务」「待启动」，按任务里的证据归类，不靠标题或主观推断。 | 用持续推进、只在近期推进、近期无记录三组测试任务确认分栏。 |
| 活跃度分类和完成进度容易混为一谈 | 顶部「按进度」仍有「全部／推进中／待启动／高进度」。它只改变可见卡片；「推进置顶」只重排各分类内部，不改归属。 | 切换筛选后再回「全部」。同一张卡仍在原分类；高进度的判定仍是待办完成率 ≥60%。 |
| 卡片在长列表里难拖，跨分类有时放不进去 | 用 Pointer Events 替代 HTML 原生拖放。抓住卡片或六点手柄，可在同列排序、跨列移动，并在视口左右和列体上下边缘自动滚动。点击手柄也可用菜单移动，不必拖拽。 | 从长列底部开始拖，滚到屏幕外的目标列或列底；松手确认插入点，按 Esc 应取消。 |
| 小按钮难点，「移出」看不出是移出分类还是移出课题 | 放大卡片操作区，将移动入口和「更换任务颜色」做成独立控件。卡片上不再提供含糊的「移出」；课题成员管理仍是另一项操作。 | 点换色不会打开任务、开始拖拽或改变课题归属；在手柄菜单中可明确选目标分类。 |
| 不能按工作区宽度直接调整列，窄窗容易挤压 | 列侧边有宽度手柄，支持拖动、左右方向键微调、双击或 Home 复位。保留「横向全展／横向滚动」两种预设，实际是否出现横滚由窗口与列宽共同决定。 | 调宽一列再缩窗，内容不被挤到最小宽度以下；放大窗口后空间足够即取消横滚。 |
| 课题组配色选择偏少 | 保留原 6 色，新增钴蓝、丹橘、莓果红、春芽绿、亚麻棕、云母灰。课题页和右键菜单共用带色名与选中态的选择器；已保存的非预设色照常显示。 | 先打开配色不作选择，确认旧颜色不变；选新色后核对课题标记。 |
| 应用图标视觉重心偏斜，小尺寸看不清 | 更新为居中的「潮迹」：水流保留曲线，底部横线保持水平。16 px 使用独立光学校正图稿，不是把大图直接缩小。同步更新 Windows 图标资源和网页 favicon。 | 检查 16/24/32 px 图标与大图；交互验收时再看 Windows 任务栏和托盘。 |

## 2. 自动分类规则与兼容边界

按**本地日历日**计数，同一天多条记录只计一天。近 7 天含今天和前 6 天，近 28 天含今天和前 27 天。按下表顺序判定：

| 分类 | 可复现的判定 |
| --- | --- |
| 最活跃任务（`sustained`） | 近 28 天至少 3 个不同推进日，窗口内首尾相隔至少 7 天，且近 7 天有推进。例：离今天 0、3、8 天各有一条有效记录。 |
| 一般活跃任务（`recent`） | 近 7 天有推进，但不满足最活跃条件。例：仅 2 天前有有效记录。 |
| 待启动（`quiet`） | 近 7 天未见有效推进。既可能是刚创建，也可能是旧任务暂时停了；不等于任务从未启动、未完成或已取消。 |

- 证据来自非空进展手记、待办的开始／完成时间、任务创建日之后新增的有内容条目、随记时间和符合条件的每日足迹。仅创建任务、初始大纲、空日志、只改任务名引起的任务更新时间、未来或无效日期，不作为推进。
- 旧行没有状态转变时间但仍标为推进中或完成时，允许用**行**更新时间兜底；不把整个任务的更新时间本身当作推进。旧进展手记若只有月日和时间，只有在任务生命周期与相邻记录能唯一确定年份时才计入，避免跨年重复激活。新进展手记写入时保留完整年份。
- 已有自定义分类的名称、数量、颜色、顺序和手动安排不被后台覆盖。旧看板可从「分类依据」主动补充缺失的活跃度分类；如果自动归类没有相应规则的目标列，未手动指定的任务落到首列。改分类名不会偷偷改变原有规则。
- 跨分类移动会固定这张卡的分类；同列拖动只改变顺序，不会把自动卡固定。对固定卡可从六点手柄菜单选择「恢复自动分类」。删分类时，卡片留在同一个课题，并移到第一个剩余分类；不会删任务文件。不能删最后一列。
- 宽度预设与实际布局是两件事：自调列宽默认继续保留，窗口变化只决定能否放下；显式点「横向全展」或「横向滚动」才重设自调宽度。列宽约束为 172–560 px，滚动预设的默认列宽为 260 px。

## 3. 代码入口与数据约定

| 查什么 | 读哪里 |
| --- | --- |
| 日期窗口、年份推断、证据汇总 | [topicActivity.ts](../apps/desktop/src/topicActivity.ts)：`getTopicActivity`、`ACTIVITY_RULES` |
| 默认分类、旧布局兼容、手动固定、重新排序、列宽计算 | [topicQueueUtils.ts](../apps/desktop/src/topicQueueUtils.ts)：`resolveEffectiveTopicQueues`、`getManualAssignments`、`toPersistedLayout`、`moveCategoryTask`、`requestedWidths` |
| 看板、进度筛选、移动菜单、列侧边手柄 | [TopicSwimlanePool.tsx](../apps/desktop/src/components/TopicSwimlanePool.tsx)、[CategoryPopover.tsx](../apps/desktop/src/components/CategoryPopover.tsx)、[TopicCategories.css](../apps/desktop/src/components/TopicCategories.css) |
| 跨列拖放、目标命中和双轴自动滚动 | [useCategoryDrag.ts](../apps/desktop/src/components/useCategoryDrag.ts)。拖动时用指针位置命中，松手再算一次目标；不要改回浏览器原生 `draggable`，否则可能重现 Tauri/Windows 拖放冲突。 |
| 看板与其他入口是否一致 | [App.tsx](../apps/desktop/src/App.tsx)、[ProjectView.tsx](../apps/desktop/src/components/ProjectView.tsx)、[AppSidebar.tsx](../apps/desktop/src/components/AppSidebar.tsx)。从共同的分类规则读取，不要各写一套。 |
| 课题组色与旧色兼容 | [projectUtils.ts](../apps/desktop/src/projectUtils.ts) 的 `TOPIC_COLOR_PALETTE` 与 [TopicColorPicker.tsx](../apps/desktop/src/components/TopicColorPicker.tsx)。课题色、看板分类色、单卡颜色是三套不同的状态。 |
| 图标源、16 px 专用图和生成脚本 | [flownote.svg](../apps/desktop/public/flownote.svg)、[flownote-micro.svg](../apps/desktop/src-tauri/icons/flownote-micro.svg)、[build-icons.mjs](../apps/desktop/scripts/build-icons.mjs)。 |

**不要在后续重构中破坏的旧数据约定：**

- UI 虽称「分类」，持久化仍沿用 `settings.topicQueueLayouts` 及 [types.ts](../apps/desktop/src/types.ts) 的 `TopicQueueLayout`／`TopicQueueSpec`，不用改旧配置键名。
- `categoryVersion: 1` 后，`queues[].taskIds` 是排序提示；**只有** `manualAssignments[taskId] = categoryId` 表示固定归属。旧版已有的明确放置读入为手动归类；只浏览默认分类不应写盘，也不应把整板当前的自动结果固化为手动。
- 调整分类只是改变课题内的看板组织方式；不是更换任务所属课题，不迁移或删除原始 Markdown。保留未展示的归档任务排序信息。任务进度与进展记录仍是判定输入，而不是被分类反向修改的字段。

## 4. 验证记录与下一次回归

**发布时已验证**：Web 生产构建通过；分类与配色单测 14 项、MCP 回归 16 项通过。使用合成数据在 Chromium 运行实际应用前端，核查了自定义分类新增、改名、删除与刷新后保留，独立筛选，跨列拖动和恢复自动，列宽变化与横滚，课题配色。GitHub Actions 的 Windows NSIS/MSI 构建、便携 ZIP 打包和发布均成功；正式发布提供三种 Windows 包及 `SHA256SUMS.txt`。

**没有把构建结果当成实机通过**：发布时未在用户现有 Windows 数据目录原位升级，也未完成真实 WebView2 的端到端交互验收。后续若报告「桌面版已验证」，请使用独立 Windows 测试用户或虚拟机和合成数据，不要对作者的工作区直接跑迁移。

从仓库根目录复测：

```bash
npm ci
npm run build:web
node --test apps/desktop/tests/topic-categories.test.mjs apps/desktop/tests/topic-colors.test.mjs
npm run test:mcp
# 只在需要重新生成图标时执行：
node apps/desktop/scripts/build-icons.mjs
```

建议实机最小验收：

1. 用新课题验证三类规则，再用有自定义分类与旧手动摆放的 v2.7.10 测试数据升级，确认旧布局和原任务都在。
2. 在窄窗、长列和有横滚的看板各试一次跨列拖动；筛选启用时也试一次。验证 Esc 取消、六点手柄菜单移动、手动固定、重启后保留和恢复自动。
3. 拖动列侧边后调整窗口宽度，检查滚动适配与宽度持久化；分别在明暗主题检查课题配色和已有非预设色。
4. 检查便携版及至少一种安装包的应用版本、任务栏和托盘图标；安装、覆盖升级和交互分别记结果。
