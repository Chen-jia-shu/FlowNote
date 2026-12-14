/**
 * Shared strict dated-heading parser for FlowNote project `## 任务笔记`.
 * Used by BOTH `getDayProjectFootprints` and `getChangesReportSince` so daily full views
 * and incremental scans always agree 100%, and bare section numbers like `### 3.1`,
 * `### 4.4`, `### **3.1**`, or `### 3.1.2` are NEVER misidentified as calendar dates.
 */

export interface ParsedDatedNoteHeading {
  ymd: string;
  hhmm: string;
  heading: string;
}

export interface DateHeadingParseContext {
  /** Reference YYYY-MM-DD (typically file mtime or query date) for resolving yearless legacy dates */
  refYmd?: string;
  /** Optional project creation YYYY-MM-DD for cross-year disambiguation */
  projectCreatedYmd?: string;
}

export function isValidCalendarYMD(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 2000 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    return null;
  }
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function isValidHHMM(hh: number, mm: number): boolean {
  return Number.isInteger(hh) && Number.isInteger(mm) && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59;
}

function resolveYearlessDate(m: number, d: number, ctx: DateHeadingParseContext): string | null {
  const refYmd = ctx.refYmd && /^\d{4}-\d{2}-\d{2}$/.test(ctx.refYmd) ? ctx.refYmd : "";
  const createdYmd =
    ctx.projectCreatedYmd && /^\d{4}-\d{2}-\d{2}$/.test(ctx.projectCreatedYmd)
      ? ctx.projectCreatedYmd
      : "";

  // Without any year evidence, refuse to fabricate a year
  if (!refYmd && !createdYmd) return null;

  const anchorYmd = refYmd || createdYmd;
  const anchorYear = Number(anchorYmd.slice(0, 4));
  const createdYear = createdYmd ? Number(createdYmd.slice(0, 4)) : anchorYear;

  const curCand = isValidCalendarYMD(anchorYear, m, d);
  const prevCand = isValidCalendarYMD(anchorYear - 1, m, d);

  // If anchor year candidate is on or before the reference date (and not before project creation when same year),
  // prefer it; if it falls in the future relative to refYmd (e.g. Dec heading viewed in Jan), roll back to anchorYear - 1.
  if (refYmd) {
    if (curCand && curCand <= refYmd) {
      return curCand;
    }
    if (prevCand && prevCand <= refYmd) {
      // If project was created in anchorYear (strictly after prevCand), cross-year rollback would predate project creation
      // unless anchorYear - 1 matches createdYear; still reject impossible future date and return null if ambiguous.
      if (!createdYmd || prevCand >= createdYmd || createdYear <= anchorYear - 1) {
        return prevCand;
      }
      return null;
    }
  }

  if (createdYmd) {
    const createdCand = isValidCalendarYMD(createdYear, m, d);
    if (createdCand && (!refYmd || createdCand <= refYmd)) {
      return createdCand;
    }
  }

  return null;
}

// 1. Explicit full date with year in Markdown heading, bold line, or structured timestamp line:
//    e.g. "### 2026-12-10 10:13｜..." / "### 2026年12月10日 ..." / "**2026.12.10 ...**" / "2026-12-10 10:13 | ..."
const FULL_DATE_ATOM =
  "(?:(20\\d{2})[-./](\\d{1,2})[-./](\\d{1,2})(?![0-9.])|(20\\d{2})年(\\d{1,2})月(\\d{1,2})[日号](?![0-9]))";

const FULL_MD_HEADING_RE = new RegExp(`^#{1,4}\\s+(?:\\*\\*)?${FULL_DATE_ATOM}`);
const FULL_BOLD_HEADER_RE = new RegExp(`^\\*\\*${FULL_DATE_ATOM}.*\\*\\*$`);
const FULL_STRUCTURED_TS_RE = new RegExp(
  `^${FULL_DATE_ATOM}\\s+(\\d{1,2}):(\\d{2})\\s*[|｜·\\-—:：]`
);

// 2. Explicit Chinese month+day heading (unambiguous date wording "M月D日/号"):
//    e.g. "### 12月10日 进展" or "**12月10日 14:20 总结**"
const CN_MD_HEADING_RE = /^#{1,4}\s+(?:\*\*)?(\d{1,2})月(\d{1,2})[日号](?![0-9])/;
const CN_BOLD_HEADER_RE = /^\*\*(\d{1,2})月(\d{1,2})[日号](?![0-9]).*\*\*$/;

// 3. Legacy yearless numeric date ONLY when paired with an explicit HH:mm time!
//    e.g. "### 12.10 10:13 补记" or "**12.10 10:13 补记**"
//    NEVER matches bare "### 3.1 各体系..." or "### 4.4 ..." or "### 3.1.2 ..."
const LEGACY_TIMED_HEADING_RE =
  /^#{1,4}\s+(?:\*\*)?(\d{1,2})[.\-/](\d{1,2})\s+(\d{1,2}):(\d{2})(?![0-9])/;
