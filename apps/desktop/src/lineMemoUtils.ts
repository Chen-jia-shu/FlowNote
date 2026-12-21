import type { MemoContentStyle, NoteLine, ProjectTask } from "./types";
import { stripHtml } from "./utils";
import { formatOrderedMarker, computeOrderedLineNumbers } from "./numberStyles";

export type MemoAiModeId = "structured" | "brief" | "report" | "polish";
export type MemoAiWriteMode = "merge" | "append" | "overwrite";

export interface MemoAiModeSpec {
  id: MemoAiModeId;
  label: string;
  desc: string;
  recommended?: boolean;
  prompt: string;
}

export const UNIVERSAL_MEMO_AI_MODES: MemoAiModeSpec[] = [
  {
    id: "structured",
    label: "结构化详细总结",
    desc: "按主题分节整合随记，必要时提炼对比表格，并列出待跟进项",
    recommended: true,
    prompt:
      "请将该任务大纲与各条待办下的「随记」整理为一篇结构清晰、便于长期归档的 Markdown 笔记：按大纲主线分节梳理，提炼核心结论；若包含多组对比数据自动组织为清晰的 Markdown 表格；并在文末单独列出仍在推进或待确认的事项。"
  },
  {
    id: "brief",
    label: "精简摘要",
    desc: "3–5 条高密度核心结论与当前进度，一眼看完重点",
    prompt:
      "请将所有「随记」提炼为高密度【精简摘要】：开头 1 句话概括当前主线进度，随后用 3–5 条要点列出最重要的结论与成果，去掉重复和过渡性描述，整体控制在 150–260 字。"
  },
  {
    id: "report",
    label: "阶段汇报 / 复盘提纲",
    desc: "按「成果 → 结论 → 待解决 → 下一步」整理，可直接用于周报或汇报",
    prompt:
      "请将分散的「随记」按汇报与复盘逻辑整理为四个清晰板块：① 本阶段主要成果；② 关键结论与已验证事项；③ 当前问题与待确认项；④ 下一步优先计划。语言简洁务实，便于直接用于周报或口头汇报。"
  },
  {
    id: "polish",
    label: "保留原貌 · 润色归整",
    desc: "完整保留每条随记的原文信息、公式、代码与图片，仅做顺句与排版",
    prompt:
      "请在完整保留所有原始信息、数据、命令、公式与图片的前提下，对分散的「随记」做语言润色、去重归并和 Markdown 排版优化，使其连贯易读且不丢失细节。"
  }
];

export function hasLineMemo(line: NoteLine): boolean {
  if ((line.memo || "").trim().length > 0) return true;
  if (line.memoLogs && line.memoLogs.some((lg) => (lg.text || "").trim().length > 0)) {
    return true;
  }
  return false;
}

/**
 * Plan A browsing vs editing distinction for floating memo popovers:
 * - Opening an existing memo popover starts in browsing mode (do NOT auto-focus input),
 *   so quick peeking auto-collapses smoothly on mouse leave.
 * - Opening a brand-new empty memo (or inline card) auto-focuses so the user can type right away
 *   and is immediately protected from auto-collapse while editing.
 */
export function shouldAutoFocusMemoOnOpen(
  variant: "inline" | "popover",
  line: NoteLine
): boolean {
  if (variant !== "popover") return true;
  return !hasLineMemo(line);
}

export function shouldAllowMemoPopoverAutoClose(state: {
  variant: "inline" | "popover";
  autoCloseOnLeave: boolean;
  draggingPopover: boolean;
  isClosing: boolean;
  isEditingFocused: boolean;
  isComposing: boolean;
}): boolean {
  if (state.variant !== "popover") return false;
  if (!state.autoCloseOnLeave) return false;
  if (state.draggingPopover || state.isClosing) return false;
  if (state.isEditingFocused || state.isComposing) return false;
  return true;
}

