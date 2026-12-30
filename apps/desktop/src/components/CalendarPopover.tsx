import React, { useMemo, useState } from "react";
import {calendarSources} from "../calendarSources";
import type { NoteLine,ProjectFootprintsMap,ProjectTask } from "../types";
import { parseYMD } from "../utils";
import { ChevronLeftIcon, ChevronRightIcon } from "./Icons";

interface CalendarPopoverProps {
  todayYMD: string;
  activeDay: string;
  accentColor: string;
  dailyNotes:Record<string,string>;
  projects: ProjectTask[];
  footprints:ProjectFootprintsMap;
  notes: Record<string, NoteLine[]>;
  onSelectDate: (ymd: string) => void;
  onJumpToday: () => void;
}

export const CalendarPopover: React.FC<CalendarPopoverProps> = ({
  todayYMD,
  activeDay,
  accentColor,
  notes,dailyNotes,projects,footprints,
  onSelectDate,
  onJumpToday
}) => {
  const initDt = parseYMD(activeDay || todayYMD);
  const [year, setYear] = useState(initDt.getFullYear());
  const [month, setMonth] = useState(initDt.getMonth());

  const shiftMonth = (delta: number) => {
    let nextM = month + delta;
    let nextY = year;
    if (nextM < 0) {
      nextM = 11;
      nextY -= 1;
    } else if (nextM > 11) {
      nextM = 0;
      nextY += 1;
    }
    setYear(nextY);
    setMonth(nextM);
  };

  const firstDay = new Date(year, month, 1);
  const lastDate = new Date(year, month + 1, 0).getDate();
  const sourcesByDay=useMemo(()=>Array.from({length:lastDate},(_,i)=>{
    const ymd=[year,String(month+1).padStart(2,"0"),String(i+1).padStart(2,"0")].join("-");
    return calendarSources(ymd,notes,dailyNotes,projects,footprints);
  }),[year,month,lastDate,notes,dailyNotes,projects,footprints]);
  const leadingBlanks = (firstDay.getDay() + 6) % 7;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="glass-popover absolute top-11 left-3 right-3 z-30 rounded-xl p-3.5"
    >
      <div className="flex items-center justify-between mb-2.5">
        <button type="button" onClick={() => shiftMonth(-1)} className="icon-btn w-6 h-6">
          <ChevronLeftIcon size={13} />
        </button>
        <span className="text-xs font-semibold tabular-nums font-ui">
          {year} 年 {month + 1} 月
        </span>
        <button type="button" onClick={() => shiftMonth(1)} className="icon-btn w-6 h-6">
          <ChevronRightIcon size={13} />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-[0.6875rem] text-white/45 mb-1">
        {["一", "二", "三", "四", "五", "六", "日"].map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: leadingBlanks }).map((_, i) => (
          <div key={`b-${i}`} />
        ))}
        {Array.from({ length: lastDate }, (_, i) => {
          const dayNum = i + 1;
          const ymd = `${year}-${String(month + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
          const sources=sourcesByDay[i], has=sources.length>0;
          const dayLabel=ymd+" · "+(sources.join("、")||"暂无记录");
          const isToday = ymd === todayYMD;
          const isActive = ymd === activeDay;
          return (
            <button
              key={ymd} aria-label={dayLabel} title={dayLabel} data-calendar-date={ymd}
              type="button"
              onClick={() => onSelectDate(ymd)}
              className="h-7 rounded-md text-xs flex flex-col items-center justify-center icon-btn tabular-nums font-ui"
              style={isActive ? { boxShadow: `inset 0 0 0 1px ${accentColor}`, fontWeight: 600 } : undefined}
            >
              <span className={isToday ? "underline font-semibold" : ""}>{dayNum}</span>
              {has && <span className="w-1 h-1 rounded-full mt-0.5" style={{ backgroundColor: accentColor }} />}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between mt-3 pt-2 border-t border-white/10 text-[0.6875rem] text-white/60">
        <span className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: accentColor }} />
          有记录或课题足迹
        </span>
        <button type="button" onClick={onJumpToday} className="hover:text-white underline cursor-pointer">
          回到今天
        </button>
      </div>
    </div>
  );
};
