export interface StructuredReleaseNotes {
  version: string;
  date: string;
  headline: string;
  major: string[];
  improvements: string[];
  fixes: string[];
}

export const RELEASE_NOTES_BY_VERSION: Record<string, StructuredReleaseNotes> = {
  "2.8.4": {
    version: "2.8.4",
    date: "2026-12-14",
    headline: "根治小窗光标错位、重构侧栏真指针拖动排序 & 独立剪贴板真圆角修复",
    major: [
      "左侧边栏改用原生指针事件拖动（彻底绕开 Windows WebView2 对 HTML5 拖拽的拦截）：无论固定侧栏还是小窗抽屉侧栏，均支持按住拖动长任务调序/跨分类归位（带实时悬浮幽灵卡片与蓝/主题色落位线），并同时支持顶层课题与独立长任务拖动排序"
    ],
    improvements: [
      "多行笔记编辑框全面采用高对比主题色原生光标，彻底消除小窗中英混排与折行图片链接下的光标漂移错位；大纲行继续保留像素级精准滑行光标"
    ],
    fixes: [
      "修复独立剪贴板窗口四角出现 Windows DWM 直角阴影框（假圆角）的问题，现与主窗一致呈现通透真圆角"
    ]
  },
  "2.8.3": {
    version: "2.8.3",
    date: "2026-12-14",
    headline: "侧栏长任务拖动排序与刚用置顶、剪贴板跨屏拖动/置顶开关、随记浮窗自由缩放与小窗光标精修",
    major: [
      "左侧边栏长任务支持拖动排序与跨分类移动（与课题看板泳道实时同步），并在「设置 → 外观与排版」新增「侧栏任务排序」开关（手动固定 / 刚用置顶）",
      "✎ 随记悬浮弹窗支持右边界拉宽、底边界拉高与右下角自由放大（按住 Shift 等比例放缩），并自动记忆窗口尺寸"
    ],
    improvements: [
      "独立剪贴板窗口顶栏新增 📌 置顶开关，支持在「窗口置顶」与「普通窗口」间自由切换并记住偏好"
    ],
    fixes: [
      "彻底修复独立剪贴板窗口因外层 mousedown 事件拦截导致无法拖动的问题（解除拦截并显式调用系统原生 startDragging）",
      "修复小窗窄行宽下多行笔记平滑光标（SmoothCaret）因镜像测量层边框与中文标点换行差异导致的光标错位问题"
    ]
  },
  "2.8.2": {
    version: "2.8.2",
    date: "2026-12-14",
    headline: "修复独立剪贴板窗口拖动权限 & 新增 Time Flow 行级随记 MCP 工具",
    major: [
      "新增 MCP 工具 set_daily_item_memo（全库共 31 个标准工具）：支持 AI Agent 直接读写、追加或清空 Time Flow 任意日期某条待办的行级随记，桌面端自动热刷新"
    ],
    improvements: [
      "独立剪贴板窗口标题栏全区域接入原生跨屏拖动（data-tauri-drag-region）"
    ],
    fixes: [
      "修复 v2.8.1 独立剪贴板窗口因缺少 Tauri v2 capabilities/default.json 窗口授权而无法拖动的问题，现在可在双屏/多屏间丝滑自由拖动"
    ]
  },
  "2.8.1": {
    version: "2.8.1",
    date: "2026-12-14",
    headline: "类 Word 双层撤回、独立跨屏剪贴板、更新引导弹窗与 Notion 图片体验精修",
    major: [
      "类 Word 撤回/反撤回（↶▾ / ↷）：顶栏新增带历史下拉的全局作用域撤回，长任务大纲与笔记工具栏同步配备局部 ↶ / ↷，支持连续输入自动合并与一键跳回历史步骤",
      "常用片段剪贴板升级为独立原生窗口：支持跨双屏/多屏自由拖动、一键放大/还原（⤢）、独立最小化且不再随主窗最小化消失，支持自由编辑多行 Prompt、右键自定义分类名与颜色，以及一键导出 .md",
      "定期版本更新检索与更新说明弹窗：后台定期检测新版本并弹窗提醒一键更新；每次更新完成后首次启动自动弹出分类更新日志"
    ],
    improvements: [
      "Notion 级图片编辑优化：粘贴图片自动独立成行，编辑含行内图片的文本块时下方实时保留图片缩略预览，并提供「🖼 拆为独立图片块」一键整理",
      "图片悬浮控制条防折行：窄图下的 25%/50%/居中/源码 按钮保持单行紧凑显示"
    ],
    fixes: [
      "修复笔记图片拖拽放大时受 360px 高度上限影响导致的横向拉伸问题，全面恢复严格等比例放缩"
    ]
  },
  "2.8.0": {
    version: "2.8.0",
    date: "2026-12-14",
    headline: "类 Notion 即时预览编辑、丝滑光标、随手剪贴板、课题独立窗与 MCP 知识库整改",
    major: [
      "类 Notion 块级即时预览编辑 + 可拖拽分屏宽 + 类 Word 丝滑平滑光标",
      "课题完整支持独立窗口、主窗与独立窗补齐独立最小化 — 按钮",
      "内置随手剪贴板/常用片段库（Alt+Shift+C）与 📎 文件/脚本附件直存",
      "多模型 API 独立记忆防串台，MCP 升级至 30 个工具并新增结构化作业运行台账"
    ],
    improvements: [
      "Time Flow 日期与星期头加粗放大，「长任务今日推进」默认紧凑折叠可点击展开",
      "导出中心支持滑块横滚课题栏，并新增按课题树精准勾选子任务导出 .md / .pdf",
      "顶栏经纬度/坐标支持定时自动刷新，切页与退出前强制同步防丢落盘"
    ],
    fixes: [
      "修复隔日唤醒「回到今天」停留在旧日期的问题",
      "修复知识库归档日期标题误判与大纲重排假阳性变更"
    ]
  }
};

export function getReleaseNotesForVersion(version: string): StructuredReleaseNotes {
  const clean = version.replace(/^v/i, "").trim();
  if (RELEASE_NOTES_BY_VERSION[clean]) return RELEASE_NOTES_BY_VERSION[clean];
  return {
    version: clean,
    date: new Date().toISOString().slice(0, 10),
    headline: `已更新至 FlowNote v${clean}`,
    major: ["本次更新包含多项功能升级与稳定性优化，欢迎体验。"],
    improvements: [],
    fixes: []
  };
}
