import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";

export type WeekMode = "rolling" | "natural";

export interface DailyNote {
  date: string;
  weekday: string;
  lines: string[];
  exists: boolean;
  dailyNote?: string;
  lastModified?: string;
}

export interface ChangedFileEntry {
  kind: "daily" | "project";
  id: string;
  title?: string;
  lastModified: string;
  sha256: string;
  outlineCount?: number;
  dailyNoteChars?: number;
  assetPaths: string[];
  outlineLines?: string[];
  dailyNote?: string;
  content?: string;
}

function sha256Hex(raw: string): string {
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

function extractAssetPaths(raw: string): string[] {
  const found = new Set<string>();
  const re = /(?:!\[[^\]]*\]\(|src=["'])\s*\.?\/?(assets\/[^)"'\s]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    if (m[1]) found.add(m[1]);
  }
  return Array.from(found);
}

const DAY_NOTE_ANCHOR = "<!-- flownote:day-note -->";
const DAY_NOTE_HEADER = "## 当日随记";

function splitDailyRaw(raw: string): { lines: string[]; dailyNote: string } {
  const norm = (raw || "").replace(/\r\n/g, "\n");
  if (!norm.trim()) return { lines: [], dailyNote: "" };

  let outlinePart = norm;
  let dailyNote = "";

  const anchorIdx = norm.indexOf(DAY_NOTE_ANCHOR);
  if (anchorIdx >= 0) {
    outlinePart = norm.slice(0, anchorIdx);
    let after = norm.slice(anchorIdx + DAY_NOTE_ANCHOR.length).replace(/^\n+/, "");
    if (after.startsWith(DAY_NOTE_HEADER)) {
      after = after.slice(DAY_NOTE_HEADER.length).replace(/^\n+/, "");
    }
    dailyNote = after.trimEnd();
  } else {
    const hdrToken = `\n${DAY_NOTE_HEADER}\n`;
    const hdrIdx = norm.indexOf(hdrToken);
    if (hdrIdx >= 0) {
      outlinePart = norm.slice(0, hdrIdx);
      dailyNote = norm.slice(hdrIdx + hdrToken.length).replace(/^\n+/, "").trimEnd();
    }
  }

  const lines = outlinePart.trim() === "" ? [] : outlinePart.split("\n");
  while (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return { lines, dailyNote };
}

function joinDailyRaw(lines: string[], dailyNote: string): string {
  const outlineStr = lines.join("\n").trimEnd();
  const noteStr = (dailyNote || "").replace(/\r\n/g, "\n").trimEnd();
  if (!noteStr) {
    return outlineStr ? `${outlineStr}\n` : "";
  }
  if (!outlineStr) {
    return `${DAY_NOTE_ANCHOR}\n${DAY_NOTE_HEADER}\n\n${noteStr}\n`;
  }
  return `${outlineStr}\n\n${DAY_NOTE_ANCHOR}\n${DAY_NOTE_HEADER}\n\n${noteStr}\n`;
}

export interface SearchHit {
  date: string;
  lineNumber: number;
  text: string;
}

export interface ArchivedWeekSummary {
  key: string;
  label: string;
  start: string;
  end: string;
  days: string[];
  itemCount: number;
  openTodos: number;
}

const WEEKDAYS_CN = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function getDefaultFlowNoteDir(): string {
  if (process.env.FLOWNOTE_DIR && process.env.FLOWNOTE_DIR.trim()) {
    return path.resolve(process.env.FLOWNOTE_DIR.trim());
  }
  return path.join(os.homedir(), "FlowNote");
}

export function formatYMD(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseYMD(ymd: string): Date {
  if (!DATE_RE.test(ymd)) {
    throw new Error(`Invalid date format "${ymd}". Expected YYYY-MM-DD.`);
  }
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function getWeekdayCN(ymd: string): string {
  return WEEKDAYS_CN[parseYMD(ymd).getDay()];
}

export function shortMD(ymd: string): string {
  return ymd.slice(5).replace("-", ".");
}

export function getWeekDates(anchorDate: string, mode: WeekMode = "rolling", weekOffset = 0): string[] {
  const base = parseYMD(anchorDate);
  const start = new Date(base);
  if (mode === "rolling") {
    start.setDate(start.getDate() + weekOffset * 7);
  } else {
    const dow = base.getDay();
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    start.setDate(start.getDate() + diffToMon + weekOffset * 7);
  }
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return formatYMD(d);
  });
}

export interface ProjectSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt?: string;
  archived: boolean;
  totalTodos: number;
  doingCount: number;
  doneCount: number;
  logCount: number;
  hasNotes: boolean;
  notesChars: number;
}

export class FlowNoteStore {
  public readonly baseDir: string;
  public readonly dailyDir: string;
  public readonly projectsDir: string;
  public readonly metaDir: string;
  public readonly historyLogPath: string;

  constructor(baseDir: string = getDefaultFlowNoteDir()) {
    this.baseDir = path.resolve(baseDir);
    this.dailyDir = path.join(this.baseDir, "daily");
    this.projectsDir = path.join(this.baseDir, "projects");
    this.metaDir = path.join(this.baseDir, ".flownote");
    this.historyLogPath = path.join(this.metaDir, "history.log");
    this.ensureDirs();
  }

  private ensureDirs(): void {
    fs.mkdirSync(this.dailyDir, { recursive: true });
    fs.mkdirSync(this.projectsDir, { recursive: true });
    fs.mkdirSync(this.metaDir, { recursive: true });
  }

  private projectPath(id: string): string {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
      throw new Error(`Invalid project id "${id}".`);
    }
    return path.join(this.projectsDir, `${id}.md`);
  }

  private notePath(date: string): string {
    parseYMD(date); // validates YYYY-MM-DD so path traversal is impossible
    return path.join(this.dailyDir, `${date}.md`);
  }

  private recordHistory(action: string, date: string, previousContent: string, nextContent: string): void {
    this.ensureDirs();
    const entry = JSON.stringify({
      ts: new Date().toISOString(),
      action,
      date,
      previousContent,
      nextContent
    });
    fs.appendFileSync(this.historyLogPath, entry + "\n", "utf8");
  }

  /** Atomic write: write to temp file in same directory then rename */
  private atomicWrite(filePath: string, content: string): void {
    this.ensureDirs();
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, content, "utf8");
    fs.renameSync(tmpPath, filePath);
  }

  public listNoteDates(monthPrefix?: string): Array<{ date: string; lineCount: number; hasDailyNote: boolean }> {
    this.ensureDirs();
    const files = fs.readdirSync(this.dailyDir).filter(f => f.endsWith(".md"));
    const results: Array<{ date: string; lineCount: number; hasDailyNote: boolean }> = [];
    for (const f of files) {
      const date = f.slice(0, -3);
      if (!DATE_RE.test(date)) continue;
      if (monthPrefix && !date.startsWith(monthPrefix)) continue;
      const raw = fs.readFileSync(path.join(this.dailyDir, f), "utf8");
      const { lines, dailyNote } = splitDailyRaw(raw);
      const nonEmpty = lines.filter(l => l.trim().length > 0);
      if (nonEmpty.length > 0 || dailyNote.trim().length > 0) {
        results.push({ date, lineCount: nonEmpty.length, hasDailyNote: dailyNote.trim().length > 0 });
      }
    }
    return results.sort((a, b) => a.date.localeCompare(b.date));
  }

  public getNoteByDate(date: string): DailyNote {
    const filePath = this.notePath(date);
    if (!fs.existsSync(filePath)) {
      return { date, weekday: getWeekdayCN(date), lines: [], exists: false, dailyNote: "" };
    }
    const raw = fs.readFileSync(filePath, "utf8");
    const stat = fs.statSync(filePath);
    const { lines, dailyNote } = splitDailyRaw(raw);
    return {
      date,
      weekday: getWeekdayCN(date),
      lines,
      exists: true,
      dailyNote,
      lastModified: stat.mtime.toISOString()
    };
  }

  public getDayFull(date: string): DailyNote {
    return this.getNoteByDate(date);
  }

  public appendDailyNote(date: string, markdown: string): { date: string; appended: string; dailyNote: string } {
    const filePath = this.notePath(date);
    const body = markdown.replace(/\r\n/g, "\n").trim();
    if (!body) {
      throw new Error("Daily note markdown content cannot be empty.");
    }
    const prevRaw = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
    const { lines, dailyNote } = splitDailyRaw(prevRaw);
    const nextDailyNote = dailyNote ? `${dailyNote}\n\n${body}` : body;
    const nextRaw = joinDailyRaw(lines, nextDailyNote);
    this.recordHistory("append_daily_note", date, prevRaw, nextRaw);
    this.atomicWrite(filePath, nextRaw);
    return { date, appended: body, dailyNote: nextDailyNote };
  }

  public getChangesSince(sinceIso: string): ChangedFileEntry[] {
    this.ensureDirs();
    const sinceMs = Date.parse(sinceIso);
    if (!Number.isFinite(sinceMs)) {
      throw new Error(`Invalid ISO timestamp "${sinceIso}". Expected e.g. "2026-11-25T00:00:00+08:00".`);
    }
    const entries: ChangedFileEntry[] = [];

    for (const f of fs.readdirSync(this.dailyDir).filter((name) => name.endsWith(".md"))) {
      const date = f.slice(0, -3);
      if (!DATE_RE.test(date)) continue;
      const fullPath = path.join(this.dailyDir, f);
      const stat = fs.statSync(fullPath);
      if (stat.mtimeMs >= sinceMs) {
        const raw = fs.readFileSync(fullPath, "utf8");
        const { lines, dailyNote } = splitDailyRaw(raw);
        entries.push({
          kind: "daily",
          id: date,
          lastModified: stat.mtime.toISOString(),
          sha256: sha256Hex(raw),
          outlineCount: lines.length,
          dailyNoteChars: dailyNote.trim().length,
          assetPaths: extractAssetPaths(raw),
          outlineLines: lines,
          dailyNote
        });
      }
    }

    for (const f of fs.readdirSync(this.projectsDir).filter((name) => name.endsWith(".md"))) {
      const id = f.slice(0, -3);
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) continue;
      const fullPath = path.join(this.projectsDir, f);
      const stat = fs.statSync(fullPath);
      if (stat.mtimeMs >= sinceMs) {
        const raw = fs.readFileSync(fullPath, "utf8");
        const titleMatch = raw.match(/^#\s+(.+)$/m);
        entries.push({
          kind: "project",
          id,
          title: titleMatch ? titleMatch[1].trim() : id,
          lastModified: stat.mtime.toISOString(),
          sha256: sha256Hex(raw),
          assetPaths: extractAssetPaths(raw),
          content: raw
        });
      }
    }

    return entries.sort((a, b) => b.lastModified.localeCompare(a.lastModified));
  }

  public getWeekNotes(anchorDate: string = formatYMD(new Date()), mode: WeekMode = "rolling", weekOffset = 0): DailyNote[] {
    const dates = getWeekDates(anchorDate, mode, weekOffset);
    return dates.map(d => this.getNoteByDate(d));
  }

  public listArchivedWeeks(anchorDate: string = formatYMD(new Date()), mode: WeekMode = "rolling"): ArchivedWeekSummary[] {
    const currentStart = getWeekDates(anchorDate, mode, 0)[0];
    const allDates = this.listNoteDates();
    const buckets = new Map<string, ArchivedWeekSummary>();

    for (const item of allDates) {
      if (item.date >= currentStart) continue;
      const diffDays = Math.floor((parseYMD(item.date).getTime() - parseYMD(currentStart).getTime()) / 86400000);
      const weekIdx = Math.floor(diffDays / 7);
      const wDates = getWeekDates(anchorDate, mode, weekIdx);
      const key = `${wDates[0]}_${wDates[6]}`;
      let group = buckets.get(key);
      if (!group) {
        group = {
          key,
          label: `${shortMD(wDates[0])} - ${shortMD(wDates[6])} 一周零碎记录`,
          start: wDates[0],
          end: wDates[6],
          days: [],
          itemCount: 0,
          openTodos: 0
        };
        buckets.set(key, group);
      }
      const note = this.getNoteByDate(item.date);
      const nonEmpty = note.lines.filter(l => l.trim().length > 0);
      if (nonEmpty.length > 0) {
        group.days.push(item.date);
        group.itemCount += nonEmpty.length;
        group.openTodos += nonEmpty.filter(l => /^\s*-\s*\[\s\]\s*/.test(l)).length;
      }
    }

    return Array.from(buckets.values()).sort((a, b) => b.start.localeCompare(a.start));
  }

  public searchNotes(query: string, limit = 30): SearchHit[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const dates = this.listNoteDates().reverse();
    const hits: SearchHit[] = [];
    for (const d of dates) {
      const note = this.getNoteByDate(d.date);
      note.lines.forEach((line, idx) => {
        if (line.toLowerCase().includes(q)) {
          hits.push({ date: d.date, lineNumber: idx + 1, text: line });
        }
      });
      if (note.dailyNote) {
        note.dailyNote.split("\n").forEach((ln, idx) => {
          if (ln.toLowerCase().includes(q)) {
            hits.push({ date: d.date, lineNumber: note.lines.length + idx + 1, text: `[随记] ${ln.trim()}` });
          }
        });
      }
      if (hits.length >= limit) break;
    }
    return hits.slice(0, limit);
  }

  public appendNote(date: string, content: string, asTodo = false): DailyNote {
    const filePath = this.notePath(date);
    const prevRaw = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
    const { lines, dailyNote } = splitDailyRaw(prevRaw);
    const cleaned = content.trim();
    if (!cleaned) {
      throw new Error("Content cannot be empty.");
    }
    let formattedLine = cleaned;
    if (asTodo) {
      formattedLine = /^\s*-\s*\[[ xX]\]/.test(cleaned) ? cleaned : `- [ ] ${cleaned.replace(/^[-•]\s*/, "")}`;
    } else if (!/^\s*-\s/.test(cleaned)) {
      formattedLine = `- ${cleaned}`;
    }
    const nextLines = [...lines, formattedLine];
    const nextRaw = joinDailyRaw(nextLines, dailyNote);
    this.recordHistory("append_note", date, prevRaw, nextRaw);
    this.atomicWrite(filePath, nextRaw);
    return this.getNoteByDate(date);
  }

  public toggleTodo(date: string, opts: { lineNumber?: number; keyword?: string; done?: boolean }): { note: DailyNote; updatedLine: number; lineText: string } {
    const filePath = this.notePath(date);
    const prevRaw = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
    const { lines, dailyNote } = splitDailyRaw(prevRaw);
    if (lines.length === 0) {
      throw new Error(`No entries found for date ${date}.`);
    }

    let targetIdx = -1;
    if (opts.lineNumber !== undefined) {
      targetIdx = opts.lineNumber - 1;
    } else if (opts.keyword) {
      const kw = opts.keyword.toLowerCase();
      targetIdx = lines.findIndex(l => l.toLowerCase().includes(kw));
    }

    if (targetIdx < 0 || targetIdx >= lines.length) {
      throw new Error(`Matching line not found on ${date}.`);
    }

    const original = lines[targetIdx];
    const indentLevel = this.getLineIndent(original);
    const leadingIndent = "  ".repeat(indentLevel);
    const isChecked = /^\s*-\s*\[[xX]\]/.test(original);
    const desiredDone = opts.done !== undefined ? opts.done : !isChecked;
    const stripped = original
      .replace(/^\s*-\s*(\[[ xX]\]\s*)?/, "")
      .replace(/\s*<!--\s*done:\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}\s*-->/g, "")
      .trim();
    const now = new Date();
    const doneStamp = desiredDone
      ? ` <!-- done:${formatYMD(now)} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")} -->`
      : "";
    const updated = `${leadingIndent}- [${desiredDone ? "x" : " "}] ${stripped}${doneStamp}`;

    const nextLines = [...lines];
    nextLines[targetIdx] = updated;
    const nextRaw = joinDailyRaw(nextLines, dailyNote);
    this.recordHistory("toggle_todo", date, prevRaw, nextRaw);
    this.atomicWrite(filePath, nextRaw);

    return {
      note: this.getNoteByDate(date),
      updatedLine: targetIdx + 1,
      lineText: updated
    };
  }

  private getLineIndent(line: string): number {
    const match = line.match(/^([ \t]*)/);
    const expanded = match ? match[1].replace(/\t/g, "  ") : "";
    return Math.min(9, Math.floor(expanded.length / 2));
  }

  public appendSubtask(
    date: string,
    opts: { parentLineNumber?: number; parentKeyword?: string; content: string; asTodo?: boolean }
  ): { note: DailyNote; insertedLine: number; lineText: string } {
    const filePath = this.notePath(date);
    const prevRaw = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
    const { lines, dailyNote } = splitDailyRaw(prevRaw);
    if (lines.length === 0) {
      throw new Error(`No entries found for date ${date}.`);
    }

    const cleaned = opts.content.trim();
    if (!cleaned) {
      throw new Error("Subtask content cannot be empty.");
    }

    let parentIdx = -1;
    if (opts.parentLineNumber !== undefined) {
      parentIdx = opts.parentLineNumber - 1;
    } else if (opts.parentKeyword) {
      const kw = opts.parentKeyword.toLowerCase();
      parentIdx = lines.findIndex(l => l.toLowerCase().includes(kw));
    }

    if (parentIdx < 0 || parentIdx >= lines.length) {
      throw new Error(`Matching parent line not found on ${date}.`);
    }

    const parentIndent = this.getLineIndent(lines[parentIdx]);
    if (parentIndent >= 9) {
      throw new Error("Maximum nesting depth (10 levels) reached.");
    }

    // Insert right after the entire contiguous subtree of this parent
    let insertIdx = parentIdx + 1;
    while (insertIdx < lines.length && this.getLineIndent(lines[insertIdx]) > parentIndent) {
      insertIdx += 1;
    }

    const childIndent = parentIndent + 1;
    const prefix = "  ".repeat(childIndent);
    const asTodo = opts.asTodo ?? true;
    const body = cleaned.replace(/^\s*-\s*(\[[ xX]\]\s*)?/, "").trim();
    const formatted = asTodo ? `${prefix}- [ ] ${body}` : `${prefix}- ${body}`;

    const nextLines = [...lines];
    nextLines.splice(insertIdx, 0, formatted);
    const nextRaw = joinDailyRaw(nextLines, dailyNote);
    this.recordHistory("append_subtask", date, prevRaw, nextRaw);
    this.atomicWrite(filePath, nextRaw);

    return {
      note: this.getNoteByDate(date),
      insertedLine: insertIdx + 1,
      lineText: formatted
    };
  }

  public updateNoteLine(date: string, lineNumber: number, newContent: string): DailyNote {
    const filePath = this.notePath(date);
    const prevRaw = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
    const { lines, dailyNote } = splitDailyRaw(prevRaw);
    const idx = lineNumber - 1;
    if (idx < 0 || idx >= lines.length) {
      throw new Error(`Line ${lineNumber} out of range (1..${lines.length}) for ${date}.`);
    }
    const nextLines = [...lines];
    nextLines[idx] = newContent;
    const nextRaw = joinDailyRaw(nextLines, dailyNote);
    this.recordHistory("update_note_line", date, prevRaw, nextRaw);
    this.atomicWrite(filePath, nextRaw);
    return this.getNoteByDate(date);
  }

  public listProjects(includeArchived = false): ProjectSummary[] {
    this.ensureDirs();
    const files = fs.readdirSync(this.projectsDir).filter((f) => f.endsWith(".md")).sort();
    const out: ProjectSummary[] = [];

    for (const file of files) {
      const id = file.slice(0, -3);
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) continue;
      const raw = fs.readFileSync(path.join(this.projectsDir, file), "utf8");
      const titleMatch = raw.match(/^#\s+(.+)$/m);
      const metaBlock = raw.match(/<!--\s*project-meta:([^>]*)-->/);
      const title = titleMatch ? titleMatch[1].trim() : id;
      let createdAt = formatYMD(new Date());
      let updatedAt: string | undefined;
      let archived = false;
      if (metaBlock) {
        const body = metaBlock[1];
        const cm = body.match(/created=(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?)/);
        const um = body.match(/updated=(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?)/);
        const am = body.match(/archived=(true|false)/);
        if (cm) createdAt = cm[1].replace("T", " ");
        if (um) updatedAt = um[1].replace("T", " ");
        if (am) archived = am[1] === "true";
      }
      if (!includeArchived && archived) continue;

      // Strictly strip off free-form notes section before counting outline todos & logs
      const notesAnchorIdx = raw.indexOf("<!-- flownote:notes-start -->");
      const notesHdrIdx = raw.indexOf("\n## 任务笔记\n");
      const notesSplit =
        notesAnchorIdx >= 0 ? notesAnchorIdx : notesHdrIdx >= 0 ? notesHdrIdx : -1;
      const beforeNotes = notesSplit >= 0 ? raw.slice(0, notesSplit) : raw;
      let notesBody = "";
      if (notesSplit >= 0) {
        notesBody = raw
          .slice(notesSplit)
          .replace(/^<!--\s*flownote:notes-start\s*-->\s*/i, "")
          .replace(/^##\s*任务笔记\s*/m, "")
          .trim();
      }
      const notesChars = notesBody.length;
      const hasNotes = notesChars > 0;

      const logSplit = beforeNotes.indexOf("\n## 进展手记");
      const mainBody = logSplit >= 0 ? beforeNotes.slice(0, logSplit) : beforeNotes;
      const logBody = logSplit >= 0 ? beforeNotes.slice(logSplit) : "";

      let totalTodos = 0;
      let doingCount = 0;
      let doneCount = 0;
      for (const ln of mainBody.split(/\r?\n/)) {
        const m = ln.trimStart().match(/^-\s*\[([ xX\-~])\]/);
        if (m) {
          totalTodos += 1;
          const ch = m[1].toLowerCase();
          if (ch === "x") doneCount += 1;
          else if (ch === "-" || ch === "~") doingCount += 1;
        }
      }
      const logCount = logBody
        .split(/\r?\n/)
        .filter((l) => l.trim().startsWith("- `")).length;

      out.push({
        id,
        title,
        createdAt,
        updatedAt,
        archived,
        totalTodos,
        doingCount,
        doneCount,
        logCount,
        hasNotes,
        notesChars
      });
    }
    return out;
  }

  public getProject(idOrKeyword: string): { id: string; content: string } {
    this.ensureDirs();
    const directPath = path.join(this.projectsDir, `${idOrKeyword}.md`);
    if (/^[a-zA-Z0-9_-]{1,64}$/.test(idOrKeyword) && fs.existsSync(directPath)) {
      return { id: idOrKeyword, content: fs.readFileSync(directPath, "utf8") };
    }
    const kw = idOrKeyword.toLowerCase();
    const match = this.listProjects(true).find(
      (p) => p.id.toLowerCase() === kw || p.title.toLowerCase().includes(kw)
    );
    if (!match) {
      throw new Error(`Project matching "${idOrKeyword}" not found.`);
    }
    return { id: match.id, content: fs.readFileSync(this.projectPath(match.id), "utf8") };
  }

  public appendProjectLog(idOrKeyword: string, logText: string): { id: string; entry: string } {
    const { id, content: prevRaw } = this.getProject(idOrKeyword);
    const filePath = this.projectPath(id);
    const now = new Date();
    const ts = `${String(now.getMonth() + 1).padStart(2, "0")}.${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const entry = `- \`${ts}\` ${logText.replace(/\r?\n/g, " ").trim()}`;

    const notesAnchor = "<!-- flownote:notes-start -->";
    const notesAnchorIdx = prevRaw.indexOf(notesAnchor);
    const notesHdrIdx = prevRaw.indexOf("\n## 任务笔记\n");
    const notesSplit =
      notesAnchorIdx >= 0 ? notesAnchorIdx : notesHdrIdx >= 0 ? notesHdrIdx : -1;

    const headSection = notesSplit >= 0 ? prevRaw.slice(0, notesSplit) : prevRaw;
    const notesSection = notesSplit >= 0 ? prevRaw.slice(notesSplit).replace(/^\r?\n+/, "") : "";

    let nextHead: string;
    const marker = "\n## 进展手记";
    const idx = headSection.indexOf(marker);
    if (idx >= 0) {
      const head = headSection.slice(0, idx + marker.length);
      const tail = headSection.slice(idx + marker.length).replace(/^\r?\n/, "");
      nextHead = `${head}\n${entry}\n${tail}`.trimEnd();
    } else {
      nextHead = `${headSection.trimEnd()}\n\n## 进展手记\n${entry}`;
    }

    const nextRaw = notesSection ? `${nextHead}\n\n${notesSection.trimEnd()}\n` : `${nextHead}\n`;

    this.recordHistory("append_project_log", id, prevRaw, nextRaw);
    this.atomicWrite(filePath, nextRaw);
    return { id, entry };
  }

  public appendProjectNote(idOrKeyword: string, markdown: string): { id: string; appended: string } {
    const { id, content: prevRaw } = this.getProject(idOrKeyword);
    const filePath = this.projectPath(id);
    const body = markdown.replace(/\r\n/g, "\n").trim();
    if (!body) {
      throw new Error("Note markdown content cannot be empty.");
    }
    const notesAnchor = "<!-- flownote:notes-start -->";
    let nextRaw: string;
    if (prevRaw.includes(notesAnchor) || prevRaw.includes("\n## 任务笔记\n")) {
      nextRaw = `${prevRaw.trimEnd()}\n\n${body}\n`;
    } else {
      nextRaw = `${prevRaw.trimEnd()}\n\n${notesAnchor}\n## 任务笔记\n\n${body}\n`;
    }
    this.recordHistory("append_project_note", id, prevRaw, nextRaw);
    this.atomicWrite(filePath, nextRaw);
    return { id, appended: body };
  }
}
