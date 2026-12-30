import type {NoteLine,ProjectFootprintsMap,ProjectTask} from "./types";
import {dayHasContent} from "./utils";
import {hasCalendarProjectEvent} from "./projectFootprints";
export function calendarSources(ymd:string,notes:Record<string,NoteLine[]>,daily:Record<string,string>,projects:ProjectTask[],footprints:ProjectFootprintsMap) {
  const sources:string[]=[];
  if(dayHasContent(notes[ymd])) sources.push("便签");
  if(daily[ymd]?.trim()) sources.push("每日笔记");
  if(hasCalendarProjectEvent(ymd,projects,footprints[ymd])) sources.push("课题足迹");
  return sources;
}