export function countLineMemoEntries(line: NoteLine, style: MemoContentStyle): number {
  const logsCount = (line.memoLogs || []).filter((lg) => (lg.text || "").trim().length > 0).length;
  const hasFree = (line.memo || "").trim().length > 0;
  if (style === "timeline") {
    return logsCount + (hasFree ? 1 : 0);
  }
  return hasFree || logsCount > 0 ? Math.max(1, logsCount) : 0;
}

export function formatShortMemoStamp(ts?: string): string {
  if (!ts) return "";
  const cleaned = ts.trim().replace("T", " ");
  if (cleaned.length >= 16) return cleaned.slice(5, 16);
  return cleaned;
}

function cleanPreviewString(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt) => (alt ? `[图片:${alt}]` : "[图片]"))
    .replace(/```[\s\S]*?```/g, "[代码块]")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*>\s*\[![A-Z]+\]\s*/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function getLineMemoPreviewText(line: NoteLine, style: MemoContentStyle): string {
  const logs = (line.memoLogs || []).filter((lg) => (lg.text || "").trim().length > 0);
  const free = (line.memo || "").trim();

  if (style === "timeline" && logs.length > 0) {
    const last = logs[logs.length - 1];
    const tsPrefix = last.ts ? `${formatShortMemoStamp(last.ts)} · ` : "";
    return `${tsPrefix}${cleanPreviewString(last.text)}`;
  }
  if (free) {
    return cleanPreviewString(free);
  }
  if (logs.length > 0) {
    const last = logs[logs.length - 1];
    const tsPrefix = last.ts ? `${formatShortMemoStamp(last.ts)} · ` : "";
    return `${tsPrefix}${cleanPreviewString(last.text)}`;
  }
  return "";
}

export function getLineMemoFullMarkdown(line: NoteLine): string {
  const parts: string[] = [];
  const free = (line.memo || "").trim();
  if (free) parts.push(free);
  const logs = (line.memoLogs || []).filter((lg) => (lg.text || "").trim().length > 0);
  if (logs.length > 0) {
    parts.push(
      logs
        .map((lg) => {
          const body = lg.text.trim();
          if (body.includes("\n")) {
            return lg.ts ? `**${lg.ts}**\n\n${body}` : body;
          }
          return lg.ts ? `- \`${lg.ts}\` ${body}` : `- ${body}`;
        })
        .join("\n")
    );
  }
  return parts.join("\n\n");
}

export function isLineMemoTouchedOnDate(line: NoteLine, ymd: string): boolean {
  if (!ymd) return false;
  if ((line.memoUpdatedAt || "").startsWith(ymd)) return true;
  if ((line.memoCreatedAt || "").startsWith(ymd)) return true;
  if (line.memoLogs?.some((lg) => (lg.ts || "").startsWith(ymd))) return true;
  return false;
}

/** Build ancestor breadcrumb chain for an outline row so summaries retain hierarchy context */
export function buildOutlineBreadcrumb(lines: NoteLine[], targetIndex: number): string[] {
  const target = lines[targetIndex];
  if (!target || target.type === "image") return [];
  const depth = target.indent ?? 0;
  if (depth <= 0) return [];

  const chain: string[] = [];
  let need = depth - 1;
  for (let i = targetIndex - 1; i >= 0 && need >= 0; i--) {
    const cand = lines[i];
    if (cand.type === "image") continue;
    const ind = cand.indent ?? 0;
    if (ind <= need) {
      const txt = stripHtml(cand.html).trim();
      if (txt) chain.unshift(txt);
      need = ind - 1;
    }
  }
  return chain;
}

