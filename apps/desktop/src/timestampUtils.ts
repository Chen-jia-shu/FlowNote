import type { NotesTimestampConfig } from "./types";

export const DEFAULT_NOTES_TIMESTAMP_CONFIG: NotesTimestampConfig = {
  solarMode: "ymd-hm",
  ganzhiMode: "off",
  showLunarDate: false,
  lunarTimeMode: "off"
};

const HEAVENLY_STEMS = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"] as const;
const EARTHLY_BRANCHES = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"] as const;

const LUNAR_MONTH_INDEX_MAP: Record<string, number> = {
  正月: 1,
  一月: 1,
  二月: 2,
  三月: 3,
  四月: 4,
  五月: 5,
  六月: 6,
  七月: 7,
  八月: 8,
  九月: 9,
  十月: 10,
  十一月: 11,
  冬月: 11,
  十二月: 12,
  腊月: 12
};

const LUNAR_DAY_NAMES = [
  "",
  "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
  "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
  "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十"
] as const;

const KE_NAMES = ["初刻", "一刻", "二刻", "三刻"] as const;

let cachedChineseCalendarFmt: Intl.DateTimeFormat | null = null;
function getChineseCalendarFmt(): Intl.DateTimeFormat | null {
  if (cachedChineseCalendarFmt) return cachedChineseCalendarFmt;
  try {
    cachedChineseCalendarFmt = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", {
      year: "numeric",
      month: "long",
      day: "numeric"
    });
    return cachedChineseCalendarFmt;
  } catch {
    return null;
  }
}

