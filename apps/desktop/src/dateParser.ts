import { formatYMD, parseYMD, shortMD, stripHtml, WEEKDAYS_SHORT } from "./utils";
import type { NoteLine } from "./types";

export interface ParsedSchedule {
  /** Explicit date mentioned in text (YYYY-MM-DD), if any */
  explicitDate: string | null;
  /** Effective event date: explicitDate or the day's own date when a clock time is mentioned */
  effectiveDate: string | null;
  /** Start time in 24h HH:mm format, if a clock time is detected */
  timeHHMM: string | null;
  /** JS timestamp (local time) when both effectiveDate and timeHHMM exist */
  timestampMs: number | null;
  /** Short readable summary for the upcoming bar / Windows toast */
  summary: string;
}

export interface UpcomingEvent {
  id: string;
  lineId: string;
  sourceDate: string;
  eventDate: string;
  timeHHMM: string;
  timestampMs: number;
  summary: string;
  relativeDayLabel: string;
}

const CN_NUM_MAP: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
  十一: 11,
  十二: 12
};

const WEEKDAY_CHAR_TO_NUM: Record<string, number> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6
};

function parseCnOrDigitHour(token: string): number | null {
  if (/^\d{1,2}$/.test(token)) {
    const n = Number(token);
    return n >= 0 && n <= 23 ? n : null;
  }
  if (token in CN_NUM_MAP) {
    return CN_NUM_MAP[token];
  }
  return null;
}

function addDaysYMD(ymd: string, delta: number): string {
  const dt = parseYMD(ymd);
  dt.setDate(dt.getDate() + delta);
  return formatYMD(dt);
}

/** Resolve month/day to the closest sensible year relative to referenceYmd */
function resolveMonthDay(refYmd: string, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ref = parseYMD(refYmd);
  let year = ref.getFullYear();
  // Handle Dec -> Jan rollover (e.g. writing 1.03 on 2026-12-30)
  if (ref.getMonth() + 1 === 12 && month === 1) {
    year += 1;
  }
  const candidate = new Date(year, month - 1, day);
  if (candidate.getMonth() !== month - 1 || candidate.getDate() !== day) return null;
  return formatYMD(candidate);
}