/** Pure local deterministic Markdown summary of item memos (zero API call, 100% faithful to original text/formulas/images) */
export function buildDirectMemoSummaryMarkdown(
  lines: NoteLine[],
  options?: {
    onlyDateYmd?: string;
    headingTitle?: string;
  }
): { markdown: string; count: number } {
  const onlyDate = options?.onlyDateYmd;
  const orderedMap = computeOrderedLineNumbers(lines);
  const sections: string[] = [];
  let count = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.type === "image" || !hasLineMemo(line)) continue;
    if (onlyDate && !isLineMemoTouchedOnDate(line, onlyDate)) continue;

    const title = stripHtml(line.html).trim();
    if (!title) continue;

    const seq = orderedMap.get(line.id);
    const prefix =
      seq && (line.type === "numbered" || (line.type === "todo" && line.numberStyle))
        ? `${formatOrderedMarker(seq, line.numberStyle || "arabic")} `
        : "";
    const statusTag =
      line.type === "todo"
        ? line.done
          ? "（已完成）"
          : line.doing
            ? "（进行中）"
            : ""
        : "";
    const crumbs = buildOutlineBreadcrumb(lines, i);
    const crumbLine = crumbs.length > 0 ? `> 所属层级：${crumbs.join(" › ")}\n\n` : "";
    const body = getLineMemoFullMarkdown(line);
    if (!body) continue;

    sections.push(`### ${prefix}${title}${statusTag}\n\n${crumbLine}${body}`);
    count += 1;
  }

  if (count === 0) {
    return { markdown: "", count: 0 };
  }

  const header =
    options?.headingTitle ||
    (onlyDate ? `## 随记汇总（${onlyDate} 新增/更新）` : "## 随记汇总");

  return {
    markdown: `${header}\n\n${sections.join("\n\n")}`,
    count
  };
}

/** Build universal system & user prompts for AI summarization of a Long-Term Task's memos */
export function buildMemoAiPrompts(params: {
  projectTitle: string;
  lines: NoteLine[];
  existingNotes: string;
  modeId: MemoAiModeId;
  writeMode: MemoAiWriteMode;
  customPrompt?: string;
}): { systemPrompt: string; userPrompt: string; memoCount: number } {
  const modeSpec =
    UNIVERSAL_MEMO_AI_MODES.find((m) => m.id === params.modeId) || UNIVERSAL_MEMO_AI_MODES[0];
  const orderedMap = computeOrderedLineNumbers(params.lines);

  const outlineRows: string[] = [];
  let memoCount = 0;

  for (let i = 0; i < params.lines.length; i++) {
    const l = params.lines[i];
    if (l.type === "image") continue;
    const text = stripHtml(l.html).trim();
    if (!text) continue;
    const pad = "  ".repeat(Math.max(0, Math.min(9, l.indent ?? 0)));
    const status =
      l.type === "todo"
        ? l.done
          ? "[已完成]"
          : l.doing
            ? "[进行中]"
            : "[待办]"
        : l.type === "numbered"
          ? `${formatOrderedMarker(orderedMap.get(l.id) ?? 1, l.numberStyle || "arabic")}`
          : "-";

    outlineRows.push(`${pad}${status} ${text}`);

    if (hasLineMemo(l)) {
      memoCount += 1;
      const body = getLineMemoFullMarkdown(l);
      const stampHint = l.memoUpdatedAt ? `（更新于 ${l.memoUpdatedAt}）` : "";
      outlineRows.push(`${pad}  【随记${stampHint}】：\n${body.split("\n").map((s) => `${pad}  > ${s}`).join("\n")}`);
    }
  }

  const mergeInstruction =
    params.writeMode === "merge" && params.existingNotes.trim().length > 0
      ? "\n\n【重要：智能融入已有笔记】你会收到用户当前已有的「任务笔记」底稿。请以已有笔记的结构和手写内容为基础，将大纲随记中的新信息精准归位、整合进对应章节（必要时补充小节或表格行），绝不删除用户已手写的重要说明，也不要重复堆砌已有内容，输出融合后的完整 Markdown 正文。"
      : "";

  const extraCustom = (params.customPrompt || "").trim()
    ? `\n\n【用户附加风格要求】：\n${params.customPrompt!.trim()}`
    : "";

  const systemPrompt =
    `你是一位严谨高效的个人知识整理助手。${modeSpec.prompt}\n` +
    `严格遵守以下通用原则：\n` +
    `1. 忠实于原始信息，绝不编造未提及的数据、编号、路径、链接或结论；\n` +
    `2. 完整保留原文中的数学公式（LaTeX）、代码块、文件路径、链接及 Markdown 图片引用（![...](...)），不要丢弃；\n` +
    `3. 直接输出清晰美观的 Markdown 正文，不要加多余开场白或寒暄。` +
    mergeInstruction +
    extraCustom;

  const userBlocks: string[] = [
    `任务名称：${params.projectTitle}`,
    `## 大纲结构与各条目随记\n${outlineRows.join("\n")}`
  ];

  if (params.writeMode === "merge" && params.existingNotes.trim().length > 0) {
    userBlocks.push(`## 用户当前已有的任务笔记底稿\n${params.existingNotes.trim()}`);
  }

  return {
    systemPrompt,
    userPrompt: userBlocks.join("\n\n"),
    memoCount
  };
}

