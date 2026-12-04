import React, { useMemo, useState } from "react";
import type {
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
import { isTopicProject } from "../projectUtils";
import { CloseIcon } from "./Icons";

function addDays(ymd: string, delta: number): string {
  const dt = parseYMD(ymd);
  dt.setDate(dt.getDate() + delta);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

interface ExportModalProps {
  tokens: CuratedThemeTokens;
  todayYMD: string;
  currentWeekDates: string[];
  archivedWeeks: ArchivedWeekGroup[];
  notes: Record<string, NoteLine[]>;
  projects: ProjectTask[];
  footprints: ProjectFootprintsMap;
  onWriteToDailyNote?: (ymd: string, md: string) => void;
  onClose: () => void;
}

interface ExportGroup {
  key: string;
  label: string;
  days: string[];
}

type ReportRange = "this_week" | "last_week" | "two_weeks" | "this_month";

function getRangeDates(
  range: ReportRange,
  todayYMD: string,
  currentWeekDates: string[]
): { label: string; dates: string[] } {
  if (range === "this_week") {
    const start = currentWeekDates[0] || addDays(todayYMD, -6);
    const end = currentWeekDates[currentWeekDates.length - 1] || todayYMD;
    return {
      label: `本周 (${shortMD(start)} – ${shortMD(end)})`,
      dates: currentWeekDates.length > 0 ? currentWeekDates : [todayYMD]
    };
  }
  if (range === "last_week") {
    const baseStart = currentWeekDates[0] || addDays(todayYMD, -6);
    const dates = Array.from({ length: 7 }, (_, i) => addDays(baseStart, i - 7));
    return {
      label: `上周 (${shortMD(dates[0])} – ${shortMD(dates[6])})`,
      dates
    };
  }
  if (range === "two_weeks") {
    const dates = Array.from({ length: 14 }, (_, i) => addDays(todayYMD, i - 13));
    return {
      label: `近两周 (${shortMD(dates[0])} – ${shortMD(dates[13])})`,
      dates
    };
  }
  // this_month
  const [y, m] = todayYMD.split("-").map(Number);
  const dt = parseYMD(todayYMD);
  const dayCount = dt.getDate();
  const dates: string[] = [];
  for (let d = 1; d <= dayCount; d++) {
    dates.push(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  return {
    label: `本月 (${m}月1日 – ${shortMD(todayYMD)})`,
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
  onWriteToDailyNote,
  onClose
}) => {
  const [modeTab, setModeTab] = useState<"report" | "raw">("report");
  const [reportRange, setReportRange] = useState<ReportRange>("this_week");
  const [reportFormat, setReportFormat] = useState<"markdown" | "plain">("markdown");
  const [selectedTopicFilter, setSelectedTopicFilter] = useState<string>("all");
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const flashMsg = (msg: string) => {
    setActionMsg(msg);
    window.setTimeout(() => setActionMsg((c) => (c === msg ? null : c)), 2000);
  };

  // Top-level filter options (topics + standalone tasks)
  const filterItems = useMemo(() => {
    const active = projects.filter((p) => !p.archived);
    const topicIds = new Set(active.filter((p) => isTopicProject(p)).map((p) => p.id));
    return active.filter(
      (p) => isTopicProject(p) || !p.topicId || !topicIds.has(p.topicId)
    );
  }, [projects]);

  const filteredProjects = useMemo(() => {
    if (selectedTopicFilter === "all") return projects;
    return projects.filter(
      (p) => p.id === selectedTopicFilter || p.topicId === selectedTopicFilter
    );
  }, [projects, selectedTopicFilter]);

  // Build structured periodic report from footprints + projects + daily notes
  const { reportMarkdown, reportPlain, reportStats } = useMemo(() => {
    const { label: rangeLabel, dates } = getRangeDates(reportRange, todayYMD, currentWeekDates);
    const projById = new Map(filteredProjects.map((p) => [p.id, p]));

    type ProjBucket = {
      projectId: string;
      title: string;
      topicTitle?: string;
      done: Map<string, { text: string; day: string }>;
      doing: Map<string, { text: string; day: string }>;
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
          if (it.recordedState === "done") {
            b.done.set(it.lineId, { text: it.fullLabel, day: shortMD(d) });
            b.doing.delete(it.lineId);
          } else if (it.recordedState === "doing") {
            if (!b.done.has(it.lineId)) {
              b.doing.set(it.lineId, { text: it.fullLabel, day: shortMD(d) });
            }
          }
        }
        for (const lg of g.logsToday) {
          b.logs.push({ ts: `${shortMD(d)}${lg.timeHHMM ? ` ${lg.timeHHMM}` : ""}`, text: lg.text });
        }
        if (g.noteUpdate) {
          b.noteHeadings.add(g.noteUpdate.heading || "任务笔记已更新");
        }
      }
    }

    // Collect daily Time Flow items in range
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

    // Next-phase plan draft from currently doing or open top items in filtered active projects
    const nextPlanItems: Array<{ projTitle: string; text: string; isDoing: boolean }> = [];
    for (const p of filteredProjects) {
      if (p.archived || isTopicProject(p)) continue;
      let addedForProj = 0;
      for (const ln of p.lines) {
        if (ln.type !== "todo" || ln.done) continue;
        const txt = stripHtml(ln.html).trim();
        if (!txt) continue;
        if (ln.doing || addedForProj < 2) {
          nextPlanItems.push({ projTitle: p.title, text: txt, isDoing: Boolean(ln.doing) });
          addedForProj += 1;
          if (addedForProj >= 4) break;
        }
      }
    }

    const totalProjDone = Array.from(buckets.values()).reduce((s, b) => s + b.done.size, 0);
    const totalProjDoing = Array.from(buckets.values()).reduce((s, b) => s + b.doing.size, 0);

    // Format Markdown
    const md: string[] = [`# 周期总结 · ${rangeLabel}`, ""];
    md.push("## 一、课题核心进展", "");
    if (buckets.size === 0) {
      md.push("- 本周期暂无课题足迹记录。", "");
    } else {
      for (const b of buckets.values()) {
        const heading = b.topicTitle ? `${b.topicTitle} / ${b.title}` : b.title;
        md.push(`### ${heading}`);
        if (b.done.size > 0) {
          for (const item of b.done.values()) {
            md.push(`- [x] ${item.text}（${item.day}）`);
          }
        }
        if (b.doing.size > 0) {
          for (const item of b.doing.values()) {
            md.push(`- [推进中] ${item.text}`);
          }
        }
        for (const lg of b.logs) {
          md.push(`- 手记（${lg.ts}）：${lg.text}`);
        }
        if (b.noteHeadings.size > 0) {
          md.push(`- 笔记更新：${Array.from(b.noteHeadings).join("；")}`);
        }
        md.push("");
      }
    }

    md.push("## 二、日常事项与记录", "");
    if (dailyDone.length === 0 && dailyDoing.length === 0) {
      md.push("- 本周期暂无标记完成或推进中的日常事项。", "");
    } else {
      for (const it of dailyDone) {
        md.push(`- [x] ${it.text}（${it.day}）`);
      }
      for (const it of dailyDoing) {
        md.push(`- [推进中] ${it.text}（${it.day}）`);
      }
      md.push("");
    }

    md.push("## 三、下阶段计划", "");
    if (nextPlanItems.length === 0) {
      md.push("- 待补充下阶段重点事项。", "");
    } else {
      for (const np of nextPlanItems.slice(0, 12)) {
        md.push(`- ${np.isDoing ? "[继续推进] " : ""}[${np.projTitle}] ${np.text}`);
      }
      md.push("");
    }

    const mdText = md.join("\n").trim();

    // Format Plain Text (ready to paste into WeChat / email / slides)
    const plain = mdText
      .replace(/^# /gm, "")
      .replace(/^## /gm, "\n")
      .replace(/^### /gm, "【")
      .replace(/^(【[^\n]+)$/gm, "$1】")
      .replace(/^- \[x\] /gm, "✓ ")
      .replace(/^- \[推进中\] /gm, "● 推进中：")
      .replace(/^- /gm, "• ")
      .trim();

    return {
      reportMarkdown: mdText,
      reportPlain: plain,
      reportStats: {
        projectCount: buckets.size,
        doneCount: totalProjDone + dailyDone.length,
        doingCount: totalProjDoing + dailyDoing.length
      }
    };
  }, [reportRange, todayYMD, currentWeekDates, filteredProjects, projects, footprints, notes]);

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

  const activeReportText = reportFormat === "markdown" ? reportMarkdown : reportPlain;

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
        className="w-full max-w-[600px] max-h-[86vh] rounded-2xl flex flex-col overflow-hidden text-xs shadow-2xl"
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
          <div className="inline-flex items-center gap-1 p-0.5 rounded-lg" style={{ backgroundColor: tokens.cardBg, border: `1px solid ${tokens.border}` }}>
            {(
              [
                { id: "report", label: "周期周报" },
                { id: "raw", label: "原始笔记导出" }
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
                className="text-[11px] px-2 py-0.5 rounded-full font-medium"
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
                      className="px-2.5 py-1 rounded-md border text-[11px] cursor-pointer transition-colors"
                      style={pillStyle(reportRange === r.id)}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center gap-1">
                  {(
                    [
                      { id: "markdown", label: "Markdown" },
                      { id: "plain", label: "纯文本" }
                    ] as const
                  ).map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() => setReportFormat(fmt.id)}
                      className="px-2 py-1 rounded-md border text-[11px] cursor-pointer"
                      style={pillStyle(reportFormat === fmt.id)}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              </div>

              {filterItems.length > 0 && (
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedTopicFilter("all")}
                    className="px-2 py-0.5 rounded-full border text-[10.5px] shrink-0 cursor-pointer"
                    style={pillStyle(selectedTopicFilter === "all")}
                  >
                    全部课题
                  </button>
                  {filterItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedTopicFilter(item.id)}
                      className="px-2 py-0.5 rounded-full border text-[10.5px] shrink-0 max-w-[140px] truncate cursor-pointer"
                      style={pillStyle(selectedTopicFilter === item.id)}
                    >
                      {item.title}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Report Preview */}
            <div className="flex-1 min-h-0 overflow-y-auto fine-scroll p-4">
              <pre
                className="w-full whitespace-pre-wrap break-words rounded-xl p-3.5 text-[12px] leading-relaxed font-ui select-text m-0"
                style={{
                  backgroundColor: tokens.cardBg,
                  border: `1px solid ${tokens.border}`,
                  color: tokens.text
                }}
              >
                {activeReportText}
              </pre>
            </div>

            {/* Report Footer */}
            <div
              className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
              style={{ borderTop: `1px solid ${tokens.border}` }}
            >
              <span className="text-[11px] tabular-nums" style={{ color: tokens.muted }}>
                涉及 {reportStats.projectCount} 项课题 · 完成 {reportStats.doneCount} · 推进中 {reportStats.doingCount}
              </span>
              <div className="flex items-center gap-1.5">
                {onWriteToDailyNote && (
                  <button
                    type="button"
                    onClick={() => {
                      onWriteToDailyNote(todayYMD, reportMarkdown);
                      flashMsg("已追加写入今日每日笔记 ✓");
                    }}
                    className="px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer"
                    style={pillStyle(false)}
                  >
                    写入今日笔记
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => copyText(activeReportText, "已复制周报 ✓")}
                  className="px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer"
                  style={pillStyle(false)}
                >
                  一键复制
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      activeReportText,
                      `Timeflow_周报_${todayYMD}.${reportFormat === "markdown" ? "md" : "txt"}`
                    )
                  }
                  className="px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer text-white"
                  style={{ backgroundColor: tokens.accent }}
                >
                  导出文件
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Quick Selection Bar */}
            <div
              className="px-4 py-2 flex items-center justify-between gap-2 shrink-0"
              style={{ borderBottom: `1px solid ${tokens.border}` }}
            >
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
                    className="px-2 py-0.5 rounded-md border text-[11px] cursor-pointer"
                    style={pillStyle(false)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] tabular-nums" style={{ color: tokens.muted }}>
                已选 {selectedIds.size} 条
              </span>
            </div>

            {/* Tree Checklist */}
            <div className="flex-1 overflow-y-auto fine-scroll p-4 space-y-3">
              {groups.length === 0 ? (
                <div className="py-10 text-center" style={{ color: tokens.muted }}>
                  暂无可导出的笔记记录
                </div>
              ) : (
                groups.map((g) => {
                  const groupIds: string[] = [];
                  g.days.forEach((d) =>
                    (notes[d] || []).forEach((l) => {
                      if (l.type === "image" || stripHtml(l.html) !== "") groupIds.push(l.id);
                    })
                  );
                  const allChecked = groupIds.length > 0 && groupIds.every((id) => selectedIds.has(id));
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
                        <span className="ml-auto text-[10px] tabular-nums" style={{ color: tokens.muted }}>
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
                              <label className="flex items-center gap-2 text-[11px] cursor-pointer" style={{ color: tokens.muted }}>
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

            {/* Footer Actions */}
            <div
              className="px-4 py-2.5 flex items-center justify-between gap-2 shrink-0"
              style={{ borderTop: `1px solid ${tokens.border}` }}
            >
              <span className="text-[11px] font-mono-code" style={{ color: tokens.muted }}>
                Timeflow_{todayYMD}_export.md
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => copyText(rawMarkdown, "已复制 Markdown ✓")}
                  className="px-3 py-1.5 rounded-lg border text-[11px] cursor-pointer disabled:opacity-40"
                  style={pillStyle(false)}
                >
                  复制 Markdown
                </button>
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => downloadFile(rawMarkdown, `Timeflow_${todayYMD}_export.md`)}
                  className="px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer text-white disabled:opacity-40"
                  style={{ backgroundColor: tokens.accent }}
                >
                  下载 .md
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