/** Parse explicit date mentioned in natural Chinese text relative to sourceYmd */
export function parseExplicitDate(text: string, sourceYmd: string): string | null {
  // 1. YYYY-MM-DD or YYYY.MM.DD or YYYY/MM/DD
  const fullMatch = text.match(/(20\d{2})[.\-/年](\d{1,2})[.\-/月](\d{1,2})[日号]?/);
  if (fullMatch) {
    const y = Number(fullMatch[1]);
    const m = Number(fullMatch[2]);
    const d = Number(fullMatch[3]);
    const dt = new Date(y, m - 1, d);
    if (dt.getMonth() === m - 1 && dt.getDate() === d) {
      return formatYMD(dt);
    }
  }

  // 2. X月X日 / X月X号
  const cnMonthDay = text.match(/(?<!\d)(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/);
  if (cnMonthDay) {
    const res = resolveMonthDay(sourceYmd, Number(cnMonthDay[1]), Number(cnMonthDay[2]));
    if (res) return res;
  }

  // 3. MM.DD or MM/DD (avoid matching version numbers like v1.0.2 or times like 2:30)
  const dotDate = text.match(/(?<![\dvV.])(\d{1,2})[./](\d{1,2})(?![.\d:])/);
  if (dotDate) {
    const m = Number(dotDate[1]);
    const d = Number(dotDate[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const res = resolveMonthDay(sourceYmd, m, d);
      if (res) return res;
    }
  }

  // 4. Relative Chinese day words
  if (/大后天/.test(text)) return addDaysYMD(sourceYmd, 3);
  if (/后天/.test(text)) return addDaysYMD(sourceYmd, 2);
  if (/明天|明日/.test(text)) return addDaysYMD(sourceYmd, 1);

  // 5. 下周X / 本周X / 这周X / 周X / 星期X
  const wkMatch = text.match(/(下周|下星期|本周|这周|周|星期)([一二三四五六日天])/);
  if (wkMatch) {
    const prefix = wkMatch[1];
    const targetDow = WEEKDAY_CHAR_TO_NUM[wkMatch[2]];
    const base = parseYMD(sourceYmd);
    const curDow = base.getDay();
    // Monday-based day index 0..6
    const curMonIdx = curDow === 0 ? 6 : curDow - 1;
    const targetMonIdx = targetDow === 0 ? 6 : targetDow - 1;

    if (prefix === "下周" || prefix === "下星期") {
      const delta = 7 - curMonIdx + targetMonIdx;
      return addDaysYMD(sourceYmd, delta);
    }
    if (prefix === "本周" || prefix === "这周") {
      const delta = targetMonIdx - curMonIdx;
      return addDaysYMD(sourceYmd, delta);
    }
    // Plain "周一 / 周二": pick today if same weekday, otherwise next upcoming occurrence within 7 days
    let delta = targetDow - curDow;
    if (delta < 0) delta += 7;
    return addDaysYMD(sourceYmd, delta);
  }

  return null;
}

/** Parse clock time (24h HH:mm) from natural Chinese text */
export function parseClockTime(text: string): string | null {
  // 1. Optional period + HH:MM (e.g. 下午2:30, 上午9:00, 14:30, 晚上8：15)
  const colonMatch = text.match(/(上午|早上|早晨|清晨|中午|下午|傍晚|晚上|晚间)?\s*(\d{1,2})\s*[:：]\s*(\d{2})/);
  if (colonMatch) {
    const period = colonMatch[1] || "";
    let hour = Number(colonMatch[2]);
    const min = Number(colonMatch[3]);
    if (hour <= 23 && min <= 59) {
      if ((period === "下午" || period === "傍晚" || period === "晚上" || period === "晚间") && hour >= 1 && hour <= 11) {
        hour += 12;
      } else if (period === "中午" && hour >= 1 && hour <= 5) {
        hour += 12;
      }
      return `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
    }
  }

  // 2. Period + X点(半/XX分) (e.g. 下午四点, 下午3点半, 上午9点15分, 晚上7点)
  const cnTimeMatch = text.match(
    /(上午|早上|早晨|清晨|中午|下午|傍晚|晚上|晚间)?\s*(十二|十一|[零〇一二两三四五六七八九十]|\d{1,2})\s*[点时]\s*(半|(\d{1,2})分?)?/
  );
  if (cnTimeMatch) {
    const period = cnTimeMatch[1] || "";
    const rawHour = parseCnOrDigitHour(cnTimeMatch[2]);
    // Require either a period word or explicit minute/半 or hour >= 7 to avoid false hits like "第一点"
    const hasQualifier = Boolean(period || cnTimeMatch[3]);
    if (rawHour !== null && (hasQualifier || rawHour >= 7)) {
      let hour = rawHour;
      let min = 0;
      if (cnTimeMatch[3] === "半") min = 30;
      else if (cnTimeMatch[4]) min = Math.min(59, Number(cnTimeMatch[4]));

      if ((period === "下午" || period === "傍晚" || period === "晚上" || period === "晚间") && hour >= 1 && hour <= 11) {
        hour += 12;
      } else if (period === "中午" && hour >= 1 && hour <= 5) {
        hour += 12;
      }
      if (hour >= 0 && hour <= 23) {
        return `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
      }
    }
  }

  return null;
}

const ORIGIN_TAG_RE = /\s*[（(]来自[^）)]+[）)]/g;

/** Remove auto-appended move origin suffix like "（来自周一 14:30）" before parsing schedule dates/times */
export function stripOriginTag(text: string): string {
  return (text || "").replace(ORIGIN_TAG_RE, "").trim();
}

/** Format origin suffix when moving a todo across days, e.g. "（来自周一 14:30）" or "（来自11.16 周一 14:30）" */
export function formatMoveOriginTag(sourceYmd: string, targetYmd: string, now: Date = new Date()): string {
  const wd = WEEKDAYS_SHORT[parseYMD(sourceYmd).getDay()];
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const diffDays = Math.abs(
    Math.round((parseYMD(targetYmd).getTime() - parseYMD(sourceYmd).getTime()) / 86400000)
  );
  if (diffDays >= 7) {
    return `（来自${shortMD(sourceYmd)} ${wd} ${hh}:${mm}）`;
  }
  return `（来自${wd} ${hh}:${mm}）`;
}

/** Append (or replace existing) origin suffix cleanly at the end of a line's HTML */
export function appendOriginTagToHtml(html: string, originTag: string): string {
  const cleaned = (html || "").replace(/\s*[（(]来自[^）)<]+[）)]\s*$/g, "").trimEnd();
  if (!cleaned) return originTag;
  return `${cleaned} ${originTag}`;
}

