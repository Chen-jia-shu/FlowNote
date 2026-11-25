import React, { useMemo, useState } from "react";
import type { NoteLine } from "../types";
import {
  WEEKDAYS_SHORT,
  formatYMD,
  hexToRgba,
  parseYMD,
  shortMD,
  stripHtml
} from "../utils";
import { stripOriginTag } from "../dateParser";
import { ChevronLeftIcon, ChevronRightIcon } from "./Icons";

type TimelineRangeMode = "month" | "14d" | "30d" | "all";

interface TimelineOverviewViewProps {
  todayYMD: string;
  notes: Record<string, NoteLine[]>;
  dailyNotes: Record<string, string>;
  accentColor: string;
  bgIsLight: boolean;
  onOpenDailyNote: (ymd: string) => void;
  onJumpToTimeFlowDate: (ymd: string) => void;
}

interface DaySummaryRow {
  ymd: string;
  weekday: string;
  totalItems: number;
  todoTotal: number;
  todoDone: number;
  todoDoing: number;
  noteChars: number;
  previews: string[];
  hasContent: boolean;
}

function summarizeDay(
  ymd: string,
  lines: NoteLine[] | undefined,
  dailyNote: string | undefined
): DaySummaryRow {
  const valid = (lines || []).filter(
    (l) => l.type !== "image" && stripOriginTag(stripHtml(l.html)).trim().length > 0
  );
  let todoTotal = 0;
  let todoDone = 0;
  let todoDoing = 0;
  for (const l of valid) {
    if (l.type === "todo") {
      todoTotal += 1;
      if (l.done) todoDone += 1;
      else if (l.doing) todoDoing += 1;
    }
  }
  const noteTrimmed = (dailyNote || "").trim();
  const noteChars = noteTrimmed.length;

  const previews: string[] = [];
  for (const l of valid) {
    if ((l.indent ?? 0) === 0) {
      const txt = stripOriginTag(stripHtml(l.html)).trim();
      if (txt) previews.push(txt);
    }
    if (previews.length >= 2) break;
  }
  if (previews.length < 2 && noteTrimmed) {
    for (const rawLn of noteTrimmed.split("\n")) {
      const clean = rawLn
        .replace(/^#+\s*/, "")
        .replace(/^>\s*(\[![A-Z]+\]\s*)?/, "")
        .replace(/^[-*]\s+/, "")
        .trim();
      if (clean && !previews.includes(clean)) {
        previews.push(clean);
        break;
      }
    }
  }

  return {
    ymd,
    weekday: WEEKDAYS_SHORT[parseYMD(ymd).getDay()],
    totalItems: valid.length,
    todoTotal,
    todoDone,
    todoDoing,
    noteChars,
    previews,
    hasContent: valid.length > 0 || noteChars > 0
  };
}

export const TimelineOverviewView: React.FC<TimelineOverviewViewProps> = ({
  todayYMD,
  notes,
  dailyNotes,
  accentColor,
  bgIsLight,
  onOpenDailyNote,
  onJumpToTimeFlowDate
}) => {
  const todayDate = useMemo(() => parseYMD(todayYMD), [todayYMD]);
  const [rangeMode, setRangeMode] = useState<TimelineRangeMode>("month");
  const [viewYear, setViewYear] = useState(() => todayDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(() => todayDate.getMonth()); // 0..11

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const resetToCurrentMonth = () => {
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
      cells.push(summarizeDay(ymd, notes[ymd], dailyNotes[ymd]));
    }
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [viewYear, viewMonth, notes, dailyNotes]);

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
        out.push(summarizeDay(ymd, notes[ymd], dailyNotes[ymd]));
      }
      return out;
    }
    // "all": all dates that have either Time Flow content or daily notes, descending
    const dateSet = new Set<string>([...Object.keys(notes), ...Object.keys(dailyNotes), todayYMD]);
    return Array.from(dateSet)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort((a, b) => b.localeCompare(a))
      .map((ymd) => summarizeDay(ymd, notes[ymd], dailyNotes[ymd]))
      .filter((r) => r.hasContent || r.ymd === todayYMD);
  }, [rangeMode, todayYMD, notes, dailyNotes]);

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
                  className="text-[10.5px] px-1.5 py-0.5 rounded border border-current/18 opacity-75 hover:opacity-100 cursor-pointer"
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
            <span className="text-[10.5px] opacity-65 tabular-nums hidden min-[520px]:inline">
              记录 {monthStats.activeDays} 天 · 随记 {monthStats.noteDays} 篇
              {monthStats.todoTotal > 0 ? ` · 待办 ${monthStats.todoDone}/${monthStats.todoTotal}` : ""}
            </span>
          )}
          <div
            className="inline-flex items-center rounded-md p-0.5 border border-current/15 text-[10.5px]"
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
                onClick={() => setRangeMode(opt.id)}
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

      {/* Mode 1: Default Monthly Calendar Table Grid */}
      {rangeMode === "month" && (
        <div className="space-y-1.5">
          <div className="grid grid-cols-7 gap-1.5 text-center text-[10.5px] opacity-55 select-none">
            {["周一", "周二", "周三", "周四", "周五", "周六", "周日"].map((d) => (
              <div key={d} className="py-0.5">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {monthGrid.map((cell, idx) => {
              if (!cell) {
                return <div key={`blank-${idx}`} className="min-h-[68px] rounded-lg opacity-15" />;
              }
              const dayNum = Number(cell.ymd.slice(8));
              const isToday = cell.ymd === todayYMD;
              const allDone = cell.todoTotal > 0 && cell.todoDone === cell.todoTotal;

              return (
                <div
                  key={cell.ymd}
                  onClick={() => onOpenDailyNote(cell.ymd)}
                  title={`点击打开 ${cell.ymd} 每日笔记`}
                  className="group/cell relative min-h-[76px] rounded-lg border p-1.5 flex flex-col justify-between cursor-pointer transition-colors overflow-hidden"
                  style={{
                    borderColor: isToday
                      ? hexToRgba(accentColor, 0.72)
                      : cell.hasContent
                        ? "color-mix(in srgb, currentColor 18%, transparent)"
                        : "color-mix(in srgb, currentColor 9%, transparent)",
                    backgroundColor: isToday
                      ? hexToRgba(accentColor, bgIsLight ? 0.14 : 0.2)
                      : cell.hasContent
                        ? bgIsLight
                          ? "rgba(255,255,255,0.52)"
                          : "rgba(255,255,255,0.045)"
                        : bgIsLight
                          ? "rgba(0,0,0,0.015)"
                          : "rgba(0,0,0,0.12)"
                  }}
                >
                  {/* Cell Header: day number + todo progress badge */}
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-[11px] tabular-nums leading-none ${
                        isToday ? "font-bold" : cell.hasContent ? "font-medium opacity-90" : "opacity-45"
                      }`}
                    >
                      {dayNum}
                    </span>

                    <div className="flex items-center gap-0.5">
                      {cell.todoTotal > 0 && (
                        <span
                          className="text-[9.5px] px-1 py-[1px] rounded tabular-nums leading-none"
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
                          title={`每日随记 ${cell.noteChars} 字`}
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: accentColor }}
                        />
                      )}
                    </div>
                  </div>

                  {/* Preview snippets */}
                  <div className="mt-1 space-y-0.5 min-h-[28px]">
                    {cell.previews.map((line, i) => (
                      <div key={i} className="text-[10px] leading-tight opacity-75 truncate">
                        {line}
                      </div>
                    ))}
                  </div>

                  {/* Hover quick jump to Time Flow */}
                  <div className="mt-1 flex items-center justify-between text-[9.5px] opacity-0 group-hover/cell:opacity-90 transition-opacity">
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
                  className="px-3 py-2 flex items-center gap-3 hover:bg-current/6 cursor-pointer transition-colors"
                  style={
                    isToday
                      ? { backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.1 : 0.14) }
                      : undefined
                  }
                >
                  {/* Date & weekday */}
                  <div className="w-[82px] shrink-0">
                    <div className="flex items-center gap-1">
                      <span className={`text-xs tabular-nums ${isToday ? "font-bold" : "font-medium"}`}>
                        {shortMD(row.ymd)}
                      </span>
                      <span className="text-[10.5px] opacity-55">{row.weekday}</span>
                    </div>
                    <div className="text-[9.5px] opacity-45 tabular-nums">{row.ymd.slice(0, 4)}</div>
                  </div>

                  {/* Badges */}
                  <div className="w-[104px] shrink-0 flex flex-wrap items-center gap-1 text-[10px]">
                    {row.todoTotal > 0 ? (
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
                    ) : row.totalItems > 0 ? (
                      <span className="px-1.5 py-0.5 rounded-full border border-current/12 opacity-70 tabular-nums">
                        {row.totalItems} 条记录
                      </span>
                    ) : (
                      <span className="opacity-35">—</span>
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
                  </div>

                  {/* Topic previews */}
                  <div className="flex-1 min-w-0 text-[11.5px] opacity-80 truncate">
                    {row.previews.length > 0 ? (
                      row.previews.join(" · ")
                    ) : (
                      <span className="opacity-40">暂无记录，点击写随记…</span>
                    )}
                  </div>

                  {/* Quick action */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onJumpToTimeFlowDate(row.ymd);
                    }}
                    className="shrink-0 text-[10.5px] px-2 py-0.5 rounded border border-current/15 opacity-65 hover:opacity-100 hover:bg-current/10 cursor-pointer"
                  >
                    → 待办
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
