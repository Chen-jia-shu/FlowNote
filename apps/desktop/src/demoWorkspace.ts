import type { NoteLine, ProjectFootprintsMap, ProjectTask } from "./types";

export const DEMO_TOPIC_ID = "proj_demo_topic";
export const DEMO_TASK_A_ID = "proj_demo_design";
export const DEMO_TASK_B_ID = "proj_demo_exec";
export const DEMO_PROJECT_IDS = new Set([DEMO_TOPIC_ID, DEMO_TASK_A_ID, DEMO_TASK_B_ID]);

export function isDemoProjectId(id: string): boolean {
  return DEMO_PROJECT_IDS.has(id);
}

export function hasDemoWorkspace(projects: Record<string, ProjectTask>): boolean {
  return Object.keys(projects).some((id) => DEMO_PROJECT_IDS.has(id));
}

/**
 * Generates a clean, discipline-neutral 30-second demo workspace showcasing:
 * - Topic grouping + child Long-Term Tasks
 * - Tri-state todos (todo / doing / done) + interactive Matrix view
 * - Automatic Today Time Flow footprints linkage
 */
export function buildDemoWorkspace(todayYMD: string): {
  projects: Record<string, ProjectTask>;
  todayLines: NoteLine[];
  dayFootprints: ProjectFootprintsMap[string];
} {
  const stampMorning = `${todayYMD} 09:30`;
  const stampMid = `${todayYMD} 11:15`;
  const stampNow = `${todayYMD} 14:20`;

  const demoTopic: ProjectTask = {
    id: DEMO_TOPIC_ID,
    title: "示例课题 · 季度核心计划",
    kind: "topic",
    color: "#3B7069",
    createdAt: stampMorning,
    updatedAt: stampNow,
    archived: false,
    lines: [],
    logs: [],
    notes:
      "## 课题总览\n\n这是一个 **30 秒体验示例课题**，用来展示 FlowNote 的核心工作流：\n\n- 左侧将相关长任务收纳在同一课题下，自动汇总完成进度；\n- 点击复选框可按 **未开始 → 推进中 (ing) → 已完成** 三态流转；\n- 在长任务里每完成或推进一条事项，**当天 Time Flow 都会自动记录足迹**。\n\n> 体验完成后，点击顶部「清理示例数据」或进入「设置 → 数据与安全」即可一键移除，绝不影响你的正式记录。"
  };

  const taskA: ProjectTask = {
    id: DEMO_TASK_A_ID,
    title: "方案调研与设计",
    kind: "task",
    topicId: DEMO_TOPIC_ID,
    createdAt: stampMorning,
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
        createdAt: stampMorning
      },
      {
        id: "demo_a_1_1",
        type: "todo",
        done: true,
        doing: false,
        indent: 1,
        html: "调研：整理核心参考资料与关键指标",
        createdAt: stampMorning,
        doneAt: stampMid
      },
      {
        id: "demo_a_1_2",
        type: "todo",
        done: false,
        doing: true,
        indent: 1,
        html: "方案：输出框架草图与时间节点",
        createdAt: stampMorning,
        doingAt: stampNow
      },
      {
        id: "demo_a_2",
        type: "numbered",
        numberStyle: "chinese",
        done: false,
        indent: 0,
        html: "阶段二 · 评审与定稿",
        createdAt: stampMorning
      },
      {
        id: "demo_a_2_1",
        type: "todo",
        done: false,
        doing: false,
        indent: 1,
        html: "调研：收集协作成员反馈意见",
        createdAt: stampMorning
      },
      {
        id: "demo_a_2_2",
        type: "todo",
        done: false,
        doing: false,
        indent: 1,
        html: "方案：定稿最终执行清单",
        createdAt: stampMorning
      }
    ],
    logs: [
      {
        id: "demo_log_a1",
        ts: stampMid,
        text: "完成第一轮资料整理，核心路径已明确"
      }
    ],
    notes: "### 设计要点\n\n1. 先拆清一级阶段，再用 `Tab` 缩进写具体执行项；\n2. 点击上方「矩阵速览」，可按阶段 × 步骤横向查看状态。"
  };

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
        html: "推进第一阶段核心产出并记录阶段手记",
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
    logs: [],
    notes: ""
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
      html: "[示例] 试试点击下方课题足迹，或按 Tab 缩进创建多级大纲"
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
          createdAt: stampMorning
        },
        demo_a_1_2: {
          lineId: "demo_a_1_2",
          baselineState: "todo",
          state: "doing",
          label: "阶段一 · 需求与资料梳理 › 方案：输出框架草图与时间节点",
          leafText: "方案：输出框架草图与时间节点",
          ancestorPath: "阶段一 · 需求与资料梳理",
          ts: stampNow,
          createdAt: stampMorning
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
      [DEMO_TASK_B_ID]: taskB
    },
    todayLines,
    dayFootprints
  };
}
