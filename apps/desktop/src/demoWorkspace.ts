import type { NoteLine, ProjectFootprintsMap, ProjectTask } from "./types";

export const DEMO_TOPIC_ID = "proj_demo_topic";
export const DEMO_TASK_A_ID = "proj_demo_design";
export const DEMO_TASK_B_ID = "proj_demo_exec";
export const DEMO_TASK_C_ID = "proj_demo_backlog";
export const DEMO_PROJECT_IDS = new Set([
  DEMO_TOPIC_ID,
  DEMO_TASK_A_ID,
  DEMO_TASK_B_ID,
  DEMO_TASK_C_ID
]);

export function isDemoProjectId(id: string): boolean {
  return DEMO_PROJECT_IDS.has(id);
}

export function hasDemoWorkspace(projects: Record<string, ProjectTask>): boolean {
  return Object.keys(projects).some((id) => DEMO_PROJECT_IDS.has(id));
}

function shiftLocalYMD(todayYMD: string, deltaDays: number): string {
  const m = todayYMD.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return todayYMD;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Generates a clean, discipline-neutral 30-second demo workspace showcasing:
 * - Topic parallel swimlane categories (最活跃任务 / 一般活跃任务 / 待启动) with circular progress rings
 * - Multi-level numbered outlines + tri-state todos + item-level 随记 (freeform memo & timeline)
 * - Topic notes summary & AI synthesis readiness + Today Time Flow footprints linkage
 */
export function buildDemoWorkspace(todayYMD: string): {
  projects: Record<string, ProjectTask>;
  todayLines: NoteLine[];
  dayFootprints: ProjectFootprintsMap[string];
} {
  const dayMinus10 = shiftLocalYMD(todayYMD, -10);
  const dayMinus3 = shiftLocalYMD(todayYMD, -3);
  const stampCreated = `${dayMinus10} 09:00`;
  const stampMorning = `${todayYMD} 09:30`;
  const stampMid = `${todayYMD} 11:15`;
  const stampNow = `${todayYMD} 14:20`;

  const demoTopic: ProjectTask = {
    id: DEMO_TOPIC_ID,
    title: "示例课题 · 季度核心计划",
    kind: "topic",
    color: "#3f8f63",
    createdAt: stampCreated,
    updatedAt: stampNow,
    archived: false,
    lines: [],
    logs: [
      {
        id: "demo_topic_log_1",
        ts: stampMid,
        text: "完成季度计划第一阶段对齐，核心长任务已按活跃度自动分栏"
      }
    ],
    notes: [
      "## FlowNote 30 秒新手快速上手",
      "",
      "欢迎来到 **示例课题**！下面这 5 个核心体验建议逐一试一试：",
      "",
      "1. **长任务分类泳道**：上方 3 个示例长任务已按近 7/28 天推进记录自动归入「最活跃任务 / 一般活跃任务 / 待启动」——试着**直接拖拽任意卡片跨列或排序**，点击列标题可**内联改名**，拖动列间细线和底边可**无极调节列宽与高度**，也能切换「⊞ 全展 / ⇄ 滚动」或点 `🔍` 按关键字过滤。",
      "2. **三态待办 & 行级随记**：点进「方案调研与设计」，点击复选框可按 **未开始 → 推进中 → 已完成** 流转；悬停任意大纲条目可添加**行级随记**（支持 Markdown、公式与时间轴），顶部还可点击「同课题 ▾」在兄弟长任务间一键切换。",
      "3. **课题笔记汇总 & AI 梳理**：点击本区右上角「↙ 汇总长任务」或「✦ AI 梳理课题」，可把旗下长任务的笔记与随记一键整合到课题总笔记中。",
      "4. **每日 Time Flow 足迹联动**：切回「Time Flow」，长任务里每推进一条事项都会自动沉淀为当日足迹；支持一键生成周期周报。",
      "5. **磨砂主题 & 小窗/全屏双端字号**：点击右上角齿轮进入「设置」，可切换 23 套「流光 / 臻彩 / 素雅」主题、0–100% 无极磨砂，以及**小窗与全屏各自独立的界面字号与笔记字号**。",
      "",
      "> 体验完成后，点击 Time Flow 顶部的「清理示例数据」或进入「设置 → 新手快速上手 → 清理示例」即可一键移除，绝不影响你的正式记录。"
    ].join("\n")
  };

  // Task A: sustained active (progress on -10d, -3d, and today -> lands in 最活跃任务)
  const taskA: ProjectTask = {
    id: DEMO_TASK_A_ID,
    title: "方案调研与设计",
    kind: "task",
    topicId: DEMO_TOPIC_ID,
    createdAt: stampCreated,
    updatedAt: stampNow,
    archived: false,
    rootLineMode: "numbered",
    rootNumberStyle: "chinese",
    lines: [
      {
        id: "demo_a_1",
        type: "numbered",
        numberStyle: "chinese",
        done: false,
        indent: 0,
        html: "阶段一 · 需求与资料梳理",
        createdAt: stampCreated
      },
      {
        id: "demo_a_1_1",
        type: "todo",
        done: true,
        doing: false,
        indent: 1,
        html: "调研：整理核心参考资料与关键指标",
        createdAt: stampCreated,
        doneAt: stampMid,
        memo: "已汇总 3 组核心对比维度，关键结论已同步到下方任务笔记。",
        memoCreatedAt: `${dayMinus3} 16:10`,
        memoUpdatedAt: stampMid,
        memoLogs: [
          {
            id: "demo_mlog_1",
            ts: `${dayMinus3} 16:10`,
            text: "初筛 5 份候选方案，锁定前 2 套作为主力备选"
          },
          {
            id: "demo_mlog_2",
            ts: stampMid,
            text: "补齐边界条件对比，调研阶段正式收口"
          }
        ]
      },
      {
        id: "demo_a_1_2",
        type: "todo",
        done: false,
        doing: true,
        indent: 1,
        html: "方案：输出框架草图与时间节点",
        createdAt: `${dayMinus3} 10:20`,
        doingAt: stampNow,
        memo: "正在细化第 2 阶段里程碑，预计今天下午完成初版草图。",
        memoCreatedAt: stampNow,
        memoUpdatedAt: stampNow
      },
      {
        id: "demo_a_2",
        type: "numbered",
        numberStyle: "chinese",
        done: false,
        indent: 0,
        html: "阶段二 · 评审与定稿",
        createdAt: stampCreated
      },
      {
        id: "demo_a_2_1",
        type: "todo",
        done: false,
        doing: false,
        indent: 1,
        html: "调研：收集协作成员反馈意见",
        createdAt: stampCreated
      },
      {
        id: "demo_a_2_2",
        type: "todo",
        done: false,
        doing: false,
        indent: 1,
        html: "方案：定稿最终执行清单",
        createdAt: stampCreated
      }
    ],
    logs: [
      {
        id: "demo_log_a3",
        ts: stampMid,
        text: "完成第一轮资料整理，核心路径已明确"
      },
      {
        id: "demo_log_a2",
        ts: `${dayMinus3} 16:30`,
        text: "完成候选方案对比与可行性验证"
      },
      {
        id: "demo_log_a1",
        ts: `${dayMinus10} 15:00`,
        text: "启动方案调研，建立初始框架清单"
      }
    ],
    notes:
      "### 设计要点\n\n1. 先拆清一级阶段，再用 `Tab` 缩进写具体执行项；\n2. 悬停任意条目可添加**行级随记**，记录过程细节而不弄乱大纲；\n3. 点击上方「矩阵速览」，可按阶段 × 步骤横向查看状态。"
  };

  // Task B: recent active (progress today only -> lands in 一般活跃任务)
  const taskB: ProjectTask = {
    id: DEMO_TASK_B_ID,
    title: "阶段推进与复盘",
    kind: "task",
    topicId: DEMO_TOPIC_ID,
    createdAt: stampMorning,
    updatedAt: stampNow,
    archived: false,
    lines: [
      {
        id: "demo_b_1",
        type: "todo",
        done: true,
        doing: false,
        indent: 0,
        html: "搭建基础目录结构与协作模板",
        createdAt: stampMorning,
        doneAt: stampMid
      },
      {
        id: "demo_b_2",
        type: "todo",
        done: false,
        doing: true,
        indent: 0,
        html: "推进第一阶段核心产出并记录进展手记",
        createdAt: stampMorning,
        doingAt: stampNow
      },
      {
        id: "demo_b_3",
        type: "todo",
        done: false,
        doing: false,
        indent: 0,
        html: "使用右上角「导出 / 周期周报」一键汇总本周进展",
        createdAt: stampMorning
      }
    ],
    logs: [
      {
        id: "demo_log_b1",
        ts: stampNow,
        text: "模板就绪，开始推进第一阶段产出"
      }
    ],
    notes: "### 阶段复盘备忘\n\n- 已完成基础目录与协作模板搭建；\n- 本周末计划汇总首轮产出并同步至课题总笔记。"
  };

  // Task C: quiet / backlog (no recent progress -> lands in 待启动)
  const taskC: ProjectTask = {
    id: DEMO_TASK_C_ID,
    title: "远期规划与待启动清单",
    kind: "task",
    topicId: DEMO_TOPIC_ID,
    createdAt: stampCreated,
    archived: false,
    lines: [
      {
        id: "demo_c_1",
        type: "todo",
        done: false,
        doing: false,
        indent: 0,
        html: "梳理下阶段扩展目标与资源预算",
        createdAt: stampCreated
      },
      {
        id: "demo_c_2",
        type: "todo",
        done: false,
        doing: false,
        indent: 0,
        html: "归档历史参考资料并沉淀复用模板",
        createdAt: stampCreated
      }
    ],
    logs: [],
    notes: "暂未启动的远期规划事项，待当前主线收口后拖动至活跃分类推进。"
  };

  const todayLines: NoteLine[] = [
    {
      id: "demo_day_1",
      type: "todo",
      done: true,
      doing: false,
      indent: 0,
      html: "[示例] 确认本周核心目标与优先级",
      doneAt: stampMid
    },
    {
      id: "demo_day_2",
      type: "todo",
      done: false,
      doing: true,
      indent: 0,
      html: "[示例] 15:00 阶段同步会（支持自动识别时间并提前提醒）",
      doingAt: stampNow
    },
    {
      id: "demo_day_3",
      type: "bullet",
      done: false,
      indent: 0,
      html: "[示例] 点击顶栏「示例课题」体验分类泳道、行级随记，或进「设置 → 新手快速上手」查看全部技巧"
    }
  ];

  const dayFootprints: ProjectFootprintsMap[string] = {
    [DEMO_TASK_A_ID]: {
      projectId: DEMO_TASK_A_ID,
      projectTitle: taskA.title,
      updatedAtMs: Date.now(),
      items: {
        demo_a_1_1: {
          lineId: "demo_a_1_1",
          baselineState: "todo",
          state: "done",
          label: "阶段一 · 需求与资料梳理 › 调研：整理核心参考资料与关键指标",
          leafText: "调研：整理核心参考资料与关键指标",
          ancestorPath: "阶段一 · 需求与资料梳理",
          ts: stampMid,
          createdAt: stampCreated
        },
        demo_a_1_2: {
          lineId: "demo_a_1_2",
          baselineState: "todo",
          state: "doing",
          label: "阶段一 · 需求与资料梳理 › 方案：输出框架草图与时间节点",
          leafText: "方案：输出框架草图与时间节点",
          ancestorPath: "阶段一 · 需求与资料梳理",
          ts: stampNow,
          createdAt: `${dayMinus3} 10:20`
        }
      }
    },
    [DEMO_TASK_B_ID]: {
      projectId: DEMO_TASK_B_ID,
      projectTitle: taskB.title,
      updatedAtMs: Date.now(),
      items: {
        demo_b_1: {
          lineId: "demo_b_1",
          baselineState: "todo",
          state: "done",
          label: "搭建基础目录结构与协作模板",
          leafText: "搭建基础目录结构与协作模板",
          ts: stampMid,
          createdAt: stampMorning
        }
      }
    }
  };

  return {
    projects: {
      [DEMO_TOPIC_ID]: demoTopic,
      [DEMO_TASK_A_ID]: taskA,
      [DEMO_TASK_B_ID]: taskB,
      [DEMO_TASK_C_ID]: taskC
    },
    todayLines,
    dayFootprints
  };
}
