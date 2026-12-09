import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  DoneStampColor,
  DoneStampStyle,
  NoteLine,
  ProjectDayFootprintEntry,
  ProjectFootprintsMap,
  ProjectTask
} from "../types";
import {
  WEEKDAYS_SHORT,
  formatYMD,
  hexToRgba,
  parseYMD,
  shortMD,
  stripHtml
} from "../utils";
import { stripOriginTag } from "../dateParser";
import {
  buildCompactDayLabel,
  getProjectDayActivities,
  type ProjectDayActivity
} from "../dailyDigest";
import { ChevronLeftIcon, ChevronRightIcon } from "./Icons";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { DoneStamp } from "./DoneStamp";

type TimelineRangeMode = "month" | "14d" | "30d" | "all";

interface TimelineOverviewViewProps {
  todayYMD: string;
  notes: Record<string, NoteLine[]>;
  dailyNotes: Record<string, string>;
  projects: ProjectTask[];
  footprints?: ProjectFootprintsMap;
  customLabels: Record<string, string>;
  onUpdateCustomLabel: (ymd: string, label: string | null) => void;
  doneStampStyle: DoneStampStyle;
  doneStampColor: DoneStampColor;
  accentColor: string;
  bgIsLight: boolean;
  onOpenDailyNote: (ymd: string) => void;
  onJumpToTimeFlowDate: (ymd: string) => void;
}

interface PreviewLineItem {
  id: string;
  text: string;
  type: NoteLine["type"];
  done: boolean;
  doing: boolean;
  doneAt?: string;
  indent: number;
}

interface DaySummaryRow {
  ymd: string;
  weekday: string;
  totalItems: number;
  todoTotal: number;
  todoDone: number;
  todoDoing: number;
  noteChars: number;
  noteExcerpt: string[];
  previewItems: PreviewLineItem[];
  projectActivities: ProjectDayActivity[];
  autoLabel: string;
  displayLabel: string;
  isCustomLabel: boolean;
  isRest: boolean;
  isFutureEmpty: boolean;
  hasContent: boolean;
}

const QUICK_CARD_PRESETS = ["休息", "开会", "计算", "画图", "写论文", "读文献", "调试", "复盘"];

