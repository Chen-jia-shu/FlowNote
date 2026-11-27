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

export interface ProjectActivityEntry {
  id: string;
  text: string;
}

export interface ProjectDayActivity {
  projectId: string;
  title: string;
  doneToday: string[];
  updatedToday: string[];
  doneEntries?: ProjectActivityEntry[];
  updatedEntries?: ProjectActivityEntry[];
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

function fullCleanTaskPhrase(raw: string): string {
  const s = raw
    .replace(/^[•\-*\s]+/, "")
    .replace(/^(?:现)?将于\s*/g, "")
    .trim();
  return s || raw.trim();
}

function formatRefComment(kind: "daily" | "project", ownerId: string, lineId: string): string {
  if (!ownerId || !lineId || !/^[A-Za-z0-9_-]{2,64}$/.test(lineId)) return "";
  return ` <!-- ref:${kind}:${ownerId}#${lineId} -->`;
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

function extractMarkdownHeadings(md: string | undefined, maxCount = 5): string[] {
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

function humanizeTaskPhrase(raw: string, maxLen = 30): string {
  let s = raw
    .replace(/^[•\-*\s]+/, "")
    .replace(/^(?:现)?将于\s*/g, "")
    .replace(/^\d{4}[./-]\d{1,2}[./-]\d{1,2}\s*/g, "")
    .replace(/^\d{1,2}[./月]\d{1,2}日?\s*/g, "")
    .replace(/^[（(]\s*(?:本周|下周|周|星期)[一二三四五六日天]\s*[）)]\s*/g, "")
    .replace(/^(?:本周|下周|周|星期)[一二三四五六日天]\s*/g, "")
    .replace(/^(?:上午|下午|晚上|中午)\s*\d{1,2}\s*(?:[:：]\d{2}|点半?|时)\s*/g, "")
    .replace(/^在(?=[一-龥A-Za-z0-9]{2,}(?:开会|会议|讨论|汇报))/, "")
    .replace(/^[，,、：:；;\s]+/, "")
    .trim();
  if (!s) s = raw.replace(/^[•\-*\s]+/, "").trim();
  return conciseLabel(s, maxLen);
}

/** Build parent breadcrumb prefix for nested outline items so job numbers retain full stage context */
function buildOutlineLineFullLabel(lines: NoteLine[], index: number): string {
  const target = lines[index];
  if (!target || target.type === "image") return "";
  const own = fullCleanTaskPhrase(cleanText(target.html));
  const depth = target.indent ?? 0;
  if (depth <= 0) return own;

  const chain: string[] = [own];
  let neededIndent = depth - 1;
  for (let p = index - 1; p >= 0 && neededIndent >= 0; p--) {
    const cand = lines[p];
    if (cand.type === "image") break;
    const ind = cand.indent ?? 0;
    if (ind === neededIndent) {
      const parentTxt = fullCleanTaskPhrase(cleanText(cand.html));
      if (parentTxt) chain.unshift(parentTxt);
      neededIndent = ind - 1;
    }
  }
  return chain.join(" › ");
}

interface RefItem {
  text: string;
  ref: string;
}

/**
 * Synthesize a non-mechanical daily narrative & semantic summary from:
 * 1) That day's Time Flow outline/todos (`dayLines`)
 * 2) Any Long-Term Tasks touched on `ymd` (completed items, created/updated items, progress logs, or notes edits)
 *
 * `variant` (0, 1, 2, ...) rotates through distinct non-mechanical narrative styles when user clicks "重新提炼".
 * Preserves FULL untruncated task descriptions & job IDs and attaches invisible `<!-- ref:... -->` anchors
 * so every summarized bullet maps deterministically back to its original task.
 */
export function buildDailyDigest(
  ymd: string,
  dayLines: NoteLine[],
  projects: ProjectTask[],
  todayYMD?: string,
  variant = 0
): DailyDigest {
  const styleIdx = ((variant % 3) + 3) % 3;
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

  // Group top-level roots with their direct/nested children while keeping full untruncated descriptions & refs
  const completedRefs: RefItem[] = [];
  const runningRefs: RefItem[] = [];
  const pausedRefs: RefItem[] = [];
  const openRefs: RefItem[] = [];
  const coveredDoneIds = new Set<string>();

  for (let i = 0; i < validLines.length; i++) {
    const line = validLines[i];
    const depth = line.indent ?? 0;
    const txt = cleanText(line.html);
    const fullTxt = fullCleanTaskPhrase(txt);
    const ref = formatRefComment("daily", ymd, line.id);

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
        coveredDoneIds.add(line.id);
        const suffix = childTodos.length > 0 ? `（含 ${childDoneCount}/${childTodos.length} 子项）` : "";
        completedRefs.push({ text: `${fullTxt}${suffix}`, ref });
        // Also list completed child items explicitly so no subtask/job number is hidden inside a count!
        for (let k = i + 1; k < end; k++) {
          const ch = validLines[k];
          if (ch.type === "todo" && ch.done) {
            coveredDoneIds.add(ch.id);
            completedRefs.push({
              text: buildOutlineLineFullLabel(validLines, k),
              ref: formatRefComment("daily", ymd, ch.id)
            });
          }
        }
      } else if (childTodos.length > 0 && childDoneCount === childTodos.length && line.type !== "todo") {
        completedRefs.push({
          text: `${fullTxt}（子任务 ${childDoneCount}/${childTodos.length} 已全部完成）`,
          ref
        });
        for (let k = i + 1; k < end; k++) {
          const ch = validLines[k];
          if (ch.type === "todo" && ch.done) {
            coveredDoneIds.add(ch.id);
            completedRefs.push({
              text: buildOutlineLineFullLabel(validLines, k),
              ref: formatRefComment("daily", ymd, ch.id)
            });
          }
        }
      } else if (PAUSE_RE.test(txt)) {
        pausedRefs.push({ text: fullTxt, ref });
      } else if (line.doing || childDoingCount > 0 || RUNNING_RE.test(txt)) {
        const suffix =
          childTodos.length > 0
            ? `（已完成 ${childDoneCount}/${childTodos.length}${childDoingCount > 0 ? `，${childDoingCount} 项进行中` : ""}）`
            : "";
        runningRefs.push({ text: `${fullTxt}${suffix}`, ref });
      } else if (line.type === "todo" && !line.done) {
        const suffix =
          childDoneCount > 0 ? `（已完成 ${childDoneCount}/${childTodos.length} 子项）` : "";
        openRefs.push({ text: `${fullTxt}${suffix}`, ref });
      } else {
        if (childDoneCount > 0) {
          completedRefs.push({ text: `${fullTxt}（完成 ${childDoneCount}/${childTodos.length} 项）`, ref });
        } else {
          openRefs.push({ text: fullTxt, ref });
        }
      }
      continue;
    }

    // Surface individually completed or running sub-items whose parent is still open
    if (line.type === "todo" && line.done && !coveredDoneIds.has(line.id)) {
      coveredDoneIds.add(line.id);
      completedRefs.push({
        text: buildOutlineLineFullLabel(validLines, i),
        ref
      });
    } else if (line.type === "todo" && line.doing && !line.done) {
      runningRefs.push({
        text: buildOutlineLineFullLabel(validLines, i),
        ref
      });
    }
  }

  const completedHighlights = completedRefs.map((r) => r.text);
  const runningHighlights = runningRefs.map((r) => r.text);
  const pausedHighlights = pausedRefs.map((r) => r.text);
  const openHighlights = openRefs.map((r) => r.text);

  // Scan Long-Term Tasks for activity on `ymd`
  const projectActivities = getProjectDayActivities(ymd, projects);
  const hasAnyActivity = validLines.length > 0 || projectActivities.length > 0;

  // Build main themes cleanly
  const mainThemes: string[] = [];
  for (const pa of projectActivities.slice(0, 2)) {
    mainThemes.push(`「${conciseLabel(pa.title, 18)}」`);
  }
  const topDailyRoots = validLines
    .filter((l) => (l.indent ?? 0) === 0)
    .map((l) => humanizeTaskPhrase(cleanText(l.html), 18));
  for (const r of topDailyRoots) {
    if (mainThemes.length >= 2) break;
    const wrapped = `「${r}」`;
    if (!mainThemes.includes(wrapped)) mainThemes.push(wrapped);
  }

  const totalDoneAcross =
    todoDone + projectActivities.reduce((acc, pa) => acc + pa.doneToday.length, 0);
  const logTotal = projectActivities.reduce((acc, pa) => acc + pa.logsToday.length, 0);
  const doneSample =
    completedHighlights[0] || projectActivities.find((p) => p.doneToday.length)?.doneToday[0];
  const runSample = runningHighlights[0] || openHighlights[0];

  // Build natural, non-mechanical Chinese narrative summary across 3 distinct styles
  let summarySentence = "";
  if (!hasAnyActivity) {
    summarySentence = `${dayLabel}的时间流和长任务暂无自动变动记录，可以直接在下方随记区自由写下思考、文献摘录或实验记录。`;
  } else if (styleIdx === 0) {
    const clauses: string[] = [];
    if (mainThemes.length > 0) {
      clauses.push(`${dayLabel}主要围绕${mainThemes.join("与")}展开推进`);
    }
    if (totalDoneAcross > 0) {
      clauses.push(
        doneSample
          ? `顺利收尾 ${totalDoneAcross} 项任务，代表进展为「${humanizeTaskPhrase(doneSample, 24)}」`
          : `共收尾了 ${totalDoneAcross} 项待办`
      );
    } else if (validLines.length > 0 && todoTotal === 0) {
      clauses.push(`梳理并记录了 ${validLines.length} 条事项`);
    }
    if (runningHighlights.length > 0) {
      clauses.push(`「${humanizeTaskPhrase(runningHighlights[0], 22)}」等 ${runningHighlights.length} 项仍在持续推进中`);
    } else if (todoTotal > todoDone) {
      clauses.push(`尚余 ${todoTotal - todoDone} 项待续跟进`);
    }
    if (pausedHighlights.length > 0) {
      clauses.push(`其中「${humanizeTaskPhrase(pausedHighlights[0], 20)}」暂作停顿留待排查`);
    }
    if (logTotal > 0) {
      clauses.push(`并在长任务中沉淀了 ${logTotal} 条进展手记`);
    }
    summarySentence = clauses.join("，") + "。";
  } else if (styleIdx === 1) {
    const clauses: string[] = [];
    if (totalDoneAcross > 0) {
      clauses.push(
        `${dayLabel}累计拿下 ${totalDoneAcross} 项进展${
          mainThemes.length > 0 ? `，集中在${mainThemes.join("、")}方向` : ""
        }`
      );
    } else if (mainThemes.length > 0) {
      clauses.push(`${dayLabel}聚焦在${mainThemes.join("与")}的梳理与探索`);
    }
    if (projectActivities.length > 0) {
      const pNames = projectActivities.map((p) => `「${conciseLabel(p.title, 16)}」`);
      clauses.push(`联动更新了${pNames.join("、")}共 ${projectActivities.length} 个长任务`);
    }
    if (pausedHighlights.length > 0) {
      clauses.push(`当前卡点在「${humanizeTaskPhrase(pausedHighlights[0], 20)}」`);
    } else if (runSample) {
      clauses.push(`下一步重点承接「${humanizeTaskPhrase(runSample, 22)}」`);
    }
    summarySentence = clauses.join("；") + "。";
  } else {
    const clauses: string[] = [];
    if (mainThemes.length > 0) {
      clauses.push(`${dayLabel}主线放在${mainThemes.join("和")}`);
    }
    if (doneSample) {
      clauses.push(`把「${humanizeTaskPhrase(doneSample, 22)}」${totalDoneAcross > 1 ? `等 ${totalDoneAcross} 件事` : ""}落了地`);
    } else if (totalDoneAcross > 0) {
      clauses.push(`完成了 ${totalDoneAcross} 项安排`);
    }
    if (runningHighlights.length > 0) {
      clauses.push(`「${humanizeTaskPhrase(runningHighlights[0], 20)}」还在跑/继续细化`);
    } else if (openHighlights.length > 0) {
      clauses.push(`留出「${humanizeTaskPhrase(openHighlights[0], 20)}」待后续接上`);
    }
    if (logTotal > 0) {
      clauses.push(`顺手记下了 ${logTotal} 条实验与思路备忘`);
    }
    summarySentence = clauses.join("，") + "。";
  }

  // Build complete, untruncated Markdown draft with invisible `<!-- ref:... -->` anchors back to source tasks
  const mdParts: string[] = [];
  if (styleIdx === 0) {
    mdParts.push(`> [!NOTE] ${shortMD(ymd)}（${weekday}）当日脉络`);
    mdParts.push(`> ${summarySentence}`);

    if (completedRefs.length > 0) {
      mdParts.push("");
      mdParts.push("### 阶段收尾");
      for (const item of completedRefs) {
        mdParts.push(`- ${item.text}${item.ref}`);
      }
    }

    if (runningRefs.length > 0 || pausedRefs.length > 0 || openRefs.length > 0) {
      mdParts.push("");
      mdParts.push("### 进行与留待跟进");
      for (const item of runningRefs) {
        mdParts.push(`- 推进中：${item.text}${item.ref}`);
      }
      for (const item of pausedRefs) {
        mdParts.push(`- 暂缓/瓶颈：${item.text}${item.ref}`);
      }
      for (const item of openRefs) {
        mdParts.push(`- 待跟进：${item.text}${item.ref}`);
      }
    }

    if (projectActivities.length > 0) {
      mdParts.push("");
      mdParts.push("### 长任务联动");
      for (const pa of projectActivities) {
        mdParts.push(`- **${pa.title}** <!-- ref:project:${pa.projectId} -->`);
        for (const de of pa.doneEntries || []) {
          mdParts.push(`  - 已完成：${de.text}${formatRefComment("project", pa.projectId, de.id)}`);
        }
        for (const ue of pa.updatedEntries || []) {
          mdParts.push(`  - 推进/更新：${ue.text}${formatRefComment("project", pa.projectId, ue.id)}`);
        }
        for (const lg of pa.logsToday) {
          mdParts.push(`  - 手记（${lg.ts}）：${lg.text}`);
        }
        if (pa.notesHeadings.length > 0) {
          mdParts.push(`  - 任务笔记涉及：「${pa.notesHeadings.join(" / ")}」`);
        } else if (
          pa.notesUpdatedToday &&
          (pa.doneEntries || []).length === 0 &&
          (pa.updatedEntries || []).length === 0 &&
          pa.logsToday.length === 0
        ) {
          mdParts.push(`  - 更新了任务笔记`);
        }
      }
    }
  } else if (styleIdx === 1) {
    mdParts.push(`## ${shortMD(ymd)}（${weekday}）科研进展复盘`);
    mdParts.push("");
    mdParts.push(`> [!TIP] 核心概览`);
    mdParts.push(`> ${summarySentence}`);

    const outputs: string[] = [
      ...completedRefs.map((r) => `${r.text}${r.ref}`),
      ...projectActivities.flatMap((pa) =>
        (pa.doneEntries || []).map(
          (de) => `**${pa.title}**：完成 ${de.text}${formatRefComment("project", pa.projectId, de.id)}`
        )
      )
    ];
    if (outputs.length > 0) {
      mdParts.push("");
      mdParts.push("### 今日产出");
      for (const item of outputs) {
        mdParts.push(`- ${item}`);
      }
    }

    const nextSteps: string[] = [
      ...runningRefs.map((r) => `继续推进：${r.text}${r.ref}`),
      ...projectActivities.flatMap((pa) =>
        (pa.updatedEntries || []).map(
          (ue) => `**${pa.title}**（推进中）：${ue.text}${formatRefComment("project", pa.projectId, ue.id)}`
        )
      ),
      ...pausedRefs.map((r) => `待破卡点：${r.text}${r.ref}`),
      ...openRefs.map((r) => `后续跟进：${r.text}${r.ref}`)
    ];
    if (nextSteps.length > 0) {
      mdParts.push("");
      mdParts.push("### 下一步衔接");
      for (const s of nextSteps) {
        mdParts.push(`- ${s}`);
      }
    }

    const logNotes = projectActivities.flatMap((pa) =>
      pa.logsToday.map((l) => `- **${pa.title}**（${l.ts}）：${l.text}`)
    );
    if (logNotes.length > 0) {
      mdParts.push("");
      mdParts.push("### 手记与思路沉淀");
      mdParts.push(...logNotes);
    }
  } else {
    mdParts.push(`> [!SUMMARY] ${shortMD(ymd)}（${weekday}）日结手记`);
    mdParts.push(`> ${summarySentence}`);

    if (completedRefs.length > 0) {
      mdParts.push("");
      mdParts.push("### 已完成事项");
      for (const r of completedRefs) {
        mdParts.push(`- ${r.text}${r.ref}`);
      }
    }
    if (runningRefs.length > 0 || pausedRefs.length > 0 || openRefs.length > 0) {
      mdParts.push("");
      mdParts.push("### 进行与待办");
      for (const r of runningRefs) mdParts.push(`- 推进中：${r.text}${r.ref}`);
      for (const r of pausedRefs) mdParts.push(`- 待排查：${r.text}${r.ref}`);
      for (const r of openRefs) mdParts.push(`- 待续：${r.text}${r.ref}`);
    }
    if (projectActivities.length > 0) {
      mdParts.push("");
      mdParts.push("### 长任务进展明细");
      for (const pa of projectActivities) {
        mdParts.push(`- **${pa.title}** <!-- ref:project:${pa.projectId} -->`);
        for (const de of pa.doneEntries || []) {
          mdParts.push(`  - 完成：${de.text}${formatRefComment("project", pa.projectId, de.id)}`);
        }
        for (const ue of pa.updatedEntries || []) {
          mdParts.push(`  - 更新：${ue.text}${formatRefComment("project", pa.projectId, ue.id)}`);
        }
        for (const lg of pa.logsToday) {
          mdParts.push(`  - 手记（${lg.ts}）：${lg.text}`);
        }
      }
    }

    mdParts.push("");
    mdParts.push("### 思考与备忘");
    mdParts.push("- ");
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

/** Collect all Long-Term Task activities that occurred on a given YYYY-MM-DD (preserving full untruncated descriptions) */
export function getProjectDayActivities(
  ymd: string,
  projects: ProjectTask[]
): ProjectDayActivity[] {
  const projectActivities: ProjectDayActivity[] = [];
  for (const proj of projects) {
    const doneEntries: ProjectActivityEntry[] = [];
    const updatedEntries: ProjectActivityEntry[] = [];
    for (let idx = 0; idx < proj.lines.length; idx++) {
      const ln = proj.lines[idx];
      if (ln.type === "image") continue;
      const txt = cleanText(ln.html);
      if (!txt) continue;
      const fullLabel = buildOutlineLineFullLabel(proj.lines, idx);
      if (ln.type === "todo" && ln.done && matchesDateStamp(ln.doneAt, ymd)) {
        doneEntries.push({ id: ln.id, text: fullLabel });
      } else if (
        matchesDateStamp(ln.updatedAt, ymd) ||
        (matchesDateStamp(ln.createdAt, ymd) && !proj.createdAt.startsWith(ymd))
      ) {
        updatedEntries.push({ id: ln.id, text: fullLabel });
      }
    }

    const doneToday = doneEntries.map((e) => e.text);
    const updatedToday = updatedEntries.map((e) => e.text);

    const logsToday = (proj.logs || [])
      .filter((log) => matchesDateStamp(log.ts, ymd))
      .map((log) => ({ ts: log.ts, text: log.text.trim() }));

    const notesUpdatedToday = Boolean(
      matchesDateStamp(proj.updatedAt, ymd) && proj.notes && proj.notes.trim().length > 0
    );
    const notesHeadings = notesUpdatedToday ? extractMarkdownHeadings(proj.notes, 5) : [];

    if (doneToday.length > 0 || updatedToday.length > 0 || logsToday.length > 0 || notesUpdatedToday) {
      projectActivities.push({
        projectId: proj.id,
        title: proj.title || "未命名长任务",
        doneToday,
        updatedToday,
        doneEntries,
        updatedEntries,
        logsToday,
        notesUpdatedToday,
        notesHeadings
      });
    }
  }
  return projectActivities;
}

export interface CompactDaySummary {
  label: string;
  isRest: boolean;
  isFutureEmpty: boolean;
}

function stripNoiseForCompact(raw: string): string {
  let s = raw
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[A-Za-z]:\\[^\s]+/g, "")
    .replace(/\/[\w.-]+\/[\w./-]+/g, "")
    .replace(/^#+\s*/, "")
    .replace(/^>\s*(\[![A-Z]+\]\s*)?/, "")
    .replace(/^[-*•]\s*/, "")
    .replace(/^\[[ xX-]\]\s*/, "")
    // Strip leading date/time announcements like "11.24 (周二) 下午2:30", "现将于11月25日（本周三）", "周三11点"
    .replace(/^(?:现)?将于\s*/g, "")
    .replace(/^\d{4}[./-]\d{1,2}[./-]\d{1,2}\s*/g, "")
    .replace(/^\d{1,2}[./月]\d{1,2}日?\s*/g, "")
    .replace(/^[（(]\s*(?:本周|下周|周|星期)[一二三四五六日天]\s*[）)]\s*/g, "")
    .replace(/^(?:本周|下周|周|星期)[一二三四五六日天]\s*/g, "")
    .replace(/^(?:今天|今日|明天|明日|上午|下午|晚上|中午|凌晨)?\s*\d{1,2}\s*(?:[:：]\d{2}|点半?|时)\s*/g, "")
    .replace(/^[，,、：:；;。.\s-]+/, "")
    .trim();

  // Strip common conversational filler prefixes repeatedly
  const fillerPrefixes = [
    /^目前的?(?:主线)?进度(?:停留在|在|为)?/,
    /^目前(?:主要)?/,
    /^(?:今天|今日)(?:主要)?/,
    /^(?:需要|准备|计划|打算|继续|开始|尝试|手动使用|使用|利用|通过)/,
    /^(?:进行|完成|做一下|搞一下|处理一下|看一下|检查一下)/,
    /^(?:关于|针对|对于|对|把|将|给|让)/,
    /^(?:再加一个|重新|初步|简单|大致|主要是|主要|先)/
  ];
  for (let pass = 0; pass < 3; pass++) {
    const before = s;
    for (const re of fillerPrefixes) {
      s = s.replace(re, "").replace(/^[，,、：:；;\s]+/, "").trim();
    }
    if (s === before) break;
  }
  return s;
}

function compactFallbackPhrase(raw: string): string {
  const cleaned = stripNoiseForCompact(raw);
  if (!cleaned) return "";

  const firstClause = cleaned
    .split(/[，,。；;：:！？!?\n（(【\[]/)
    .map((p) => p.trim())
    .find((p) => p.length >= 2) || cleaned;

  const trimmed = firstClause
    .replace(/(?:一下|完成|进行|初步|已经|正在|可以|需要|然后|之后)$/g, "")
    .replace(/[的了呢吧吗和与在把将及并]+$/g, "")
    .trim();

  const src = trimmed || firstClause;
  // Cap to ~4 CJK visual units (ASCII letters count as 0.55 unit so short English tokens stay readable)
  let units = 0;
  let out = "";
  for (const ch of src) {
    if (/\s/.test(ch)) continue;
    const isAscii = ch.charCodeAt(0) < 128;
    const cost = isAscii ? 0.55 : 1;
    if (units + cost > 4.6) break;
    out += ch;
    units += cost;
  }
  return out.replace(/[的了和与在把将及并-]+$/g, "") || src.slice(0, 4);
}

function extractSemanticCompactLabel(candidates: string[]): string | null {
  const cleanedList = candidates.map(stripNoiseForCompact).filter(Boolean);
  const fullJoined = candidates.join(" ");
  const cleanedJoined = cleanedList.join(" ");

  // 1. Specific research / engineering / daily semantic patterns (evaluated on prioritized candidates first)
  for (const text of [...cleanedList, cleanedJoined, fullJoined]) {
    if (!text) continue;

    // Spectrum / Exciton / DFT / Yambo / VASP scientific calculations & plotting
    if (/吸收谱/.test(text) && /绘|画|图|origin/i.test(text)) return "绘吸收谱";
    if (/光谱/.test(text) && /重建/.test(text)) return "光谱重建";
    if (/光谱/.test(text) && /展宽/.test(text)) return "光谱展宽";
    if (/束缚能/.test(text)) return "算束缚能";
    if (/激子/.test(text) && /脚本|分析/.test(text)) return "激子分析";
    if (/激子/.test(text) && /计算|算|能区|吸收|谱/.test(text)) return "激子计算";
    if (/激子/.test(text)) return "激子研究";
    if (/(?:安装|重装|编译|rebuild|配置|搭建)/i.test(text) && /yambo/i.test(text)) return "装Yambo";
    if (/(?:安装|重装|编译|配置|搭建)/i.test(text) && /vasp/i.test(text)) return "配VASP";
    if (/yambo/i.test(text) && /计算|算|跑|谱/.test(text)) return "算Yambo";
    if (/vasp/i.test(text) && /计算|算|跑|优化/.test(text)) return "算VASP";
    if (/结构优化|弛豫|驰豫/.test(text)) return "结构优化";
    if (/收敛测试|收敛/.test(text)) return "收敛测试";
    if (/能带/.test(text) && /计算|算|画|绘/.test(text)) return "计算能带";
    if (/态密度|\bDOS\b/i.test(text)) return "算态密度";
    if (/声子/.test(text)) return "计算声子";

    // Explicit "计算XXX" extraction
    const calcMatch = text.match(/计算\s*([一-龥A-Za-z0-9]{1,3})/);
    if (calcMatch && calcMatch[1] && !/^(一下|结果|完成|过程|方法)$/.test(calcMatch[1])) {
      return `计算${calcMatch[1]}`;
    }

    // Plotting & scripting
    if (/脚本/.test(text) && /绘|画|图/.test(text)) return "脚本绘图";
    if (/origin/i.test(text) && /绘|画|图/.test(text)) return "手绘出图";
    if (/绘图|画图|出图/.test(text)) return "绘图调优";

    // Meetings & progress sync
    if (/梳理.{0,5}进度/.test(text)) return "梳理进度";
    if (/组会/.test(text)) return "开组会";
    if (/答辩/.test(text)) return "准备答辩";
    if (/汇报/.test(text)) return "进度汇报";
    if (/开会|例会|周会|会议/.test(text)) return "开会";
    if (/讨论|交流|对接|面谈/.test(text)) return "讨论交流";

    // Coding / debugging / environment
    if (/安装|配置|搭建|部署/.test(text) && /环境|集群|账号|依赖|mcp/i.test(text)) return "配置环境";
    if (/脚本|代码|程序|插件|功能/.test(text) && /修|改|调|写|开发|重构|迭代|更新/.test(text)) return "开发调试";
    if (/bug|报错|排错|修复/i.test(text)) return "修复排错";

    // Writing / reading / review
    if (/论文|初稿|文稿|投稿|审稿|润色/.test(text)) return /改|修|润色|审/.test(text) ? "修改论文" : "写论文";
    if (/文献|调研|精读|泛读/.test(text)) return "文献调研";
    if (/复盘|总结|整理/.test(text)) return "整理复盘";

    // Rest / errands
    if (/放假|请假|休息|摸鱼/.test(text)) return "休息";
    if (/出差/.test(text)) return "出差";
    if (/体检|看病|医院/.test(text)) return "外出体检";
  }

  // 2. Fallback to compressed core phrase of highest-priority candidate
  for (const cand of candidates) {
    const fallback = compactFallbackPhrase(cand);
    if (fallback.length >= 2) return fallback;
  }
  return null;
}

/**
 * Generate a crisp ~4-character summary label for a day in Timeline Overview:
 * - No progress on today or past dates -> "休息"
 * - Future date with no content -> "" (blank)
 * - Active day -> concise semantic ~4-char phrase (e.g., "计算光谱", "装Yambo", "开会", "梳理进度")
 */
export function buildCompactDayLabel(
  ymd: string,
  todayYMD: string,
  lines: NoteLine[] | undefined,
  dailyNote: string | undefined,
  projectActivities: ProjectDayActivity[] = []
): CompactDaySummary {
  const validLines = (lines || []).filter(
    (l) => l.type !== "image" && cleanText(l.html).length > 0
  );
  const noteTrimmed = (dailyNote || "").trim();
  const hasContent =
    validLines.length > 0 || noteTrimmed.length > 0 || projectActivities.length > 0;

  if (!hasContent) {
    if (ymd > todayYMD) {
      return { label: "", isRest: false, isFutureEmpty: true };
    }
    return { label: "休息", isRest: true, isFutureEmpty: false };
  }

  // Prioritize completed items > running items > top-level items > project activities > daily note
  const candidates: string[] = [];
  for (const l of validLines) {
    if (l.type === "todo" && l.done) candidates.push(cleanText(l.html));
  }
  for (const l of validLines) {
    if (l.doing && !l.done) candidates.push(cleanText(l.html));
  }
  for (const l of validLines) {
    if ((l.indent ?? 0) === 0) {
      const t = cleanText(l.html);
      if (!candidates.includes(t)) candidates.push(t);
    }
  }
  for (const l of validLines) {
    const t = cleanText(l.html);
    if (!candidates.includes(t)) candidates.push(t);
  }
  for (const pa of projectActivities) {
    for (const d of pa.doneToday) candidates.push(d);
    for (const lg of pa.logsToday) candidates.push(lg.text);
    candidates.push(pa.title);
  }
  if (noteTrimmed) {
    for (const rawLn of noteTrimmed.split("\n")) {
      const clean = stripNoiseForCompact(rawLn);
      if (clean) {
        candidates.push(clean);
        break;
      }
    }
  }

  const label = extractSemanticCompactLabel(candidates) || "日常记录";
  return {
    label,
    isRest: label === "休息",
    isFutureEmpty: false
  };
}

