import type { ProjectFootprintsMap, ProjectTask, TopicActivityRule } from "./types";

/** Rolling windows are local *calendar dates*, not elapsed 24 h or parsing-dependent UTC instants. */
export const ACTIVITY_RULES = {
  sustained: { name: "最活跃任务", description: "近 28 天至少 3 天推进，首尾相隔至少 7 天，且近 7 天有推进。", color: "#28715d" },
  recent: { name: "一般活跃任务", description: "近 7 天有推进，但尚未达到持续活跃的条件。", color: "#386ab0" },
  quiet: { name: "待启动", description: "近 7 天没有推进记录，包含刚创建的任务和暂停的旧任务。", color: "#956914" }
} as const;

const DAY = 86400000;

function dayNumber(stamp?: string): number | null {
  const m = stamp?.trim().match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[ T]|$)/);
  if (!m) return null;
  const [, year, month, day] = m.map(Number);
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day
    ? d.getTime() / DAY : null;
}

/** v2.7.10 progress logs carry "MM.DD HH:mm". Only infer a year if the task's
 * lifetime and adjacent full-year log entries allow exactly one date. This avoids
 * reviving a stale entry on the same anniversary every year, including at New Year. */
function legacyLogDay(stamp: string, earliest: number | null, latest: number): number | null {
  if (earliest === null || earliest > latest) return null;
  const short = stamp.trim().match(/^(\d{1,2})\.(\d{1,2})(?:\s+\d{1,2}:\d{2})?$/);
  if (!short) return null;
  const firstYear = new Date(earliest * DAY).getUTCFullYear();
  const lastYear = new Date(latest * DAY).getUTCFullYear();
  let found: number | null = null;
  for (let y = lastYear; y >= firstYear; y--) {
    const d = dayNumber(`${y}-${short[1]}-${short[2]}`);
    if (d === null || d < earliest || d > latest) continue;
    if (found !== null) return null;
    found = d;
  }
  return found;
}

function localToday() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

export interface TopicActivity {
  rule: TopicActivityRule;
  count28: number;
  lastDay: string | null;
}
export type TopicActivityMap = ReadonlyMap<string, TopicActivity>;

/** Resolve dated and legacy progress logs once; calendar dots share the timeline chronology. */
export function resolvedProgressLogDays(task:ProjectTask,todayYMD=localToday()):Set<string>{
  const today=dayNumber(todayYMD)??dayNumber(localToday())!,start=dayNumber(task.createdAt),result=new Set<string>();
    const logs = task.logs || [];
    const logDates = logs.map(log => dayNumber(log.ts));
    // Native progress log rows are prepended, newest first. Full dates bound surrounding short ones.
    const lowerBounds: (number | null)[] = Array(logs.length);
    let lower = start;
    for (let i = logs.length - 1; i >= 0; --i) {
      lowerBounds[i] = lower;
      if (logDates[i] !== null && logDates[i]! <= today) lower = Math.max(start ?? -Infinity, logDates[i]!);
    }
    let upper = Math.min(today, dayNumber(task.updatedAt) ?? today);
    for (let i = 0; i < logs.length; i++) {
      const n = logDates[i] ?? legacyLogDay(logs[i].ts || "", lowerBounds[i], upper);
      if (logs[i].text?.trim() && (n === null || start === null || n >= start)) { if(n!==null&&n<=today) result.add(new Date(n*DAY).toISOString().slice(0,10)); }
      if (n !== null && n <= today) upper = Math.min(upper, n);
    }
  return result;
}

export function getTopicActivity(tasks: ProjectTask[], footprints?: ProjectFootprintsMap, todayYMD = localToday()): TopicActivityMap {
  const today = dayNumber(todayYMD) ?? dayNumber(localToday())!;
  const taskMap = new Map(tasks.map(t => [t.id, t]));
  const dates = new Map(tasks.map(t => [t.id, new Set<number>()]));
  const record = (id: string, n: number | null) => {
    if (n !== null && n <= today) dates.get(id)?.add(n);
  };
  for (const task of tasks) {
    const start = dayNumber(task.createdAt);
    // Do not credit project.updatedAt: renaming a task or changing its parent sets this field too.
    for(const date of resolvedProgressLogDays(task,todayYMD))record(task.id,dayNumber(date));
    for (const line of task.lines || []) {
      if (!line.html?.replace(/<[^>]*>|&nbsp;/g, "").trim() && line.type !== "image") continue;
      const created = dayNumber(line.createdAt);
      if (created !== null && start !== null && created > start) record(task.id, created);
      const recordStage=(stamp?:string)=>{
        const n=dayNumber(stamp);
        const d=n===null?undefined:new Date(n*DAY).toISOString().slice(0,10);
        if(d&&footprints?.[d]?.[task.id]?.netZeroLineIds?.[line.id]&&!footprints[d][task.id].items?.[line.id])return;
        record(task.id,n);
      };
      recordStage(line.doingAt);
      recordStage(line.doneAt);
      // Older files sometimes preserve the state and the last edit but omit its transition stamp.
      if ((line.done && !line.doneAt) || (line.doing && !line.doingAt)) recordStage(line.updatedAt);
      if (line.memo?.trim()) {
        record(task.id, dayNumber(line.memoCreatedAt));
        record(task.id, dayNumber(line.memoUpdatedAt));
      }
      for (const log of line.memoLogs || []) if (log.text?.trim()) record(task.id, dayNumber(log.ts));
    }
  }
  for (const [date, bucket] of Object.entries(footprints || {})) {
    const n = dayNumber(date);
    if (n === null || n > today) continue;
    for (const [id, entry] of Object.entries(bucket)) {
      const task = taskMap.get(id);
      if (!task || !entry) continue;
      // Ignore empty shells left by net-zero changes and the initial todo outline on the creation day.
      if (entry.noteUpdate || Object.values(entry.items || {}).some(item =>
        item.state === "doing" || item.state === "done" || item.baselineState !== "absent" ||
        item.isReentered || n !== dayNumber(task.createdAt))) record(id, n);
    }
  }
  const result = new Map<string, TopicActivity>();
  for (const [id, days] of dates) {
    const ordered = [...days].sort((a, b) => a - b);
    const recent = ordered.filter(n => today - n < 28);
    const last = ordered.at(-1);
    const active = last !== undefined && today - last < 7;
    const sustained = active && recent.length >= 3 && recent[recent.length - 1] - recent[0] >= 7;
    result.set(id, {
      rule: sustained ? "sustained" : active ? "recent" : "quiet",
      count28: recent.length,
      lastDay: last === undefined ? null : new Date(last * DAY).toISOString().slice(0, 10)
    });
  }
  return result;
}
