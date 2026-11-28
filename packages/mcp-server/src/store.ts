import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";

export type WeekMode = "rolling" | "natural";

export interface TaskMigrationItem {
  id: string;
  text: string;
  type: "bullet" | "todo" | "plain" | "image";
  indent: number;
  done: boolean;
  doing?: boolean;
}

export interface TaskMigrationRecord {
  ts: string;
  epochMs: number;
  action: string;
  sourceKind: "daily" | "project";
  sourceId: string;
  sourceTitle?: string;
  targetKind: "daily" | "project";
  targetId: string;
  targetTitle?: string;
  items: TaskMigrationItem[];
}

export interface DeletedItemEntry {
  ts: string;
  epochMs: number;
  kind: "daily" | "project";
  id: string;
  title?: string;
  reason?: string;
}

export interface AssetVerification {
  path: string;
  exists: boolean;
  readable: boolean;
  sizeBytes?: number;
  sha256?: string;
  lastModified?: string;
  mtimeMs?: number;
}

export interface AssetVerificationSummary {
  totalReferenced: number;
  okCount: number;
  missingCount: number;
  unreadableCount: number;
  items: Array<
    AssetVerification & {
      referencedBy: Array<{
        kind: "daily" | "project";
        id: string;
        title?: string;
        archived?: boolean;
      }>;
    }
  >;
}

export interface ProjectDayFootprintSummary {
  projectId: string;
  projectTitle: string;
  archived: boolean;
  items: Array<{
    lineId: string;
    state: "done" | "doing" | "todo";
    isNewlyAdded: boolean;
    label: string;
    ts: string;
  }>;
  logsToday: string[];
  noteUpdate?: { ts: string; heading?: string };
}

export interface DailyNote {
  date: string;
  weekday: string;
  lines: string[];
  exists: boolean;
  dailyNote?: string;
  lastModified?: string;
  migratedOut?: TaskMigrationRecord[];
  projectFootprints?: ProjectDayFootprintSummary[];
}

export type ChangeReason =
  | "content"
  | "asset_modified"
  | "content_and_asset"
  | "migration_out";

export interface ChangedFileEntry {
  kind: "daily" | "project";
  id: string;
  title?: string;
  archived?: boolean;
  changeReason: ChangeReason;
  lastModified: string;
  sha256: string;
  bundleSha256: string;
  outlineCount?: number;
  dailyNoteChars?: number;
  assetPaths: string[];
  assets: AssetVerification[];
  migratedOut?: TaskMigrationRecord[];
  outlineLines?: string[];
  dailyNote?: string;
  content?: string;
}

export interface ChangesReport {
  since: string;
  includeArchived: boolean;
  items: ChangedFileEntry[];
  deletedItems: DeletedItemEntry[];
  migrations: TaskMigrationRecord[];
}

