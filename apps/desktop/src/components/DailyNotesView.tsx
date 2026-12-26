import React, { useEffect, useMemo, useRef, useState } from "react";
import type { AppSettings, NoteLine, ProjectFootprintsMap, ProjectTask } from "../types";
import { buildDailyDigest } from "../dailyDigest";
import { buildDayProjectFootprintGroups } from "../projectFootprints";
import {
  WEEKDAYS_SHORT,
  dayHasContent,
  formatYMD,
  hexToRgba,
  parseYMD,
  shortMD,
  stripHtml
} from "../utils";
import { ChevronLeftIcon, ChevronRightIcon } from "./Icons";
import { ProjectNotesEditor } from "./ProjectNotesEditor";
import { DoneStamp } from "./DoneStamp";
import { callAiChatCompletion, isAiApiReady } from "../storage";
import { listReadyAiProfiles, type ReadyAiProfileItem } from "../aiApiUtils";
import {
  getLineMemoFullMarkdown,
  hasLineMemo,
  isLineMemoTouchedOnDate
} from "../lineMemoUtils";

const DIGEST_STYLE_NAMES = ["脉络复盘", "产出清单", "凝练手记"] as const;

type DailyAiMode = "brief" | "detailed" | "review";

const DAILY_AI_MODES: Array<{
  id: DailyAiMode;
  label: string;
  desc: string;
  prompt: string;
}> = [
  {
    id: "brief",
    label: "精简摘要",
    desc: "3–5 行核心结论与完成成果，一眼看完重点",
    prompt:
      "请将该日的工作与记录提炼为【精简摘要】：开头 1 句话高度概括当日主线，随后用 3–5 条极简要点列出核心产出与关键进展，去掉琐碎编号和重复描述，字数控制在 120–240 字。"
  },
  {
    id: "detailed",
    label: "详细总结",
    desc: "按课题与事项完整梳理进展、细节、手记结论与遗留项",
    prompt:
      "请将该日的工作与记录整理为【详细总结】：按课题/工作模块分节展开，清晰保留具体推进过程、关键数据/脚本/结论与进展手记，并在文末单独列出仍在推进或待跟进的事项，结构清晰严谨，便于长期归档检索。"
  },
  {
    id: "review",
    label: "复盘与明日计划",
    desc: "提炼今日收获、卡点阻塞与明日优先行动建议",
    prompt:
      "请将该日的工作与记录整理为【复盘与明日计划】：分为「今日核心成果」「当前卡点与待确认」「明日优先行动（Top 3）」三个板块，语言自然务实、像个人助理做复盘一样切中要害。"
  }
];

import type { NoteSearchJump } from "../searchNavigation";

interface DailyNotesViewProps {
  searchJump?: NoteSearchJump | null;
  selectedYmd: string;
  todayYMD: string;
  notes: Record<string, NoteLine[]>;
  dailyNotes: Record<string, string>;
  projects: ProjectTask[];
  footprints?: ProjectFootprintsMap;
  settings: AppSettings;
  flowNoteDir: string;
  bgIsLight: boolean;
  onSelectDate: (ymd: string) => void;
  onUpdateDailyNote: (ymd: string, nextMarkdown: string) => void;
  onJumpToTimeFlowDate: (ymd: string) => void;
  onOpenProjectTab: (projectId: string) => void;
  onOpenSettings?: () => void;
  onQuickSwitchAiProfile?: (item: ReadyAiProfileItem) => void;
  onToggleNotesFirstLineIndent: () => void;
  onSplitRatioChange?: (ratio: number) => void;
  onSaveSnippet?: (text: string) => void;
}

function shiftDate(ymd: string, deltaDays: number): string {
  const dt = parseYMD(ymd);
  dt.setDate(dt.getDate() + deltaDays);
  return formatYMD(dt);
}