function buildReadableSummary(text: string): string {
  const cleaned = stripOriginTag(text)
    .replace(/^现将于\s*/, "")
    .replace(/(20\d{2}[.\-/年])?\d{1,2}[.\-/月]\d{1,2}[日号]?/g, "")
    .replace(/[（(]?(本|这|下)?(周|星期)[一二三四五六日天][）)]?/g, "")
    .replace(/(上午|早上|中午|下午|晚上|晚间)?\s*\d{1,2}\s*[:：]\s*\d{2}/g, "")
    .replace(/^[，,、。\-\s:：在]+/, "")
    .trim();
  const display = cleaned || stripOriginTag(text);
  return display.length > 26 ? display.slice(0, 26) + "…" : display;
}

export function parseLineSchedule(html: string, sourceYmd: string): ParsedSchedule {
  const rawText = stripHtml(html);
  const text = stripOriginTag(rawText);
  if (!text) {
    return { explicitDate: null, effectiveDate: null, timeHHMM: null, timestampMs: null, summary: "" };
  }

  const explicitDate = parseExplicitDate(text, sourceYmd);
  const timeHHMM = parseClockTime(text);
  const effectiveDate = explicitDate || (timeHHMM ? sourceYmd : null);

  let timestampMs: number | null = null;
  if (effectiveDate && timeHHMM) {
    const dt = parseYMD(effectiveDate);
    const [hh, mm] = timeHHMM.split(":").map(Number);
    dt.setHours(hh, mm, 0, 0);
    timestampMs = dt.getTime();
  }

  return {
    explicitDate,
    effectiveDate,
    timeHHMM,
    timestampMs,
    summary: buildReadableSummary(text)
  };
}

export function formatMoveBadgeLabel(targetYmd: string): string {
  const wd = WEEKDAYS_SHORT[parseYMD(targetYmd).getDay()];
  return `${shortMD(targetYmd)} ${wd}`;
}

export function getRelativeDayLabel(targetYmd: string, todayYmd: string): string {
  const diff = Math.round((parseYMD(targetYmd).getTime() - parseYMD(todayYmd).getTime()) / 86400000);
  if (diff === 0) return "今天";
  if (diff === 1) return "明天";
  if (diff === 2) return "后天";
  return `${shortMD(targetYmd)} ${WEEKDAYS_SHORT[parseYMD(targetYmd).getDay()]}`;
}

/** Collect all upcoming timed uncompleted events within the next 3 days (including events started < 15m ago) */
export function collectUpcomingEvents(
  notes: Record<string, NoteLine[]>,
  todayYmd: string,
  nowMs: number = Date.now()
): UpcomingEvent[] {
  const minMs = nowMs - 15 * 60 * 1000;
  const maxMs = nowMs + 72 * 60 * 60 * 1000;
  const events: UpcomingEvent[] = [];

  for (const [sourceDate, lines] of Object.entries(notes)) {
    const ancestorDates: Array<{ indent: number; date: string }> = [];
    for (const line of lines) {
      if (line.type === "image") continue;
      const curIndent = Math.max(0, line.indent ?? 0);
      while (ancestorDates.length > 0 && ancestorDates[ancestorDates.length - 1].indent >= curIndent) {
        ancestorDates.pop();
      }
      const baseDate = ancestorDates.length > 0 ? ancestorDates[ancestorDates.length - 1].date : sourceDate;
      const parsed = parseLineSchedule(line.html, baseDate);
      ancestorDates.push({ indent: curIndent, date: parsed.explicitDate || baseDate });
      if (line.done) continue;
      if (parsed.effectiveDate && parsed.timeHHMM && parsed.timestampMs !== null) {
        if (parsed.timestampMs >= minMs && parsed.timestampMs <= maxMs) {
          events.push({
            id: `${sourceDate}:${line.id}:${parsed.effectiveDate}:${parsed.timeHHMM}`,
            lineId: line.id,
            sourceDate,
            eventDate: parsed.effectiveDate,
            timeHHMM: parsed.timeHHMM,
            timestampMs: parsed.timestampMs,
            summary: parsed.summary,
            relativeDayLabel: getRelativeDayLabel(parsed.effectiveDate, todayYmd)
          });
        }
      }
    }
  }

  return events.sort((a, b) => a.timestampMs - b.timestampMs);
}