function summarizeDay(
  ymd: string,
  todayYMD: string,
  lines: NoteLine[] | undefined,
  dailyNote: string | undefined,
  projects: ProjectTask[],
  customLabels: Record<string, string>,
  dayFootprints?: Record<string, ProjectDayFootprintEntry>
): DaySummaryRow {
  const valid = (lines || []).filter(
    (l) => l.type !== "image" && stripOriginTag(stripHtml(l.html)).trim().length > 0
  );
  let todoTotal = 0;
  let todoDone = 0;
  let todoDoing = 0;
  const previewItems: PreviewLineItem[] = [];
  for (const l of valid) {
    const text = stripOriginTag(stripHtml(l.html)).trim();
    if (l.type === "todo") {
      todoTotal += 1;
      if (l.done) todoDone += 1;
      else if (l.doing) todoDoing += 1;
    }
    if (text && previewItems.length < 7) {
      previewItems.push({
        id: l.id,
        text,
        type: l.type,
        done: Boolean(l.done),
        doing: Boolean(l.doing && !l.done),
        doneAt: l.doneAt,
        indent: Math.min(2, l.indent ?? 0)
      });
    }
  }

  const noteTrimmed = (dailyNote || "").trim();
  const noteChars = noteTrimmed.length;
  const noteExcerpt: string[] = [];
  if (noteTrimmed) {
    for (const rawLn of noteTrimmed.split("\n")) {
      const clean = rawLn
        .replace(/^#+\s*/, "")
        .replace(/^>\s*(\[![A-Z]+\]\s*)?/, "")
        .replace(/^[-*]\s+/, "")
        .trim();
      if (clean) {
        noteExcerpt.push(clean);
        if (noteExcerpt.length >= 3) break;
      }
    }
  }

  const projectActivities = getProjectDayActivities(ymd, projects, dayFootprints);
  const compact = buildCompactDayLabel(ymd, todayYMD, lines, dailyNote, projectActivities);
  const rawCustom = (customLabels[ymd] || "").trim();
  const isCustomLabel = rawCustom.length > 0;
  const displayLabel = isCustomLabel ? rawCustom : compact.label;
  const isRest = isCustomLabel ? rawCustom === "休息" : compact.isRest;

  return {
    ymd,
    weekday: WEEKDAYS_SHORT[parseYMD(ymd).getDay()],
    totalItems: valid.length,
    todoTotal,
    todoDone,
    todoDoing,
    noteChars,
    noteExcerpt,
    previewItems,
    projectActivities,
    autoLabel: compact.label,
    displayLabel,
    isCustomLabel,
    isRest,
    isFutureEmpty: !isCustomLabel && compact.isFutureEmpty,
    hasContent: valid.length > 0 || noteChars > 0 || projectActivities.length > 0
  };
}

interface HoverPreviewPopoverProps {
  row: DaySummaryRow;
  anchorRect: DOMRect;
  doneStampStyle: DoneStampStyle;
  doneStampColor: DoneStampColor;
  accentColor: string;
  bgIsLight: boolean;
}

const HoverPreviewPopover: React.FC<HoverPreviewPopoverProps> = ({
  row,
  anchorRect,
  doneStampStyle,
  doneStampColor,
  accentColor,
  bgIsLight
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: anchorRect.left,
    top: anchorRect.bottom + 6,
    ready: false
  });

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 10;
    const gap = 8;

    let left = anchorRect.left + anchorRect.width / 2 - rect.width / 2;
    left = Math.max(pad, Math.min(left, window.innerWidth - rect.width - pad));

    const spaceBelow = window.innerHeight - anchorRect.bottom - gap - pad;
    const spaceAbove = anchorRect.top - gap - pad;
    let top: number;
    if (spaceBelow >= rect.height || spaceBelow >= spaceAbove) {
      top = Math.min(anchorRect.bottom + gap, window.innerHeight - rect.height - pad);
    } else {
      top = Math.max(pad, anchorRect.top - rect.height - gap);
    }

    setPos({ left, top, ready: true });
  }, [anchorRect, row.ymd]);

  const surfaceBg = bgIsLight ? "rgba(253, 252, 248, 0.98)" : "rgba(24, 27, 33, 0.98)";
  const borderColor = bgIsLight ? "rgba(0,0,0,0.14)" : "rgba(255,255,255,0.16)";
  const textColor = bgIsLight ? "#1e2022" : "#eceef0";

  return (
    <div
      ref={cardRef}
      className="fixed z-[95] w-[17.25rem] max-w-[calc(100vw-20px)] rounded-xl p-2.5 font-ui text-[0.6875rem] pointer-events-none backdrop-blur-md space-y-2 transition-opacity duration-100"
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        opacity: pos.ready ? 1 : 0,
        backgroundColor: surfaceBg,
        color: textColor,
        border: `1px solid ${borderColor}`,
        boxShadow: bgIsLight
          ? "0 12px 30px rgba(0,0,0,0.15), 0 2px 6px rgba(0,0,0,0.06)"
          : "0 14px 36px rgba(0,0,0,0.58), 0 2px 8px rgba(0,0,0,0.3)"
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-current/10">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-semibold text-[0.71875rem] tabular-nums">
            {shortMD(row.ymd)} {row.weekday}
          </span>
          {row.displayLabel && (
            <span
              className="px-1.5 py-0.5 rounded-md text-[0.625rem] font-medium truncate max-w-[110px]"
              style={{
                backgroundColor: row.isCustomLabel
                  ? hexToRgba(accentColor, bgIsLight ? 0.2 : 0.3)
                  : "color-mix(in srgb, currentColor 9%, transparent)"
              }}
            >
              {row.displayLabel}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 text-[0.625rem] opacity-70 tabular-nums shrink-0">
          {row.todoTotal > 0 && (
            <span>
              待办 {row.todoDone}/{row.todoTotal}
            </span>
          )}
          {row.noteChars > 0 && <span>· 随记{row.noteChars}字</span>}
        </div>
      </div>

      {/* Body */}
      {!row.hasContent ? (
        <div className="text-[0.65625rem] opacity-60 leading-relaxed py-0.5">
          {row.isFutureEmpty
            ? "尚未到达该日期，点击卡片可提前规划当日随记或待办。"
            : "当天暂无待办或随记记录，点击卡片可补写随记，右键或点 ✎ 可自定义卡片内容。"}
        </div>
      ) : (
        <div className="space-y-1.5">
          {row.previewItems.length > 0 && (
            <div className="space-y-1">
              <div className="text-[0.625rem] font-medium opacity-55">当日事项</div>
              <div className="space-y-0.5">
                {row.previewItems.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start gap-1.5 leading-snug"
                    style={item.indent > 0 ? { paddingLeft: `${item.indent * 10}px` } : undefined}
                  >
                    <span
                      className="shrink-0 mt-[1px] text-[0.625rem]"
                      style={
                        item.done
                          ? { color: accentColor, fontWeight: 700 }
                          : item.doing
                            ? { color: bgIsLight ? "#b86e0c" : "#f0ad4e", fontWeight: 700 }
                            : { opacity: 0.5 }
                      }
                    >
                      {item.type === "todo"
                        ? item.done
                          ? "☑"
                          : item.doing
                            ? "◐"
                            : "○"
                        : "•"}
                    </span>
                    <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1">
                      <span
                        className={`line-clamp-2 break-words ${
                          item.done ? "opacity-80" : "opacity-92"
                        }`}
                      >
                        {item.text}
                      </span>
                      {item.type === "todo" && item.done && (
                        <span className="inline-flex items-center scale-[0.82] origin-left shrink-0">
                          <DoneStamp
                            styleType={doneStampStyle}
                            colorKey={doneStampColor}
                            bgIsLight={bgIsLight}
                            animate={false}
                          />
                        </span>
                      )}
                    </div>
                  </div>
                ))}
                {row.totalItems > 5 && (
                  <div className="text-[0.625rem] opacity-50 pl-3.5">
                    另有 {row.totalItems - 5} 条记录…
                  </div>
                )}
              </div>
            </div>
          )}

          {row.projectActivities.length > 0 && (
            <div className="space-y-0.5 pt-1 border-t border-current/8">
              <div className="text-[0.625rem] font-medium opacity-55">长任务进展</div>
              {row.projectActivities.slice(0, 2).map((pa) => (
                <div key={pa.projectId} className="text-[0.65625rem] opacity-85 truncate">
                  <span className="font-medium">「{pa.title}」</span>
                  {pa.doneToday.length > 0
                    ? ` 完成 ${pa.doneToday.length} 项`
                    : pa.logsToday.length > 0
                      ? ` ${pa.logsToday[0].text}`
                      : " 有更新"}
                </div>
              ))}
            </div>
          )}

          {row.noteExcerpt.length > 0 && (
            <div className="space-y-0.5 pt-1 border-t border-current/8">
              <div className="text-[0.625rem] font-medium opacity-55">随记摘录</div>
              {row.noteExcerpt.slice(0, 2).map((ln, idx) => (
                <div key={idx} className="text-[0.65625rem] opacity-80 line-clamp-2 break-words">
                  {ln}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Subtle footer tip */}
      <div className="pt-1 border-t border-current/8 flex items-center justify-between text-[0.59375rem] opacity-50">
        <span>单击打开每日笔记</span>
        <span>右键 / ✎ 自定义卡片</span>
      </div>
    </div>
  );
};

export const TimelineOverviewView: React.FC<TimelineOverviewViewProps> = ({
  todayYMD,
  notes,
  dailyNotes,
  projects,
  footprints,
  customLabels,
  onUpdateCustomLabel,
  doneStampStyle,
  doneStampColor,
  accentColor,
  bgIsLight,
  onOpenDailyNote,
  onJumpToTimeFlowDate
}) => {
  const todayDate = useMemo(() => parseYMD(todayYMD), [todayYMD]);
  const [rangeMode, setRangeMode] = useState<TimelineRangeMode>("month");
  const [viewYear, setViewYear] = useState(() => todayDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(() => todayDate.getMonth()); // 0..11

  // Hover preview state (delayed enter for smooth non-flickering sweep)
  const [hoveredCell, setHoveredCell] = useState<{ ymd: string; rect: DOMRect } | null>(null);
  const hoverTimerRef = useRef<number | null>(null);

  // Right-click menu & custom card label editor state
  const [cardContextMenu, setCardContextMenu] = useState<{
    x: number;
    y: number;
    row: DaySummaryRow;
  } | null>(null);
  const [editingCard, setEditingCard] = useState<{
    row: DaySummaryRow;
    draft: string;
  } | null>(null);
  const editInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingCard) {
      window.setTimeout(() => {
        editInputRef.current?.focus();
        editInputRef.current?.select();
      }, 15);
    }
  }, [editingCard?.row.ymd]);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    };
  }, []);

  // Dismiss hover preview on scroll or when opening menus/editors
  useEffect(() => {
    const clearHover = () => {
      if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
      setHoveredCell(null);
    };
    window.addEventListener("scroll", clearHover, true);
    return () => window.removeEventListener("scroll", clearHover, true);
  }, []);

  const shiftMonth = (delta: number) => {
    setHoveredCell(null);
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const resetToCurrentMonth = () => {
    setHoveredCell(null);
    setViewYear(todayDate.getFullYear());
    setViewMonth(todayDate.getMonth());
  };

  // Monthly calendar cells (Monday-first 7-column grid)
  const monthGrid = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const dow = firstDay.getDay(); // 0=Sun..6=Sat
    const leadingBlanks = dow === 0 ? 6 : dow - 1;

    const cells: Array<DaySummaryRow | null> = [];
    for (let i = 0; i < leadingBlanks; i++) cells.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      const ymd = formatYMD(new Date(viewYear, viewMonth, day));
      cells.push(
        summarizeDay(
          ymd,
          todayYMD,
          notes[ymd],
          dailyNotes[ymd],
          projects,
          customLabels,
          footprints?.[ymd]
        )
      );
    }
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [viewYear, viewMonth, todayYMD, notes, dailyNotes, projects, customLabels, footprints]);

  const monthStats = useMemo(() => {
    let activeDays = 0;
    let noteDays = 0;
    let todoDone = 0;
    let todoTotal = 0;
    for (const c of monthGrid) {
      if (!c) continue;
      if (c.hasContent) activeDays += 1;
      if (c.noteChars > 0) noteDays += 1;
      todoDone += c.todoDone;
      todoTotal += c.todoTotal;
    }
    return { activeDays, noteDays, todoDone, todoTotal };
  }, [monthGrid]);

  // Chronological timeline rows for 14d / 30d / all modes
  const listRows = useMemo(() => {
    if (rangeMode === "month") return [];
    if (rangeMode === "14d" || rangeMode === "30d") {
      const count = rangeMode === "14d" ? 14 : 30;
      const out: DaySummaryRow[] = [];
      for (let i = 0; i < count; i++) {
        const dt = parseYMD(todayYMD);
        dt.setDate(dt.getDate() - i);
        const ymd = formatYMD(dt);
        out.push(
          summarizeDay(
            ymd,
            todayYMD,
            notes[ymd],
            dailyNotes[ymd],
            projects,
            customLabels,
            footprints?.[ymd]
          )
        );
      }
      return out;
    }
    // "all": all dates that have Time Flow content, daily notes, footprints, or custom labels, descending
    const dateSet = new Set<string>([
      ...Object.keys(notes),
      ...Object.keys(dailyNotes),
      ...Object.keys(footprints || {}),
      ...Object.keys(customLabels),
      todayYMD
    ]);
    return Array.from(dateSet)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort((a, b) => b.localeCompare(a))
      .map((ymd) =>
        summarizeDay(
          ymd,
          todayYMD,
          notes[ymd],
          dailyNotes[ymd],
          projects,
          customLabels,
          footprints?.[ymd]
        )
      )
      .filter((r) => r.hasContent || r.isCustomLabel || r.ymd === todayYMD);
  }, [rangeMode, todayYMD, notes, dailyNotes, projects, customLabels, footprints]);

  const hoveredRow = useMemo(() => {
    if (!hoveredCell) return null;
    if (rangeMode === "month") {
      return monthGrid.find((c) => c && c.ymd === hoveredCell.ymd) || null;
    }
    return listRows.find((r) => r.ymd === hoveredCell.ymd) || null;
  }, [hoveredCell, rangeMode, monthGrid, listRows]);

  const scheduleHoverOpen = (ymd: string, el: HTMLElement) => {
    if (cardContextMenu || editingCard) return;
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    const rect = el.getBoundingClientRect();
    // Instant switch when already hovering another card; slight 130ms delay for initial enter
    const delay = hoveredCell ? 35 : 130;
    hoverTimerRef.current = window.setTimeout(() => {
      setHoveredCell({ ymd, rect });
    }, delay);
  };

  const cancelHover = () => {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    setHoveredCell(null);
  };

  const openCardEditor = (row: DaySummaryRow) => {
    cancelHover();
    setCardContextMenu(null);
    setEditingCard({
      row,
      draft: row.isCustomLabel ? row.displayLabel : row.autoLabel
    });
  };

  const openCardContextMenu = (e: React.MouseEvent, row: DaySummaryRow) => {
    e.preventDefault();
    e.stopPropagation();
    cancelHover();
    setCardContextMenu({ x: e.clientX, y: e.clientY, row });
  };

  const commitCardEdit = () => {
    if (!editingCard) return;
    const trimmed = editingCard.draft.trim();
    if (!trimmed || trimmed === editingCard.row.autoLabel) {
      onUpdateCustomLabel(editingCard.row.ymd, null);
    } else {
      onUpdateCustomLabel(editingCard.row.ymd, trimmed);
    }
    setEditingCard(null);
  };

  const isCurrentMonth =
    viewYear === todayDate.getFullYear() && viewMonth === todayDate.getMonth();

  return (
    <div className="space-y-3 font-ui">
      {/* Top Timeline Range Switcher & Month Controls */}
      <div
        className="rounded-xl border border-current/12 px-3 py-2 flex flex-wrap items-center justify-between gap-2 select-none"
        style={{
          backgroundColor: bgIsLight ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.035)"
        }}
      >
        <div className="flex items-center gap-1.5">
          {rangeMode === "month" ? (
            <>
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                title="上个月"
                className="icon-btn w-6 h-6"
              >
                <ChevronLeftIcon size={13} />
              </button>
              <span className="text-xs font-semibold tabular-nums min-w-[82px] text-center">
                {viewYear} 年 {viewMonth + 1} 月
              </span>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                title="下个月"
                className="icon-btn w-6 h-6"
              >
                <ChevronRightIcon size={13} />
              </button>
              {!isCurrentMonth && (
                <button
                  type="button"
                  onClick={resetToCurrentMonth}
                  className="text-[0.65625rem] px-1.5 py-0.5 rounded border border-current/18 opacity-75 hover:opacity-100 cursor-pointer"
                >
                  回本月
                </button>
              )}
            </>
          ) : (
            <span className="text-xs font-semibold">
              {rangeMode === "14d"
                ? "近 14 天时间线"
                : rangeMode === "30d"
                  ? "近 30 天时间线"
                  : `全部有记录日期（${listRows.length} 天）`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {rangeMode === "month" && (
            <span className="text-[0.65625rem] opacity-65 tabular-nums hidden min-[520px]:inline">
              记录 {monthStats.activeDays} 天 · 随记 {monthStats.noteDays} 篇
              {monthStats.todoTotal > 0 ? ` · 待办 ${monthStats.todoDone}/${monthStats.todoTotal}` : ""}
            </span>
          )}
          <div
            className="inline-flex items-center rounded-md p-0.5 border border-current/15 text-[0.65625rem]"
            style={{ backgroundColor: bgIsLight ? "rgba(0,0,0,0.04)" : "rgba(255,255,255,0.05)" }}
          >
            {(
              [
                { id: "month", label: "当月总览" },
                { id: "14d", label: "近两周" },
                { id: "30d", label: "近30天" },
                { id: "all", label: "全部记录" }
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  cancelHover();
                  setRangeMode(opt.id);
                }}
                className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                  rangeMode === opt.id ? "font-semibold" : "opacity-65 hover:opacity-100"
                }`}
                style={
                  rangeMode === opt.id
                    ? { backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.22 : 0.3) }
                    : undefined
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Mode 1: Clean Monthly Calendar Grid (Compact ~4-char Summary + Hover Preview + Custom Label) */}
      {rangeMode === "month" && (
        <div className="space-y-1.5">
          <div className="grid grid-cols-7 gap-1.5 text-center text-[0.65625rem] opacity-55 select-none">
            {["周一", "周二", "周三", "周四", "周五", "周六", "周日"].map((d) => (
              <div key={d} className="py-0.5">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {monthGrid.map((cell, idx) => {
              if (!cell) {
                return <div key={`blank-${idx}`} className="min-h-[72px] rounded-lg opacity-15" />;
              }
              const dayNum = Number(cell.ymd.slice(8));
              const isToday = cell.ymd === todayYMD;
              const allDone = cell.todoTotal > 0 && cell.todoDone === cell.todoTotal;
              const isActiveCard = cell.hasContent || (cell.isCustomLabel && !cell.isRest);

              return (
                <div
                  key={cell.ymd}
                  onClick={() => onOpenDailyNote(cell.ymd)}
                  onContextMenu={(e) => openCardContextMenu(e, cell)}
                  onMouseEnter={(e) => scheduleHoverOpen(cell.ymd, e.currentTarget)}
                  onMouseLeave={cancelHover}
                  className="group/cell relative min-h-[76px] rounded-lg border p-1.5 flex flex-col justify-between cursor-pointer transition-all overflow-hidden select-none"
                  style={{
                    borderColor: isToday
                      ? hexToRgba(accentColor, 0.72)
                      : isActiveCard
                        ? "color-mix(in srgb, currentColor 20%, transparent)"
                        : "color-mix(in srgb, currentColor 9%, transparent)",
                    backgroundColor: isToday
                      ? hexToRgba(accentColor, bgIsLight ? 0.14 : 0.2)
                      : isActiveCard
                        ? bgIsLight
                          ? "rgba(255,255,255,0.58)"
                          : "rgba(255,255,255,0.055)"
                        : bgIsLight
                          ? "rgba(0,0,0,0.015)"
                          : "rgba(0,0,0,0.12)"
                  }}
                >
                  {/* Cell Header: day number + progress badge + hover customize button */}
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-[0.6875rem] tabular-nums leading-none ${
                        isToday ? "font-bold" : isActiveCard ? "font-medium opacity-90" : "opacity-45"
                      }`}
                    >
                      {dayNum}
                    </span>

                    <div className="flex items-center gap-0.5">
                      {cell.todoTotal > 0 && (
                        <span
                          className="text-[0.59375rem] px-1 py-[1px] rounded tabular-nums leading-none"
                          style={{
                            backgroundColor: allDone
                              ? hexToRgba(accentColor, bgIsLight ? 0.22 : 0.3)
                              : "color-mix(in srgb, currentColor 10%, transparent)"
                          }}
                        >
                          {allDone ? "✓" : `${cell.todoDone}/${cell.todoTotal}`}
                        </span>
                      )}
                      {cell.noteChars > 0 && (
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: accentColor }}
                        />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCardEditor(cell);
                        }}
                        title="自定义卡片显示内容"
                        className="opacity-0 group-hover/cell:opacity-75 hover:!opacity-100 w-4 h-4 rounded inline-flex items-center justify-center text-[0.625rem] hover:bg-current/12 cursor-pointer transition-opacity"
                      >
                        ✎
                      </button>
                    </div>
                  </div>

                  {/* Center: Crisp ~4-char summary label (auto or custom) */}
                  <div className="flex-1 flex items-center justify-center px-0.5 my-1 min-h-[26px]">
                    {cell.displayLabel ? (
                      <span
                        className={`max-w-full truncate text-center leading-tight rounded-md px-1.5 py-0.5 transition-colors ${
                          cell.isRest
                            ? "text-[0.65625rem] opacity-38 font-normal"
                            : cell.isCustomLabel
                              ? "text-[0.71875rem] font-semibold"
                              : "text-[0.71875rem] font-medium opacity-88"
                        }`}
                        style={
                          cell.isCustomLabel && !cell.isRest
                            ? {
                                backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.14 : 0.22),
                                border: `1px solid ${hexToRgba(accentColor, 0.3)}`
                              }
                            : !cell.isRest
                              ? {
                                  backgroundColor: bgIsLight
                                    ? "rgba(0,0,0,0.035)"
                                    : "rgba(255,255,255,0.06)"
                                }
                              : undefined
                        }
                      >
                        {cell.displayLabel}
                      </span>
                    ) : null}
                  </div>

                  {/* Bottom hover quick jump */}
                  <div className="flex items-center justify-between text-[0.59375rem] opacity-0 group-hover/cell:opacity-85 transition-opacity">
                    <span className="opacity-65">随记</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onJumpToTimeFlowDate(cell.ymd);
                      }}
                      title="跳转到 Time Flow 查看当天待办"
                      className="px-1 rounded hover:bg-current/15 cursor-pointer"
                    >
                      待办→
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Mode 2: Timeline Table List (14d / 30d / All Recorded) */}
      {rangeMode !== "month" && (
        <div
          className="rounded-xl border border-current/12 overflow-hidden"
          style={{
            backgroundColor: bgIsLight ? "rgba(255,255,255,0.48)" : "rgba(0,0,0,0.18)"
          }}
        >
          <div className="divide-y divide-current/8">
            {listRows.map((row) => {
              const isToday = row.ymd === todayYMD;
              const allDone = row.todoTotal > 0 && row.todoDone === row.todoTotal;

              return (
                <div
                  key={row.ymd}
                  onClick={() => onOpenDailyNote(row.ymd)}
                  onContextMenu={(e) => openCardContextMenu(e, row)}
                  onMouseEnter={(e) => scheduleHoverOpen(row.ymd, e.currentTarget)}
                  onMouseLeave={cancelHover}
                  className="group/row px-3 py-2 flex items-center gap-3 hover:bg-current/6 cursor-pointer transition-colors"
                  style={
                    isToday
                      ? { backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.1 : 0.14) }
                      : undefined
                  }
                >
                  {/* Date & weekday */}
                  <div className="w-[78px] shrink-0">
                    <div className="flex items-center gap-1">
                      <span className={`text-xs tabular-nums ${isToday ? "font-bold" : "font-medium"}`}>
                        {shortMD(row.ymd)}
                      </span>
                      <span className="text-[0.65625rem] opacity-55">{row.weekday}</span>
                    </div>
                    <div className="text-[0.59375rem] opacity-45 tabular-nums">{row.ymd.slice(0, 4)}</div>
                  </div>

                  {/* Compact ~4-char summary pill */}
                  <div className="w-[84px] shrink-0 flex items-center gap-1">
                    {row.displayLabel ? (
                      <span
                        className={`px-2 py-0.5 rounded-md text-[0.6875rem] truncate max-w-full ${
                          row.isRest
                            ? "opacity-45"
                            : row.isCustomLabel
                              ? "font-semibold"
                              : "font-medium opacity-88"
                        }`}
                        style={
                          row.isCustomLabel && !row.isRest
                            ? {
                                backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.16 : 0.25),
                                border: `1px solid ${hexToRgba(accentColor, 0.32)}`
                              }
                            : !row.isRest
                              ? {
                                  backgroundColor: bgIsLight
                                    ? "rgba(0,0,0,0.045)"
                                    : "rgba(255,255,255,0.07)"
                                }
                              : undefined
                        }
                      >
                        {row.displayLabel}
                      </span>
                    ) : (
                      <span className="opacity-30 text-[0.6875rem]">—</span>
                    )}
                  </div>

                  {/* Badges */}
                  <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5 text-[0.625rem]">
                    {row.todoTotal > 0 && (
                      <span
                        className="px-1.5 py-0.5 rounded-full tabular-nums border border-current/12"
                        style={
                          allDone
                            ? { backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.2 : 0.28) }
                            : undefined
                        }
                      >
                        {allDone ? `✓ ${row.todoDone}/${row.todoTotal}` : `待办 ${row.todoDone}/${row.todoTotal}`}
                      </span>
                    )}
                    {row.noteChars > 0 && (
                      <span
                        className="px-1.5 py-0.5 rounded-full tabular-nums"
                        style={{
                          backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.16 : 0.24)
                        }}
                      >
                        随记 {row.noteChars}字
                      </span>
                    )}
                    {row.projectActivities.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full border border-current/12 opacity-75 truncate max-w-[140px]">
                        长任务: {row.projectActivities[0].title}
                      </span>
                    )}
                    {!row.hasContent && (
                      <span className="opacity-40 text-[0.65625rem]">悬浮预览 · 点击写随记</span>
                    )}
                  </div>

                  {/* Quick edit + jump */}
                  <div className="shrink-0 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openCardEditor(row);
                      }}
                      title="自定义卡片内容"
                      className="opacity-0 group-hover/row:opacity-75 hover:!opacity-100 px-1.5 py-0.5 rounded text-[0.65625rem] hover:bg-current/10 cursor-pointer"
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onJumpToTimeFlowDate(row.ymd);
                      }}
                      className="text-[0.65625rem] px-2 py-0.5 rounded border border-current/15 opacity-65 hover:opacity-100 hover:bg-current/10 cursor-pointer"
                    >
                      → 待办
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Floating Hover Preview Card */}
      {hoveredCell && hoveredRow && !cardContextMenu && !editingCard && (
        <HoverPreviewPopover
          row={hoveredRow}
          anchorRect={hoveredCell.rect}
          doneStampStyle={doneStampStyle}
          doneStampColor={doneStampColor}
          accentColor={accentColor}
          bgIsLight={bgIsLight}
        />
      )}

      {/* Right-click Context Menu for Date Cards */}
      {cardContextMenu && (
        <ContextMenu
          x={cardContextMenu.x}
          y={cardContextMenu.y}
          header={`${shortMD(cardContextMenu.row.ymd)} ${cardContextMenu.row.weekday}${
            cardContextMenu.row.displayLabel ? ` · ${cardContextMenu.row.displayLabel}` : ""
          }`}
          accentColor={accentColor}
          bgIsLight={bgIsLight}
          onClose={() => setCardContextMenu(null)}
          items={(() => {
            const r = cardContextMenu.row;
            const menuItems: ContextMenuItem[] = [
              {
                id: "edit-card",
                label: "✎ 自定义卡片内容",
                onClick: () => openCardEditor(r)
              }
            ];
            if (r.isCustomLabel) {
              menuItems.push({
                id: "reset-auto",
                label: `↺ 恢复自动总结`,
                hint: r.autoLabel || "留空",
                onClick: () => onUpdateCustomLabel(r.ymd, null)
              });
            }
            menuItems.push(
              { id: "div-1", divider: true },
              {
                id: "open-note",
                label: "打开当日随记",
                onClick: () => onOpenDailyNote(r.ymd)
              },
              {
                id: "jump-todo",
                label: "跳转到 Time Flow 待办",
                onClick: () => onJumpToTimeFlowDate(r.ymd)
              }
            );
            return menuItems;
          })()}
        />
      )}

      {/* Lightweight Modal for Customizing a Date Card Label */}
      {editingCard && (
        <div
          onClick={() => setEditingCard(null)}
          onMouseDown={(e) => e.stopPropagation()}
          className="fixed inset-0 z-[115] flex items-center justify-center bg-black/30 backdrop-blur-[1px] px-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[min(18.75rem,calc(100vw-24px))] rounded-xl p-3.5 font-ui text-xs space-y-2.5 shadow-2xl"
            style={{
              backgroundColor: bgIsLight ? "#fbfaf6" : "#22252b",
              color: bgIsLight ? "#1e2022" : "#eceef0",
              border: bgIsLight ? "1px solid rgba(0,0,0,0.14)" : "1px solid rgba(255,255,255,0.16)"
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[0.75rem]">
                自定义卡片 · {shortMD(editingCard.row.ymd)} {editingCard.row.weekday}
              </span>
              <button
                type="button"
                onClick={() => setEditingCard(null)}
                className="opacity-60 hover:opacity-100 cursor-pointer px-1"
              >
                ✕
              </button>
            </div>

            <div className="text-[0.65625rem] opacity-65">
              自动提炼结果：<span className="font-medium opacity-90">{editingCard.row.autoLabel || "（留空）"}</span>
            </div>

            <input
              ref={editInputRef}
              type="text"
              maxLength={16}
              value={editingCard.draft}
              onChange={(e) => setEditingCard({ ...editingCard, draft: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitCardEdit();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setEditingCard(null);
                }
              }}
              placeholder="建议 2~6 字，如：计算光谱、开会、休息"
              className="w-full px-2.5 py-1.5 rounded-lg border border-current/22 bg-transparent text-[0.75rem] outline-none focus:border-current/45"
            />

            {/* Quick 1-click presets */}
            <div className="flex flex-wrap gap-1">
              {QUICK_CARD_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setEditingCard({ ...editingCard, draft: preset })}
                  className="px-2 py-0.5 rounded-md text-[0.65625rem] border border-current/15 opacity-75 hover:opacity-100 hover:bg-current/8 cursor-pointer transition-colors"
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-current/10">
              {editingCard.row.isCustomLabel ? (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateCustomLabel(editingCard.row.ymd, null);
                    setEditingCard(null);
                  }}
                  className="text-[0.65625rem] opacity-70 hover:opacity-100 underline cursor-pointer"
                >
                  恢复自动总结
                </button>
              ) : (
                <span className="text-[0.625rem] opacity-45">留空即恢复自动</span>
              )}

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditingCard(null)}
                  className="px-2.5 py-1 rounded-md text-[0.6875rem] border border-current/18 opacity-75 hover:opacity-100 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={commitCardEdit}
                  className="px-3 py-1 rounded-md text-[0.6875rem] font-medium cursor-pointer"
                  style={{
                    backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.22 : 0.34),
                    border: `1px solid ${hexToRgba(accentColor, 0.5)}`
                  }}
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