export function normalizeNotesTimestampConfig(
  raw?: Partial<NotesTimestampConfig> | null
): NotesTimestampConfig {
  const solarMode =
    raw?.solarMode === "md-hm" || raw?.solarMode === "off" ? raw.solarMode : "ymd-hm";
  const ganzhiMode =
    raw?.ganzhiMode === "year" || raw?.ganzhiMode === "ymd" ? raw.ganzhiMode : "off";
  const showLunarDate = Boolean(raw?.showLunarDate);
  const lunarTimeMode =
    raw?.lunarTimeMode === "shichen" ||
    raw?.lunarTimeMode === "shichen-ke" ||
    raw?.lunarTimeMode === "ganzhi"
      ? raw.lunarTimeMode
      : "off";
  return {
    solarMode,
    ganzhiMode,
    showLunarDate,
    lunarTimeMode
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/** Exact sexagenary index (0 = 甲子 .. 59 = 癸亥) for local calendar date (2024-01-01 = 甲子 = 0) */
export function getDayGanzhiIndex(date: Date): number {
  const utcDay = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const anchorUtcDay = Date.UTC(2024, 0, 1); // 2024-01-01 is 甲子日 (index 0)
  const diffDays = Math.round((utcDay - anchorUtcDay) / 86400000);
  return mod(diffDays, 60);
}

export function indexToGanzhi(idx60: number): string {
  const i = mod(idx60, 60);
  return `${HEAVENLY_STEMS[i % 10]}${EARTHLY_BRANCHES[i % 12]}`;
}

export function formatLunarMonthLabel(rawMonth: string): {
  label: string;
  monthNumber: number;
  isLeap: boolean;
} {
  const clean = (rawMonth || "").trim();
  const isLeap = clean.startsWith("闰");
  const core = isLeap ? clean.slice(1) : clean;
  const num =
    LUNAR_MONTH_INDEX_MAP[core] ??
    (() => {
      const m = core.match(/\d+/);
      return m ? Math.max(1, Math.min(12, parseInt(m[0], 10))) : 1;
    })();
  let prettyCore = core;
  if (num === 1) prettyCore = "正月";
  else if (num === 11) prettyCore = "冬月";
  else if (num === 12) prettyCore = "腊月";
  return {
    label: isLeap ? `闰${prettyCore}` : prettyCore,
    monthNumber: num,
    isLeap
  };
}

export interface ChineseLunarCalendarInfo {
  yearGanzhi: string;
  monthGanzhi: string;
  dayGanzhi: string;
  lunarMonthLabel: string;
  lunarDayLabel: string;
  shichenLabel: string;
  shichenKeLabel: string;
  hourGanzhiLabel: string;
}

export function getChineseLunarCalendarInfo(date: Date): ChineseLunarCalendarInfo {
  const fmt = getChineseCalendarFmt();
  let yearGanzhi = indexToGanzhi(date.getFullYear() - 4);
  let rawMonth = "正月";
  let dayNum = 1;

  if (fmt) {
    try {
      const parts = fmt.formatToParts(date);
      for (const p of parts) {
        const partType = p.type as string;
        if (partType === "yearName" && p.value.length >= 2) {
          yearGanzhi = p.value.slice(0, 2);
        } else if (partType === "month") {
          rawMonth = p.value;
        } else if (partType === "day") {
          const parsed = parseInt(p.value, 10);
          if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 30) {
            dayNum = parsed;
          }
        }
      }
    } catch {
      // fall back to computed yearGanzhi above
    }
  }

  const { label: lunarMonthLabel, monthNumber } = formatLunarMonthLabel(rawMonth);
  const lunarDayLabel = LUNAR_DAY_NAMES[dayNum] || `${dayNum}日`;

  // Month pillar via 五虎遁元
  const yearStemIdx = Math.max(0, HEAVENLY_STEMS.indexOf(yearGanzhi[0] as (typeof HEAVENLY_STEMS)[number]));
  const firstMonthStem = ((yearStemIdx % 5) * 2 + 2) % 10;
  const monthStem = HEAVENLY_STEMS[(firstMonthStem + (monthNumber - 1)) % 10];
  const monthBranch = EARTHLY_BRANCHES[(monthNumber + 1) % 12];
  const monthGanzhi = `${monthStem}${monthBranch}`;

  // Day pillar via exact day offset from 2024-01-01 (甲子)
  const dayIdx = getDayGanzhiIndex(date);
  const dayGanzhi = indexToGanzhi(dayIdx);

  // Shichen (十二时辰) + 初正刻分 + 干支时辰 (五鼠遁)
  const hour = date.getHours();
  const minute = date.getMinutes();
  const shichenIdx = Math.floor(((hour + 1) % 24) / 2); // 23-0: 子(0), 1-2: 丑(1), ..., 21-22: 亥(11)
  const branch = EARTHLY_BRANCHES[shichenIdx];
  const shichenLabel = `${branch}时`;

  // First hour of each 2-hour Shichen is odd hour (23,1,3,...,21 -> 初); second hour is even hour (0,2,4,...,22 -> 正)
  const isFirstHalf = hour % 2 === 1;
  const keIdx = Math.min(3, Math.floor(minute / 15));
  const shichenKeLabel = `${branch}${isFirstHalf ? "初" : "正"}${KE_NAMES[keIdx]}`;

  // 五鼠遁: 晚子时 (23:00-23:59) uses next day's stem
  const effectiveDayStemIdx = mod(dayIdx + (hour === 23 ? 1 : 0), 10);
  const hourStemIdx = mod((effectiveDayStemIdx % 5) * 2 + shichenIdx, 10);
  const hourGanzhiLabel = `${HEAVENLY_STEMS[hourStemIdx]}${branch}时`;

  return {
    yearGanzhi,
    monthGanzhi,
    dayGanzhi,
    lunarMonthLabel,
    lunarDayLabel,
    shichenLabel,
    shichenKeLabel,
    hourGanzhiLabel
  };
}

/**
 * Format a note timestamp according to user settings (`settings.notesTimestamp`).
 * Supports Gregorian YMD/MD, Heavenly Stems & Earthly Branches (干支纪年/年月日),
 * Lunar month/day (农历月日), and traditional Chinese double-hour time (十二时辰/初正刻分/干支时辰).
 */
export function formatNotesTimestamp(
  date: Date = new Date(),
  rawConfig?: Partial<NotesTimestampConfig> | null
): string {
  const cfg = normalizeNotesTimestampConfig(rawConfig);
  const y = date.getFullYear();
  const mo = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());

  let solarPart = "";
  if (cfg.solarMode === "ymd-hm") {
    solarPart = `${y}.${mo}.${d} ${hh}:${mm}`;
  } else if (cfg.solarMode === "md-hm") {
    solarPart = `${mo}.${d} ${hh}:${mm}`;
  }

  const tradParts: string[] = [];
  if (cfg.ganzhiMode !== "off" || cfg.showLunarDate || cfg.lunarTimeMode !== "off") {
    const info = getChineseLunarCalendarInfo(date);
    if (cfg.ganzhiMode === "year") {
      tradParts.push(`${info.yearGanzhi}年`);
    } else if (cfg.ganzhiMode === "ymd") {
      tradParts.push(`${info.yearGanzhi}年 ${info.monthGanzhi}月 ${info.dayGanzhi}日`);
    }
    if (cfg.showLunarDate) {
      tradParts.push(`${info.lunarMonthLabel}${info.lunarDayLabel}`);
    }
    if (cfg.lunarTimeMode === "shichen") {
      tradParts.push(info.shichenLabel);
    } else if (cfg.lunarTimeMode === "shichen-ke") {
      tradParts.push(info.shichenKeLabel);
    } else if (cfg.lunarTimeMode === "ganzhi") {
      tradParts.push(info.hourGanzhiLabel);
    }
  }

  const tradPart = tradParts.join(" ");
  if (solarPart && tradPart) return `${solarPart} · ${tradPart}`;
  if (solarPart) return solarPart;
  if (tradPart) return tradPart;
  // Safety fallback when every field was turned off
  return `${y}.${mo}.${d} ${hh}:${mm}`;
}