export type TopicAiModeId = "overview" | "brief" | "report" | "digest";
export type TopicDirectSummaryKind = "notes-append" | "full-append" | "draft-overwrite";

export interface TopicAiModeSpec {
  id: TopicAiModeId;
  label: string;
  desc: string;
  recommended?: boolean;
  prompt: string;
}

export const UNIVERSAL_TOPIC_AI_MODES: TopicAiModeSpec[] = [
  {
    id: "overview",
    label: "课题总览与核心说明",
    desc: "讲清这个课题是干什么的、核心目标、各长任务分工与当前整体进展",
    recommended: true,
    prompt:
      "请综合该课题的课题手记以及旗下所有长任务的「任务笔记」、大纲结构与进展手记，撰写一篇结构清晰、便于长期归档的【课题总览与核心说明】：① 课题定位与核心目标（用清晰直白的语言说明这个课题是干什么的、要解决什么问题、整体思路是什么）；② 旗下长任务脉络与分工（逐一概括各长任务的职责、当前进度与关键产出/结论）；③ 阶段性核心成果与关键结论（若存在跨任务可对比数据，自动整理为清晰的 Markdown 表格）；④ 当前重点推进方向与待跟进事项。"
  },
  {
    id: "brief",
    label: "一句话定位 + 精简摘要",
    desc: "快速看懂课题是做什么的、当前做到哪一步与 3–5 条核心结论",
    prompt:
      "请将该课题及其旗下长任务提炼为高密度【课题精简摘要】：开头用 1–2 句话清晰说明这个课题是干什么的以及当前整体做到哪一步；随后用 3–5 条要点概括各长任务最关键的成果、结论与仍在推进的重点，去掉冗长过程，整体控制在 200–350 字。"
  },
  {
    id: "report",
    label: "课题阶段汇报 / 综述提纲",
    desc: "按「课题背景 → 各模块进展与结论 → 当前问题 → 下阶段计划」整理",
    prompt:
      "请将整个课题与旗下长任务按通用阶段汇报/综述结构整理为四个清晰板块：① 课题目标与整体思路；② 旗下各长任务推进情况与主要结论（必要时用 Markdown 表格对比）；③ 现存问题、瓶颈与待确认项；④ 下一阶段优先计划。语言简洁务实，便于直接用于组会、汇报或阶段归档。"
  },
  {
    id: "digest",
    label: "长任务笔记去重整合",
    desc: "保留各长任务笔记中的结论、公式、代码与图片，跨任务去重归类为总笔记",
    prompt:
      "请在完整保留各长任务笔记中的原始结论、数据、数学公式（LaTeX）、代码块、文件路径与 Markdown 图片引用（![...](...)）的前提下，将分散在多个长任务中的笔记内容按逻辑主题去重整合、理顺前后衔接，形成一份连贯完整的课题总笔记。"
  }
];

function computeTaskTodoCounts(lines: NoteLine[]): { total: number; done: number; doing: number } {
  let total = 0;
  let done = 0;
  let doing = 0;
  for (const l of lines) {
    if (l.type !== "todo") continue;
    total += 1;
    if (l.done) done += 1;
    else if (l.doing) doing += 1;
  }
  return { total, done, doing };
}