const LEGACY_TIMED_BOLD_RE =
  /^\*\*(\d{1,2})[.\-/](\d{1,2})\s+(\d{1,2}):(\d{2})(?![0-9]).*\*\*$/;

const HEADING_PREFIX_STRIP_RE =
  /^(?:20\d{2}[-./]\d{1,2}[-./]\d{1,2}|20\d{2}年\d{1,2}月\d{1,2}[日号]|\d{1,2}月\d{1,2}[日号]|\d{1,2}[.\-/]\d{1,2})(?:\s+\d{1,2}:\d{2})?(?:\s*[（(][^）)]*[）)])?\s*[|｜·\-—:：]?\s*/;

export function parseDatedNoteHeadingLine(
  rawLine: string,
  ctx: DateHeadingParseContext
): ParsedDatedNoteHeading | null {
  const ln = rawLine.trim();
  if (!ln) return null;

  let ymd: string | null = null;
  let explicitHhmm = "";

  const fullMatch =
    ln.match(FULL_MD_HEADING_RE) ||
    ln.match(FULL_BOLD_HEADER_RE) ||
    ln.match(FULL_STRUCTURED_TS_RE);

  if (fullMatch) {
    if (fullMatch[1] && fullMatch[2] && fullMatch[3]) {
      ymd = isValidCalendarYMD(Number(fullMatch[1]), Number(fullMatch[2]), Number(fullMatch[3]));
    } else if (fullMatch[4] && fullMatch[5] && fullMatch[6]) {
      ymd = isValidCalendarYMD(Number(fullMatch[4]), Number(fullMatch[5]), Number(fullMatch[6]));
    }
    if (!ymd) return null;
    if (fullMatch[7] !== undefined && fullMatch[8] !== undefined) {
      const hh = Number(fullMatch[7]);
      const mm = Number(fullMatch[8]);
      if (!isValidHHMM(hh, mm)) return null;
      explicitHhmm = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    }
  } else {
    const cnMatch = ln.match(CN_MD_HEADING_RE) || ln.match(CN_BOLD_HEADER_RE);
    if (cnMatch) {
      ymd = resolveYearlessDate(Number(cnMatch[1]), Number(cnMatch[2]), ctx);
      if (!ymd) return null;
    } else {
      const legacyMatch = ln.match(LEGACY_TIMED_HEADING_RE) || ln.match(LEGACY_TIMED_BOLD_RE);
      if (!legacyMatch) return null;
      const m = Number(legacyMatch[1]);
      const d = Number(legacyMatch[2]);
      const hh = Number(legacyMatch[3]);
      const mm = Number(legacyMatch[4]);
      if (!isValidHHMM(hh, mm)) return null;
      ymd = resolveYearlessDate(m, d, ctx);
      if (!ymd) return null;
      explicitHhmm = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    }
  }

  const cleaned = ln
    .replace(/^#{1,4}\s*/, "")
    .replace(/\*+/g, "")
    .trim();

  let hhmm = explicitHhmm;
  if (!hhmm) {
    const tm = cleaned.match(/\b(\d{1,2}):(\d{2})\b/);
    if (tm && isValidHHMM(Number(tm[1]), Number(tm[2]))) {
      hhmm = `${String(Number(tm[1])).padStart(2, "0")}:${tm[2]}`;
    }
  }

  const titlePart = cleaned.replace(HEADING_PREFIX_STRIP_RE, "").trim();
  return {
    ymd,
    hhmm,
    heading: (titlePart || cleaned).slice(0, 48)
  };
}

/**
 * Scan `notesBody` (skipping ``` and ~~~ fenced code blocks) and return the latest valid
 * dated heading per calendar date `YYYY-MM-DD`.
 */
export function extractDatedNoteHeadings(
  notesBody: string,
  ctx: DateHeadingParseContext
): Map<string, ParsedDatedNoteHeading> {
  const result = new Map<string, ParsedDatedNoteHeading>();
  if (!notesBody || !notesBody.trim()) return result;

  let fenceChar: "`" | "~" | null = null;
  let fenceLen = 0;

  for (const rawLn of notesBody.split(/\r?\n/)) {
    const ln = rawLn.trim();
    if (!fenceChar) {
      const openFence = ln.match(/^(`{3,}|~{3,})/);
      if (openFence) {
        fenceChar = openFence[1][0] as "`" | "~";
        fenceLen = openFence[1].length;
        continue;
      }
    } else {
      const closeFence = ln.match(/^(`{3,}|~{3,})\s*$/);
      if (closeFence && closeFence[1][0] === fenceChar && closeFence[1].length >= fenceLen) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }

    if (!ln) continue;
    const parsed = parseDatedNoteHeadingLine(ln, ctx);
    if (parsed) {
      result.set(parsed.ymd, parsed);
    }
  }

  return result;
}
