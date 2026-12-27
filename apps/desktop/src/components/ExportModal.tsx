import {exportBoardText} from "../noteBoard";
import React, { useMemo, useState } from "react";
import type {
  AiApiConfig,
  ArchivedWeekGroup,
  NoteLine,
  ProjectFootprintsMap,
  ProjectTask
} from "../types";
import type { CuratedThemeTokens } from "../themes";
import {
  WEEKDAYS_FULL,
  WEEKDAYS_SHORT,
  dayHasContent,
  parseYMD,
  shortMD,
  stripHtml
} from "../utils";
import { buildDayProjectFootprintGroups } from "../projectFootprints";
import { computeProjectStats, isTopicProject, resolveTopicColor } from "../projectUtils";
import { getLineMemoFullMarkdown, hasLineMemo } from "../lineMemoUtils";
import { exportNoteAsPdf } from "../exportNoteUtils";
import { callAiChatCompletion, isAiApiReady } from "../storage";
import { CloseIcon } from "./Icons";

function addDays(ymd: string, delta: number): string {
  const dt = parseYMD(ymd);
  dt.setDate(dt.getDate() + delta);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Detects pure numeric/code leaves like "103661-ep", "104652", "BSE01: 101610" */
function isPureCodeLeaf(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  // Pure digits / alphanumeric-hyphen codes, optionally followed by a very short tag
  if (/^[A-Za-z0-9._#\-+/: ]{1,22}$/.test(t) && /\d/.test(t)) return true;
  if (/^\d{4,10}(?:[-_][A-Za-z0-9]{1,8})?(?:\s*[（(][^）)]{1,14}[）)])?$/.test(t)) return true;
  return false;
}

interface ExportModalProps {
  tokens: CuratedThemeTokens;
  todayYMD: string;
  currentWeekDates: string[];
  archivedWeeks: ArchivedWeekGroup[];
  notes: Record<string, NoteLine[]>;
  projects: ProjectTask[];
  footprints: ProjectFootprintsMap;
  flowNoteDir?: string;
  aiApi?: AiApiConfig;
  onOpenSettings?: () => void;
  onWriteToDailyNote?: (ymd: string, md: string) => void;
  onClose: () => void;
}

interface ExportGroup {
  key: string;
  label: string;
  days: string[];
}

type ReportRange = "this_week" | "last_week" | "two_weeks" | "this_month";
type ReportEngine = "local" | "ai";
type AiReportStyle = "concise" | "meeting" | "detailed";

function getRangeDates(
  range: ReportRange,
  todayYMD: string,
  currentWeekDates: string[]
): { label: string; shortLabel: string; dates: string[] } {
  if (range === "this_week") {
    const start = currentWeekDates[0] || addDays(todayYMD, -6);
    const end = currentWeekDates[currentWeekDates.length - 1] || todayYMD;
    return {
      label: `本周 (${shortMD(start)} – ${shortMD(end)})`,
      shortLabel: `本周（${shortMD(start)}–${shortMD(end)}）`,
      dates: currentWeekDates.length > 0 ? currentWeekDates : [todayYMD]
    };
  }
  if (range === "last_week") {
    const baseStart = currentWeekDates[0] || addDays(todayYMD, -6);
    const dates = Array.from({ length: 7 }, (_, i) => addDays(baseStart, i - 7));
    return {
      label: `上周 (${shortMD(dates[0])} – ${shortMD(dates[6])})`,
      shortLabel: `上周（${shortMD(dates[0])}–${shortMD(dates[6])}）`,
      dates
    };
  }
  if (range === "two_weeks") {
    const dates = Array.from({ length: 14 }, (_, i) => addDays(todayYMD, i - 13));
    return {
      label: `近两周 (${shortMD(dates[0])} – ${shortMD(dates[13])})`,
      shortLabel: `近两周（${shortMD(dates[0])}–${shortMD(dates[13])}）`,
      dates
    };
  }
  const [y, m] = todayYMD.split("-").map(Number);
  const dt = parseYMD(todayYMD);
  const dayCount = dt.getDate();
  const dates: string[] = [];
  for (let d = 1; d <= dayCount; d++) {
    dates.push(
      `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
    );
  }
  return {
    label: `本月 (${m}月1日 – ${shortMD(todayYMD)})`,
    shortLabel: `本月（${m}月1日–${shortMD(todayYMD)}）`,
    dates
  };
}

export const ExportModal: React.FC<ExportModalProps> = ({
  tokens,
  todayYMD,
  currentWeekDates,
  archivedWeeks,
  notes,
  projects,
  footprints,
  flowNoteDir,
  aiApi,
  onOpenSettings,
  onWriteToDailyNote,
  onClose
}) => {
  const [modeTab, setModeTab] = useState<"report" | "raw">("report");
  const [rawSource, setRawSource] = useState<"projects" | "daily">("projects");
  const [reportEngine, setReportEngine] = useState<ReportEngine>("local");
  const [reportRange, setReportRange] = useState<ReportRange>("this_week");
  const [reportFormat, setReportFormat] = useState<"markdown" | "plain">("markdown");
  const [foldCodeLeaves, setFoldCodeLeaves] = useState<boolean>(true);
  const [selectedTopicFilter, setSelectedTopicFilter] = useState<string>("all");
  const [selectedReportChildIds, setSelectedReportChildIds] = useState<Set<string>>(() => new Set());
  const [aiStyle, setAiStyle] = useState<AiReportStyle>("concise");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiDraft, setAiDraft] = useState<string>("");
  const [aiErr, setAiErr] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Per-project / per-child-task selective note export state
  const [selectedExportProjectIds, setSelectedExportProjectIds] = useState<Set<string>>(() => new Set());
  const [incProjNotes, setIncProjNotes] = useState(true);
  const [incProjOutline, setIncProjOutline] = useState(true);
  const [incProjMemos, setIncProjMemos] = useState(true);
  const [incProjLogs, setIncProjLogs] = useState(false);

  const flashMsg = (msg: string) => {
    setActionMsg(msg);
    window.setTimeout(() => setActionMsg((c) => (c === msg ? null : c)), 2200);
  };

  const filterItems = useMemo(() => {
    const active = projects.filter((p) => !p.archived);
    const topicIds = new Set(active.filter((p) => isTopicProject(p)).map((p) => p.id));
    return active.filter((p) => isTopicProject(p) || !p.topicId || !topicIds.has(p.topicId));
  }, [projects]);

  const activeTopicChildrenForReport = useMemo(() => {
    if (selectedTopicFilter === "all") return [];
    const selectedObj = projects.find((p) => p.id === selectedTopicFilter);
    if (!selectedObj || !isTopicProject(selectedObj)) return [];
    return projects.filter((p) => !isTopicProject(p) && p.topicId === selectedObj.id);
  }, [projects, selectedTopicFilter]);

  const filteredProjects = useMemo(() => {
    if (selectedTopicFilter === "all") return projects;
    if (activeTopicChildrenForReport.length > 0 && selectedReportChildIds.size > 0) {
      return projects.filter((p) => selectedReportChildIds.has(p.id));
    }
    return projects.filter(
      (p) => p.id === selectedTopicFilter || p.topicId === selectedTopicFilter
    );
  }, [projects, selectedTopicFilter, activeTopicChildrenForReport.length, selectedReportChildIds]);

  // Smart Human-Friendly Local Synthesis + Raw Material for AI
  const { reportMarkdown, reportPlain, aiPromptPayload, reportStats } = useMemo(() => {
    const { label: rangeLabel, shortLabel, dates } = getRangeDates(
      reportRange,
      todayYMD,
      currentWeekDates
    );
    const projById = new Map(filteredProjects.map((p) => [p.id, p]));

    type StageItem = {
      lineId: string;
      parts: string[]; // ancestor segments + leaf
      day: string;
    };

    type ProjBucket = {
      projectId: string;
      title: string;
      topicTitle?: string;
      done: Map<string, StageItem>;
      doing: Map<string, StageItem>;
      logs: Array<{ ts: string; text: string }>;
      noteHeadings: Set<string>;
    };
    const buckets = new Map<string, ProjBucket>();

    const ensureBucket = (pid: string, fallbackTitle: string): ProjBucket => {
      let b = buckets.get(pid);
      if (!b) {
        const proj = projById.get(pid);
        const parentTopic = proj?.topicId ? projects.find((p) => p.id === proj.topicId) : undefined;
        b = {
          projectId: pid,
          title: proj?.title || fallbackTitle,
          topicTitle: parentTopic?.title,
          done: new Map(),
          doing: new Map(),
          logs: [],
          noteHeadings: new Set()
        };
        buckets.set(pid, b);
      }
      return b;
    };

    for (const d of dates) {
      const dayGroups = buildDayProjectFootprintGroups(d, filteredProjects, footprints[d]);
      for (const g of dayGroups) {
        const b = ensureBucket(g.projectId, g.projectTitle);
        for (const it of g.items) {
          const parts = it.fullLabel
            .split(" › ")
            .map((seg) => seg.trim())
            .filter(Boolean);
          const item: StageItem = { lineId: it.lineId, parts, day: shortMD(d) };
          if (it.recordedState === "done") {
            b.done.set(it.lineId, item);
            b.doing.delete(it.lineId);
          } else if (it.recordedState === "doing") {
            if (!b.done.has(it.lineId)) {
              b.doing.set(it.lineId, item);
            }
          }
        }
        for (const lg of g.logsToday) {
          b.logs.push({
            ts: `${shortMD(d)}${lg.timeHHMM ? ` ${lg.timeHHMM}` : ""}`,
            text: lg.text
          });
        }
        if (g.noteUpdate) {
          b.noteHeadings.add(g.noteUpdate.heading || "任务笔记已更新");
        }
      }
    }

    // Group items hierarchically by top-level phase and fold repetitive prefixes / pure-code leaves
    const summarizeStageItems = (items: StageItem[]): string[] => {
      if (items.length === 0) return [];
      // Build full path set to skip redundant parent items whose meaningful children are also present
      const normalized = items.map((it) => {
        const parts = [...it.parts];
        return { ...it, parts, pathKey: parts.join(" › ") };
      });

      // Group by first-level phase (root)
      const byRoot = new Map<
        string,
        {
          directOnly: boolean;
          subSteps: Map<string, { detailCount: number; meaningfulChildren: Set<string> }>;
          standaloneLeaves: Set<string>;
        }
      >();

      for (const it of normalized) {
        const root = it.parts[0] || "";
        if (!root) continue;
        let grp = byRoot.get(root);
        if (!grp) {
          grp = { directOnly: false, subSteps: new Map(), standaloneLeaves: new Set() };
          byRoot.set(root, grp);
        }
        if (it.parts.length === 1) {
          grp.directOnly = true;
          continue;
        }
        const leaf = it.parts[it.parts.length - 1];
        const midParts = it.parts.slice(1, -1);

        if (foldCodeLeaves && isPureCodeLeaf(leaf)) {
          // Roll pure job/number codes up to their immediate meaningful parent
          const meaningfulParent =
            [...midParts].reverse().find((seg) => !isPureCodeLeaf(seg)) || root;
          if (meaningfulParent === root) {
            const sub = grp.subSteps.get("__root__") || {
              detailCount: 0,
              meaningfulChildren: new Set<string>()
            };
            sub.detailCount += 1;
            grp.subSteps.set("__root__", sub);
          } else {
            const sub = grp.subSteps.get(meaningfulParent) || {
              detailCount: 0,
              meaningfulChildren: new Set<string>()
            };
            sub.detailCount += 1;
            grp.subSteps.set(meaningfulParent, sub);
          }
        } else if (midParts.length > 0) {
          // Check if this item is just a parent of another meaningful item already in the set
          const hasMeaningfulDescendant = normalized.some(
            (other) =>
              other.pathKey !== it.pathKey &&
              other.pathKey.startsWith(`${it.pathKey} › `) &&
              !(foldCodeLeaves && isPureCodeLeaf(other.parts[other.parts.length - 1]))
          );
          if (hasMeaningfulDescendant) continue;
          const parentStep = midParts[midParts.length - 1];
          const sub = grp.subSteps.get(parentStep) || {
            detailCount: 0,
            meaningfulChildren: new Set<string>()
          };
          sub.meaningfulChildren.add(leaf);
          grp.subSteps.set(parentStep, sub);
        } else {
          // 2-level item: root -> leaf
          const hasChild = normalized.some(
            (other) =>
              other.pathKey !== it.pathKey && other.pathKey.startsWith(`${it.pathKey} › `)
          );
          if (!hasChild) {
            grp.standaloneLeaves.add(leaf);
          } else {
            // Ensure parent step exists so code leaves rolled into it show cleanly
            if (!grp.subSteps.has(leaf)) {
              grp.subSteps.set(leaf, { detailCount: 0, meaningfulChildren: new Set() });
            }
          }
        }
      }

      const outLines: string[] = [];
      for (const [root, grp] of byRoot.entries()) {
        const clauses: string[] = [];
        const rootCodes = grp.subSteps.get("__root__");
        for (const [step, info] of grp.subSteps.entries()) {
          if (step === "__root__") continue;
          const kids = Array.from(info.meaningfulChildren);
          if (kids.length > 0) {
            clauses.push(`${step}（${kids.join("；")}）`);
          } else if (info.detailCount > 0) {
            clauses.push(`${step}（含 ${info.detailCount} 项明细）`);
          } else {
            clauses.push(step);
          }
        }
        for (const leaf of grp.standaloneLeaves) {
          clauses.push(leaf);
        }
        if (clauses.length === 0) {
          if (rootCodes && rootCodes.detailCount > 0) {
            outLines.push(`- **${root}**（完成 ${rootCodes.detailCount} 项明细）`);
          } else if (grp.directOnly) {
            outLines.push(`- ${root}`);
          }
        } else if (clauses.length === 1) {
          outLines.push(`- **${root}**：${clauses[0]}`);
        } else {
          outLines.push(`- **${root}**`);
          for (const c of clauses) {
            outLines.push(`  - ${c}`);
          }
        }
      }
      return outLines;
    };

    const dailyDone: Array<{ day: string; text: string }> = [];
    const dailyDoing: Array<{ day: string; text: string }> = [];
    for (const d of dates) {
      for (const ln of notes[d] || []) {
        if (ln.type === "image") continue;
        const txt = stripHtml(ln.html).trim();
        if (!txt) continue;
        if (ln.type === "todo" && ln.done) {
          dailyDone.push({ day: shortMD(d), text: txt });
        } else if (ln.type === "todo" && ln.doing) {
          dailyDoing.push({ day: shortMD(d), text: txt });
        }
      }
    }

    const nextPlanItems: Array<{ projTitle: string; text: string; isDoing: boolean }> = [];
    for (const p of filteredProjects) {
      if (p.archived || isTopicProject(p)) continue;
      let addedForProj = 0;
      for (const ln of p.lines) {
        if (ln.type !== "todo" || ln.done) continue;
        const txt = stripHtml(ln.html).trim();
        if (!txt || (foldCodeLeaves && isPureCodeLeaf(txt))) continue;
        if (ln.doing || addedForProj < 2) {
          nextPlanItems.push({ projTitle: p.title, text: txt, isDoing: Boolean(ln.doing) });
          addedForProj += 1;
          if (addedForProj >= 3) break;
        }
      }
    }

    const totalProjDone = Array.from(buckets.values()).reduce((s, b) => s + b.done.size, 0);
    const totalProjDoing = Array.from(buckets.values()).reduce((s, b) => s + b.doing.size, 0);
    const topNames = Array.from(
      new Set(Array.from(buckets.values()).map((b) => b.topicTitle || b.title))
    ).slice(0, 3);

    const leadSummary =
      buckets.size > 0
        ? `${shortLabel}重点推进了「${topNames.join("」「")}」${
            buckets.size > topNames.length ? `等 ${buckets.size} 项课题/任务` : ""
          }，累计完成 ${totalProjDone + dailyDone.length} 项进展${
            totalProjDoing + dailyDoing.length > 0
              ? `，目前有 ${totalProjDoing + dailyDoing.length} 项持续推进中`
              : ""
          }。`
        : `${shortLabel}主要处理了 ${dailyDone.length} 项日常事项${
            dailyDoing.length > 0 ? `，另有 ${dailyDoing.length} 项跟进中` : ""
          }。`;

    const md: string[] = [`# 周期总结 · ${rangeLabel}`, "", `> ${leadSummary}`, ""];
    md.push("## 一、重点进展", "");
    if (buckets.size === 0) {
      md.push("- 本周期暂无课题推进记录。", "");
    } else {
      for (const b of buckets.values()) {
        const heading = b.topicTitle ? `${b.topicTitle} · ${b.title}` : b.title;
        md.push(`### ${heading}`);
        const doneLines = summarizeStageItems(Array.from(b.done.values()));
        const doingLines = summarizeStageItems(Array.from(b.doing.values()));
        if (doneLines.length > 0) {
          md.push(...doneLines);
        }
        if (doingLines.length > 0) {
          md.push("- **持续推进中**：");
          for (const dl of doingLines) {
            md.push(`  ${dl}`);
          }
        }
        for (const lg of b.logs) {
          md.push(`- 阶段手记（${lg.ts}）：${lg.text}`);
        }
        if (b.noteHeadings.size > 0) {
          md.push(`- 补充笔记：${Array.from(b.noteHeadings).join("；")}`);
        }
        md.push("");
      }
    }

    if (dailyDone.length > 0 || dailyDoing.length > 0) {
      md.push("## 二、日常事务与协作", "");
      for (const it of dailyDone) {
        md.push(`- 已完成：${it.text}（${it.day}）`);
      }
      for (const it of dailyDoing) {
        md.push(`- 跟进中：${it.text}（${it.day}）`);
      }
      md.push("");
    }

    md.push(`## ${dailyDone.length > 0 || dailyDoing.length > 0 ? "三" : "二"}、下阶段计划`, "");
    if (nextPlanItems.length === 0) {
      md.push("- 待补充下阶段重点安排。", "");
    } else {
      for (const np of nextPlanItems.slice(0, 10)) {
        md.push(`- ${np.isDoing ? "继续推进" : "计划推进"}【${np.projTitle}】：${np.text}`);
      }
      md.push("");
    }

    const mdText = md.join("\n").trim();
    const plain = mdText
      .replace(/^# /gm, "")
      .replace(/^> /gm, "")
      .replace(/^## /gm, "\n")
      .replace(/^### /gm, "【")
      .replace(/^(【[^\n]+)$/gm, "$1】")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/^  - /gm, "  · ")
      .replace(/^- /gm, "• ")
      .trim();

    const aiPrompt = `请根据以下我用 FlowNote 记录的「${rangeLabel}」工作原始摘要，帮我整理成一份自然、凝练、有人情味且重点突出的周期周报。\n要求：\n1. 合并同一阶段的零碎任务和重复描述，省略无意义的纯编号细节，重点提炼「完成了什么核心工作、得出了什么结论/产出、目前卡点或推进中事项、下阶段计划」；\n2. 语言自然流畅，像真人写给导师/团队/自己的复盘，不要生硬罗列打卡记录；\n3. 保持清晰的分点结构（总览 + 分主题核心进展 + 下阶段计划）。\n\n【原始记录】\n${mdText}`;

    return {
      reportMarkdown: mdText,
      reportPlain: plain,
      aiPromptPayload: aiPrompt,
      reportStats: {
        projectCount: buckets.size,
        doneCount: totalProjDone + dailyDone.length,
        doingCount: totalProjDoing + dailyDoing.length
      }
    };
  }, [reportRange, todayYMD, currentWeekDates, filteredProjects, projects, footprints, notes, foldCodeLeaves]);

  const handleGenerateAiReport = async () => {
    if (!isAiApiReady(aiApi)) {
      setAiErr("尚未配置 AI 接口，可在「设置 → 接入 AI 助手」填写免费模型（如智谱 glm-4-flash）或本地 Ollama。");
      return;
    }
    setAiBusy(true);
    setAiErr(null);
    const styleInstruction =
      aiStyle === "meeting"
        ? "采用适合口头周会/组会汇报的自然口语风格，开头 2 句话总览，正文分 2-4 个重点讲清核心成果与结论，结尾附下周重点。"
        : aiStyle === "detailed"
          ? "采用详尽复盘风格，保留关键阶段细节、阶段手记与结论脉络，结构严谨清晰，便于长期归档。"
          : "采用精炼书面汇报风格，高度提炼核心结论、阶段产出与下阶段计划，去除冗余编号和重复描述，字数克制在 300-600 字。";

    try {
      const result = await callAiChatCompletion({
        baseUrl: aiApi!.baseUrl || "https://open.bigmodel.cn/api/paas/v4",
        apiKey: aiApi!.apiKey || "",
        model: aiApi!.model || "glm-4-flash",
        systemPrompt: `你是一位擅长提炼周期进展与项目复盘的高级助理。${styleInstruction} 请直接输出最终周报正文（使用简洁清晰的 Markdown），不要输出多余寒暄。`,
        userPrompt: reportMarkdown
      });
      setAiDraft(result);
      flashMsg("AI 周报已生成 ✓");
    } catch (e) {
      setAiErr(String(e));
    } finally {
      setAiBusy(false);
    }
  };

  // ---- Original Selective Raw Notes Export ----
  const groups = useMemo<ExportGroup[]>(() => {
    const list: ExportGroup[] = [];
    const curDays = currentWeekDates.filter((d) => dayHasContent(notes[d]));
    if (curDays.length > 0) {
      list.push({
        key: "current",
        label: `当前周 (${shortMD(currentWeekDates[0])} - ${shortMD(currentWeekDates[6])})`,
        days: curDays
      });
    }
    archivedWeeks.forEach((g) => {
      list.push({ key: g.key, label: g.label, days: g.days });
    });
    return list;
  }, [currentWeekDates, archivedWeeks, notes]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    const init = new Set<string>();
    const cur = groups.find((g) => g.key === "current");
    cur?.days.forEach((d) => {
      (notes[d] || []).forEach((l) => {
        if (l.type === "image" || stripHtml(l.html) !== "") init.add(l.id);
      });
    });
    return init;
  });

  const selectPreset = (preset: "all" | "current" | "todos" | "none") => {
    const next = new Set<string>();
    if (preset !== "none") {
      groups.forEach((g) => {
        if (preset === "current" && g.key !== "current") return;
        g.days.forEach((d) => {
          (notes[d] || []).forEach((l) => {
            if (l.type !== "image" && stripHtml(l.html) === "") return;
            if (preset === "todos" && l.type !== "todo") return;
            next.add(l.id);
          });
        });
      });
    }
    setSelectedIds(next);
  };

  const toggleLine = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleDay = (ymd: string) => {
    const ids = (notes[ymd] || [])
      .filter((l) => l.type === "image" || stripHtml(l.html) !== "")
      .map((l) => l.id);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const all = ids.every((id) => next.has(id));
      ids.forEach((id) => (all ? next.delete(id) : next.add(id)));
      return next;
    });
  };

  const toggleGroup = (g: ExportGroup) => {
    const ids: string[] = [];
    g.days.forEach((d) => {
      (notes[d] || []).forEach((l) => {
        if (l.type === "image" || stripHtml(l.html) !== "") ids.push(l.id);
      });
    });
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const all = ids.every((id) => next.has(id));
      ids.forEach((id) => (all ? next.delete(id) : next.add(id)));
      return next;
    });
  };

  // ---- Project & Child-Task Selective Notes Export ----
  const projectExportTree = useMemo(() => {
    const activeTopics = projects.filter((p) => isTopicProject(p));
    const topicIds = new Set(activeTopics.map((t) => t.id));
    const topicGroups = activeTopics.map((topic) => ({
      topic,
      children: projects.filter((p) => !isTopicProject(p) && p.topicId === topic.id)
    }));
    const soloTasks = projects.filter(
      (p) => !isTopicProject(p) && (!p.topicId || !topicIds.has(p.topicId))
    );
    return { topicGroups, soloTasks };
  }, [projects]);

  const toggleExportProjectId = (pid: string) => {
    setSelectedExportProjectIds((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  };

  const toggleExportTopicGroup = (topicId: string, childIds: string[]) => {
    const allIds = [topicId, ...childIds];
    setSelectedExportProjectIds((prev) => {
      const next = new Set(prev);
      const allSelected = allIds.every((id) => next.has(id));
      allIds.forEach((id) => (allSelected ? next.delete(id) : next.add(id)));
      return next;
    });
  };

  const selectProjectExportPreset = (preset: "all" | "with_notes" | "none") => {
    if (preset === "none") {
      setSelectedExportProjectIds(new Set());
      return;
    }
    const next = new Set<string>();
    for (const p of projects) {
      if (preset === "with_notes") {
        if (exportBoardText(p).trim().length > 0) next.add(p.id);
      } else {
        next.add(p.id);
      }
    }
    setSelectedExportProjectIds(next);
  };

  const projectsExportMarkdown = useMemo(() => {
    const blocks: string[] = [];
    const renderOne = (p: ProjectTask, headingPrefix: string): string => {
      const parts: string[] = [];
      const stats = computeProjectStats(p.lines || []);
      parts.push(`${headingPrefix} ${p.title}${isTopicProject(p) ? "（课题）" : `（进度 ${stats.percent}%）`}`);

      if (incProjNotes && exportBoardText(p).trim()) {
        parts.push("", exportBoardText(p).trim());
      }

      if (incProjOutline) {
        const outlineLines: string[] = [];
        for (const l of p.lines || []) {
          if (l.type === "image") {
            outlineLines.push(`![${l.name || "image"}](assets/${l.name || "image.png"})`);
            continue;
          }
          const txt = stripHtml(l.html).trim();
          if (!txt) continue;
          const indent = "  ".repeat(Math.max(0, Math.min(9, l.indent ?? 0)));
          if (l.type === "todo") {
            const mark = l.done ? "x" : l.doing ? "-" : " ";
            outlineLines.push(`${indent}- [${mark}] ${txt}`);
          } else if (l.type === "numbered") {
            outlineLines.push(`${indent}1. ${txt}`);
          } else {
            outlineLines.push(`${indent}- ${txt}`);
          }
          if (incProjMemos && hasLineMemo(l)) {
            const memoMd = getLineMemoFullMarkdown(l);
            if (memoMd) {
              const quoted = memoMd
                .split("\n")
                .map((ml) => `${indent}  > ${ml}`)
                .join("\n");
              outlineLines.push(quoted);
            }
          }
        }
        if (outlineLines.length > 0) {
          parts.push("", "#### 大纲与进度", "", outlineLines.join("\n"));
        }
      } else if (incProjMemos) {
        const memoOnly: string[] = [];
        for (const l of p.lines || []) {
          if (l.type === "image" || !hasLineMemo(l)) continue;
          const txt = stripHtml(l.html).trim();
          const memoMd = getLineMemoFullMarkdown(l);
          if (memoMd) {
            memoOnly.push(`- **${txt || "条目随记"}**\n${memoMd.split("\n").map((s) => `  > ${s}`).join("\n")}`);
          }
        }
        if (memoOnly.length > 0) {
          parts.push("", "#### 条目随记", "", memoOnly.join("\n"));
        }
      }

      if (incProjLogs && (p.logs || []).length > 0) {
        const logLines = p.logs.map((lg) => `- **${lg.ts}**：${lg.text}`);
        parts.push("", "#### 进展手记", "", logLines.join("\n"));
      }
      return parts.join("\n").trim();
    };

    for (const grp of projectExportTree.topicGroups) {
      const topicSelected = selectedExportProjectIds.has(grp.topic.id);
      const pickedChildren = grp.children.filter((c) => selectedExportProjectIds.has(c.id));
      if (!topicSelected && pickedChildren.length === 0) continue;
      const section: string[] = [];
      if (topicSelected) {
        section.push(renderOne(grp.topic, "##"));
      } else {
        section.push(`## ${grp.topic.title}（课题）`);
      }
      for (const ch of pickedChildren) {
        section.push(renderOne(ch, "###"));
      }
      blocks.push(section.join("\n\n"));
    }

    for (const solo of projectExportTree.soloTasks) {
      if (!selectedExportProjectIds.has(solo.id)) continue;
      blocks.push(renderOne(solo, "##"));
    }
    return blocks.join("\n\n---\n\n");
  }, [
    projectExportTree,
    selectedExportProjectIds,
    incProjNotes,
    incProjOutline,
    incProjMemos,
    incProjLogs
  ]);

  const rawMarkdown = useMemo(() => {
    const out: string[] = [];
    groups.forEach((g) => {
      const dayBlocks: string[] = [];
      g.days.forEach((d) => {
        const picked = (notes[d] || []).filter((l) => selectedIds.has(l.id));
        if (picked.length === 0) return;
        const wd = WEEKDAYS_FULL[parseYMD(d).getDay()];
        const linesMd = picked.map((l) => {
          if (l.type === "image") return `![${l.name || "image"}](assets/${l.name || "image.png"})`;
          const prefix = "  ".repeat(Math.max(0, Math.min(9, l.indent ?? 0)));
          const txt = stripHtml(l.html);
          if (l.type === "todo") {
            const mark = l.done ? "x" : l.doing ? "-" : " ";
            return `${prefix}- [${mark}] ${txt}`;
          }
          if (l.type === "bullet") return `${prefix}- ${txt}`;
          return `${prefix}${txt}`;
        });
        dayBlocks.push(`### ${d} ${wd}\n${linesMd.join("\n")}`);
      });
      if (dayBlocks.length > 0) {
        out.push(`## ${g.label}\n\n${dayBlocks.join("\n\n")}`);
      }
    });
    return out.join("\n\n---\n\n");
  }, [groups, notes, selectedIds]);

  const activeLocalText = reportFormat === "markdown" ? reportMarkdown : reportPlain;
  const activeOutputText = reportEngine === "ai" && aiDraft.trim() ? aiDraft : activeLocalText;

  const copyText = async (text: string, label: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      flashMsg(label);
    } catch {
      flashMsg("复制失败，请手动选中复制");
    }
  };

  const downloadFile = (content: string, filename: string) => {
    if (!content) return;
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    flashMsg(`已导出 ${filename}`);
  };

  const pillStyle = (active: boolean): React.CSSProperties =>
    active
      ? {
          backgroundColor: tokens.accentSoft,
          borderColor: tokens.accent,
          color: tokens.accent,
          fontWeight: 600
        }
      : {
          backgroundColor: tokens.cardBg,
          borderColor: tokens.border,
          color: tokens.text
        };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-3 font-ui"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[680px] max-h-[88vh] rounded-2xl flex flex-col overflow-hidden text-xs shadow-2xl"
        style={{
          background: tokens.popoverBg,
          color: tokens.text,
          border: `1px solid ${tokens.border}`,
          backdropFilter: "blur(20px)"
        }}
      >
        {/* Header with Mode Switch */}
        <div
          className="px-4 py-2.5 flex items-center justify-between gap-3 shrink-0"
          style={{ borderBottom: `1px solid ${tokens.border}` }}
        >
          <div
            className="inline-flex items-center gap-1 p-0.5 rounded-lg"
            style={{ backgroundColor: tokens.cardBg, border: `1px solid ${tokens.border}` }}
          >
            {(
              [
                { id: "report", label: "周期周报" },
                { id: "raw", label: "笔记与记录导出" }
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setModeTab(t.id)}
                className="px-3 py-1 rounded-md text-xs cursor-pointer transition-colors"
                style={
                  modeTab === t.id
                    ? { backgroundColor: tokens.accentSoft, color: tokens.accent, fontWeight: 600 }
                    : { color: tokens.muted }
                }
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {actionMsg && (
              <span
                className="text-[0.6875rem] px-2 py-0.5 rounded-full font-medium"
                style={{ backgroundColor: tokens.accentSoft, color: tokens.accent }}
              >
                {actionMsg}
              </span>
            )}
            <button type="button" onClick={onClose} className="icon-btn w-6 h-6 opacity-65 hover:opacity-100">
              <CloseIcon size={13} />
            </button>
          </div>
        </div>

        {modeTab === "report" ? (
          <>
            {/* Report Controls */}
            <div className="px-4 py-2.5 space-y-2 shrink-0" style={{ borderBottom: `1px solid ${tokens.border}` }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {/* Local vs AI Engine Switch */}
                <div
                  className="inline-flex items-center gap-1 p-0.5 rounded-lg"
                  style={{ backgroundColor: tokens.cardBg, border: `1px solid ${tokens.border}` }}
                >
                  {(
                    [
                      { id: "local", label: "本地智能整理" },
                      { id: "ai", label: "✦ AI 智能整理" }
                    ] as const
                  ).map((eng) => (
                    <button
                      key={eng.id}
                      type="button"
                      onClick={() => setReportEngine(eng.id)}
                      className="px-2.5 py-1 rounded-md text-[0.6875rem] cursor-pointer transition-colors"
                      style={
                        reportEngine === eng.id
                          ? { backgroundColor: tokens.accentSoft, color: tokens.accent, fontWeight: 600 }
                          : { color: tokens.muted }
                      }
                    >
                      {eng.label}
                    </button>
                  ))}
                </div>

                {/* Range Pills */}
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: "this_week", label: "本周" },
                      { id: "last_week", label: "上周" },
                      { id: "two_weeks", label: "近两周" },
                      { id: "this_month", label: "本月" }
                    ] as const
                  ).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setReportRange(r.id)}
                      className="px-2 py-1 rounded-md border text-[0.6875rem] cursor-pointer transition-colors"
                      style={pillStyle(reportRange === r.id)}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Second row: Topic Filter with visible horizontal scrollbar + Engine-Specific Options */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                {filterItems.length > 0 ? (
                  <div
                    onWheel={(e) => {
                      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                        e.currentTarget.scrollLeft += e.deltaY;
                      }
                    }}
                    title="滚轮或拖动下方滑块横向浏览全部课题"
                    className="flex items-center gap-1 overflow-x-auto fn-hscroll pb-1 flex-1 min-w-[200px]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTopicFilter("all");
                        setSelectedReportChildIds(new Set());
                      }}
                      className="px-2 py-0.5 rounded-full border text-[0.65625rem] shrink-0 cursor-pointer"
                      style={pillStyle(selectedTopicFilter === "all")}
                    >
                      全部课题
                    </button>
                    {filterItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSelectedTopicFilter(item.id);
                          setSelectedReportChildIds(new Set());
                        }}
                        className="px-2 py-0.5 rounded-full border text-[0.65625rem] shrink-0 max-w-[140px] truncate cursor-pointer"
                        style={pillStyle(selectedTopicFilter === item.id)}
                      >
                        {item.title}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span />
                )}

                {reportEngine === "local" ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setFoldCodeLeaves((v) => !v)}
                      className="px-2 py-0.5 rounded-md border text-[0.65625rem] cursor-pointer"
                      style={pillStyle(foldCodeLeaves)}
                      title="自动把纯数字/作业号明细向上汇总，避免流水账刷屏"
                    >
                      {foldCodeLeaves ? "✓ 归并纯编号" : "显示全部编号"}
                    </button>
                    <div className="inline-flex items-center gap-1">
                      {(
                        [
                          { id: "markdown", label: "MD" },
                          { id: "plain", label: "纯文本" }
                        ] as const
                      ).map((fmt) => (
                        <button
                          key={fmt.id}
                          type="button"
                          onClick={() => setReportFormat(fmt.id)}
                          className="px-2 py-0.5 rounded-md border text-[0.65625rem] cursor-pointer"
                          style={pillStyle(reportFormat === fmt.id)}
                        >
                          {fmt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-1 shrink-0">
                    {(
                      [
                        { id: "concise", label: "精炼汇报" },
                        { id: "meeting", label: "口语周会" },
                        { id: "detailed", label: "详尽复盘" }
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setAiStyle(st.id)}
                        className="px-2 py-0.5 rounded-md border text-[0.65625rem] cursor-pointer"
                        style={pillStyle(aiStyle === st.id)}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Optional child-task sub-filter when a Topic is selected */}
              {activeTopicChildrenForReport.length > 0 && (
                <div
                  onWheel={(e) => {
                    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                      e.currentTarget.scrollLeft += e.deltaY;
                    }
                  }}
                  className="flex items-center gap-1 overflow-x-auto fn-hscroll pb-1 pt-0.5 text-[0.625rem]"
                >
                  <span className="opacity-60 shrink-0 mr-0.5">子任务：</span>
                  <button
                    type="button"
                    onClick={() => setSelectedReportChildIds(new Set())}
                    className="px-2 py-0.5 rounded-full border shrink-0 cursor-pointer"
                    style={pillStyle(selectedReportChildIds.size === 0)}
                  >
                    全部 ({activeTopicChildrenForReport.length})
                  </button>
                  {activeTopicChildrenForReport.map((ch) => {
                    const checked = selectedReportChildIds.has(ch.id);
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() =>
                          setSelectedReportChildIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(ch.id)) next.delete(ch.id);
                            else next.add(ch.id);
                            return next;
                          })
                        }
                        className="px-2 py-0.5 rounded-full border shrink-0 max-w-[140px] truncate cursor-pointer"
                        style={pillStyle(checked)}
                      >
                        {checked ? "✓ " : ""}{ch.title}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Report Body */}
            <div className="flex-1 min-h-0 overflow-y-auto fine-scroll p-4 space-y-2.5">
              {reportEngine === "ai" && (
                <div
                  className="p-2.5 rounded-xl flex flex-wrap items-center justify-between gap-2 text-[0.6875rem]"
                  style={{
                    backgroundColor: tokens.cardBg,
                    border: `1px solid ${tokens.border}`
                  }}
                >
                  <div className="min-w-0">
                    {isAiApiReady(aiApi) ? (
                      <span>
                        已连接模型：<b className="font-mono-code">{aiApi?.model || "glm-4-flash"}</b>
                      </span>
                    ) : (
                      <span style={{ color: tokens.muted }}>
                        尚未配置 AI 接口，可在「设置 → 接入 AI 助手」选用免费的智谱 glm-4-flash / 硅基流动 / 本地 Ollama
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isAiApiReady(aiApi) ? (
                      <button
                        type="button"
                        disabled={aiBusy}
                        onClick={handleGenerateAiReport}
                        className="px-3 py-1 rounded-lg text-[0.6875rem] font-semibold text-white cursor-pointer disabled:opacity-50"
                        style={{ backgroundColor: tokens.accent }}
                      >
                        {aiBusy ? "AI 正在整理中…" : aiDraft ? "重新生成" : "✦ 生成 AI 周报"}
                      </button>
                    ) : (
                      <>
                        {onOpenSettings && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenSettings();
                            }}
                            className="px-2.5 py-1 rounded-lg text-[0.6875rem] font-semibold text-white cursor-pointer"
                            style={{ backgroundColor: tokens.accent }}
                          >
                            去配置 API
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            copyText(aiPromptPayload, "已复制整理指令与素材，可直接贴进任意 AI ✓")
                          }
                          className="px-2.5 py-1 rounded-lg border text-[0.6875rem] cursor-pointer"
                          style={pillStyle(false)}
                        >
                          复制给网页版 AI
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {aiErr && (
                <div className="px-3 py-2 rounded-xl text-[0.6875rem] text-amber-600 border border-amber-500/30 bg-amber-500/10">
                  {aiErr}
                </div>
              )}

              {reportEngine === "ai" && aiDraft ? (
                <textarea
                  value={aiDraft}
                  onChange={(e) => setAiDraft(e.target.value)}
                  className="w-full min-h-[300px] rounded-xl p-3.5 text-[0.75rem] leading-relaxed font-ui outline-none resize-y"
                  style={{
                    backgroundColor: tokens.cardBg,
                    border: `1px solid ${tokens.border}`,
                    color: tokens.text
                  }}
                />
              ) : (
                <pre
                  className="w-full whitespace-pre-wrap break-words rounded-xl p-3.5 text-[0.75rem] leading-relaxed font-ui select-text m-0"
                  style={{
                    backgroundColor: tokens.cardBg,
                    border: `1px solid ${tokens.border}`,
                    color: tokens.text
                  }}
                >
                  {activeLocalText}
                </pre>
              )}
            </div>

            {/* Report Footer */}
            <div
              className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
              style={{ borderTop: `1px solid ${tokens.border}` }}
            >
              <span className="text-[0.6875rem] tabular-nums" style={{ color: tokens.muted }}>
                涉及 {reportStats.projectCount} 项课题 · 完成 {reportStats.doneCount} · 推进中 {reportStats.doingCount}
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {reportEngine === "local" && (
                  <button
                    type="button"
                    onClick={() =>
                      copyText(aiPromptPayload, "已复制提示词与素材，可直接发给任意 AI 润色 ✓")
                    }
                    className="px-2.5 py-1.5 rounded-lg border text-[0.6875rem] cursor-pointer"
                    style={pillStyle(false)}
                    title="打包复制周报整理提示词与本周期素材，粘贴到网页版 DeepSeek / ChatGPT / Claude"
                  >
                    复制给 AI
                  </button>
                )}
                {onWriteToDailyNote && (
                  <button
                    type="button"
                    onClick={() => {
                      onWriteToDailyNote(todayYMD, activeOutputText);
                      flashMsg("已追加写入今日每日笔记 ✓");
                    }}
                    className="px-2.5 py-1.5 rounded-lg border text-[0.6875rem] cursor-pointer"
                    style={pillStyle(false)}
                  >
                    写入今日笔记
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => copyText(activeOutputText, "已复制周报 ✓")}
                  className="px-2.5 py-1.5 rounded-lg border text-[0.6875rem] cursor-pointer"
                  style={pillStyle(false)}
                >
                  一键复制
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportNoteAsPdf({
                      title: `周期周报 ${todayYMD}`,
                      markdown: reportEngine === "ai" && aiDraft.trim() ? aiDraft : reportMarkdown,
                      flowNoteDir
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg border text-[0.6875rem] cursor-pointer"
                  style={pillStyle(false)}
                >
                  导出 PDF
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      activeOutputText,
                      `FlowNote_周报_${todayYMD}.${
                        reportEngine === "local" && reportFormat === "plain" ? "txt" : "md"
                      }`
                    )
                  }
                  className="px-3 py-1.5 rounded-lg text-[0.6875rem] font-semibold cursor-pointer text-white"
                  style={{ backgroundColor: tokens.accent }}
                >
                  导出文件
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Source Switcher: Topic/Task Notes vs Time Flow Daily Records */}
            <div
              className="px-4 py-2 space-y-2 shrink-0"
              style={{ borderBottom: `1px solid ${tokens.border}` }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className="inline-flex items-center gap-1 p-0.5 rounded-lg"
                  style={{ backgroundColor: tokens.cardBg, border: `1px solid ${tokens.border}` }}
                >
                  {(
                    [
                      { id: "projects", label: "课题与长任务笔记" },
                      { id: "daily", label: "时间流每日记录" }
                    ] as const
                  ).map((src) => (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => setRawSource(src.id)}
                      className="px-2.5 py-1 rounded-md text-[0.6875rem] cursor-pointer transition-colors"
                      style={
                        rawSource === src.id
                          ? { backgroundColor: tokens.accentSoft, color: tokens.accent, fontWeight: 600 }
                          : { color: tokens.muted }
                      }
                    >
                      {src.label}
                    </button>
                  ))}
                </div>

                {rawSource === "projects" ? (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => selectProjectExportPreset("with_notes")}
                      className="px-2 py-0.5 rounded-md border text-[0.65625rem] cursor-pointer"
                      style={pillStyle(false)}
                    >
                      仅含正文笔记
                    </button>
                    <button
                      type="button"
                      onClick={() => selectProjectExportPreset("all")}
                      className="px-2 py-0.5 rounded-md border text-[0.65625rem] cursor-pointer"
                      style={pillStyle(false)}
                    >
                      全选
                    </button>
                    <button
                      type="button"
                      onClick={() => selectProjectExportPreset("none")}
                      className="px-2 py-0.5 rounded-md border text-[0.65625rem] cursor-pointer"
                      style={pillStyle(false)}
                    >
                      清空
                    </button>
                    <span className="text-[0.65625rem] tabular-nums ml-1" style={{ color: tokens.muted }}>
                      已选 {selectedExportProjectIds.size} 项
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        { id: "current", label: "仅本周" },
                        { id: "all", label: "全选全部" },
                        { id: "todos", label: "仅待办" },
                        { id: "none", label: "清空" }
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => selectPreset(p.id)}
                        className="px-2 py-0.5 rounded-md border text-[0.65625rem] cursor-pointer"
                        style={pillStyle(false)}
                      >
                        {p.label}
                      </button>
                    ))}
                    <span className="text-[0.65625rem] tabular-nums ml-1" style={{ color: tokens.muted }}>
                      已选 {selectedIds.size} 条
                    </span>
                  </div>
                )}
              </div>

              {rawSource === "projects" && (
                <div className="flex flex-wrap items-center gap-3 text-[0.65625rem] select-none">
                  <span style={{ color: tokens.muted }}>导出内容：</span>
                  {[
                    { label: "任务笔记正文", val: incProjNotes, set: setIncProjNotes },
                    { label: "大纲进度", val: incProjOutline, set: setIncProjOutline },
                    { label: "条目随记", val: incProjMemos, set: setIncProjMemos },
                    { label: "进展手记", val: incProjLogs, set: setIncProjLogs }
                  ].map((opt) => (
                    <label key={opt.label} className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={opt.val}
                        onChange={(e) => opt.set(e.target.checked)}
                        style={{ accentColor: tokens.accent }}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* Tree Checklist Body */}
            {rawSource === "projects" ? (
              <div className="flex-1 overflow-y-auto fine-scroll p-4 space-y-3">
                {projectExportTree.topicGroups.length === 0 && projectExportTree.soloTasks.length === 0 ? (
                  <div className="py-10 text-center" style={{ color: tokens.muted }}>
                    暂无可导出的课题或长任务
                  </div>
                ) : (
                  <>
                    {projectExportTree.topicGroups.map(({ topic, children }) => {
                      const allGroupIds = [topic.id, ...children.map((c) => c.id)];
                      const checkedCount = allGroupIds.filter((id) => selectedExportProjectIds.has(id)).length;
                      const allChecked = allGroupIds.length > 0 && checkedCount === allGroupIds.length;
                      const stripe = resolveTopicColor(topic, tokens.accent);
                      return (
                        <div
                          key={topic.id}
                          className="rounded-xl overflow-hidden"
                          style={{
                            border: `1px solid ${tokens.border}`,
                            backgroundColor: tokens.cardBg
                          }}
                        >
                          <label
                            className="flex items-center gap-2 px-3 py-2 cursor-pointer"
                            style={{ borderBottom: `1px solid ${tokens.border}` }}
                          >
                            <input
                              type="checkbox"
                              checked={allChecked}
                              onChange={() =>
                                toggleExportTopicGroup(
                                  topic.id,
                                  children.map((c) => c.id)
                                )
                              }
                              style={{ accentColor: stripe }}
                            />
                            <span
                              className="w-1.5 h-3.5 rounded-full shrink-0"
                              style={{ backgroundColor: stripe }}
                            />
                            <span className="font-semibold truncate">{topic.title || "未命名课题"}</span>
                            <span className="text-[0.625rem] opacity-65 shrink-0">
                              （课题 + {children.length} 个长任务）
                            </span>
                            <span className="ml-auto text-[0.625rem] tabular-nums" style={{ color: tokens.muted }}>
                              {checkedCount}/{allGroupIds.length}
                            </span>
                          </label>

                          <div className="p-2.5 space-y-1.5">
                            <label className="flex items-center gap-2 px-1.5 py-1 rounded-md hover:bg-current/5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={selectedExportProjectIds.has(topic.id)}
                                onChange={() => toggleExportProjectId(topic.id)}
                                style={{ accentColor: stripe }}
                              />
                              <span className="font-medium">◈ 课题总览笔记</span>
                              {exportBoardText(topic).trim() ? (
                                <span className="text-[0.59375rem] px-1.5 py-0.2 rounded bg-current/10 opacity-75">
                                  含正文 {exportBoardText(topic).trim().length} 字
                                </span>
                              ) : (
                                <span className="text-[0.59375rem] opacity-45">暂无正文</span>
                              )}
                            </label>

                            {children.map((ch) => {
                              const st = computeProjectStats(ch.lines || []);
                              const hasNotes = exportBoardText(ch).trim().length > 0;
                              return (
                                <label
                                  key={ch.id}
                                  className="flex items-center gap-2 pl-5 pr-1.5 py-1 rounded-md hover:bg-current/5 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={selectedExportProjectIds.has(ch.id)}
                                    onChange={() => toggleExportProjectId(ch.id)}
                                    style={{ accentColor: stripe }}
                                  />
                                  <span className="truncate flex-1">{ch.title || "未命名长任务"}</span>
                                  <span className="text-[0.625rem] tabular-nums opacity-65 shrink-0">
                                    {st.percent}%
                                  </span>
                                  {hasNotes && (
                                    <span className="text-[0.59375rem] px-1.5 py-0.2 rounded bg-current/10 opacity-75 shrink-0">
                                      有笔记
                                    </span>
                                  )}
                                  {ch.archived && (
                                    <span className="text-[0.59375rem] px-1 rounded border border-current/20 opacity-55 shrink-0">
                                      已归档
                                    </span>
                                  )}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}

                    {projectExportTree.soloTasks.length > 0 && (
                      <div
                        className="rounded-xl overflow-hidden"
                        style={{
                          border: `1px solid ${tokens.border}`,
                          backgroundColor: tokens.cardBg
                        }}
                      >
                        <div
                          className="px-3 py-2 font-semibold flex items-center justify-between"
                          style={{ borderBottom: `1px solid ${tokens.border}` }}
                        >
                          <span>独立长任务</span>
                          <span className="text-[0.625rem] tabular-nums" style={{ color: tokens.muted }}>
                            {projectExportTree.soloTasks.filter((s) => selectedExportProjectIds.has(s.id)).length}/
                            {projectExportTree.soloTasks.length}
                          </span>
                        </div>
                        <div className="p-2.5 space-y-1.5">
                          {projectExportTree.soloTasks.map((solo) => {
                            const st = computeProjectStats(solo.lines || []);
                            const hasNotes = exportBoardText(solo).trim().length > 0;
                            return (
                              <label
                                key={solo.id}
                                className="flex items-center gap-2 px-1.5 py-1 rounded-md hover:bg-current/5 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={selectedExportProjectIds.has(solo.id)}
                                  onChange={() => toggleExportProjectId(solo.id)}
                                  style={{ accentColor: tokens.accent }}
                                />
                                <span className="truncate flex-1">{solo.title || "未命名长任务"}</span>
                                <span className="text-[0.625rem] tabular-nums opacity-65 shrink-0">
                                  {st.percent}%
                                </span>
                                {hasNotes && (
                                  <span className="text-[0.59375rem] px-1.5 py-0.2 rounded bg-current/10 opacity-75 shrink-0">
                                    有笔记
                                  </span>
                                )}
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto fine-scroll p-4 space-y-3">
                {groups.length === 0 ? (
                  <div className="py-10 text-center" style={{ color: tokens.muted }}>
                    暂无可导出的时间流记录
                  </div>
                ) : (
                  groups.map((g) => {
                    const groupIds: string[] = [];
                    g.days.forEach((d) =>
                      (notes[d] || []).forEach((l) => {
                        if (l.type === "image" || stripHtml(l.html) !== "") groupIds.push(l.id);
                      })
                    );
                    const allChecked =
                      groupIds.length > 0 && groupIds.every((id) => selectedIds.has(id));
                    return (
                      <div
                        key={g.key}
                        className="rounded-xl overflow-hidden"
                        style={{
                          border: `1px solid ${tokens.border}`,
                          backgroundColor: tokens.cardBg
                        }}
                      >
                        <label
                          className="flex items-center gap-2 px-3 py-2 cursor-pointer"
                          style={{ borderBottom: `1px solid ${tokens.border}` }}
                        >
                          <input
                            type="checkbox"
                            checked={allChecked}
                            onChange={() => toggleGroup(g)}
                            style={{ accentColor: tokens.accent }}
                          />
                          <span className="font-semibold">{g.label}</span>
                          <span className="ml-auto text-[0.625rem] tabular-nums" style={{ color: tokens.muted }}>
                            {groupIds.filter((id) => selectedIds.has(id)).length}/{groupIds.length}
                          </span>
                        </label>

                        <div className="p-2.5 space-y-2.5">
                          {g.days.map((d) => {
                            const dayLines = (notes[d] || []).filter(
                              (l) => l.type === "image" || stripHtml(l.html) !== ""
                            );
                            if (dayLines.length === 0) return null;
                            const dayAll = dayLines.every((l) => selectedIds.has(l.id));
                            const wd = WEEKDAYS_SHORT[parseYMD(d).getDay()];
                            return (
                              <div key={d} className="space-y-1">
                                <label
                                  className="flex items-center gap-2 text-[0.6875rem] cursor-pointer"
                                  style={{ color: tokens.muted }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={dayAll}
                                    onChange={() => toggleDay(d)}
                                    style={{ accentColor: tokens.accent }}
                                  />
                                  <span className="font-mono-code font-medium">
                                    {d} {wd}
                                  </span>
                                </label>
                                <div className="pl-5 space-y-1">
                                  {dayLines.map((l) => (
                                    <label
                                      key={l.id}
                                      className="flex items-start gap-2 cursor-pointer"
                                      style={{
                                        paddingLeft: `${Math.min(9, l.indent ?? 0) * 14}px`,
                                        opacity: l.done ? 0.65 : 1
                                      }}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={selectedIds.has(l.id)}
                                        onChange={() => toggleLine(l.id)}
                                        className="mt-0.5 shrink-0"
                                        style={{ accentColor: tokens.accent }}
                                      />
                                      <span className="truncate">
                                        {l.type === "image"
                                          ? `[图片] ${l.name || "image"}`
                                          : `${l.type === "todo" ? (l.done ? "☑ " : l.doing ? "◐ " : "☐ ") : ""}${stripHtml(l.html)}`}
                                      </span>
                                    </label>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Footer Actions */}
            {(() => {
              const isProj = rawSource === "projects";
              const exportMd = isProj ? projectsExportMarkdown : rawMarkdown;
              const disabled = isProj ? selectedExportProjectIds.size === 0 || !exportMd : selectedIds.size === 0;
              const fname = isProj
                ? `FlowNote_课题笔记_${todayYMD}.md`
                : `FlowNote_${todayYMD}_export.md`;
              const pdfTitle = isProj
                ? `FlowNote 课题与任务笔记 (${todayYMD})`
                : `FlowNote 时间流记录 (${todayYMD})`;
              return (
                <div
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
                  style={{ borderTop: `1px solid ${tokens.border}` }}
                >
                  <span className="text-[0.6875rem] font-mono-code truncate" style={{ color: tokens.muted }}>
                    {fname}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => copyText(exportMd, "已复制 Markdown ✓")}
                      className="px-2.5 py-1.5 rounded-lg border text-[0.6875rem] cursor-pointer disabled:opacity-40"
                      style={pillStyle(false)}
                    >
                      复制 Markdown
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        exportNoteAsPdf({
                          title: pdfTitle,
                          markdown: exportMd,
                          flowNoteDir
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg border text-[0.6875rem] cursor-pointer disabled:opacity-40"
                      style={pillStyle(false)}
                    >
                      导出 PDF
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => downloadFile(exportMd, fname)}
                      className="px-3 py-1.5 rounded-lg text-[0.6875rem] font-semibold cursor-pointer text-white disabled:opacity-40"
                      style={{ backgroundColor: tokens.accent }}
                    >
                      下载 .md
                    </button>
                  </div>
                </div>
              );
            })()}
          </>
        )}
      </div>
    </div>
  );
};