export const DailyNotesView: React.FC<DailyNotesViewProps> = ({
  selectedYmd, searchJump,
  todayYMD,
  notes,
  dailyNotes,
  projects,
  footprints,
  settings,
  flowNoteDir,
  bgIsLight,
  onSelectDate,
  onUpdateDailyNote,
  onJumpToTimeFlowDate,
  onOpenProjectTab,
  onOpenSettings,
  onQuickSwitchAiProfile,
  onToggleNotesFirstLineIndent,
  onSplitRatioChange,
  onSaveSnippet
}) => {
  const [focusMode, setFocusMode] = useState(false);
  const [digestCollapsed, setDigestCollapsed] = useState(false);
  const [showTodoSummary, setShowTodoSummary] = useState(true);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [variantByDate, setVariantByDate] = useState<Record<string, number>>({});
  const [restoreStackByDate, setRestoreStackByDate] = useState<Record<string, string[]>>({});
  const [dismissedDraftByDate, setDismissedDraftByDate] = useState<Record<string, boolean>>({});
  const [aiMenuOpen, setAiMenuOpen] = useState(false);
  const [aiWriteMode, setAiWriteMode] = useState<"overwrite" | "append">("overwrite");
  const [aiBusyMode, setAiBusyMode] = useState<DailyAiMode | null>(null);
  const [aiErr, setAiErr] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const isHistoricalDay = selectedYmd !== todayYMD;
  const activeVariant = variantByDate[selectedYmd] ?? 0;
  const restoreStack = restoreStackByDate[selectedYmd] || [];

  const showToast = (msg: string) => {
    setActionToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setActionToast(null), 2400);
  };

  useEffect(() => {
    setAiMenuOpen(false);
    setAiErr(null);
  }, [selectedYmd]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Automatically expand the daily todo summary whenever the user switches to a historical date
  useEffect(() => {
    if (selectedYmd !== todayYMD) {
      setShowTodoSummary(true);
    }
  }, [selectedYmd, todayYMD]);

  const dayLines = notes[selectedYmd] || [];
  const dayFootprints = footprints?.[selectedYmd];
  const savedNoteValue = dailyNotes[selectedYmd] || "";
  const hasSavedNote = savedNoteValue.trim().length > 0;
  const savedNoteCutoff = hasSavedNote ? settings.dailyNoteSavedAt?.[selectedYmd] : undefined;

  const digest = useMemo(
    () => buildDailyDigest(selectedYmd, dayLines, projects, todayYMD, activeVariant, dayFootprints),
    [selectedYmd, dayLines, projects, todayYMD, activeVariant, dayFootprints]
  );

  // Codex D: Detect project footprints / logs recorded AFTER the daily note's saved snapshot cutoff
  const postCutoffProgress = useMemo(() => {
    if (!hasSavedNote || !savedNoteCutoff) return [] as Array<{ projectTitle: string; stampMs: number; timeHHMM: string; summary: string }>;
    const yearPrefix = Number(selectedYmd.slice(0, 4));
    const parseStampMs = (raw: string | undefined): number | null => {
      if (!raw) return null;
      const s = raw.trim();
      if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
        const ms = Date.parse(s);
        return Number.isFinite(ms) ? ms : null;
      }
      const norm = s.replace("T", " ");
      const full = norm.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
      if (full) {
        return new Date(
          Number(full[1]),
          Number(full[2]) - 1,
          Number(full[3]),
          full[4] !== undefined ? Number(full[4]) : 0,
          full[5] !== undefined ? Number(full[5]) : 0,
          full[6] !== undefined ? Number(full[6]) : 0,
          0
        ).getTime();
      }
      const md = norm.match(/^(\d{1,2})\.(\d{1,2})\s+(\d{1,2}):(\d{2})/);
      if (md && Number.isFinite(yearPrefix)) {
        return new Date(
          yearPrefix,
          Number(md[1]) - 1,
          Number(md[2]),
          Number(md[3]),
          Number(md[4]),
          0,
          0
        ).getTime();
      }
      return null;
    };
    const formatHHMM = (ms: number): string => {
      const dt = new Date(ms);
      return `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
    };

    const cutoffMs = parseStampMs(savedNoteCutoff);
    if (cutoffMs === null) return [];

    const groups = buildDayProjectFootprintGroups(selectedYmd, projects, dayFootprints);
    const out: Array<{ projectTitle: string; stampMs: number; timeHHMM: string; summary: string }> = [];
    for (const g of groups) {
      for (const it of g.items) {
        // Pure line-edit fallback timestamps (`updated`) are not real progress events
        if (it.isFallbackTs && it.tsSource === "updated") continue;
        const ms = parseStampMs(it.fullStamp);
        if (ms !== null && ms > cutoffMs) {
          const stateLabel =
            it.recordedState === "done"
              ? "完成"
              : it.recordedState === "doing"
                ? "推进中"
                : it.isReentered
                  ? "重纳"
                  : "新增";
          const srcHint = it.isFallbackTs ? `（${it.tsSource === "updated" ? "更新" : "创建"}）` : "";
          out.push({
            projectTitle: g.projectTitle,
            stampMs: ms,
            timeHHMM: it.timeHHMM || formatHHMM(ms),
            summary: `[${stateLabel}${srcHint}] ${it.fullLabel}`
          });
        }
      }
      for (const lg of g.logsToday) {
        const ms = parseStampMs(lg.ts);
        if (ms !== null && ms > cutoffMs) {
          out.push({
            projectTitle: g.projectTitle,
            stampMs: ms,
            timeHHMM: lg.timeHHMM || formatHHMM(ms),
            summary: `[手记] ${lg.text}`
          });
        }
      }
      if (g.noteUpdate) {
        const ms = parseStampMs(g.noteUpdate.ts);
        if (ms !== null && ms > cutoffMs) {
          out.push({
            projectTitle: g.projectTitle,
            stampMs: ms,
            timeHHMM: g.noteUpdate.timeHHMM || formatHHMM(ms),
            summary: g.noteUpdate.heading ? `[笔记更新] ${g.noteUpdate.heading}` : "[笔记更新]"
          });
        }
      }
    }
    out.sort((a, b) => a.stampMs - b.stampMs);
    return out;
  }, [hasSavedNote, savedNoteCutoff, selectedYmd, projects, dayFootprints]);

  const savedCutoffLabel = useMemo(() => {
    if (!savedNoteCutoff) return "";
    const s = savedNoteCutoff.trim();
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
      const ms = Date.parse(s);
      if (Number.isFinite(ms)) {
        const dt = new Date(ms);
        const ymd = formatYMD(dt);
        const hhmm = `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
        return ymd === selectedYmd ? hhmm : `${shortMD(ymd)} ${hhmm}`;
      }
    }
    if (s.startsWith(selectedYmd + " ")) {
      return s.slice(11, 16);
    }
    const m = s.match(/^\d{4}-(\d{2})-(\d{2})\s+(\d{2}:\d{2})/);
    return m ? `${m[1]}.${m[2]} ${m[3]}` : s;
  }, [savedNoteCutoff, selectedYmd]);

  // Zero-disk-write auto-refinement preview:
  // When opening a day that has activity and no saved note yet, show the refined draft purely in memory.
  // Browsing historical dates NEVER touches disk or mtime; editing or clicking Save / Re-refine writes it.
  const isShowingAutoDraft =
    digest.hasAnyActivity && !hasSavedNote && !dismissedDraftByDate[selectedYmd];
  const editorValue = isShowingAutoDraft ? `${digest.markdownDraft.trim()}\n` : savedNoteValue;

  // Build a 7-day rolling strip centered around `selectedYmd` (-3 .. +3)
  const timelineStrip = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => shiftDate(selectedYmd, i - 3));
  }, [selectedYmd]);

  const pushRestoreSnapshot = (ymd: string, snapshot: string) => {
    setRestoreStackByDate((prev) => {
      const cur = prev[ymd] || [];
      if (cur.length > 0 && cur[cur.length - 1] === snapshot) return prev;
      return { ...prev, [ymd]: [...cur.slice(-9), snapshot] };
    });
  };

  const handleSaveAutoDraft = () => {
    if (!isShowingAutoDraft) return;
    pushRestoreSnapshot(selectedYmd, "");
    onUpdateDailyNote(selectedYmd, editorValue);
    showToast("已保存自动提炼到当日随记 ✓");
  };

  const handleDismissAutoDraft = () => {
    if (!isShowingAutoDraft) return;
    setDismissedDraftByDate((prev) => ({ ...prev, [selectedYmd]: true }));
    showToast("已恢复空白（未写入磁盘）");
  };

  const handleRerefineOverwrite = () => {
    if (!digest.hasAnyActivity) return;
    const nextVariant = (activeVariant + 1) % DIGEST_STYLE_NAMES.length;
    const nextDigest = buildDailyDigest(
      selectedYmd,
      dayLines,
      projects,
      todayYMD,
      nextVariant,
      dayFootprints
    );
    const draft = nextDigest.markdownDraft.trim();
    if (!draft) return;

    pushRestoreSnapshot(selectedYmd, savedNoteValue);
    setVariantByDate((prev) => ({ ...prev, [selectedYmd]: nextVariant }));
    setDismissedDraftByDate((prev) => ({ ...prev, [selectedYmd]: false }));
    onUpdateDailyNote(selectedYmd, `${draft}\n`);
    showToast(`已按「${DIGEST_STYLE_NAMES[nextVariant]}」重新提炼 ✓`);
  };

  const handleMergeDigestIntoNote = () => {
    const draft = digest.markdownDraft.trim();
    if (!draft) return;
    pushRestoreSnapshot(selectedYmd, savedNoteValue);
    const current = savedNoteValue.trimEnd();
    const next = current ? `${current}\n\n${draft}\n` : `${draft}\n`;
    setDismissedDraftByDate((prev) => ({ ...prev, [selectedYmd]: false }));
    onUpdateDailyNote(selectedYmd, next);
    showToast("已追加融入下方笔记 ✓");
  };

  const handleAppendPostCutoffProgress = () => {
    if (postCutoffProgress.length === 0) return;
    pushRestoreSnapshot(selectedYmd, savedNoteValue);
    const lines = postCutoffProgress.map(
      (item) => `- **${item.projectTitle}**（${item.timeHHMM}）：${item.summary}`
    );
    const section = `### ${savedCutoffLabel || "日结"} 后补充进展\n\n${lines.join("\n")}`;
    const current = savedNoteValue.trimEnd();
    const next = current ? `${current}\n\n${section}\n` : `${section}\n`;
    setDismissedDraftByDate((prev) => ({ ...prev, [selectedYmd]: false }));
    onUpdateDailyNote(selectedYmd, next);
    showToast(`已补充 ${postCutoffProgress.length} 项后续进展 ✓（可一键还原）`);
  };

  const handleRestorePrevious = () => {
    if (restoreStack.length === 0) return;
    const previous = restoreStack[restoreStack.length - 1];
    setRestoreStackByDate((prev) => ({
      ...prev,
      [selectedYmd]: (prev[selectedYmd] || []).slice(0, -1)
    }));
    if (previous.trim().length === 0) {
      setDismissedDraftByDate((prev) => ({ ...prev, [selectedYmd]: true }));
    }
    onUpdateDailyNote(selectedYmd, previous);
    showToast("已一键还原至上一版本 ✓");
  };

  const handleAiSummarize = async (mode: DailyAiMode) => {
    const aiApi = settings.aiApi;
    if (!isAiApiReady(aiApi)) {
      setAiErr("尚未配置 AI 模型接口，请先在「设置 → 接入 AI 助手」配置（支持免费的智谱 glm-4-flash 或本地 Ollama）。");
      return;
    }
    const modeSpec = DAILY_AI_MODES.find((m) => m.id === mode) || DAILY_AI_MODES[0];
    const sourceBlocks: string[] = [];
    sourceBlocks.push(`日期：${selectedYmd}（${digest.weekday}）`);
    if (digest.markdownDraft.trim()) {
      sourceBlocks.push(`## 当日待办与课题推进明细\n${digest.markdownDraft.trim()}`);
    }
    const dayMemoItems: string[] = [];
    for (const l of dayLines) {
      if (l.type === "image" || !hasLineMemo(l)) continue;
      const t = stripHtml(l.html).trim();
      const m = getLineMemoFullMarkdown(l);
      if (t && m) dayMemoItems.push(`- **${t}**：\n${m.split("\n").map((s) => `  > ${s}`).join("\n")}`);
    }
    for (const proj of projects) {
      for (const l of proj.lines || []) {
        if (l.type === "image" || !hasLineMemo(l)) continue;
        if (!isLineMemoTouchedOnDate(l, selectedYmd)) continue;
        const t = stripHtml(l.html).trim();
        const m = getLineMemoFullMarkdown(l);
        if (t && m) {
          dayMemoItems.push(
            `- **${proj.title} › ${t}**：\n${m.split("\n").map((s) => `  > ${s}`).join("\n")}`
          );
        }
      }
    }
    if (dayMemoItems.length > 0) {
      sourceBlocks.push(`## 当日各待办条目的「随记」补充\n${dayMemoItems.join("\n")}`);
    }
    if (savedNoteValue.trim()) {
      sourceBlocks.push(`## 用户已手写的当日笔记/随想\n${savedNoteValue.trim()}`);
    }
    if (sourceBlocks.length <= 1) {
      setAiErr("当天暂无待办进展或手写笔记可供提炼。");
      return;
    }

    setAiMenuOpen(false);
    setAiBusyMode(mode);
    setAiErr(null);
    try {
      const result = await callAiChatCompletion({
        baseUrl: aiApi!.baseUrl || "https://open.bigmodel.cn/api/paas/v4",
        apiKey: aiApi!.apiKey || "",
        model: aiApi!.model || "glm-4-flash",
        systemPrompt: `你是一位高效的个人科研与工作助理。${modeSpec.prompt} 请直接输出清晰美观的 Markdown 正文，不要加多余开场白或结束寒暄。`,
        userPrompt: sourceBlocks.join("\n\n")
      });
      pushRestoreSnapshot(selectedYmd, savedNoteValue);
      setDismissedDraftByDate((prev) => ({ ...prev, [selectedYmd]: false }));
      if (aiWriteMode === "append" && savedNoteValue.trim()) {
        onUpdateDailyNote(
          selectedYmd,
          `${savedNoteValue.trimEnd()}\n\n---\n\n### ✦ AI ${modeSpec.label}\n\n${result.trim()}\n`
        );
      } else {
        onUpdateDailyNote(selectedYmd, `${result.trim()}\n`);
      }
      showToast(`AI「${modeSpec.label}」已写入 ✓（可随时一键还原）`);
    } catch (err) {
      setAiErr(String(err));
    } finally {
      setAiBusyMode(null);
    }
  };

  const handleCopyFullDayMd = () => {
    const header = `# ${selectedYmd}（${digest.weekday}）每日笔记\n\n`;
    const body = editorValue.trim() ? editorValue.trim() : digest.markdownDraft;
    navigator.clipboard?.writeText(header + body + "\n").catch(() => {});
  };

  const weekday = WEEKDAYS_SHORT[parseYMD(selectedYmd).getDay()];

  return (
    <div className="flex flex-col h-full min-h-0 space-y-2.5">
      {/* 1. Compact Date Timeline Switcher (hidden in focusMode for pure full-page writing) */}
      {!focusMode && (
        <div
          className="rounded-xl border border-current/12 px-2.5 py-2 space-y-2 font-ui select-none shrink-0"
          style={{
            backgroundColor: bgIsLight ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.035)"
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold tabular-nums">
                {selectedYmd.replace(/-/g, ".")} {weekday}
              </span>
              {selectedYmd === todayYMD ? (
                <span
                  className="text-[0.625rem] px-1.5 py-0.5 rounded-full font-semibold leading-none"
                  style={{
                    backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.2 : 0.28),
                    color: bgIsLight ? "#1c4f21" : "#9cf3a4"
                  }}
                >
                  今天
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onSelectDate(todayYMD)}
                  className="text-[0.65625rem] px-1.5 py-0.5 rounded-md border border-current/20 opacity-80 hover:opacity-100 hover:bg-current/10 cursor-pointer"
                >
                  回今天
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 text-[0.6875rem]">
              <input
                type="date"
                value={selectedYmd}
                onChange={(e) => {
                  if (e.target.value) onSelectDate(e.target.value);
                }}
                title="快速跳转到任意日期"
                className="px-1.5 py-0.5 rounded-md border border-current/18 bg-transparent text-[0.65625rem] outline-none cursor-pointer tabular-nums opacity-80 hover:opacity-100"
              />
              <button
                type="button"
                onClick={() => onJumpToTimeFlowDate(selectedYmd)}
                title="切换到 Time Flow 编辑当天待办明细"
                className="px-2 py-0.5 rounded-md border border-current/18 opacity-75 hover:opacity-100 hover:bg-current/10 cursor-pointer text-[0.65625rem]"
              >
                → Time Flow
              </button>
            </div>
          </div>

          {/* 7-day horizontal date ribbon */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onSelectDate(shiftDate(selectedYmd, -1))}
              title="前一天"
              className="icon-btn w-6 h-7 shrink-0 opacity-70 hover:opacity-100"
            >
              <ChevronLeftIcon size={13} />
            </button>

            <div className="flex-1 grid grid-cols-7 gap-1 min-w-0">
              {timelineStrip.map((d) => {
                const isSel = d === selectedYmd;
                const isTod = d === todayYMD;
                const hasTodos = dayHasContent(notes[d]);
                const hasDailyNote = Boolean((dailyNotes[d] || "").trim());
                const wd = WEEKDAYS_SHORT[parseYMD(d).getDay()].replace("周", "");

                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onSelectDate(d)}
                    title={`${d} 周${wd}${hasTodos ? " · 有待办" : ""}${hasDailyNote ? " · 有随记" : ""}`}
                    className={`flex flex-col items-center justify-center py-1 px-0.5 rounded-lg text-[0.65625rem] leading-tight cursor-pointer transition-colors ${
                      isSel ? "font-semibold" : "opacity-65 hover:opacity-100 hover:bg-current/8"
                    }`}
                    style={
                      isSel
                        ? {
                            backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.22 : 0.3),
                            border: `1px solid ${hexToRgba(settings.headerColor, 0.5)}`
                          }
                        : { border: "1px solid transparent" }
                    }
                  >
                    <span className="text-[0.59375rem] opacity-70">{isTod ? "今" : wd}</span>
                    <span className="tabular-nums mt-0.5">{shortMD(d)}</span>
                    <span className="flex items-center gap-0.5 mt-0.5 h-1.5">
                      {hasTodos && (
                        <span
                          className="w-1 h-1 rounded-full"
                          style={{ backgroundColor: settings.headerColor }}
                        />
                      )}
                      {hasDailyNote && (
                        <span className="w-1 h-1 rounded-full bg-current opacity-70" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => onSelectDate(shiftDate(selectedYmd, 1))}
              title="后一天"
              className="icon-btn w-6 h-7 shrink-0 opacity-70 hover:opacity-100"
            >
              <ChevronRightIcon size={13} />
            </button>
          </div>
        </div>
      )}

      {/* 2. Upper Card: Non-Robotic Daily Synthesis + Historical Day Todo Summary */}
      {!focusMode && (
        <div
          className="rounded-xl border border-current/14 overflow-visible font-ui shrink-0"
          style={{
            backgroundColor: bgIsLight ? "rgba(255,255,255,0.52)" : "rgba(0,0,0,0.22)"
          }}
        >
          <div
            className="px-3 py-1.5 border-b border-current/10 rounded-t-xl flex flex-wrap items-center justify-between gap-1.5 select-none"
            style={{
              backgroundColor: bgIsLight ? "rgba(0,0,0,0.025)" : "rgba(255,255,255,0.03)"
            }}
          >
            <button
              type="button"
              onClick={() => setDigestCollapsed((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[0.6875rem] font-semibold opacity-85 hover:opacity-100 cursor-pointer"
            >
              <span>{digestCollapsed ? "▸" : "▾"}</span>
              <span>当日脉络提炼 & 待办摘要</span>
              {digest.todoTotal > 0 && (
                <span className="text-[0.625rem] font-normal px-1.5 py-0.5 rounded-full border border-current/15 opacity-75 tabular-nums">
                  完成 {digest.todoDone}/{digest.todoTotal}
                  {digest.todoDoing > 0 ? ` · 推进中 ${digest.todoDoing}` : ""}
                </span>
              )}
              {digest.projectActivities.length > 0 && (
                <span className="text-[0.625rem] font-normal opacity-60 tabular-nums">
                  · 联动 {digest.projectActivities.length} 个长任务
                </span>
              )}
            </button>

            <div className="flex items-center gap-1.5 flex-wrap">
              {hasSavedNote && savedCutoffLabel && (
                <span
                  title={`当前每日随记最后保存于 ${savedNoteCutoff}（日结保留为当时的快照，不会自动覆写）`}
                  className="text-[0.625rem] px-1.5 py-0.5 rounded-md border border-current/15 opacity-68 tabular-nums"
                >
                  快照截止 {savedCutoffLabel}
                </span>
              )}

              {actionToast && (
                <span className="text-[0.625rem] opacity-75 px-1.5 py-0.5 rounded bg-current/8">
                  {actionToast}
                </span>
              )}

              {isShowingAutoDraft && (
                <>
                  <span
                    title="当前为自动提炼预览草稿，尚未写入磁盘；直接编辑或点「保存草稿」后落盘，浏览历史日期不会改动文件时间"
                    className="text-[0.625rem] px-1.5 py-0.5 rounded-md border border-dashed border-current/25 opacity-75"
                  >
                    自动草稿 · 未写盘
                  </span>
                  <button
                    type="button"
                    onClick={handleSaveAutoDraft}
                    title="将当前自动提炼草稿正式保存到当日随记文件"
                    className="px-2 py-0.5 rounded-md text-[0.65625rem] font-medium border border-current/22 opacity-85 hover:opacity-100 hover:bg-current/10 cursor-pointer transition-colors"
                  >
                    ✓ 保存草稿
                  </button>
                  <button
                    type="button"
                    onClick={handleDismissAutoDraft}
                    title="隐藏草稿恢复空白（不写入磁盘）"
                    className="px-1.5 py-0.5 rounded-md text-[0.65625rem] opacity-65 hover:opacity-100 hover:bg-current/8 cursor-pointer transition-colors"
                  >
                    恢复空白
                  </button>
                </>
              )}

              {restoreStack.length > 0 && (
                <button
                  type="button"
                  onClick={handleRestorePrevious}
                  title="一键还原到提炼/覆盖之前的笔记内容"
                  className="px-2 py-0.5 rounded-md text-[0.65625rem] font-medium border border-current/22 opacity-85 hover:opacity-100 hover:bg-current/10 cursor-pointer transition-colors"
                >
                  ↶ 一键还原{restoreStack.length > 1 ? ` (${restoreStack.length})` : ""}
                </button>
              )}

              {(digest.hasAnyActivity || hasSavedNote) && (
                <div className="relative">
                  <button
                    type="button"
                    disabled={aiBusyMode !== null}
                    onClick={(e) => {
                      e.stopPropagation();
                      setAiMenuOpen((v) => !v);
                    }}
                    title="调用已配置的 AI 模型，按「精简摘要 / 详细总结 / 复盘计划」自动整理当日内容"
                    className="px-2 py-0.5 rounded-md text-[0.65625rem] font-semibold cursor-pointer transition-colors disabled:opacity-60"
                    style={{
                      backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.22 : 0.32),
                      border: `1px solid ${hexToRgba(settings.headerColor, 0.5)}`
                    }}
                  >
                    {aiBusyMode
                      ? `✦ AI 正在生成${DAILY_AI_MODES.find((m) => m.id === aiBusyMode)?.label || ""}…`
                      : "✦ AI 总结 ▾"}
                  </button>

                  {aiMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-30"
                        onClick={() => setAiMenuOpen(false)}
                      />
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-0 top-full mt-1 z-40 w-64 rounded-xl border border-current/15 shadow-2xl p-2 space-y-1.5 text-[0.6875rem]"
                        style={{
                          backgroundColor: settings.bgColor,
                          color: settings.textColor || undefined
                        }}
                      >
                        <div className="flex items-center justify-between px-1 text-[0.625rem] opacity-65">
                          <span>选择 AI 提炼方式</span>
                          <span className="font-mono-code truncate max-w-[115px]">
                            {isAiApiReady(settings.aiApi)
                              ? settings.aiApi?.model || "已连接"
                              : "未配置"}
                          </span>
                        </div>

                        {onQuickSwitchAiProfile && (() => {
                          const readyList = listReadyAiProfiles(settings);
                          if (readyList.length < 2) return null;
                          return (
                            <div className="px-1 py-1 rounded-lg bg-current/[0.04] space-y-1">
                              <div className="text-[0.59375rem] opacity-60">快速切换已记忆模型</div>
                              <div className="flex flex-wrap gap-1">
                                {readyList.map((item) => (
                                  <button
                                    key={item.key}
                                    type="button"
                                    onClick={() => onQuickSwitchAiProfile(item)}
                                    title={`${item.label} · ${item.model}`}
                                    className={`px-1.5 py-0.5 rounded border text-[0.59375rem] cursor-pointer transition-colors ${
                                      item.active ? "font-semibold" : "border-current/15 opacity-75 hover:opacity-100"
                                    }`}
                                    style={
                                      item.active
                                        ? {
                                            borderColor: settings.headerColor,
                                            backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.16 : 0.28)
                                          }
                                        : undefined
                                    }
                                  >
                                    {item.active ? "✓ " : ""}{item.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })()}

                        <div className="space-y-1">
                          {DAILY_AI_MODES.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => handleAiSummarize(m.id)}
                              className="w-full text-left px-2 py-1.5 rounded-lg border border-current/12 hover:bg-current/8 cursor-pointer transition-colors"
                            >
                              <div className="font-semibold text-[0.6875rem] flex items-center justify-between">
                                <span>✦ {m.label}</span>
                                <span className="text-[0.59375rem] opacity-55">生成</span>
                              </div>
                              <div className="text-[0.625rem] opacity-65 leading-snug mt-0.5">
                                {m.desc}
                              </div>
                            </button>
                          ))}
                        </div>

                        <div className="pt-1.5 border-t border-current/10 flex items-center justify-between gap-1 text-[0.625rem]">
                          <div className="inline-flex rounded-md border border-current/15 overflow-hidden">
                            <button
                              type="button"
                              onClick={() => setAiWriteMode("overwrite")}
                              className={`px-1.5 py-0.5 cursor-pointer ${
                                aiWriteMode === "overwrite"
                                  ? "font-semibold bg-current/12"
                                  : "opacity-65 hover:opacity-100"
                              }`}
                            >
                              覆盖笔记
                            </button>
                            <button
                              type="button"
                              onClick={() => setAiWriteMode("append")}
                              className={`px-1.5 py-0.5 border-l border-current/15 cursor-pointer ${
                                aiWriteMode === "append"
                                  ? "font-semibold bg-current/12"
                                  : "opacity-65 hover:opacity-100"
                              }`}
                            >
                              追加末尾
                            </button>
                          </div>
                          {onOpenSettings && (
                            <button
                              type="button"
                              onClick={() => {
                                setAiMenuOpen(false);
                                onOpenSettings();
                              }}
                              className="opacity-70 hover:opacity-100 underline cursor-pointer"
                            >
                              {isAiApiReady(settings.aiApi) ? "切换模型" : "去配置 AI"}
                            </button>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {digest.hasAnyActivity && (
                <>
                  <button
                    type="button"
                    onClick={handleRerefineOverwrite}
                    title={`切换不同本地非机械表达视角重新提炼并写入下方笔记（当前：${DIGEST_STYLE_NAMES[activeVariant]}；可随时点「一键还原」）`}
                    className="px-2 py-0.5 rounded-md text-[0.65625rem] border border-current/18 opacity-80 hover:opacity-100 hover:bg-current/8 cursor-pointer transition-colors"
                  >
                    ↻ 本地提炼
                  </button>
                  <button
                    type="button"
                    onClick={handleMergeDigestIntoNote}
                    title="不覆盖原内容，将当前脉络追加到下方随记末尾"
                    className="px-2 py-0.5 rounded-md text-[0.65625rem] border border-current/18 opacity-75 hover:opacity-100 hover:bg-current/8 cursor-pointer transition-colors"
                  >
                    ↙ 追加融入
                  </button>
                </>
              )}
            </div>
          </div>

          {postCutoffProgress.length > 0 && (
            <div
              className="px-3 py-1.5 text-[0.65625rem] flex flex-wrap items-center justify-between gap-2 border-b border-current/10"
              style={{
                backgroundColor: bgIsLight
                  ? "rgba(217, 138, 28, 0.08)"
                  : "rgba(240, 173, 78, 0.12)"
              }}
            >
              <span className="opacity-90">
                ⚡ 日结快照（截止 {savedCutoffLabel}）之后，当日仍有{" "}
                <strong>{postCutoffProgress.length}</strong> 项长任务新进展未写入随记
              </span>
              <button
                type="button"
                onClick={handleAppendPostCutoffProgress}
                title="保留原日结快照不覆盖，仅将截止时间之后的新增进展追加到随记末尾"
                className="px-2 py-0.5 rounded-md border border-current/22 font-medium opacity-90 hover:opacity-100 hover:bg-current/10 cursor-pointer shrink-0 transition-colors"
              >
                ↙ 补充新进展
              </button>
            </div>
          )}

          {aiErr && (
            <div className="px-3 py-1.5 text-[0.65625rem] flex items-center justify-between gap-2 border-b border-current/10 text-amber-600 dark:text-amber-400">
              <span className="break-all">{aiErr}</span>
              <div className="flex items-center gap-2 shrink-0">
                {onOpenSettings && !isAiApiReady(settings.aiApi) && (
                  <button
                    type="button"
                    onClick={() => {
                      setAiErr(null);
                      onOpenSettings();
                    }}
                    className="underline cursor-pointer font-medium"
                  >
                    去配置
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAiErr(null)}
                  className="opacity-70 hover:opacity-100 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {!digestCollapsed && (
            <div className="px-3 py-2.5 space-y-2 text-xs">
              {/* Narrative synthesis paragraph */}
              <p className="leading-relaxed opacity-92">{digest.summarySentence}</p>

              {/* Semantic highlights */}
              {(digest.completedHighlights.length > 0 ||
                digest.runningHighlights.length > 0 ||
                digest.pausedHighlights.length > 0) && (
                <div className="flex flex-wrap gap-1.5 text-[0.6875rem]">
                  {digest.completedHighlights.slice(0, 4).map((h, i) => (
                    <span
                      key={`done-${i}`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-current/12"
                      style={{
                        backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.13 : 0.18)
                      }}
                    >
                      <span className="opacity-80">✓</span>
                      <span className="truncate max-w-[230px]">{h}</span>
                    </span>
                  ))}
                  {digest.runningHighlights.slice(0, 3).map((h, i) => (
                    <span
                      key={`run-${i}`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-current/12"
                      style={{
                        backgroundColor: bgIsLight
                          ? "rgba(217, 138, 28, 0.12)"
                          : "rgba(240, 173, 78, 0.16)"
                      }}
                    >
                      <span>●</span>
                      <span className="truncate max-w-[230px]">{h}</span>
                    </span>
                  ))}
                  {digest.pausedHighlights.slice(0, 2).map((h, i) => (
                    <span
                      key={`pause-${i}`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-dashed border-current/20 opacity-80"
                    >
                      <span>⏸</span>
                      <span className="truncate max-w-[210px]">{h}</span>
                    </span>
                  ))}
                </div>
              )}

              {/* Touched Long-Term Task Activity chips */}
              {digest.projectActivities.length > 0 && (
                <div className="pt-1 border-t border-current/8 space-y-1">
                  <div className="text-[0.65625rem] opacity-60">当日联动长任务（点击直达）</div>
                  <div className="space-y-1">
                    {digest.projectActivities.map((pa) => {
                      const bits: string[] = [];
                      if (pa.doneToday.length > 0) bits.push(`完成 ${pa.doneToday.length} 项`);
                      if (pa.updatedToday.length > 0) bits.push(`推进 ${pa.updatedToday.length} 项`);
                      if (pa.logsToday.length > 0) bits.push(`手记「${pa.logsToday[0].text.slice(0, 24)}」`);
                      if (pa.notesHeadings.length > 0) bits.push(`笔记：${pa.notesHeadings.join(" / ")}`);
                      else if (pa.notesUpdatedToday && bits.length === 0) bits.push("更新了任务笔记");
                      return (
                        <button
                          key={pa.projectId}
                          type="button"
                          onClick={() => onOpenProjectTab(pa.projectId)}
                          className="w-full text-left px-2 py-1 rounded-lg border border-current/10 hover:border-current/28 hover:bg-current/6 transition-colors flex items-center justify-between gap-2 text-[0.6875rem] cursor-pointer"
                        >
                          <span className="font-medium truncate">↗ {pa.title}</span>
                          <span className="opacity-65 truncate max-w-[62%] text-right">
                            {bits.join(" · ")}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Day's Todo Summary List (uses DoneStamp instead of strikethrough!) */}
              {digest.todoSummaryItems.length > 0 && (
                <div className="pt-1.5 border-t border-current/10">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setShowTodoSummary((v) => !v)}
                      className="inline-flex items-center gap-1 text-[0.65625rem] opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      <span>{showTodoSummary ? "▾" : "▸"}</span>
                      <span>
                        {isHistoricalDay ? `${shortMD(selectedYmd)} 当天待办摘要` : "今日待办摘要"}（
                        {digest.todoSummaryItems.length} 条）
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onJumpToTimeFlowDate(selectedYmd)}
                      className="text-[0.65625rem] opacity-60 hover:opacity-100 underline cursor-pointer"
                    >
                      去 Time Flow 编辑
                    </button>
                  </div>

                  {showTodoSummary && (
                    <div className="mt-1.5 max-h-36 overflow-y-auto fine-scroll space-y-1 pr-1">
                      {digest.todoSummaryItems.map((it) => (
                        <div
                          key={it.id}
                          style={{ paddingLeft: `${Math.min(4, it.indent) * 12}px` }}
                          className="flex items-start gap-1.5 text-[0.71875rem] leading-snug"
                        >
                          <span className="shrink-0 mt-[1px] opacity-75">
                            {it.type === "todo"
                              ? it.done
                                ? "☑"
                                : it.doing
                                  ? "◐"
                                  : "☐"
                              : "•"}
                          </span>
                          <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
                            <span className={it.done ? "opacity-80" : "opacity-92"}>
                              {it.text}
                            </span>
                            {it.type === "todo" && it.done && (
                              <span className="inline-flex items-center scale-[0.88] origin-left">
                                <DoneStamp
                                  styleType={settings.doneStampStyle}
                                  colorKey={settings.doneStampColor}
                                  bgIsLight={bgIsLight}
                                  doneAt={it.doneAt}
                                  dayYmd={selectedYmd}
                                  layout={settings.doneTimeLayout}
                                  animate={false}
                                />
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. Lower Section: Full Research Markdown Editor for Daily Free-Form Notes */}
      <div className="flex-1 flex flex-col min-h-0">
        <ProjectNotesEditor
          projectId={`daily-${selectedYmd}`}
          searchJump={searchJump}
          projectTitle={`${selectedYmd} 每日笔记`}
          titleLabel={`${shortMD(selectedYmd)} 每日随记${isShowingAutoDraft ? "（自动提炼草稿 · 编辑即保存）" : "（Markdown · 提示框 · 公式 · 代码 · 贴图）"}`}
          placeholder={`记录 ${shortMD(selectedYmd)} 的深度思考、实验现象、报错排查或文献摘录…\n\n小提示：\n• 有待办活动的日期会自动展示可编辑草稿（不修改原文件时间，编辑后保存）\n• 点击上方「↻ 重新提炼」可切换非机械表达并支持「↶ 一键还原」\n• 输入 / 呼出快捷插入菜单（提示框 / 代码块 / 公式 / 表格 / 时间戳）`}
          value={editorValue}
          onChange={(nextMd) => {
            if (isShowingAutoDraft) {
              pushRestoreSnapshot(selectedYmd, "");
            }
            if (nextMd.trim().length === 0) {
              setDismissedDraftByDate((prev) => ({ ...prev, [selectedYmd]: true }));
            } else if (dismissedDraftByDate[selectedYmd]) {
              setDismissedDraftByDate((prev) => ({ ...prev, [selectedYmd]: false }));
            }
            onUpdateDailyNote(selectedYmd, nextMd);
          }}
          flowNoteDir={flowNoteDir}
          accentColor={settings.headerColor}
          bgIsLight={bgIsLight}
          focusMode={focusMode}
          onToggleFocusMode={() => setFocusMode((v) => !v)}
          firstLineIndent={settings.notesFirstLineIndent}
          onToggleFirstLineIndent={onToggleNotesFirstLineIndent}
          splitRatio={settings.notesSplitRatio}
          onSplitRatioChange={onSplitRatioChange}
          onSaveSnippet={onSaveSnippet}
          timestampConfig={settings.notesTimestamp}
          onExportProjectMd={handleCopyFullDayMd}
          disableCollapse
        />
      </div>
    </div>
  );
};
