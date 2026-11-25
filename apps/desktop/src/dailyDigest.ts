import type { NoteLine, ProjectTask } from "./types";
import { WEEKDAYS_SHORT, parseYMD, shortMD, stripHtml } from "./utils";
import { stripOriginTag } from "./dateParser";

export interface DailyTodoSummaryItem {
  id: string;
  text: string;
  type: NoteLine["type"];
  indent: number;
  done: boolean;
  doing: boolean;
  doneAt?: string;
}

export interface ProjectDayActivity {
  projectId: string;
  title: string;
  doneToday: string[];
  updatedToday: string[];
  logsToday: Array<{ ts: string; text: string }>;
  notesUpdatedToday: boolean;
  notesHeadings: string[];
}

export interface DailyDigest {
  ymd: string;
  weekday: string;
  totalItems: number;
  todoTotal: number;
  todoDone: number;
  todoDoing: number;
  /** Natural-language Chinese synthesis (non-robotic, avoids raw checklist dump) */
  summarySentence: string;
  completedHighlights: string[];
  runningHighlights: string[];
  pausedHighlights: string[];
  openHighlights: string[];
  projectActivities: ProjectDayActivity[];
  todoSummaryItems: DailyTodoSummaryItem[];
  hasAnyActivity: boolean;
  /** Clean Markdown block ready for `↙ 融入下方笔记` */
  markdownDraft: string;
}

const PAUSE_RE = /先停|暂停|暂缓|搁置|卡住|瓶颈/;
const RUNNING_RE = /\b(ing|running)\b|运行中|正在跑|计算中|推进中/i;

function cleanText(html: string): string {
  return stripOriginTag(stripHtml(html))
    .replace(/\s+/g, " ")
    .trim();
}

function conciseLabel(text: string, maxLen = 28): string {
  const cleaned = text.replace(/^[•\-*\s]+/, "").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen) + "…";
}

function matchesDateStamp(stamp: string | undefined, ymd: string): boolean {
  if (!stamp) return false;
  const s = stamp.trim();
  if (s.startsWith(ymd)) return true;
  const md = shortMD(ymd); // e.g. "11.25"
  // Match project log format "MM.DD HH:mm" or "MM.DD"
  if (s.startsWith(md + " ") || s === md) return true;
  return false;
}