function sha256Hex(raw: string | Buffer): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function normalizeCandidateAssetPath(rawCandidate: string, baseDir?: string): string | null {
  let s = (rawCandidate || "").trim();
  if (!s) return null;

  // Ignore external protocols, data URIs, anchors, or Tauri runtime URLs
  if (/^(?:https?:|mailto:|tel:|data:|blob:|javascript:|asset:|tauri:|#)/i.test(s)) {
    return null;
  }

  // Decode percent-encoded spaces/UTF-8 (e.g. assets/S2%20%E5%85%89%E8%B0%B1.png)
  if (/%[0-9A-Fa-f]{2}/.test(s)) {
    try {
      s = decodeURIComponent(s);
    } catch {
      // keep raw string if malformed percent sequence
    }
  }

  s = s.replace(/\\/g, "/").trim();
  // Normalize ./assets/... or ../assets/... (when written relative to daily/ or projects/)
  s = s.replace(/^(?:\.\/)+/, "");
  if (/^\.\.\/assets\//i.test(s)) {
    s = s.slice(3);
  }
  s = s.replace(/^\/+/, "");

  // Strip query/hash suffix if present on relative path
  const qIdx = s.search(/[?#]/);
  if (qIdx >= 0) {
    s = s.slice(0, qIdx).trim();
  }
  if (!s) return null;

  const isAssetsDir = /^assets\/.+/i.test(s);
  const ext = path.posix.extname(s).toLowerCase();
  const isNonMdAttachmentFile =
    ext !== "" && ext !== ".md" && ext !== ".markdown" && !s.includes("://");

  if (!isAssetsDir && !isNonMdAttachmentFile) {
    return null;
  }

  if (baseDir) {
    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(resolvedBase, s);
    if (
      resolvedTarget !== resolvedBase &&
      !resolvedTarget.startsWith(resolvedBase + path.sep)
    ) {
      return null;
    }
  } else if (s.split("/").includes("..")) {
    return null;
  }

  return s;
}

export function extractAssetPaths(raw: string, baseDir?: string): string[] {
  if (!raw) return [];
  const found = new Set<string>();
  const addCandidate = (candidate: string | undefined) => {
    if (!candidate) return;
    const norm = normalizeCandidateAssetPath(candidate, baseDir);
    if (norm) found.add(norm);
  };

  // 1. Markdown links/images with angle-bracket destinations: ![alt](<assets/S2 光谱.png> "title") or [data](<assets/raw 01.csv>)
  const angleLinkRe = /!?\[[^\]]*\]\(\s*<([^>\r\n]+)>\s*(?:["'][^"'\r\n]*["']\s*)?\)/g;
  let m: RegExpExecArray | null;
  while ((m = angleLinkRe.exec(raw)) !== null) {
    addCandidate(m[1]);
  }

  // 2. Standard Markdown links/images (including unquoted spaces in filenames): ![alt](assets/S2 光谱.png) or [pdf](assets/report.pdf "title")
  const mdLinkRe = /!?\[[^\]]*\]\(\s*([^)<>\r\n]+?)\s*(?:\s+["'][^"'\r\n]*["']\s*)?\)/g;
  while ((m = mdLinkRe.exec(raw)) !== null) {
    addCandidate(m[1]);
  }

  // 3. HTML src="..." or href="..." attributes
  const htmlAttrRe = /\b(?:src|href)=["']([^"'\r\n]+)["']/gi;
  while ((m = htmlAttrRe.exec(raw)) !== null) {
    addCandidate(m[1]);
  }

  // 4. Obsidian-style WikiLinks: ![[assets/S2 光谱.png|600]] or [[assets/data.csv]]
  const wikiLinkRe = /!?\[\[([^\]|#\r\n]+)(?:#[^\]|\r\n]*)?(?:\|[^\]]*)?\]\]/g;
  while ((m = wikiLinkRe.exec(raw)) !== null) {
    addCandidate(m[1]);
  }

  return Array.from(found);
}

function computeBundleSha256(textSha256: string, assets: AssetVerification[]): string {
  if (assets.length === 0) {
    return textSha256;
  }
  const payload = JSON.stringify({
    textSha256,
    assets: assets.map((a) => ({
      path: a.path,
      exists: a.exists,
      readable: a.readable,
      sizeBytes: a.sizeBytes ?? null,
      sha256: a.sha256 ?? null
    }))
  });
  return sha256Hex(payload);
}

function parseProjectMetaFlags(raw: string): {
  title?: string;
  createdAt?: string;
  updatedAt?: string;
  archived: boolean;
} {
  const titleMatch = raw.match(/^#\s+(.+)$/m);
  const metaBlock = raw.match(/<!--\s*project-meta:([^>]*)-->/);
  let createdAt: string | undefined;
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
  return {
    title: titleMatch ? titleMatch[1].trim() : undefined,
    createdAt,
    updatedAt,
    archived
  };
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
  public readonly assetsDir: string;
  public readonly metaDir: string;
  public readonly historyLogPath: string;
  public readonly migrationsLogPath: string;
  public readonly deletionsLogPath: string;
  public readonly footprintsPath: string;

  constructor(baseDir: string = getDefaultFlowNoteDir()) {
    this.baseDir = path.resolve(baseDir);
    this.dailyDir = path.join(this.baseDir, "daily");
    this.projectsDir = path.join(this.baseDir, "projects");
    this.assetsDir = path.join(this.baseDir, "assets");
    this.metaDir = path.join(this.baseDir, ".flownote");
    this.historyLogPath = path.join(this.metaDir, "history.log");
    this.migrationsLogPath = path.join(this.metaDir, "migrations.jsonl");
    this.deletionsLogPath = path.join(this.metaDir, "deletions.jsonl");
    this.footprintsPath = path.join(this.metaDir, "footprints.json");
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

  public recordMigration(record: TaskMigrationRecord): void {
    this.ensureDirs();
    const normalized: TaskMigrationRecord = {
      ...record,
      epochMs: Number.isFinite(record.epochMs) ? record.epochMs : Date.parse(record.ts) || Date.now()
    };
    fs.appendFileSync(this.migrationsLogPath, JSON.stringify(normalized) + "\n", "utf8");
  }

  public recordDeletion(entry: DeletedItemEntry): void {
    this.ensureDirs();
    const normalized: DeletedItemEntry = {
      ...entry,
      epochMs: Number.isFinite(entry.epochMs) ? entry.epochMs : Date.parse(entry.ts) || Date.now()
    };
    fs.appendFileSync(this.deletionsLogPath, JSON.stringify(normalized) + "\n", "utf8");
  }

  public getMigrations(opts?: {
    sinceMs?: number;
    sourceKind?: "daily" | "project";
    sourceId?: string;
    targetKind?: "daily" | "project";
    targetId?: string;
  }): TaskMigrationRecord[] {
    if (!fs.existsSync(this.migrationsLogPath)) return [];
    const raw = fs.readFileSync(this.migrationsLogPath, "utf8");
    const out: TaskMigrationRecord[] = [];
    for (const ln of raw.split(/\r?\n/)) {
      const trimmed = ln.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as TaskMigrationRecord;
        const epochMs = Number.isFinite(parsed.epochMs) ? parsed.epochMs : Date.parse(parsed.ts);
        if (!Number.isFinite(epochMs)) continue;
        parsed.epochMs = epochMs;
        if (opts?.sinceMs !== undefined && epochMs < opts.sinceMs) continue;
        if (opts?.sourceKind && parsed.sourceKind !== opts.sourceKind) continue;
        if (opts?.sourceId && parsed.sourceId !== opts.sourceId) continue;
        if (opts?.targetKind && parsed.targetKind !== opts.targetKind) continue;
        if (opts?.targetId && parsed.targetId !== opts.targetId) continue;
        out.push(parsed);
      } catch {
        // skip malformed lines
      }
    }
    return out.sort((a, b) => a.epochMs - b.epochMs);
  }

  public getDeletionsSince(sinceMs: number): DeletedItemEntry[] {
    if (!fs.existsSync(this.deletionsLogPath)) return [];
    const raw = fs.readFileSync(this.deletionsLogPath, "utf8");
    const latestByKey = new Map<string, DeletedItemEntry>();
    for (const ln of raw.split(/\r?\n/)) {
      const trimmed = ln.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as DeletedItemEntry;
        const epochMs = Number.isFinite(parsed.epochMs) ? parsed.epochMs : Date.parse(parsed.ts);
        if (!Number.isFinite(epochMs) || epochMs < sinceMs) continue;
        if (parsed.kind !== "daily" && parsed.kind !== "project") continue;
        parsed.epochMs = epochMs;
        if (!parsed.ts || !parsed.ts.trim()) {
          parsed.ts = new Date(epochMs).toISOString();
        }
        const key = `${parsed.kind}:${parsed.id}`;
        const prev = latestByKey.get(key);
        if (!prev || epochMs >= prev.epochMs) {
          latestByKey.set(key, parsed);
        }
      } catch {
        // skip malformed lines
      }
    }
    const out: DeletedItemEntry[] = [];
    for (const entry of latestByKey.values()) {
      const diskPath =
        entry.kind === "daily"
          ? path.join(this.dailyDir, `${entry.id}.md`)
          : path.join(this.projectsDir, `${entry.id}.md`);
      // Only report as deleted if the file is currently absent on disk
      if (!fs.existsSync(diskPath)) {
        out.push(entry);
      }
    }
    return out.sort((a, b) => b.epochMs - a.epochMs);
  }

  public inspectAsset(relPath: string): AssetVerification {
    const resolvedBase = path.resolve(this.baseDir);
    const absPath = path.resolve(resolvedBase, relPath);
    if (absPath !== resolvedBase && !absPath.startsWith(resolvedBase + path.sep)) {
      return { path: relPath, exists: false, readable: false };
    }
    try {
      if (!fs.existsSync(absPath)) {
        return { path: relPath, exists: false, readable: false };
      }
      const stat = fs.statSync(absPath);
      if (!stat.isFile()) {
        return { path: relPath, exists: false, readable: false };
      }
      try {
        const buf = fs.readFileSync(absPath);
        return {
          path: relPath,
          exists: true,
          readable: true,
          sizeBytes: stat.size,
          sha256: sha256Hex(buf),
          lastModified: stat.mtime.toISOString(),
          mtimeMs: stat.mtimeMs
        };
      } catch {
        return {
          path: relPath,
          exists: true,
          readable: false,
          sizeBytes: stat.size,
          lastModified: stat.mtime.toISOString(),
          mtimeMs: stat.mtimeMs
        };
      }
    } catch {
      return { path: relPath, exists: false, readable: false };
    }
  }

  public verifyAssets(opts?: {
    date?: string;
    projectIdOrTitle?: string;
    includeArchived?: boolean;
  }): AssetVerificationSummary {
    this.ensureDirs();
    const includeArchived = opts?.includeArchived ?? true;
    const refsMap = new Map<
      string,
      Array<{ kind: "daily" | "project"; id: string; title?: string; archived?: boolean }>
    >();

    const collectFromRaw = (
      raw: string,
      ref: { kind: "daily" | "project"; id: string; title?: string; archived?: boolean }
    ) => {
      for (const p of extractAssetPaths(raw, this.baseDir)) {
        const list = refsMap.get(p) || [];
        list.push(ref);
        refsMap.set(p, list);
      }
    };

    if (opts?.date) {
      const fp = this.notePath(opts.date);
      if (fs.existsSync(fp)) {
        collectFromRaw(fs.readFileSync(fp, "utf8"), { kind: "daily", id: opts.date });
      }
    } else if (opts?.projectIdOrTitle) {
      const proj = this.getProject(opts.projectIdOrTitle);
      const meta = parseProjectMetaFlags(proj.content);
      collectFromRaw(proj.content, {
        kind: "project",
        id: proj.id,
        title: meta.title || proj.id,
        archived: meta.archived
      });
    } else {
      for (const f of fs.readdirSync(this.dailyDir).filter((n) => n.endsWith(".md")).sort()) {
        const date = f.slice(0, -3);
        if (!DATE_RE.test(date)) continue;
        const raw = fs.readFileSync(path.join(this.dailyDir, f), "utf8");
        collectFromRaw(raw, { kind: "daily", id: date });
      }
      for (const f of fs.readdirSync(this.projectsDir).filter((n) => n.endsWith(".md")).sort()) {
        const id = f.slice(0, -3);
        if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) continue;
        const raw = fs.readFileSync(path.join(this.projectsDir, f), "utf8");
        const meta = parseProjectMetaFlags(raw);
        if (!includeArchived && meta.archived) continue;
        collectFromRaw(raw, {
          kind: "project",
          id,
          title: meta.title || id,
          archived: meta.archived
        });
      }
    }

    const items: AssetVerificationSummary["items"] = [];
    let okCount = 0;
    let missingCount = 0;
    let unreadableCount = 0;

    for (const [assetPath, referencedBy] of Array.from(refsMap.entries()).sort((a, b) =>
      a[0].localeCompare(b[0])
    )) {
      const status = this.inspectAsset(assetPath);
      if (!status.exists) missingCount += 1;
      else if (!status.readable) unreadableCount += 1;
      else okCount += 1;
      items.push({ ...status, referencedBy });
    }

    return {
      totalReferenced: items.length,
      okCount,
      missingCount,
      unreadableCount,
      items
    };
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
    const migratedOut = this.getMigrations({ sourceKind: "daily", sourceId: date });
    if (!fs.existsSync(filePath)) {
      return {
        date,
        weekday: getWeekdayCN(date),
        lines: [],
        exists: false,
        dailyNote: "",
        ...(migratedOut.length > 0 ? { migratedOut } : {})
      };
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
      lastModified: stat.mtime.toISOString(),
      ...(migratedOut.length > 0 ? { migratedOut } : {})
    };
  }

  private loadFootprintsMap(): Record<string, Record<string, any>> {
    if (!fs.existsSync(this.footprintsPath)) return {};
    try {
      const raw = fs.readFileSync(this.footprintsPath, "utf8").trim();
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  protected recordProjectNoteFootprint(
    projectId: string,
    projectTitle: string,
    appendedBody: string,
    now: Date = new Date()
  ): void {
    const ymd = formatYMD(now);
    const ts = `${ymd} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    let heading: string | undefined;
    for (const rawLn of appendedBody.split(/\r?\n/)) {
      const ln = rawLn.trim();
      if (!ln || ln.startsWith("```") || ln.startsWith("<!--")) continue;
      heading = ln
        .replace(/^#{1,4}\s*/, "")
        .replace(/\*+/g, "")
        .replace(/^>\s*/, "")
        .trim()
        .slice(0, 48);
      if (heading) break;
    }

    const map = this.loadFootprintsMap();
    const dayBucket = { ...(map[ymd] || {}) };
    const existing = dayBucket[projectId] || {
      projectId,
      projectTitle,
      items: {}
    };
    dayBucket[projectId] = {
      ...existing,
      projectId,
      projectTitle,
      items: existing.items || {},
      noteUpdate: {
        ts,
        ...(heading ? { heading } : {})
      }
    };
    map[ymd] = dayBucket;
    this.atomicWrite(this.footprintsPath, JSON.stringify(map, null, 2));
  }

  public getDayProjectFootprints(date: string): ProjectDayFootprintSummary[] {
    parseYMD(date);
    this.ensureDirs();
    const [, mStr, dStr] = date.split("-");
    const mdDot = `${mStr}.${dStr}`;
    const mdCn = `${Number(mStr)}月${Number(dStr)}日`;
    const matchesStamp = (s?: string): boolean => {
      if (!s) return false;
      const norm = s.trim().replace("T", " ");
      return norm.startsWith(date) || norm.startsWith(`${mdDot} `) || norm === mdDot;
    };

    const fpMap = this.loadFootprintsMap();
    const dayBucket = fpMap[date] || {};
    const summaries: ProjectDayFootprintSummary[] = [];

    const files = fs.readdirSync(this.projectsDir).filter((f) => f.endsWith(".md")).sort();
    for (const file of files) {
      const id = file.slice(0, -3);
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) continue;
      const raw = fs.readFileSync(path.join(this.projectsDir, file), "utf8");
      const meta = parseProjectMetaFlags(raw);
      const title = meta.title || id;
      const archived = meta.archived;

      const notesAnchorIdx = raw.indexOf("<!-- flownote:notes-start -->");
      const notesHdrIdx = raw.indexOf("\n## 任务笔记\n");
      const notesSplit =
        notesAnchorIdx >= 0 ? notesAnchorIdx : notesHdrIdx >= 0 ? notesHdrIdx : -1;
      const beforeNotes = notesSplit >= 0 ? raw.slice(0, notesSplit) : raw;
      const notesBody =
        notesSplit >= 0
          ? raw
              .slice(notesSplit)
              .replace(/^<!--\s*flownote:notes-start\s*-->\s*/i, "")
              .replace(/^##\s*任务笔记\s*/m, "")
              .trim()
          : "";

      const logSplit = beforeNotes.indexOf("\n## 进展手记");
      const mainBody = logSplit >= 0 ? beforeNotes.slice(0, logSplit) : beforeNotes;
      const logBody = logSplit >= 0 ? beforeNotes.slice(logSplit) : "";

      // Parse outline rows for breadcrumbs & fallback timestamp matching
      const parsedRows: Array<{
        indent: number;
        text: string;
        lineId: string;
        box?: string;
        doneStamp?: string;
        updStamp?: string;
        creStamp?: string;
      }> = [];

      for (const rawLn of mainBody.split(/\r?\n/)) {
        const trimmedStart = rawLn.trimStart();
        if (!trimmedStart.startsWith("- ")) continue;
        const indent = this.getLineIndent(rawLn);
        const boxMatch = trimmedStart.match(/^-\s*\[([ xX\-~])\]\s*/);
        const idMatch = rawLn.match(/<!--\s*id:([a-zA-Z0-9_-]+)\s*-->/);
        const doneMatch = rawLn.match(/<!--\s*done:([^>]+?)\s*-->/);
        const updMatch = rawLn.match(/<!--\s*updated:([^>]+?)\s*-->/);
        const creMatch = rawLn.match(/<!--\s*created:([^>]+?)\s*-->/);
        const cleanTxt = trimmedStart
          .replace(/^-\s*(\[[ xX\-~]\]\s*)?/, "")
          .replace(/\s*<!--[^>]*-->/g, "")
          .replace(/<[^>]+>/g, "")
          .trim();
        if (!cleanTxt) continue;
        parsedRows.push({
          indent,
          text: cleanTxt,
          lineId: idMatch ? idMatch[1].trim() : "",
          box: boxMatch ? boxMatch[1].toLowerCase() : undefined,
          doneStamp: doneMatch?.[1]?.trim(),
          updStamp: updMatch?.[1]?.trim(),
          creStamp: creMatch?.[1]?.trim()
        });
      }

      const buildBreadcrumb = (idx: number): string => {
        const target = parsedRows[idx];
        if (!target) return "";
        if (target.indent <= 0) return target.text;
        const ancestors: string[] = [];
        let needed = target.indent - 1;
        for (let p = idx - 1; p >= 0 && needed >= 0; p--) {
          if (parsedRows[p].indent === needed) {
            ancestors.unshift(parsedRows[p].text);
            needed -= 1;
          }
        }
        return ancestors.length > 0 ? `${ancestors.join(" › ")} › ${target.text}` : target.text;
      };

      const persisted = dayBucket[id];
      const items: ProjectDayFootprintSummary["items"] = [];
      const coveredIds = new Set<string>();

      if (persisted?.items && typeof persisted.items === "object") {
        for (const fp of Object.values<any>(persisted.items)) {
          if (!fp || !fp.lineId) continue;
          coveredIds.add(String(fp.lineId));
          const rowIdx = parsedRows.findIndex((r) => r.lineId === fp.lineId);
          const label = rowIdx >= 0 ? buildBreadcrumb(rowIdx) : String(fp.label || fp.leafText || "");
          if (!label) continue;
          items.push({
            lineId: String(fp.lineId),
            state: fp.state === "done" ? "done" : fp.state === "doing" ? "doing" : "todo",
            isNewlyAdded: fp.baselineState === "absent",
            label,
            ts: String(fp.ts || date)
          });
        }
      }

      parsedRows.forEach((row, idx) => {
        if (row.lineId && coveredIds.has(row.lineId)) return;
        const label = buildBreadcrumb(idx);
        if (row.box === "x" && (matchesStamp(row.doneStamp) || matchesStamp(row.updStamp))) {
          items.push({
            lineId: row.lineId,
            state: "done",
            isNewlyAdded: false,
            label,
            ts: row.doneStamp || row.updStamp || date
          });
        } else if (
          (row.box === "-" || row.box === "~") &&
          (matchesStamp(row.updStamp) || matchesStamp(row.creStamp))
        ) {
          items.push({
            lineId: row.lineId,
            state: "doing",
            isNewlyAdded: false,
            label,
            ts: row.updStamp || row.creStamp || date
          });
        } else if (matchesStamp(row.creStamp)) {
          items.push({
            lineId: row.lineId,
            state: "todo",
            isNewlyAdded: true,
            label,
            ts: row.creStamp || date
          });
        }
      });

      const logsToday: string[] = [];
      for (const rawLn of logBody.split(/\r?\n/)) {
        const m = rawLn.trim().match(/^-\s*`([^`]+)`\s*(.+)$/);
        if (m && matchesStamp(m[1])) {
          logsToday.push(`${m[1]} ${m[2].trim()}`);
        }
      }

      let noteUpdate: { ts: string; heading?: string } | undefined;
      if (persisted?.noteUpdate && typeof persisted.noteUpdate === "object") {
        noteUpdate = {
          ts: String(persisted.noteUpdate.ts || date),
          ...(persisted.noteUpdate.heading ? { heading: String(persisted.noteUpdate.heading) } : {})
        };
      } else if (notesBody) {
        const nLines = notesBody.split(/\r?\n/);
        for (let i = nLines.length - 1; i >= 0; i--) {
          const ln = nLines[i].trim();
          if (!ln) continue;
          if (ln.includes(date) || ln.includes(mdDot) || ln.includes(mdCn)) {
            const cleaned = ln
              .replace(/^#{1,4}\s*/, "")
              .replace(/\*+/g, "")
              .replace(/^>\s*/, "")
              .trim();
            const titlePart = cleaned
              .replace(
                /^20\d{2}[-./]\d{1,2}[-./]\d{1,2}(?:\s+\d{1,2}:\d{2})?(?:\s*[（(][^）)]*[）)])?\s*[|｜·\-—:：]?\s*/,
                ""
              )
              .trim();
            noteUpdate = {
              ts: date,
              heading: (titlePart || cleaned).slice(0, 48)
            };
            break;
          }
        }
      }

      if (items.length > 0 || logsToday.length > 0 || noteUpdate) {
        summaries.push({
          projectId: id,
          projectTitle: title,
          archived,
          items,
          logsToday,
          ...(noteUpdate ? { noteUpdate } : {})
        });
      }
    }

    return summaries;
  }

  public getDayFull(date: string): DailyNote {
    const base = this.getNoteByDate(date);
    const projectFootprints = this.getDayProjectFootprints(date);
    return projectFootprints.length > 0 ? { ...base, projectFootprints } : base;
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

  public getChangesReportSince(
    sinceIso: string,
    opts?: { includeArchived?: boolean }
  ): ChangesReport {
    this.ensureDirs();
    const sinceMs = Date.parse(sinceIso);
    if (!Number.isFinite(sinceMs)) {
      throw new Error(`Invalid ISO timestamp "${sinceIso}". Expected e.g. "2026-11-25T00:00:00+08:00".`);
    }
    const includeArchived = opts?.includeArchived ?? true;
    const allMigrations = this.getMigrations();
    const migrationsSince = allMigrations.filter((m) => m.epochMs >= sinceMs);
    const deletedItems = this.getDeletionsSince(sinceMs);
    const entries: ChangedFileEntry[] = [];

    for (const f of fs.readdirSync(this.dailyDir).filter((name) => name.endsWith(".md"))) {
      const date = f.slice(0, -3);
      if (!DATE_RE.test(date)) continue;
      const fullPath = path.join(this.dailyDir, f);
      const stat = fs.statSync(fullPath);
      const raw = fs.readFileSync(fullPath, "utf8");
      const assetPaths = extractAssetPaths(raw, this.baseDir);
      const assets = assetPaths.map((p) => this.inspectAsset(p));
      const dayMigrations = allMigrations.filter(
        (m) => m.sourceKind === "daily" && m.sourceId === date
      );

      const contentChanged = stat.mtimeMs >= sinceMs;
      const assetChanged = assets.some((a) => (a.mtimeMs ?? 0) >= sinceMs);
      const migrationChanged = dayMigrations.some((m) => m.epochMs >= sinceMs);

      if (contentChanged || assetChanged || migrationChanged) {
        const { lines, dailyNote } = splitDailyRaw(raw);
        const textSha = sha256Hex(raw);
        const effectiveMs = Math.max(
          stat.mtimeMs,
          ...assets.map((a) => a.mtimeMs ?? 0),
          ...dayMigrations.map((m) => m.epochMs)
        );
        const changeReason: ChangeReason =
          contentChanged && assetChanged
            ? "content_and_asset"
            : assetChanged && !contentChanged
              ? "asset_modified"
              : !contentChanged && migrationChanged
                ? "migration_out"
                : "content";

        entries.push({
          kind: "daily",
          id: date,
          changeReason,
          lastModified: new Date(effectiveMs).toISOString(),
          sha256: textSha,
          bundleSha256: computeBundleSha256(textSha, assets),
          outlineCount: lines.length,
          dailyNoteChars: dailyNote.trim().length,
          assetPaths,
          assets,
          ...(dayMigrations.length > 0 ? { migratedOut: dayMigrations } : {}),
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
      const raw = fs.readFileSync(fullPath, "utf8");
      const meta = parseProjectMetaFlags(raw);
      if (!includeArchived && meta.archived) continue;

      const assetPaths = extractAssetPaths(raw, this.baseDir);
      const assets = assetPaths.map((p) => this.inspectAsset(p));
      const projMigrations = allMigrations.filter(
        (m) => m.sourceKind === "project" && m.sourceId === id
      );

      const contentChanged = stat.mtimeMs >= sinceMs;
      const assetChanged = assets.some((a) => (a.mtimeMs ?? 0) >= sinceMs);
      const migrationChanged = projMigrations.some((m) => m.epochMs >= sinceMs);

      if (contentChanged || assetChanged || migrationChanged) {
        const textSha = sha256Hex(raw);
        const effectiveMs = Math.max(
          stat.mtimeMs,
          ...assets.map((a) => a.mtimeMs ?? 0),
          ...projMigrations.map((m) => m.epochMs)
        );
        const changeReason: ChangeReason =
          contentChanged && assetChanged
            ? "content_and_asset"
            : assetChanged && !contentChanged
              ? "asset_modified"
              : !contentChanged && migrationChanged
                ? "migration_out"
                : "content";

        entries.push({
          kind: "project",
          id,
          title: meta.title || id,
          archived: meta.archived,
          changeReason,
          lastModified: new Date(effectiveMs).toISOString(),
          sha256: textSha,
          bundleSha256: computeBundleSha256(textSha, assets),
          assetPaths,
          assets,
          ...(projMigrations.length > 0 ? { migratedOut: projMigrations } : {}),
          content: raw
        });
      }
    }

    entries.sort((a, b) => b.lastModified.localeCompare(a.lastModified));
    return {
      since: sinceIso,
      includeArchived,
      items: entries,
      deletedItems,
      migrations: migrationsSince
    };
  }

  public getChangesSince(
    sinceIso: string,
    opts?: { includeArchived?: boolean }
  ): ChangedFileEntry[] {
    return this.getChangesReportSince(sinceIso, opts).items;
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
      const meta = parseProjectMetaFlags(raw);
      const title = meta.title || id;
      const createdAt = meta.createdAt || formatYMD(new Date());
      const updatedAt = meta.updatedAt;
      const archived = meta.archived;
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
    const meta = parseProjectMetaFlags(prevRaw);
    const notesAnchor = "<!-- flownote:notes-start -->";
    let nextRaw: string;
    if (prevRaw.includes(notesAnchor) || prevRaw.includes("\n## 任务笔记\n")) {
      nextRaw = `${prevRaw.trimEnd()}\n\n${body}\n`;
    } else {
      nextRaw = `${prevRaw.trimEnd()}\n\n${notesAnchor}\n## 任务笔记\n\n${body}\n`;
    }
    this.recordHistory("append_project_note", id, prevRaw, nextRaw);
    this.atomicWrite(filePath, nextRaw);
    this.recordProjectNoteFootprint(id, meta.title || id, body);
    return { id, appended: body };
  }
}