function escapeMdTableCell(text: string): string {
  return (text || "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

function buildChildTaskOutlineSnapshot(task: ProjectTask): string[] {
  const orderedMap = computeOrderedLineNumbers(task.lines);
  const rows: string[] = [];
  for (let i = 0; i < task.lines.length; i++) {
    const l = task.lines[i];
    if (l.type === "image") continue;
    const text = stripHtml(l.html).trim();
    if (!text) continue;
    const depth = Math.max(0, l.indent ?? 0);
    const isTopLevel = depth === 0;
    const isActiveDoing = l.type === "todo" && Boolean(l.doing) && !l.done;
    if (!isTopLevel && !isActiveDoing) continue;

    const status =
      l.type === "todo"
        ? l.done
          ? "[已完成]"
          : l.doing
            ? "[进行中]"
            : "[待办]"
        : l.type === "numbered"
          ? `${formatOrderedMarker(orderedMap.get(l.id) ?? 1, l.numberStyle || "arabic")}`
          : "-";
    if (isTopLevel) {
      rows.push(`- ${status} ${text}`);
    } else {
      const crumbs = buildOutlineBreadcrumb(task.lines, i);
      const pathPrefix = crumbs.length > 0 ? `${crumbs.join(" › ")} › ` : "";
      rows.push(`- ${status} ${pathPrefix}${text}`);
    }
  }
  return rows;
}

/** Pure local deterministic Markdown aggregation of a Topic's child Long-Term Tasks */
export function buildDirectTopicSummaryMarkdown(
  topic: ProjectTask,
  childTasks: ProjectTask[],
  kind: TopicDirectSummaryKind
): { markdown: string; taskCount: number; notesCount: number } {
  const taskCount = childTasks.length;
  if (taskCount === 0) {
    return { markdown: "", taskCount: 0, notesCount: 0 };
  }

  let notesCount = 0;
  let totalDone = 0;
  let totalTodos = 0;
  let totalDoing = 0;
  const tableRows: string[] = [
    "| 长任务 | 进度 | 进行中 | 笔记 | 最近更新 |",
    "| --- | :---: | :---: | :---: | :---: |"
  ];

  for (const t of childTasks) {
    const c = computeTaskTodoCounts(t.lines);
    totalDone += c.done;
    totalTodos += c.total;
    totalDoing += c.doing;
    const hasNotes = (t.notes || "").trim().length > 0;
    if (hasNotes) notesCount += 1;
    const pct = c.total > 0 ? `${Math.round((c.done / c.total) * 100)}%` : "—";
    const progressText = c.total > 0 ? `${c.done}/${c.total} (${pct})` : "无待办";
    const doingText = c.doing > 0 ? `${c.doing} 项` : "—";
    const notesText = hasNotes ? `${(t.notes || "").trim().length} 字` : "暂无";
    const upd = (t.updatedAt || t.createdAt || "").trim().slice(5, 16) || "—";
    tableRows.push(
      `| ${escapeMdTableCell(t.title)} | ${progressText} | ${doingText} | ${notesText} | ${upd} |`
    );
  }

  if (kind === "notes-append" && notesCount === 0) {
    return { markdown: "", taskCount, notesCount: 0 };
  }

  const sections: string[] = [];

  if (kind === "draft-overwrite") {
    const totalPct = totalTodos > 0 ? `${Math.round((totalDone / totalTodos) * 100)}%` : "—";
    sections.push(
      `## 课题概览 · ${topic.title}\n\n` +
        `> **课题定位与目标**：（在此补充一句话说明本课题的核心目标与解决的问题，或点击右上角「AI 梳理课题」自动生成）\n\n` +
        `当前共收纳 **${taskCount}** 个长任务，整体完成 **${totalDone}/${totalTodos}**（${totalPct}），推进中 **${totalDoing}** 项。\n\n` +
        tableRows.join("\n")
    );
    if (topic.logs.length > 0) {
      const topicLogsMd = topic.logs
        .slice(0, 8)
        .map((lg) => `- \`${lg.ts}\` ${lg.text}`)
        .join("\n");
      sections.push(`### 课题手记摘录\n\n${topicLogsMd}`);
    }
  } else {
    const heading =
      kind === "notes-append"
        ? `## 旗下长任务笔记汇总（${notesCount}/${taskCount} 个含笔记）`
        : `## 旗下长任务完整汇总（共 ${taskCount} 个长任务）`;
    sections.push(`${heading}\n\n${tableRows.join("\n")}`);
  }

  const taskBlocks: string[] = [];
  for (const t of childTasks) {
    const notesText = (t.notes || "").trim();
    if (kind === "notes-append" && !notesText) continue;

    const c = computeTaskTodoCounts(t.lines);
    const metaBadges: string[] = [];
    if (c.total > 0) metaBadges.push(`已完成 ${c.done}/${c.total}`);
    if (c.doing > 0) metaBadges.push(`推进中 ${c.doing}`);
    const headerSuffix = metaBadges.length > 0 ? `（${metaBadges.join(" · ")}）` : "";

    const bodyParts: string[] = [];
    if (notesText) {
      bodyParts.push(notesText);
    }

    if (kind !== "notes-append") {
      if (!notesText) {
        const outlineSnap = buildChildTaskOutlineSnapshot(t);
        if (outlineSnap.length > 0) {
          bodyParts.push(`**大纲与推进要点：**\n${outlineSnap.slice(0, 14).join("\n")}`);
        }
        const memoSummary = buildDirectMemoSummaryMarkdown(t.lines, {
          headingTitle: "#### 条目随记摘录"
        });
        if (memoSummary.count > 0 && memoSummary.markdown) {
          bodyParts.push(memoSummary.markdown);
        }
      }
      if (t.logs.length > 0) {
        const recentLogs = t.logs
          .slice(0, 5)
          .map((lg) => `- \`${lg.ts}\` ${lg.text}`)
          .join("\n");
        bodyParts.push(`**近期进展手记：**\n${recentLogs}`);
      }
      if (bodyParts.length === 0) {
        bodyParts.push("> 暂无笔记或进展记录。");
      }
    }

    taskBlocks.push(`### ${t.title}${headerSuffix}\n\n${bodyParts.join("\n\n")}`);
  }

  if (taskBlocks.length > 0) {
    sections.push(taskBlocks.join("\n\n---\n\n"));
  }

  return {
    markdown: sections.join("\n\n"),
    taskCount,
    notesCount
  };
}

/** Build universal system & user prompts for AI synthesis of a Topic and all its child Long-Term Tasks */
export function buildTopicAiPrompts(params: {
  topic: ProjectTask;
  childTasks: ProjectTask[];
  existingNotes: string;
  modeId: TopicAiModeId;
  writeMode: MemoAiWriteMode;
  customPrompt?: string;
}): { systemPrompt: string; userPrompt: string; sourceCount: number } {
  const modeSpec =
    UNIVERSAL_TOPIC_AI_MODES.find((m) => m.id === params.modeId) || UNIVERSAL_TOPIC_AI_MODES[0];

  // Keep total child-task notes within a comfortable context budget so all tasks remain represented
  const TOTAL_NOTES_BUDGET = 28000;
  const totalRawNotesChars = params.childTasks.reduce(
    (sum, t) => sum + (t.notes || "").trim().length,
    0
  );
  const perTaskNotesCap =
    totalRawNotesChars > TOTAL_NOTES_BUDGET && params.childTasks.length > 0
      ? Math.max(1200, Math.floor(TOTAL_NOTES_BUDGET / params.childTasks.length))
      : 12000;

  let sourceCount = 0;
  const childSections: string[] = [];

  for (let idx = 0; idx < params.childTasks.length; idx++) {
    const t = params.childTasks[idx];
    const c = computeTaskTodoCounts(t.lines);
    const notesTrim = (t.notes || "").trim();
    const outlineSnap = buildChildTaskOutlineSnapshot(t);
    const recentLogs = t.logs.slice(0, 5);

    const hasAnyContent =
      notesTrim.length > 0 || outlineSnap.length > 0 || recentLogs.length > 0;
    if (hasAnyContent) sourceCount += 1;

    const parts: string[] = [
      `### ${idx + 1}. ${t.title}`,
      `- 进度：已完成 ${c.done}/${c.total} 项${c.doing > 0 ? `，推进中 ${c.doing} 项` : ""}${t.updatedAt ? ` · 最近更新 ${t.updatedAt}` : ""}`
    ];

    if (notesTrim) {
      const clipped =
        notesTrim.length > perTaskNotesCap
          ? `${notesTrim.slice(0, perTaskNotesCap)}\n…（后续内容因篇幅已截断）`
          : notesTrim;
      parts.push(`#### 任务笔记\n${clipped}`);
    } else {
      parts.push("#### 任务笔记\n（该长任务暂未填写任务笔记）");
    }

    if (outlineSnap.length > 0) {
      parts.push(`#### 大纲结构与推进中条目\n${outlineSnap.slice(0, 16).join("\n")}`);
    }

    if (!notesTrim) {
      const memoPack = buildDirectMemoSummaryMarkdown(t.lines, {
        headingTitle: "#### 条目随记"
      });
      if (memoPack.count > 0 && memoPack.markdown) {
        const clippedMemo =
          memoPack.markdown.length > 2200
            ? `${memoPack.markdown.slice(0, 2200)}\n…`
            : memoPack.markdown;
        parts.push(clippedMemo);
      }
    }

    if (recentLogs.length > 0) {
      parts.push(
        `#### 近期进展手记\n${recentLogs.map((lg) => `- [${lg.ts}] ${lg.text}`).join("\n")}`
      );
    }

    childSections.push(parts.join("\n\n"));
  }

  if (params.topic.logs.length > 0) {
    sourceCount += 1;
  }

  const mergeInstruction =
    params.writeMode === "merge" && params.existingNotes.trim().length > 0
      ? "\n\n【重要：智能融入已有课题笔记】你会收到用户当前已有的「课题笔记」底稿。请以已有课题说明的结构和手写内容为基础，将各长任务笔记与进展中的新信息精准归位、更新进度并整合进对应章节，绝不删除用户已手写的重要说明，输出融合后的完整 Markdown 正文。"
      : "";

  const extraCustom = (params.customPrompt || "").trim()
    ? `\n\n【用户附加风格要求】：\n${params.customPrompt!.trim()}`
    : "";

  const systemPrompt =
    `你是一位严谨高效的个人知识整理助手。${modeSpec.prompt}\n` +
    `严格遵守以下通用原则：\n` +
    `1. 忠实于提供的课题与各长任务原始材料，绝不编造未提及的数据、编号、路径、链接或结论；\n` +
    `2. 完整保留原文中重要的数学公式（LaTeX）、代码块、文件路径、链接及 Markdown 图片引用（![...](...)），不要随意丢弃；\n` +
    `3. 直接输出清晰美观的 Markdown 正文，不要加多余开场白或寒暄。` +
    mergeInstruction +
    extraCustom;

  const userBlocks: string[] = [
    `课题名称：${params.topic.title}`,
    `旗下长任务数量：${params.childTasks.length} 个`
  ];

  if (params.topic.logs.length > 0) {
    userBlocks.push(
      `## 课题手记\n${params.topic.logs
        .slice(0, 15)
        .map((lg) => `- [${lg.ts}] ${lg.text}`)
        .join("\n")}`
    );
  }

  if (childSections.length > 0) {
    userBlocks.push(`## 旗下各长任务笔记与进展\n\n${childSections.join("\n\n---\n\n")}`);
  }

  if (params.writeMode === "merge" && params.existingNotes.trim().length > 0) {
    userBlocks.push(`## 用户当前已有的课题笔记底稿\n${params.existingNotes.trim()}`);
  }

  return {
    systemPrompt,
    userPrompt: userBlocks.join("\n\n"),
    sourceCount
  };
}