function extractMarkdownHeadings(md: string | undefined, maxCount = 3): string[] {
  if (!md) return [];
  const out: string[] = [];
  for (const ln of md.replace(/\r\n/g, "\n").split("\n")) {
    const m = ln.trim().match(/^#{1,3}\s+(.+)$/);
    if (m) {
      const h = m[1].trim();
      if (h && !out.includes(h)) out.push(h);
      if (out.length >= maxCount) break;
    }
  }
  return out;
}

/**
 * Synthesize a non-mechanical daily narrative & semantic summary from:
 * 1) That day's Time Flow outline/todos (`dayLines`)
 * 2) Any Long-Term Tasks touched on `ymd` (completed items, created/updated items, progress logs, or notes edits)
 */
export function buildDailyDigest(
  ymd: string,
  dayLines: NoteLine[],
  projects: ProjectTask[],
  todayYMD?: string
): DailyDigest {
  const weekday = WEEKDAYS_SHORT[parseYMD(ymd).getDay()];
  const dayLabel = ymd === todayYMD ? "今天" : `${shortMD(ymd)}（${weekday}）`;

  const validLines = (dayLines || []).filter(
    (l) => l.type !== "image" && cleanText(l.html).length > 0
  );

  const todoSummaryItems: DailyTodoSummaryItem[] = validLines.map((l) => ({
    id: l.id,
    text: cleanText(l.html),
    type: l.type,
    indent: l.indent ?? 0,
    done: Boolean(l.done),
    doing: Boolean(l.doing && !l.done),
    doneAt: l.doneAt
  }));

  let todoTotal = 0;
  let todoDone = 0;
  let todoDoing = 0;
  for (const item of todoSummaryItems) {
    if (item.type === "todo") {
      todoTotal += 1;
      if (item.done) todoDone += 1;
      else if (item.doing) todoDoing += 1;
    }
  }

  // Group top-level roots with their direct/nested children so completed subtrees summarize cleanly
  const completedHighlights: string[] = [];
  const runningHighlights: string[] = [];
  const pausedHighlights: string[] = [];
  const openHighlights: string[] = [];

  for (let i = 0; i < validLines.length; i++) {
    const line = validLines[i];
    const depth = line.indent ?? 0;
    const txt = cleanText(line.html);

    // Collect children under a top-level item
    if (depth === 0) {
      let end = i + 1;
      while (end < validLines.length && (validLines[end].indent ?? 0) > 0) {
        end++;
      }
      const children = validLines.slice(i + 1, end);
      const childTodos = children.filter((c) => c.type === "todo");
      const childDoneCount = childTodos.filter((c) => c.done).length;
      const childDoingCount = childTodos.filter((c) => c.doing && !c.done).length;

      if (line.type === "todo" && line.done) {
        const suffix = childTodos.length > 0 ? `（含 ${childDoneCount}/${childTodos.length} 子项）` : "";
        completedHighlights.push(`${conciseLabel(txt, 34)}${suffix}`);
      } else if (childTodos.length > 0 && childDoneCount === childTodos.length && line.type !== "todo") {
        completedHighlights.push(`${conciseLabel(txt, 32)}（子任务 ${childDoneCount}/${childTodos.length} 已全部完成）`);
      } else if (PAUSE_RE.test(txt)) {
        pausedHighlights.push(conciseLabel(txt, 36));
      } else if (line.doing || childDoingCount > 0 || RUNNING_RE.test(txt)) {
        const suffix =
          childTodos.length > 0
            ? `（已完成 ${childDoneCount}/${childTodos.length}${childDoingCount > 0 ? `，${childDoingCount} 项进行中` : ""}）`
            : "";
        runningHighlights.push(`${conciseLabel(txt, 34)}${suffix}`);
      } else if (line.type === "todo" && !line.done) {
        const suffix =
          childDoneCount > 0 ? `（已完成 ${childDoneCount}/${childTodos.length} 子项）` : "";
        openHighlights.push(`${conciseLabel(txt, 34)}${suffix}`);
      } else {
        // Bullet/plain note with partial child progress or standalone memo
        if (childDoneCount > 0) {
          completedHighlights.push(`${conciseLabel(txt, 30)}（完成 ${childDoneCount}/${childTodos.length} 项）`);
        } else {
          openHighlights.push(conciseLabel(txt, 34));
        }
      }
      continue;
    }

    // Also surface individually completed or running sub-items whose parent is still open
    if (line.type === "todo" && line.done) {
      // Find its root parent
      let p = i - 1;
      while (p >= 0 && (validLines[p].indent ?? 0) > 0) p--;
      const parentLine = p >= 0 ? validLines[p] : null;
      if (parentLine && !parentLine.done) {
        const pLabel = conciseLabel(cleanText(parentLine.html), 14);
        const entry = `${pLabel} → ${conciseLabel(txt, 26)}`;
        if (!completedHighlights.some((h) => h.includes(conciseLabel(txt, 20)))) {
          completedHighlights.push(entry);
        }
      }
    }
  }

  // Scan Long-Term Tasks for activity on `ymd`
  const projectActivities: ProjectDayActivity[] = [];
  for (const proj of projects) {
    const doneToday: string[] = [];
    const updatedToday: string[] = [];
    for (const ln of proj.lines) {
      if (ln.type === "image") continue;
      const txt = cleanText(ln.html);
      if (!txt) continue;
      if (ln.type === "todo" && ln.done && matchesDateStamp(ln.doneAt, ymd)) {
        doneToday.push(conciseLabel(txt, 34));
      } else if (
        matchesDateStamp(ln.updatedAt, ymd) ||
        (matchesDateStamp(ln.createdAt, ymd) && !proj.createdAt.startsWith(ymd))
      ) {
        updatedToday.push(conciseLabel(txt, 34));
      }
    }

    const logsToday = (proj.logs || [])
      .filter((log) => matchesDateStamp(log.ts, ymd))
      .map((log) => ({ ts: log.ts, text: log.text.trim() }));

    const notesUpdatedToday = Boolean(
      matchesDateStamp(proj.updatedAt, ymd) && proj.notes && proj.notes.trim().length > 0
    );
    const notesHeadings = notesUpdatedToday ? extractMarkdownHeadings(proj.notes, 3) : [];

    if (doneToday.length > 0 || updatedToday.length > 0 || logsToday.length > 0 || notesUpdatedToday) {
      projectActivities.push({
        projectId: proj.id,
        title: proj.title || "未命名长任务",
        doneToday,
        updatedToday,
        logsToday,
        notesUpdatedToday,
        notesHeadings
      });
    }
  }

  const hasAnyActivity = validLines.length > 0 || projectActivities.length > 0;

  // Build natural, non-mechanical Chinese narrative summary
  let summarySentence = "";
  if (!hasAnyActivity) {
    summarySentence = `${dayLabel}的时间流和长任务暂无自动变动记录，可以直接在下方随记区自由写下思考、文献摘录或实验记录。`;
  } else {
    const clauses: string[] = [];

    // Focus themes
    const mainThemes: string[] = [];
    for (const pa of projectActivities.slice(0, 2)) {
      mainThemes.push(`「${conciseLabel(pa.title, 16)}」`);
    }
    const topDailyRoots = validLines
      .filter((l) => (l.indent ?? 0) === 0)
      .map((l) => conciseLabel(cleanText(l.html), 16));
    for (const r of topDailyRoots) {
      if (mainThemes.length >= 2) break;
      const wrapped = `「${r}」`;
      if (!mainThemes.includes(wrapped)) mainThemes.push(wrapped);
    }

    if (mainThemes.length > 0) {
      clauses.push(`${dayLabel}重心落在${mainThemes.join("与")}`);
    }

    const totalDoneAcross =
      todoDone + projectActivities.reduce((acc, pa) => acc + pa.doneToday.length, 0);
    if (totalDoneAcross > 0) {
      const sample = completedHighlights[0] || projectActivities.find((p) => p.doneToday.length)?.doneToday[0];
      clauses.push(
        sample
          ? `共收尾了 ${totalDoneAcross} 项任务（如「${conciseLabel(sample, 18)}」）`
          : `共完成了 ${totalDoneAcross} 项待办`
      );
    } else if (validLines.length > 0 && todoTotal === 0) {
      clauses.push(`记下了 ${validLines.length} 条随手事项`);
    }

    if (runningHighlights.length > 0) {
      clauses.push(
        `另有 ${runningHighlights.length} 项正在推进（如「${conciseLabel(runningHighlights[0], 18)}」）`
      );
    } else if (todoTotal > todoDone) {
      clauses.push(`尚余 ${todoTotal - todoDone} 项待办待继续跟进`);
    }

    if (pausedHighlights.length > 0) {
      clauses.push(`其中「${conciseLabel(pausedHighlights[0], 16)}」暂作停顿留待复盘`);
    }

    const logTotal = projectActivities.reduce((acc, pa) => acc + pa.logsToday.length, 0);
    if (logTotal > 0) {
      clauses.push(`并在长任务中沉淀了 ${logTotal} 条进展手记`);
    }

    summarySentence = clauses.join("，") + "。";
  }

  // Build clean, non-robotic Markdown draft for `↙ 融入下方笔记`
  const mdParts: string[] = [];
  mdParts.push(`> [!NOTE] ${shortMD(ymd)}（${weekday}）脉络提炼`);
  mdParts.push(`> ${summarySentence}`);

  if (completedHighlights.length > 0) {
    mdParts.push("");
    mdParts.push("### 阶段收尾");
    for (const h of completedHighlights.slice(0, 6)) {
      mdParts.push(`- ${h}`);
    }
  }

  if (runningHighlights.length > 0 || pausedHighlights.length > 0) {
    mdParts.push("");
    mdParts.push("### 进行与留待跟进");
    for (const h of runningHighlights.slice(0, 4)) {
      mdParts.push(`- 推进中：${h}`);
    }
    for (const h of pausedHighlights.slice(0, 3)) {
      mdParts.push(`- 暂缓/瓶颈：${h}`);
    }
  }

  if (projectActivities.length > 0) {
    mdParts.push("");
    mdParts.push("### 长任务联动");
    for (const pa of projectActivities) {
      const pieces: string[] = [];
      if (pa.doneToday.length > 0) pieces.push(`完成 ${pa.doneToday.join("、")}`);
      if (pa.updatedToday.length > 0) pieces.push(`更新 ${pa.updatedToday.slice(0, 2).join("、")}`);
      if (pa.logsToday.length > 0) {
        pieces.push(`手记：${pa.logsToday.slice(0, 2).map((l) => l.text).join("；")}`);
      }
      if (pa.notesHeadings.length > 0) {
        pieces.push(`笔记涉及「${pa.notesHeadings.join(" / ")}」`);
      } else if (pa.notesUpdatedToday && pieces.length === 0) {
        pieces.push("更新了任务笔记");
      }
      mdParts.push(`- **${pa.title}**：${pieces.join("；")}`);
    }
  }

  return {
    ymd,
    weekday,
    totalItems: validLines.length,
    todoTotal,
    todoDone,
    todoDoing,
    summarySentence,
    completedHighlights,
    runningHighlights,
    pausedHighlights,
    openHighlights,
    projectActivities,
    todoSummaryItems,
    hasAnyActivity,
    markdownDraft: mdParts.join("\n")
  };
}
