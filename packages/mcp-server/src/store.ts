import { taskRunOwnership } from "./taskRunOwnership.js";
import { isOutlineRollup, activeStatus, currentEvidence, excludedNumber, hasTerminalReceipt, jobMismatch, findLineRecordKey, hasIndependentRunEvidence } from "./jobEvidence.js";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { extractDatedNoteHeadings } from "./dateHeadingParser.js";
import {
  buildSubmissionKey,
  computeRunDuration,
  deduplicateLineRuns,
  findMatchingSubmissionAttempt,
  normalizeReviewHint,
  reconcileLineStatus,
  presentAttempt,
  resolveDayEndRunStatus,
  stripReviewPrefix,
  type DeduplicatedJobRun,
  type LineStatusReconciliation,
  type ReviewReasonCode,
  type RunDurationInfo,
  type TaskRunStatusEvent
} from "./taskRunReconciler.js";

export type {
  DeduplicatedJobRun,
  LineStatusReconciliation,
  ReviewReasonCode,
  RunDurationInfo,
  TaskRunStatusEvent
};
export {
  buildSubmissionKey,
  computeRunDuration,
  deduplicateLineRuns,
  normalizeReviewHint,
  reconcileLineStatus,
  resolveDayEndRunStatus,
  stripReviewPrefix
};

export type WeekMode = "rolling" | "natural";

export type TaskRunStatus =
  | "not_started"
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "canceled"
  | "unknown";
export type TaskArtifactStatus = "complete" | "partial" | "missing" | "unknown";

export interface TaskRunAttempt {
  attemptId: string;
  /** Computed read fields for legacy outline-only transitions. Never persisted by the UI. */
  statusOrigin?: "outline_rollup";
  taskStatus?: TaskRunStatus;
  lastExplicitStatusDate?: string;
  hasIndependentReceipt?: boolean;
  jobId?: string;
  scheduler?: string;
  cluster?: string;
  arrayIndex?: string;
  submissionKey?: string;
  source?: "ui_click" | "mcp_receipt" | "manual_edit";
  startedAt?: string;
  endedAt?: string;
  occurredDate: string;
  status: TaskRunStatus;
  artifactStatus: TaskArtifactStatus;
  summary?: string;
  failureReason?: string;
  receipt?: string;
  continuedFromAttemptId?: string;
  sourceText?: string;
  idempotencyKey?: string;
  statusHistory?: TaskRunStatusEvent[];
  seq?: number;
  recordedAt: string;
  recordedAtMs: number;
}

export interface TaskLineRevision {
  date: string;
  ts: string;
  text: string;
  recordedAtMs: number;
  seq?: number;
}

export interface TaskLineRunRecord {
  projectId: string;
  lineId: string;
  currentAttemptId?: string;
  attempts: TaskRunAttempt[];
  revisions?: TaskLineRevision[];
}

export interface TaskRunLedger {
  schemaVersion: 1;
  byLine: Record<string, TaskLineRunRecord>;
}

export type EventChangeReason =
  | "today_new"
  | "same_day_edit"
  | "backfill"
  | "historical_revision"
  | "retracted";

export interface DailyEventDelta {
  eventId: string;
  /** Date-scoped globally unique event instance identifier (`${eventId}@${eventDate}`) */
  eventInstanceId: string;
  version: number;
  changeType: "added" | "revised" | "retracted";
  /** Explains why this date surfaced: new today, same-day edit, backfill of an earlier date, historical revision, or retracted */
  changeReason: EventChangeReason;
  kind: "task" | "run" | "log" | "note_heading" | "lifecycle";
  projectId: string;
  lineId?: string;
  attemptId?: string;
  jobId?: string;
  reviewHint?: string;
  artifactStatus?: TaskArtifactStatus;
  state?: string;
  taskStatus?: TaskRunStatus;
  textEdited?: boolean;
  jobStatus?:TaskRunStatus;
  hasIndependentReceipt?:boolean;
  statusScope?:"task"|"job";
  lastExplicitStatusDate?:string;
  eventDate: string;
  /** Calendar date (YYYY-MM-DD) the work actually occurred */
  occurredDate: string;
  occurredAt: string;
  /** ISO timestamp when the change was recorded by user/MCP */
  recordedAt: string;
  /** ISO timestamp when the incremental scan detected this change */
  detectedAt: string;
  seq?: number;
}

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

export type FootprintTsSource = "event" | "done" | "doing" | "updated" | "created";

export interface ProjectDayFootprintSummary {
  projectId: string;
  projectTitle: string;
  currentProjectTitle?: string;
  archived: boolean;
  topicId?: string;
  topicTitle?: string;
  topicColor?: string;
  items: Array<{
    lineId: string;
    state: "done" | "doing" | "todo";
    isNewlyAdded: boolean;
    isReentered?: boolean;
    textEdited?: boolean;
    createdAt?: string;
    label: string;
    leafText?: string;
    ancestorPath?: string;
    currentLabel?: string;
    ts: string;
    tsSource?: FootprintTsSource;
    isFallbackTs?: boolean;
    priorJobStatusDate?:string;
    taskStatus?:TaskRunStatus;
    jobStatus?:TaskRunStatus;
    hasIndependentReceipt?:boolean;
    runs?: TaskRunAttempt[];
    deduplicatedRuns?: DeduplicatedJobRun[];
    userChecked?: boolean;
    historicalCheckKnown?: boolean;
    currentLiveState?: "todo" | "doing" | "done";
    runStatus?: TaskRunStatus;
    artifactStatus?: TaskArtifactStatus;
    succeededJobCount?: number;
    statusConflict?: boolean;
    reviewCodes?: ReviewReasonCode[];
    reviewHint?: string;
    durationKnown?: boolean;
    durationMinutes?: number;
    durationDisplay?: string;
  }>;
  logsToday: string[];
  noteUpdate?: { ts: string; heading?: string; source?: "event" | "dated_heading" };
}

export interface DailyNote {
  date: string;
  weekday: string;
  lines: string[];
  exists: boolean;
  dailyNote?: string;
  dailyNoteUpdatedAt?: string;
  hasFootprintsAfterDailyNote?: boolean;
  lastModified?: string;
  migratedOut?: TaskMigrationRecord[];
  projectFootprints?: ProjectDayFootprintSummary[];
}

export type ChangeReason =
  | "content"
  | "asset_modified"
  | "asset_missing"
  | "content_and_asset"
  | "migration_out"
  | "project_footprint"
  | "content_and_footprint";

export type BoardCardKind = "main" | "summary" | "note";

export interface RawBoardCardLink {
  project: string;
  line: string;
}

export interface ResolvedBoardLink {
  project: string;
  line: string;
  status: "matched" | "needs_review";
  source: "direct" | "migrated_unique" | "ambiguous" | "unmatched";
  resolvedProjectId?: string;
  lineState?: "todo" | "doing" | "done";
  label: string;
}

export interface ChangedCardEntry {
  cardId: string;
  kind: BoardCardKind;
  changeType: "added" | "updated" | "archived" | "restored";
  version: number;
  title?: string;
  parent?: string;
  links?: ResolvedBoardLink[];
  contentSha256?: string;
  isSummaryCard?: boolean;
}

export type BoardLinkResolver = (link: RawBoardCardLink) => ResolvedBoardLink;

export interface PresentProjectOptions {
  projectId?: string;
  linkResolver?: BoardLinkResolver;
}

export interface ChangedFileEntry {
  kind: "daily" | "project";
  id: string;
  title?: string;
  archived?: boolean;
  changeReason: ChangeReason;
  lastModified: string;
  /** Event calendar date (YYYY-MM-DD) for daily entries */
  eventDate?: string;
  /** Actual occurrence timestamp (e.g. YYYY-MM-DD HH:mm or YYYY-MM-DD) of the changed event(s) */
  occurredAt?: string;
  /** ISO timestamp when this incremental change was detected by scan */
  detectedAt?: string;
  /** Structured per-event deltas with stable eventId, eventInstanceId, version, changeType, and changeReason for idempotent archival */
  events?: DailyEventDelta[];
  /** Explicit project/line references affected on this daily entry */
  affectedProjectRefs?: Array<{ projectId: string; lineIds: string[] }>;
  /** Explicit edited lines (including text-only edits on non-active todo lines) for project entries */
  editedLines?: Array<{
    lineId: string;
    state: "todo" | "doing" | "done";
    textEdited?: boolean;
    occurredAt: string;
    text: string;
  }>;
  /** Card-level incremental changes for NoteBoard projects (active edits/adds/restores + body-free archive retractions) */
  changedCards?: ChangedCardEntry[];
  /** True when NoteBoard card coordinates (x, y) moved */
  boardLayoutChanged?: boolean;
  /** True when ONLY card coordinates moved with zero card text/link/archive changes */
  boardLayoutOnly?: boolean;
  /** Explicit read-only warning if boardV1 metadata could not be decoded */
  boardWarning?: string;
  sha256: string;
  bundleSha256: string;
  outlineCount?: number;
  dailyNoteChars?: number;
  dailyNoteUpdatedAt?: string;
  hasFootprintsAfterDailyNote?: boolean;
  projectFootprintCount?: number;
  footprintCleared?: boolean;
  projectFootprints?: ProjectDayFootprintSummary[];
  datedFootprintDates?: string[];
  assetPaths: string[];
  assets: AssetVerification[];
  migratedOut?: TaskMigrationRecord[];
  outlineLines?: string[];
  dailyNote?: string;
  content?: string;
}

export interface ChangesReport {
  since: string;
  cursor?: string;
  /** Opaque resumable cursor (`v1:<epochMs>:<seq>`) guaranteeing zero missed writes even within the same second */
  nextCursor: string;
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

export interface ParsedBoardCard {
  id: string;
  kind: BoardCardKind;
  title: string;
  body?: string;
  archived: boolean;
  parent?: string;
  effectiveParent?: string;
  links: RawBoardCardLink[];
  x?: number;
  y?: number;
}

export interface ParsedProjectBoardResult {
  hasBoard: boolean;
  corrupted: boolean;
  warning?: string;
  strippedBody: string;
  allCards: Record<string, ParsedBoardCard>;
  activeCards: ParsedBoardCard[];
}

function classifyBoardCardKind(cardId: string): BoardCardKind {
  if (cardId === "main") return "main";
  if (cardId === "nSummary") return "summary";
  return "note";
}

function stripBoardTokenFromProjectMeta(raw: string): string {
  return raw.replace(/^<!--\s*project-meta:[^\n]*?-->/m, (metaComment) =>
    metaComment.replace(/\s+boardV1=[^\s>]*(?=\s|-->)/g, "")
  );
}

function parseSelfOutlineLines(rawWithoutBoard: string): Map<string, { state: "todo" | "doing" | "done"; text: string; fromProject?:string }> {
  const notesAnchorIdx = rawWithoutBoard.indexOf("<!-- flownote:notes-start -->");
  const notesHdrMatch = rawWithoutBoard.match(/\r?\n##\s+任务笔记(?:\r?\n|$)/);
  const notesSplit =
    notesAnchorIdx >= 0 ? notesAnchorIdx : (notesHdrMatch?.index ?? -1);
  const beforeNotes = notesSplit >= 0 ? rawWithoutBoard.slice(0, notesSplit) : rawWithoutBoard;
  const logSplit = beforeNotes.indexOf("\n## 进展手记");
  const outlinePart = logSplit >= 0 ? beforeNotes.slice(0, logSplit) : beforeNotes;
  const map = new Map<string, { state: "todo" | "doing" | "done"; text: string; fromProject?:string }>();
  for (const ln of outlinePart.split(/\r?\n/)) {
    const idM = ln.match(/<!--\s*id:([A-Za-z0-9_-]+)\s*-->/);
    if (!idM) continue;
    const trimmed = ln.trimStart();
    const boxM = trimmed.match(/^-\s*\[([ xX\-~])\]\s*/);
    const statusM = trimmed.match(/<!--\s*status:([a-z_]+)\s*-->/);
    const state: "todo" | "doing" | "done" =
      (boxM && boxM[1].toLowerCase() === "x") || statusM?.[1] === "succeeded"
        ? "done"
        : (boxM && (boxM[1] === "-" || boxM[1] === "~")) ||
            statusM?.[1] === "running" ||
            statusM?.[1] === "queued"
          ? "doing"
          : "todo";
    const text = trimmed
      .replace(/^-\s*(\[[ xX\-~]\]\s*)?/, "")
      .replace(/^\d+\.\s+/, "")
      .replace(/\s*<!--[^>]*-->/g, "")
      .replace(/<[^>]+>/g, "")
      .trim();
    map.set(idM[1].trim(), { state, text, fromProject:ln.match(/<!--\s*from:project:([\w-]+)\s*-->/)?.[1] });
  }
  return map;
}

export function parseProjectBoard(raw: string, projectId?: string): ParsedProjectBoardResult {
  const strippedBody = stripBoardTokenFromProjectMeta(raw);
  const metaComment = raw.match(/^<!--\s*project-meta:([^\n]*?)-->/m)?.[1];
  const tokenMatch = metaComment?.match(/(?:^|\s)boardV1=([^\s>]*)/);
  if (!tokenMatch) {
    return {
      hasBoard: false,
      corrupted: false,
      strippedBody,
      allCards: {},
      activeCards: []
    };
  }
  const token = tokenMatch[1];
  const projTag = projectId ? `项目 ${projectId} 的` : "";
  try {
    const stdB64 = token.replace(/-/g, "+").replace(/_/g, "/");
    if (!stdB64 || stdB64.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(stdB64)) {
      throw new Error("invalid_base64");
    }
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(stdB64, "base64"));
    const board = JSON.parse(decoded);
    if (!board || Array.isArray(board) || typeof board !== "object") {
      throw new Error("schema");
    }

    const allCards: Record<string, ParsedBoardCard> = {};
    for (const [key, val] of Object.entries(board)) {
      if (!val || typeof val !== "object" || Array.isArray(val)) throw new Error("schema");
      const c = val as Record<string, unknown>;
      if (typeof c.id !== "string" || !c.id || c.id !== key) throw new Error("schema");
      if (typeof c.title !== "string") throw new Error("schema");
      if (c.id === "main") {
        if (c.body !== undefined && typeof c.body !== "string") throw new Error("schema");
      } else if (typeof c.body !== "string") {
        throw new Error("schema");
      }
      if (c.archived !== undefined && typeof c.archived !== "boolean") throw new Error("schema");
      if (c.parent !== undefined && typeof c.parent !== "string") throw new Error("schema");
      if (c.x !== undefined && (typeof c.x !== "number" || !Number.isFinite(c.x))) throw new Error("schema");
      if (c.y !== undefined && (typeof c.y !== "number" || !Number.isFinite(c.y))) throw new Error("schema");
      let links: RawBoardCardLink[] = [];
      if (c.links !== undefined) {
        if (
          !Array.isArray(c.links) ||
          c.links.some(
            (l) =>
              !l ||
              typeof l !== "object" ||
              typeof (l as RawBoardCardLink).project !== "string" ||
              typeof (l as RawBoardCardLink).line !== "string"
          )
        ) {
          throw new Error("schema");
        }
        links = (c.links as RawBoardCardLink[]).map((l) => ({
          project: l.project.trim(),
          line: l.line.trim()
        })).filter((l) => l.project && l.line);
      }
      allCards[c.id] = {
        id: c.id,
        kind: classifyBoardCardKind(c.id),
        title: c.title,
        ...(typeof c.body === "string" ? { body: c.body } : {}),
        archived: Boolean(c.archived),
        ...(typeof c.parent === "string" && c.parent ? { parent: c.parent } : {}),
        links,
        ...(typeof c.x === "number" ? { x: c.x } : {}),
        ...(typeof c.y === "number" ? { y: c.y } : {})
      };
    }

    // Reject cyclic parent chains
    for (const [cid, card] of Object.entries(allCards)) {
      const seen = new Set<string>([cid]);
      let cur = card.parent;
      while (cur) {
        if (seen.has(cur)) throw new Error("parent_cycle");
        seen.add(cur);
        cur = allCards[cur]?.parent;
      }
    }

    // Compute effectiveParent: if parent does not exist or is archived, promote active child to root without leaking archived parent
    const rawActive: ParsedBoardCard[] = [];
    for (const card of Object.values(allCards)) {
      if (card.archived) continue;
      // Do not materialize an empty unsaved summary placeholder into authored output
      if (
        card.id === "nSummary" &&
        !(card.body || "").trim() &&
        card.links.length === 0 &&
        (!card.title.trim() || card.title.trim() === "总结笔记")
      ) {
        continue;
      }
      const parentCard = card.parent ? allCards[card.parent] : undefined;
      const effectiveParent = parentCard && !parentCard.archived ? parentCard.id : undefined;
      rawActive.push({
        ...card,
        ...(effectiveParent ? { effectiveParent } : {})
      });
    }

    // Deterministic hierarchical traversal (roots -> active children, keeping main first and nSummary last among roots)
    const activeById = new Map(rawActive.map((c) => [c.id, c]));
    const visited = new Set<string>();
    const orderedActive: ParsedBoardCard[] = [];
    const visit = (card: ParsedBoardCard) => {
      if (visited.has(card.id)) return;
      visited.add(card.id);
      orderedActive.push(card);
      for (const child of rawActive) {
        if (child.effectiveParent === card.id) visit(child);
      }
    };
    const roots = rawActive
      .filter((c) => !c.effectiveParent || !activeById.has(c.effectiveParent))
      .sort((a, b) => {
        const rank = (x: ParsedBoardCard) => (x.id === "main" ? 0 : x.id === "nSummary" ? 2 : 1);
        return rank(a) - rank(b);
      });
    for (const r of roots) visit(r);
    for (const c of rawActive) visit(c);

    return {
      hasBoard: true,
      corrupted: false,
      strippedBody,
      allCards,
      activeCards: orderedActive
    };
  } catch {
    return {
      hasBoard: true,
      corrupted: true,
      warning: `${projTag}白板无法解析，请保留原文件并在桌面检查（未回传原始编码，原文件未修改）。`,
      strippedBody,
      allCards: {},
      activeCards: []
    };
  }
}

function formatCardLinkLine(resolved: ResolvedBoardLink): string {
  if (resolved.status === "matched") {
    const srcText =
      resolved.source === "migrated_unique"
        ? `来源=迁移唯一匹配，原 ${resolved.project}#${resolved.line}`
        : "来源=直接关联";
    const stateText = resolved.lineState ? ` · 当前状态=${resolved.lineState}` : "";
    return `- 关联待办: \`${resolved.resolvedProjectId || resolved.project}#${resolved.line}\`（${srcText}${stateText}）`;
  }
  const why = resolved.source === "ambiguous" ? "多处重号未消歧" : "未匹配目标行";
  return `- 关联待核: \`${resolved.project}#${resolved.line}\`（来源=${why} · 不自动推断完成）`;
}

// Unified read-only presentation pipeline for both get_project and get_changes_since.
// Store mutations MUST continue to use getProject().content unchanged.
export function presentProject(raw: string, opts?: PresentProjectOptions): string {
  const parsed = parseProjectBoard(raw, opts?.projectId);
  const body = parsed.strippedBody;
  if (parsed.corrupted && parsed.warning) {
    return `${body.trimEnd()}\n\n## 白板笔记告警\n\n- ⚠️ ${parsed.warning}\n`;
  }
  if (!parsed.activeCards.length) return body;

  let selfLines: Map<string, { state: "todo" | "doing" | "done"; text: string; fromProject?:string }> | undefined;
  const resolveLink: BoardLinkResolver =
    opts?.linkResolver ||
    ((lnk: RawBoardCardLink): ResolvedBoardLink => {
      if (!selfLines) selfLines = parseSelfOutlineLines(body);
      if ((!opts?.projectId || lnk.project === opts.projectId) && selfLines.has(lnk.line)) {
        const hit = selfLines.get(lnk.line)!;
        return {
          project: lnk.project,
          line: lnk.line,
          status: "matched",
          source: "direct",
          resolvedProjectId: opts?.projectId || lnk.project,
          lineState: hit.state,
          label: `${opts?.projectId || lnk.project}#${lnk.line}`
        };
      }
      return {
        project: lnk.project,
        line: lnk.line,
        status: "needs_review",
        source: "unmatched",
        label: `关联待核 ${lnk.project}#${lnk.line}`
      };
    });

  const renderedCards = parsed.activeCards.map((c) => {
    const titleLabel = c.title.trim() || "未命名笔记";
    const parentSuffix = c.effectiveParent ? ` · 上级 ${c.effectiveParent}` : "";
    const kindSuffix = c.id === "nSummary" ? " · 类型=总结笔记" : "";
    const header = `### ${titleLabel} [${c.id}]${parentSuffix}${kindSuffix}`;
    const linkLines = c.links.length > 0 ? c.links.map((l) => formatCardLinkLine(resolveLink(l))).join("\n") : "";
    const cardBody = c.id === "main" ? "" : c.body ? c.body : "";
    const parts = [header];
    if (linkLines) parts.push(linkLines);
    if (cardBody) parts.push(cardBody);
    return parts.join("\n\n");
  });

  return `${body.trimEnd()}\n\n## 白板笔记（主笔记原文见上方）\n\n${renderedCards.join("\n\n")}\n`;
}

export function extractAssetPaths(raw: string, baseDir?: string): string[] {
  if (/^<!--\s*project-meta:[^\n]*?\sboardV1=/m.test(raw)) {
    raw = presentProject(raw);
  }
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

function computeBundleSha256(
  textSha256: string,
  assets: AssetVerification[],
  projectFootprints?: ProjectDayFootprintSummary[]
): string {
  const hasFootprints = Boolean(projectFootprints && projectFootprints.length > 0);
  if (assets.length === 0 && !hasFootprints) {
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
    })),
    ...(hasFootprints ? { projectFootprints } : {})
  });
  return sha256Hex(payload);
}

function parseProjectMetaFlags(raw: string): {
  title?: string;
  createdAt?: string;
  updatedAt?: string;
  archived: boolean;
  kind?: "topic" | "task";
  topicId?: string;
  color?: string;
} {
  const titleMatch = raw.match(/^#\s+(.+)$/m);
  const metaBlock = raw.match(/<!--\s*project-meta:([^>]*)-->/);
  let createdAt: string | undefined;
  let updatedAt: string | undefined;
  let archived = false;
  let kind: "topic" | "task" | undefined;
  let topicId: string | undefined;
  let color: string | undefined;
  if (metaBlock) {
    const body = metaBlock[1];
    const cm = body.match(/created=(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?)/);
    const um = body.match(/updated=(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?)/);
    const am = body.match(/archived=(true|false)/);
    const km = body.match(/kind=(topic|task)/);
    const tm = body.match(/topic=([A-Za-z0-9_-]{2,64})/);
    const colm = body.match(/color=(#[0-9a-fA-F]{6})/);
    if (cm) createdAt = cm[1].replace("T", " ");
    if (um) updatedAt = um[1].replace("T", " ");
    if (am) archived = am[1] === "true";
    if (km && km[1] === "topic") kind = "topic";
    if (tm && kind !== "topic") topicId = tm[1];
    if (colm) color = colm[1];
  }
  return {
    title: titleMatch ? titleMatch[1].trim() : undefined,
    createdAt,
    updatedAt,
    archived,
    kind,
    topicId,
    color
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
  const home = os.homedir();
  const cfgPath = path.join(home, ".timeflow-config.json");
  try {
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8")) as { dataDir?: string };
      if (typeof parsed.dataDir === "string" && parsed.dataDir.trim()) {
        return path.resolve(parsed.dataDir.trim());
      }
    }
  } catch {
    // Ignore malformed bootstrap config and fall back to default directory
  }
  const legacyDir = path.join(home, "FlowNote");
  if (fs.existsSync(legacyDir)) {
    return legacyDir;
  }
  return path.join(home, "Timeflow");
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
  kind?: "topic" | "task";
  topicId?: string;
  topicTitle?: string;
  color?: string;
  childTaskCount?: number;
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
  public readonly assetIndexPath: string;
  public readonly footprintDigestIndexPath: string;
  public readonly taskRunsPath: string;
  private readonly nowProvider?: () => Date;

  constructor(
    baseDir: string = getDefaultFlowNoteDir(),
    opts?: { now?: () => Date }
  ) {
    this.baseDir = path.resolve(baseDir);
    this.nowProvider = opts?.now;
    this.dailyDir = path.join(this.baseDir, "daily");
    this.projectsDir = path.join(this.baseDir, "projects");
    this.assetsDir = path.join(this.baseDir, "assets");
    this.metaDir = path.join(this.baseDir, ".flownote");
    this.historyLogPath = path.join(this.metaDir, "history.log");
    this.migrationsLogPath = path.join(this.metaDir, "migrations.jsonl");
    this.deletionsLogPath = path.join(this.metaDir, "deletions.jsonl");
    this.footprintsPath = path.join(this.metaDir, "footprints.json");
    this.assetIndexPath = path.join(this.metaDir, "asset-index.json");
    this.footprintDigestIndexPath = path.join(this.metaDir, "footprint-digest-index.json");
    this.taskRunsPath = path.join(this.metaDir, "task-runs.json");
    this.ensureDirs();
  }

  protected getNow(): Date {
    return this.nowProvider ? this.nowProvider() : new Date();
  }

  private syncFileMtimeIfCustomClock(filePath: string, now: Date): void {
    if (!this.nowProvider) return;
    try {
      fs.utimesSync(filePath, now, now);
    } catch {
      // ignore if file missing or read-only
    }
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
    const nowMs = Date.now();
    const isFullScan = !opts?.date && !opts?.projectIdOrTitle;
    const prevIdx = isFullScan ? this.loadAssetIndex() : {};
    const nextIdx: Record<string, any> = isFullScan ? { ...prevIdx } : {};
    let idxDirty = false;

    for (const [assetPath, referencedBy] of Array.from(refsMap.entries()).sort((a, b) =>
      a[0].localeCompare(b[0])
    )) {
      const status = this.inspectAsset(assetPath);
      if (!status.exists) missingCount += 1;
      else if (!status.readable) unreadableCount += 1;
      else okCount += 1;
      items.push({ ...status, referencedBy });

      if (isFullScan) {
        const prev = prevIdx[assetPath];
        if (status.exists && status.readable) {
          const shaChanged = Boolean(
            prev &&
              prev.exists &&
              prev.readable &&
              prev.sha256 &&
              status.sha256 &&
              prev.sha256 !== status.sha256
          );
          const restoredTransition = Boolean(prev && (!prev.exists || !prev.readable));
          const contentChangedAtMs: number | undefined = shaChanged
            ? Math.max(nowMs, status.mtimeMs ?? 0)
            : Number.isFinite(prev?.contentChangedAtMs)
              ? Number(prev.contentChangedAtMs)
              : undefined;
          const restoredAtMs: number | undefined = restoredTransition
            ? Math.max(nowMs, status.mtimeMs ?? 0)
            : Number.isFinite(prev?.restoredAtMs)
              ? Number(prev.restoredAtMs)
              : undefined;

          if (
            !prev ||
            !prev.exists ||
            !prev.readable ||
            prev.sha256 !== status.sha256 ||
            prev.mtimeMs !== status.mtimeMs ||
            shaChanged ||
            restoredTransition
          ) {
            nextIdx[assetPath] = {
              exists: true,
              readable: true,
              sizeBytes: status.sizeBytes,
              sha256: status.sha256,
              mtimeMs: status.mtimeMs,
              ...(contentChangedAtMs !== undefined ? { contentChangedAtMs } : {}),
              ...(restoredAtMs !== undefined ? { restoredAtMs } : {}),
              seenAtMs: nowMs
            };
            idxDirty = true;
          }
        } else if (prev && prev.exists && prev.readable) {
          const dirMs = this.nearestExistingDirMtimeMs(assetPath);
          nextIdx[assetPath] = {
            exists: status.exists,
            readable: status.readable,
            deletedTransition: true,
            missingSinceMs: Math.max(nowMs, dirMs),
            seenAtMs: nowMs
          };
          idxDirty = true;
        } else if (!prev) {
          nextIdx[assetPath] = {
            exists: status.exists,
            readable: status.readable,
            deletedTransition: false,
            seenAtMs: nowMs
          };
          idxDirty = true;
        }
      }
    }

    if (isFullScan && idxDirty && process.env.FLOWNOTE_READONLY !== "true") {
      this.saveAssetIndex(nextIdx);
    }

    return {
      totalReferenced: items.length,
      okCount,
      missingCount,
      unreadableCount,
      items
    };
  }

  private loadAssetIndex(): Record<string, any> {
    if (!fs.existsSync(this.assetIndexPath)) return {};
    try {
      const raw = fs.readFileSync(this.assetIndexPath, "utf8").trim();
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  private saveAssetIndex(index: Record<string, any>): void {
    try {
      this.atomicWrite(this.assetIndexPath, JSON.stringify(index, null, 2));
    } catch {
      // ignore if read-only filesystem
    }
  }

  public buildOutlineLineLookup(): Map<
    string,
    Map<string, { state: "todo" | "doing" | "done"; text: string; fromProject?:string }>
  > {
    this.ensureDirs();
    const byProject = new Map<
      string,
      Map<string, { state: "todo" | "doing" | "done"; text: string; fromProject?:string }>
    >();
    for (const f of fs.readdirSync(this.projectsDir).filter((n) => n.endsWith(".md")).sort()) {
      const pid = f.slice(0, -3);
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(pid)) continue;
      try {
        const raw = fs.readFileSync(path.join(this.projectsDir, f), "utf8");
        byProject.set(pid, parseSelfOutlineLines(stripBoardTokenFromProjectMeta(raw)));
      } catch {
        // skip unreadable file
      }
    }
    return byProject;
  }

  public createBoardLinkResolver(
    lookup?: Map<string, Map<string, { state: "todo" | "doing" | "done"; text: string; fromProject?:string }>>
  ): BoardLinkResolver {
    const byProject = lookup ?? this.buildOutlineLineLookup();
    return (lnk: RawBoardCardLink): ResolvedBoardLink => {
      const directProj = byProject.get(lnk.project);
      if (directProj && directProj.has(lnk.line)) {
        const hit = directProj.get(lnk.line)!;
        return {
          project: lnk.project,
          line: lnk.line,
          status: "matched",
          source: "direct",
          resolvedProjectId: lnk.project,
          lineState: hit.state,
          label: `${lnk.project}#${lnk.line}`
        };
      }
      const migratedHits: Array<{ projectId: string; state: "todo" | "doing" | "done" }> = [];
      for (const [pid, lineMap] of byProject.entries()) {
        if (lineMap.has(lnk.line)) {
          migratedHits.push({ projectId: pid, state: lineMap.get(lnk.line)!.state });
        }
      }
      if (migratedHits.length === 1) {
        return {
          project: lnk.project,
          line: lnk.line,
          status: "matched",
          source: "migrated_unique",
          resolvedProjectId: migratedHits[0].projectId,
          lineState: migratedHits[0].state,
          label: `${migratedHits[0].projectId}#${lnk.line}`
        };
      }
      return {
        project: lnk.project,
        line: lnk.line,
        status: "needs_review",
        source: migratedHits.length > 1 ? "ambiguous" : "unmatched",
        label: `关联待核 ${lnk.project}#${lnk.line}`
      };
    };
  }

  public presentProjectContent(
    projectId: string,
    raw: string,
    lookup?: Map<string, Map<string, { state: "todo" | "doing" | "done"; text: string; fromProject?:string }>>
  ): string {
    return presentProject(raw, {
      projectId,
      linkResolver: this.createBoardLinkResolver(lookup)
    });
  }

  private loadFootprintDigestIndex(): {
    schemaVersion: number;
    lastSeq: number;
    byProjectDate: Record<
      string,
      {
        sha256: string;
        changedAtMs: number;
        maxStampMs: number;
        cleared?: boolean;
        seq?: number;
        events?: Record<
          string,
          {
            factHash: string;
            version: number;
            changeType: "added" | "revised" | "retracted";
            changeReason?: EventChangeReason;
            kind: "task" | "run" | "log" | "note_heading" | "lifecycle";
            lineId?: string;
            attemptId?: string;
            jobId?: string;
            reviewHint?: string;
            artifactStatus?: TaskArtifactStatus;
            state?: string;
            taskStatus?: TaskRunStatus;
            textEdited?: boolean;
            occurredAt: string;
            recordedAtMs?: number;
            detectedAtMs: number;
            seq?: number;
          }
        >;
      }
    >;
    projectsSeen: Record<string, number>;
    projectFileMeta: Record<
      string,
      {
        mtimeMs: number;
        sha256: string;
        seq: number;
        boardCards?: Record<
          string,
          {
            kind: BoardCardKind;
            contentSha256: string;
            metaSig: string;
            archived: boolean;
            x?: number;
            y?: number;
            version: number;
            changedAtMs: number;
            seq: number;
            lastChangeType?: "added" | "updated" | "archived" | "restored";
          }
        >;
        boardLayoutChangedAtMs?: number;
        boardLayoutSeq?: number;
        boardLayoutOnly?: boolean;
      }
    >;
    dailyFileMeta: Record<string, { mtimeMs: number; sha256: string; seq: number }>;
    lineCreatedAt: Record<string, string>;
  } {
    const empty = {
      schemaVersion: 3,
      lastSeq: 0,
      byProjectDate: {},
      projectsSeen: {},
      projectFileMeta: {},
      dailyFileMeta: {},
      lineCreatedAt: {}
    };
    if (!fs.existsSync(this.footprintDigestIndexPath)) return empty;
    try {
      const raw = fs.readFileSync(this.footprintDigestIndexPath, "utf8").trim();
      if (!raw) return empty;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return empty;
      const preservedCreatedAt =
        parsed.lineCreatedAt && typeof parsed.lineCreatedAt === "object"
          ? parsed.lineCreatedAt
          : {};
      if (parsed.schemaVersion !== 3) {
        return {
          ...empty,
          lineCreatedAt: preservedCreatedAt
        };
      }
      return {
        schemaVersion: 3,
        lastSeq: Number.isFinite(parsed.lastSeq) ? Number(parsed.lastSeq) : 0,
        byProjectDate:
          parsed.byProjectDate && typeof parsed.byProjectDate === "object"
            ? parsed.byProjectDate
            : {},
        projectsSeen:
          parsed.projectsSeen && typeof parsed.projectsSeen === "object"
            ? parsed.projectsSeen
            : {},
        projectFileMeta:
          parsed.projectFileMeta && typeof parsed.projectFileMeta === "object"
            ? parsed.projectFileMeta
            : {},
        dailyFileMeta:
          parsed.dailyFileMeta && typeof parsed.dailyFileMeta === "object"
            ? parsed.dailyFileMeta
            : {},
        lineCreatedAt: preservedCreatedAt
      };
    } catch {
      return empty;
    }
  }

  private saveFootprintDigestIndex(index: {
    schemaVersion: number;
    lastSeq?: number;
    byProjectDate: Record<string, any>;
    projectsSeen: Record<string, number>;
    projectFileMeta?: Record<string, any>;
    dailyFileMeta?: Record<string, { mtimeMs: number; sha256: string; seq: number }>;
    lineCreatedAt: Record<string, string>;
  }): void {
    try {
      this.atomicWrite(
        this.footprintDigestIndexPath,
        JSON.stringify({ ...index, schemaVersion: 3 }, null, 2)
      );
    } catch {
      // ignore if read-only filesystem
    }
  }

  public loadTaskRunsLedger(): TaskRunLedger {
    const empty: TaskRunLedger = { schemaVersion: 1, byLine: {} };
    if (!fs.existsSync(this.taskRunsPath)) return empty;
    try {
      const raw = fs.readFileSync(this.taskRunsPath, "utf8").trim();
      const parsed = JSON.parse(raw);
      if (!parsed?.byLine || typeof parsed.byLine !== "object" || Array.isArray(parsed.byLine)) throw new Error("byLine");
      return { schemaVersion: 1, byLine: parsed.byLine };
    } catch {
      throw new Error("无法读取 task-runs.json，已停止操作以免覆盖历史。请检查原文件与备份。");
    }
  }

  private saveTaskRunsLedger(ledger: TaskRunLedger): void {
    this.atomicWrite(this.taskRunsPath, JSON.stringify({ ...ledger, schemaVersion: 1 }, null, 2));
  }

  /**
   * Look up preserved historical leaf text for `lineId` as of `date`, so later job-ID edits
   * (e.g. 106713 -> 107038 on Dec 11) never overwrite Dec 10's Markdown-fallback view.
   */
  private resolveHistoricalLineText(
    ledger: TaskRunLedger,
    projectId: string,
    lineId: string,
    date: string
  ): string | undefined {
    if (!lineId) return undefined;
    const key=findLineRecordKey(ledger.byLine,projectId,lineId);
    const rec=key?ledger.byLine[key]:undefined;
    if (!rec?.revisions || rec.revisions.length === 0) return undefined;
    const exact = rec.revisions.find((r) => r.date === date);
    if (exact?.text) return exact.text;
    // Also check if a revision was captured for a date on or after `date` (earliest snapshot before overwrite)
    const sorted = [...rec.revisions].sort((a, b) => a.date.localeCompare(b.date) || a.recordedAtMs - b.recordedAtMs);
    const earliestOnOrAfter = sorted.find((r) => r.date >= date);
    return earliestOnOrAfter?.text;
  }

  public getProjectTaskRuns(projectIdOrKeyword: string): {
    projectId: string;
    lines: Array<
      TaskLineRunRecord & {
        deduplicatedRuns: DeduplicatedJobRun[];
        submissionCount: number;
        succeededJobCount: number;
        userChecked: boolean;
        taskStatus?:TaskRunStatus;
        jobStatus?:TaskRunStatus;
        hasIndependentReceipt?:boolean;
        runStatus?: TaskRunStatus;
        artifactStatus?: TaskArtifactStatus;
        statusConflict: boolean;
        lineDisposition?: "moved" | "removed";
        referenceOnly?:boolean;
        currentOwnerProjectId?:string;
        reviewCodes?: ReviewReasonCode[];
        reviewHint?: string;
        durationKnown?: boolean;
        durationMinutes?: number;
        durationDisplay?: string;
      }
    >;
    summary: {
      jobSummary: { registered: number; confirmedSuccess: number; verified: number; pendingReview: number; unnumberedRecords: number };
      totalSubmissions: number;
      succeededJobCount: number;
      rawAttemptCount: number;
      duplicateRecordsCollapsed: number;
      needsReviewCount: number;
    };
  } {
    const { id, content } = this.getProject(projectIdOrKeyword);
    const ledger = this.loadTaskRunsLedger();

    // Inspect live outline checkboxes & text so 3-way reconciliation (userChecked / runStatus / artifactStatus) is exact
    const lineStateMap = new Map<string, { checked: boolean; text: string; status:TaskRunStatus }>();
    for (const rawLn of content.split(/\r?\n/)) {
      const idM = rawLn.match(/<!--\s*id:([a-zA-Z0-9_-]+)\s*-->/);
      if (!idM) continue;
      const trimmed = rawLn.trimStart();
      const boxM = trimmed.match(/^-\s*\[([ xX\-~])\]\s*/);
      const checked = Boolean(boxM && boxM[1].toLowerCase() === "x")||(!boxM&&/<!--\s*status:succeeded\s*-->/.test(trimmed));
      const text = trimmed
        .replace(/^-\s*(\[[ xX\-~]\]\s*)?/, "")
        .replace(/^\d+\.\s+/, "")
        .replace(/\s*<!--[^>]*-->/g, "")
        .trim();
      const statusTag=trimmed.match(/<!--\s*status:(not_started|queued|running|succeeded|failed|canceled)\s*-->/)?.[1] as TaskRunStatus|undefined;
      const status=statusTag || (checked?"succeeded":boxM && ["-","~"].includes(boxM[1])?"running":"not_started");
      lineStateMap.set(idM[1].trim(), { checked, text, status });
    }

    const removals=this.loadFootprintsMap();
    const allMoves=this.getMigrations();
    const moves=allMoves.filter(m=>m.sourceKind==="project"&&m.sourceId===id);
    const ownership=taskRunOwnership(allMoves,this.buildOutlineLineLookup());
    const counted = new Map<string, { success: boolean; verified: boolean }>();
    let mergedCount = 0, verified = 0, unnumberedRecords = 0;
    let totalSubmissions = 0;
    let totalSucceeded = 0;
    let rawAttemptCount = 0;
    let needsReviewCount = 0;

    const currentKeys=new Set([...lineStateMap.keys()].map(lid=>ownership.record(ledger.byLine,id,lid)?.[0]).filter(Boolean));
    const lines = Object.entries(ledger.byLine)
      .filter(([key,r])=>r.projectId===id||currentKeys.has(key))
      .map(([,r])=>r)
      .map((rec) => {
        const rawAttempts = (rec.attempts || []).map(a=>presentAttempt(currentEvidence(a)));
        const deduplicatedRuns = deduplicateLineRuns(rawAttempts);
        const current = deduplicatedRuns.find(d => rec.currentAttemptId && d.rawAttemptIds.includes(rec.currentAttemptId));
        if (current && current !== deduplicatedRuns.at(-1)) {
          deduplicatedRuns.splice(deduplicatedRuns.indexOf(current), 1);
          deduplicatedRuns.push(current);
        }
        const currentOwnerProjectId=ownership.owner(rec.projectId,rec.lineId);
        const referenceOnly=currentOwnerProjectId!==id;
        const live = referenceOnly?undefined:lineStateMap.get(rec.lineId);
        // Reclassify legacy ui_click entries whose jobId came from an excluded reference (--dependency, URL, unit)
        const effectiveDedupRuns = live
          ? deduplicatedRuns.filter((d) => {
              if (!d.jobId || !excludedNumber(live.text, d.jobId)) return true;
              return rawAttempts.some(
                (a) => d.rawAttemptIds.includes(a.attemptId) && hasIndependentRunEvidence(a)
              );
            })
          : deduplicatedRuns;
        const attempts = live
          ? rawAttempts.map((a) =>
              a.jobId && excludedNumber(live.text, a.jobId) && !hasIndependentRunEvidence(a)
                ? { ...a, jobId: undefined }
                : a
            )
          : rawAttempts;
        const reconciled = reconcileLineStatus({
          userChecked: live?.checked ?? false,
          deduplicatedRuns: effectiveDedupRuns,
          leafText: live?.text
        });
        const userCheckedBool = Boolean(reconciled.userChecked);
        let submissionCount = 0, succeededJobCount = 0;
        const hints = new Set<string>();
        const reviewCodes = new Set<ReviewReasonCode>(reconciled.reviewCodes || []);
        if (reconciled.reviewHint) hints.add(reconciled.reviewHint);
        const moved=!live&&moves.some(m=>m.items?.some(it=>it.id===rec.lineId));
        const removed=!live&&!moved&&Object.values(removals).some(bucket=>bucket[id]?.removedLineIds?.[rec.lineId]);
        if (!live && rawAttempts.length&&!moved&&!removed) {
          hints.add("历史行未匹配，保留原记录，暂不计入");
          reviewCodes.add("unmatched_historical_line");
        }
        for (const run of deduplicatedRuns) {
          if(referenceOnly) continue;
          if (!run.jobId) { unnumberedRecords++; continue; }
          if (!live || excludedNumber(live.text, run.jobId)) continue;
          const prior = rawAttempts.find(a => a.attemptId === run.continuedFromAttemptId);
          const explicitRetry = prior?.jobId && prior.jobId !== run.jobId &&
            (prior.status === "failed" || prior.status === "canceled") && live.text.includes(prior.jobId);
          if (!explicitRetry && run === deduplicatedRuns.at(-1) && jobMismatch(live.text, run.jobId)) continue;
          const key = JSON.stringify([run.jobId, run.cluster?.toLowerCase(), run.scheduler?.toLowerCase(), run.arrayIndex,
            run.submissionKey.includes("#sub:") ? run.submissionKey : ""]);
          const previous = counted.get(key);
          if (previous) {
            hints.add(`作业 ${run.jobId} 重复关联，未重复计数`);
            reviewCodes.add("duplicate_job_association");
            // Preserve stronger evidence on the same identity regardless of row ordering.
            if (run.confirmedSuccess && !previous.success) { previous.success = true; totalSucceeded++; }
            if (run.verifiedArtifact && !previous.verified) { previous.verified = true; verified++; }
            continue;
          }
          counted.set(key, { success: !!run.confirmedSuccess, verified: !!run.verifiedArtifact });
          submissionCount++;
          if (run.confirmedSuccess) succeededJobCount++;
          if (run.verifiedArtifact) verified++;
        }
        totalSubmissions += submissionCount;
        totalSucceeded += succeededJobCount;
        if(!referenceOnly) {
          rawAttemptCount += rawAttempts.length;
          mergedCount += rawAttempts.length - deduplicatedRuns.length;
        }
        const finalHint = normalizeReviewHint([...hints]);
        if (!referenceOnly && (finalHint || effectiveDedupRuns.some(d => d.needsReview))) needsReviewCount++;
        return {
          ...rec,
          ...(referenceOnly?{referenceOnly,currentOwnerProjectId}:{}),
          attempts,
          deduplicatedRuns: effectiveDedupRuns,
          ...reconciled,
          ...(live ? {taskStatus:live.status,
            jobStatus:effectiveDedupRuns.filter(r=>r.jobId).at(-1)?.status,
            hasIndependentReceipt:attempts.filter(a=>a.jobId).at(-1)?.hasIndependentReceipt ?? hasIndependentRunEvidence(attempts.filter(a=>a.jobId).at(-1) || {status:"unknown",artifactStatus:"unknown"})} : {}),
          userChecked: userCheckedBool,
          submissionCount,
          succeededJobCount,
          ...(moved||removed?{lineDisposition:moved?"moved" as const:"removed" as const}:{}),
          ...(!live ? { runStatus: undefined, artifactStatus: undefined, durationKnown: false, durationMinutes: undefined, durationDisplay: undefined } : {}),
          ...(reviewCodes.size > 0 ? { reviewCodes: [...reviewCodes] } : {}),
          ...(finalHint ? { statusConflict: true, reviewHint: finalHint } : {})
        };
      });

    return {
      projectId: id,
      lines,
      summary: {
        totalSubmissions,
        succeededJobCount: totalSucceeded,
        rawAttemptCount,
        duplicateRecordsCollapsed: mergedCount,
        jobSummary: { registered: totalSubmissions, confirmedSuccess: totalSucceeded, verified, pendingReview: needsReviewCount, unnumberedRecords },
        needsReviewCount
      }
    };
  }

  private nearestExistingDirMtimeMs(relPath: string): number {
    const resolvedBase = path.resolve(this.baseDir);
    let cur = path.dirname(path.resolve(resolvedBase, relPath));
    while (cur.startsWith(resolvedBase)) {
      try {
        if (fs.existsSync(cur)) {
          return fs.statSync(cur).mtimeMs;
        }
      } catch {
        // continue walking up
      }
      if (cur === resolvedBase) break;
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
    return 0;
  }

  private preserveWriteConflict(kind:string,id:string,expected:string,current:string,attempted:string):never{
    const dest=path.join(this.metaDir,"conflicts","mcp-"+process.pid+"-"+Date.now()+"-"+Math.random().toString(36).slice(2)+".json");
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    this.atomicWrite(dest,JSON.stringify({kind,id,expected,current,attempted,reason:"CONCURRENT_FIELD_CHANGE"},null,2));
    throw new Error("Concurrent field change; original preserved; conflict saved at "+dest+". Read latest before retrying.");
  }

  /** Atomic write: write to temp file in same directory then rename */
  private atomicWrite(filePath: string, content: string): void {
    this.ensureDirs();
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    const fd = fs.openSync(tmpPath, "wx");
    try { fs.writeFileSync(fd, content, "utf8"); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    try { fs.renameSync(tmpPath, filePath); } catch (error) { fs.rmSync(tmpPath, {force:true}); throw error; }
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
    const nowMs = now.getTime();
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
        ...(heading ? { heading } : {}),
        updatedAtMs: nowMs
      },
      updatedAtMs: nowMs
    };
    map[ymd] = dayBucket;
    this.atomicWrite(this.footprintsPath, JSON.stringify(map, null, 2));
  }

  protected recordProjectLineFootprint(
    projectId: string,
    projectTitle: string,
    params: {
      lineId: string;
      state: "todo" | "doing" | "done";
      baselineState: "todo" | "doing" | "done" | "absent";
      leafText: string;
      ancestorPath?: string;
      createdAt?: string;
      textEdited?: boolean;
      previousLeafText?:string;
    },
    now: Date = this.getNow()
  ): void {
    const ymd = formatYMD(now);
    const nowMs = now.getTime();
    const ts = `${ymd} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const label = params.ancestorPath
      ? `${params.ancestorPath} › ${params.leafText}`
      : params.leafText;

    const map = this.loadFootprintsMap();
    const dayBucket = { ...(map[ymd] || {}) };
    const existing = dayBucket[projectId] || {
      projectId,
      projectTitle,
      items: {}
    };
    const prevItem = existing.items?.[params.lineId];
    const baselineState = prevItem?.baselineState ?? params.baselineState;
    const baselineLeaf=prevItem?.prevLeafText??prevItem?.leafText??params.previousLeafText;
    const netZeroLineIds={...(existing.netZeroLineIds||{})};
    const items={...(existing.items||{})};
    if(baselineState!=="absent"&&params.state===baselineState&&baselineLeaf===params.leafText){
      delete items[params.lineId];
      netZeroLineIds[params.lineId]=nowMs;
      dayBucket[projectId]={...existing,projectId,projectTitle,items,netZeroLineIds,updatedAtMs:nowMs};
      map[ymd]=dayBucket;
      this.atomicWrite(this.footprintsPath,JSON.stringify(map,null,2));
      this.syncFileMtimeIfCustomClock(this.footprintsPath,now);
      return;
    }
    delete netZeroLineIds[params.lineId];
    const prevMaxSeq = Object.values<any>(existing.items || {}).reduce(
      (acc, it) => (Number.isFinite(it?.seq) ? Math.max(acc, Number(it.seq)) : acc),
      0
    );
    const nextSeq = Math.max(prevMaxSeq, Number(prevItem?.seq) || 0) + 1;
    const effMs = Math.max(nowMs, Number(prevItem?.updatedAtMs) || 0);
    const isTextEdited =
      params.state === "todo"
        ? Boolean(params.textEdited || prevItem?.textEdited)
        : false;

    dayBucket[projectId] = {
      ...existing,
      projectId,
      projectTitle,
      netZeroLineIds,
      items: {
        ...items,
        [params.lineId]: {
          lineId: params.lineId,
          baselineState,
          state: params.state,
          ...(baselineLeaf!==undefined&&baselineLeaf!==params.leafText?{prevLeafText:baselineLeaf}:{}),
          ...(isTextEdited ? { textEdited: true } : {}),
          label,
          leafText: params.leafText,
          ...(params.ancestorPath ? { ancestorPath: params.ancestorPath } : {}),
          ts,
          ...(params.createdAt ? { createdAt: params.createdAt } : {}),
          updatedAtMs: effMs,
          seq: nextSeq
        }
      },
      updatedAtMs: Math.max(effMs, Number(existing.updatedAtMs) || 0)
    };
    map[ymd] = dayBucket;
    this.atomicWrite(this.footprintsPath, JSON.stringify(map, null, 2));
    this.syncFileMtimeIfCustomClock(this.footprintsPath, now);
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
    const digestIndex = this.loadFootprintDigestIndex();
    const taskRunsLedger = this.loadTaskRunsLedger();
    const ownership=taskRunOwnership(this.getMigrations(),this.buildOutlineLineLookup());
    const cutoff=Date.parse(date+"T23:59:59.999");
    const dayRuns=(rec:TaskLineRunRecord,pid:string)=>resolveDayEndRunStatus((rec.attempts||[]).filter(a=>
      ownership.owner(rec.projectId,rec.lineId,ownership.eventTime(a,date))===pid),date);
    const dayBucket = fpMap[date] || {};
    const summaries: ProjectDayFootprintSummary[] = [];

    const files = fs.readdirSync(this.projectsDir).filter((f) => f.endsWith(".md")).sort();
    const topicMetaMap = new Map<string, { title: string; color?: string }>();
    for (const file of files) {
      const id = file.slice(0, -3);
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) continue;
      const raw = fs.readFileSync(path.join(this.projectsDir, file), "utf8");
      const meta = parseProjectMetaFlags(raw);
      if (meta.kind === "topic") {
        topicMetaMap.set(id, { title: meta.title || id, color: meta.color });
      }
    }

    for (const file of files) {
      const id = file.slice(0, -3);
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) continue;
      const projFullPath = path.join(this.projectsDir, file);
      const projStat = fs.statSync(projFullPath);
      const raw = fs.readFileSync(projFullPath, "utf8");
      const meta = parseProjectMetaFlags(raw);
      const title = meta.title || id;
      const archived = meta.archived;
      const parentTopic = meta.topicId ? topicMetaMap.get(meta.topicId) : undefined;
      const projectCreatedYmd =
        (meta.createdAt || "").trim().match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? "";
      const fileMtimeYmd = formatYMD(new Date(projStat.mtimeMs));

      const notesAnchorIdx = raw.indexOf("<!-- flownote:notes-start -->");
      const notesHdrMatch = raw.match(/\r?\n##\s+任务笔记(?:\r?\n|$)/);
      const notesHdrIdx = notesHdrMatch?.index ?? -1;
      const notesSplit =
        notesAnchorIdx >= 0 ? notesAnchorIdx : notesHdrIdx >= 0 ? notesHdrIdx : -1;
      const beforeNotes = notesSplit >= 0 ? raw.slice(0, notesSplit) : raw;
      const notesBody =
        notesSplit >= 0
          ? raw
              .slice(notesSplit)
              .replace(/^<!--\s*flownote:notes-start\s*-->\s*/i, "")
              .replace(/^\r?\n?##\s+任务笔记\s*/m, "")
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
        doingStamp?: string;
        doneStamp?: string;
        updStamp?: string;
        creStamp?: string;
      }> = [];

      for (const rawLn of mainBody.split(/\r?\n/)) {
        const trimmedStart = rawLn.trimStart();
        const isDash = trimmedStart.startsWith("- ");
        const isNumbered = !isDash && /^\d+\.\s+/.test(trimmedStart);
        if (!isDash && !isNumbered) continue;
        const indent = this.getLineIndent(rawLn);
        const boxMatch = isDash ? trimmedStart.match(/^-\s*\[([ xX\-~])\]\s*/) : null;
        const idMatch = rawLn.match(/<!--\s*id:([a-zA-Z0-9_-]+)\s*-->/);
        const doingMatch = rawLn.match(/<!--\s*doing:([^>]+?)\s*-->/);
        const doneMatch = rawLn.match(/<!--\s*done:([^>]+?)\s*-->/);
        const updMatch = rawLn.match(/<!--\s*updated:([^>]+?)\s*-->/);
        const creMatch = rawLn.match(/<!--\s*created:([^>]+?)\s*-->/);
        const cleanTxt = (isNumbered
          ? trimmedStart.replace(/^\d+\.\s+/, "")
          : trimmedStart.replace(/^-\s*(\[[ xX\-~]\]\s*)?/, "")
        )
          .replace(/\s*<!--[^>]*-->/g, "")
          .replace(/<[^>]+>/g, "")
          .trim();
        if (!cleanTxt) continue;
        parsedRows.push({
          indent,
          text: cleanTxt,
          lineId: idMatch ? idMatch[1].trim() : "",
          box: boxMatch ? boxMatch[1].toLowerCase() : undefined,
          doingStamp: doingMatch?.[1]?.trim(),
          doneStamp: doneMatch?.[1]?.trim(),
          updStamp: updMatch?.[1]?.trim(),
          creStamp: creMatch?.[1]?.trim()
        });
      }

      const buildAncestorPath = (idx: number): string => {
        const target = parsedRows[idx];
        if (!target || target.indent <= 0) return "";
        const ancestors: string[] = [];
        let needed = target.indent - 1;
        for (let p = idx - 1; p >= 0 && needed >= 0; p--) {
          if (parsedRows[p].indent === needed) {
            ancestors.unshift(parsedRows[p].text);
            needed -= 1;
          }
        }
        return ancestors.join(" › ");
      };

      const buildBreadcrumb = (idx: number, leafOverride?: string): string => {
        const target = parsedRows[idx];
        if (!target) return leafOverride || "";
        const leaf = leafOverride || target.text;
        const anc = buildAncestorPath(idx);
        return anc ? `${anc} › ${leaf}` : leaf;
      };

      const getDayRunInfo = (lineId: string) => {
        if (!lineId) {
          return {
            finalStatus: undefined,
            latestEventMs: 0,
            latestSeq: 0,
            dayAttempts: [] as TaskRunAttempt[],
            dayDeduplicatedRuns: [] as DeduplicatedJobRun[]
          };
        }
        const endRecord=ownership.record(taskRunsLedger.byLine,id,lineId,cutoff)?.[1];
        const rec=endRecord || Object.values(taskRunsLedger.byLine).find(r=>r.lineId===lineId && dayRuns(r,id).dayAttempts.length);
        if (!rec?.attempts?.length) {
          return {
            finalStatus: undefined,
            latestEventMs: 0,
            latestSeq: 0,
            dayAttempts: [] as TaskRunAttempt[],
            dayDeduplicatedRuns: [] as DeduplicatedJobRun[]
          };
        }
        const day=dayRuns(rec,id);
        if(day.dayAttempts.length) return day;
        // A task action can occur today without any new scheduler observation. Carry
        // the prior job status as context, never as a new event or submission.
        const priorDates=rec.attempts.flatMap(a=>[a.occurredDate,...(a.statusHistory||[]).map(e=>e.occurredDate||e.ts?.slice(0,10)||"")]).filter(d=>d && d<date).sort();
        const prior=priorDates.length ? resolveDayEndRunStatus(rec.attempts,priorDates.at(-1)!) : undefined;
        return {...day,priorJob:prior?.dayAttempts.filter(a=>a.jobId).at(-1)};
      };

      const extractStampYmd = (s?: string): string | undefined => {
        if (!s) return undefined;
        const trimmed = s.trim();
        const mFull = trimmed.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
        if (mFull) {
          return `${mFull[1]}-${mFull[2].padStart(2, "0")}-${mFull[3].padStart(2, "0")}`;
        }
        const mShort = trimmed.match(/^(\d{1,2})\.(\d{1,2})(?:\s|$)/);
        if (mShort) {
          return `${date.slice(0, 4)}-${mShort[1].padStart(2, "0")}-${mShort[2].padStart(2, "0")}`;
        }
        return undefined;
      };

      const getLiveRowState = (rowIdx: number): "done" | "doing" | "todo" | undefined => {
        if (rowIdx < 0) return undefined;
        const b = parsedRows[rowIdx]?.box;
        if (b === "x") return "done";
        if (b === "-" || b === "~") return "doing";
        return "todo";
      };

      const resolveDayEndCheckState = (
        lid: string,
        rowIdx: number
      ): {
        checked: boolean | undefined;
        known: boolean;
        state?: "done" | "doing" | "todo";
        liveState?: "done" | "doing" | "todo";
      } => {
        const liveState = getLiveRowState(rowIdx);
        const row = rowIdx >= 0 ? parsedRows[rowIdx] : undefined;
        const doneYmd = extractStampYmd(row?.doneStamp);
        const doingYmd = extractStampYmd(row?.doingStamp);

        if (lid) {
          const datedEntries: Array<{ d: string; fp: any }> = [];
          for (const [dKey, bucket] of Object.entries(fpMap)) {
            if (!DATE_RE.test(dKey) || !bucket || typeof bucket !== "object") continue;
            const fpItem = (bucket as Record<string, any>)[id]?.items?.[lid];
            if (fpItem && typeof fpItem === "object") {
              datedEntries.push({ d: dKey, fp: fpItem });
            }
          }
          datedEntries.sort((a, b) => a.d.localeCompare(b.d));
          const leEntries = datedEntries.filter((e) => e.d <= date);
          const gtEntries = datedEntries.filter((e) => e.d > date);

          if (leEntries.length > 0) {
            const lastLe = leEntries[leEntries.length - 1];
            let st: "done" | "doing" | "todo" =
              lastLe.fp.state === "done"
                ? "done"
                : lastLe.fp.state === "doing"
                  ? "doing"
                  : "todo";
            if (row?.box === "x" && doneYmd && doneYmd > lastLe.d && doneYmd <= date) {
              st = "done";
            }
            return { checked: st === "done", known: true, state: st, liveState };
          }

          if (gtEntries.length > 0) {
            const base = gtEntries[0].fp.baselineState;
            if (base === "done") return { checked: true, known: true, state: "done", liveState };
            if (base === "doing") return { checked: false, known: true, state: "doing", liveState };
            return { checked: false, known: true, state: "todo", liveState };
          }
        }

        if (!row) {
          return { checked: undefined, known: false, liveState };
        }
        if (row.box === "x") {
          if (doneYmd) {
            if (doneYmd <= date) {
              return { checked: true, known: true, state: "done", liveState };
            }
            const priorSt: "doing" | "todo" =
              doingYmd && doingYmd <= date ? "doing" : "todo";
            return { checked: false, known: true, state: priorSt, liveState };
          }
          if (matchesStamp(row.updStamp)) {
            return { checked: true, known: true, state: "done", liveState };
          }
          // Snapshot-only [x] with no completion date or footprint history: historical check as of `date` is unknown
          return { checked: undefined, known: false, liveState };
        }
        const st: "doing" | "todo" =
          (row.box === "-" || row.box === "~") && (!doingYmd || doingYmd <= date)
            ? "doing"
            : "todo";
        return { checked: false, known: true, state: st, liveState };
      };

      const buildItemRunExtras = (
        userChecked: boolean | undefined,
        dayRunInfo: ReturnType<typeof getDayRunInfo>,
        leafText?: string,
        metaOpts?: {
          historicalCheckKnown?: boolean;
          currentLiveState?: "done" | "doing" | "todo";
          effectiveState?: "done" | "doing" | "todo";
        }
      ) => {
        const liveDiffMeta = {
          ...(metaOpts?.historicalCheckKnown === false ? { historicalCheckKnown: false } : {}),
          ...(metaOpts?.currentLiveState &&
          (metaOpts.historicalCheckKnown === false ||
            metaOpts.currentLiveState !== metaOpts.effectiveState)
            ? { currentLiveState: metaOpts.currentLiveState }
            : {})
        };
        // Filter out non-receipt ui_click attempts whose jobId came from an excluded number (--dependency, unit, URL)
        const effectiveDayAttempts = dayRunInfo.dayAttempts.filter(
          (a) => !(a.jobId && excludedNumber(leafText || "", a.jobId) && !hasIndependentRunEvidence(a))
        );
        if (effectiveDayAttempts.length === 0) {
          const prior="priorJob" in dayRunInfo ? dayRunInfo.priorJob : undefined;
          if(prior?.jobId && !excludedNumber(leafText||"",prior.jobId) && !jobMismatch(leafText||"",prior.jobId)){
            return {userChecked,taskStatus:userChecked?"succeeded" as const:undefined,jobStatus:prior.status,hasIndependentReceipt:prior.hasIndependentReceipt ?? hasIndependentRunEvidence(prior),runStatus:prior.status,artifactStatus:prior.artifactStatus,
              priorJobStatusDate:prior.occurredDate,succeededJobCount:0,...liveDiffMeta};
          }
          if (userChecked !== true) {
            return {
              ...(userChecked === false ? { userChecked: false } : {}),
              ...liveDiffMeta
            };
          }
          const recon = reconcileLineStatus({
            userChecked: true,
            deduplicatedRuns: [],
            leafText
          });
          return recon.statusConflict
            ? {
                userChecked: true,
                statusConflict: true,
                ...(recon.reviewCodes ? { reviewCodes: recon.reviewCodes } : {}),
                ...(recon.reviewHint ? { reviewHint: recon.reviewHint } : {}),
                ...liveDiffMeta
              }
            : { userChecked: true, ...liveDiffMeta };
        }
        const effectiveDedup =
          effectiveDayAttempts.length === dayRunInfo.dayAttempts.length
            ? dayRunInfo.dayDeduplicatedRuns
            : deduplicateLineRuns(effectiveDayAttempts);
        const recon = reconcileLineStatus({
          userChecked,
          deduplicatedRuns: effectiveDedup,
          leafText
        });
        return {
          ...(effectiveDayAttempts.some(a=>a.jobId)?{taskStatus:userChecked?"succeeded" as const:undefined,jobStatus:effectiveDayAttempts.filter(a=>a.jobId).at(-1)!.status,hasIndependentReceipt:effectiveDayAttempts.filter(a=>a.jobId).at(-1)!.hasIndependentReceipt ?? hasIndependentRunEvidence(effectiveDayAttempts.filter(a=>a.jobId).at(-1)!)}:{}),
          runs: effectiveDayAttempts.map((a) =>
            excludedNumber(leafText || "", a.jobId) ? { ...a, jobId: undefined } : a
          ),
          deduplicatedRuns: effectiveDedup,
          ...(recon.userChecked !== undefined ? { userChecked: recon.userChecked } : {}),
          ...liveDiffMeta,
          ...(recon.runStatus ? { runStatus: recon.runStatus } : {}),
          ...(recon.artifactStatus ? { artifactStatus: recon.artifactStatus } : {}),
          succeededJobCount: recon.succeededJobCount,
          ...(recon.statusConflict ? { statusConflict: true } : {}),
          ...(recon.reviewCodes ? { reviewCodes: recon.reviewCodes } : {}),
          ...(recon.reviewHint ? { reviewHint: recon.reviewHint } : {}),
          ...(recon.durationKnown !== undefined ? { durationKnown: recon.durationKnown } : {}),
          ...(recon.durationMinutes !== undefined ? { durationMinutes: recon.durationMinutes } : {}),
          ...(recon.durationDisplay ? { durationDisplay: recon.durationDisplay } : {})
        };
      };

      const persisted = dayBucket[id];
      const items: ProjectDayFootprintSummary["items"] = [];
      const coveredIds = new Set<string>();

      if (persisted?.items && typeof persisted.items === "object") {
        for (const fp of Object.values<any>(persisted.items)) {
          if (!fp || !fp.lineId) continue;
          const lid = String(fp.lineId);
          coveredIds.add(lid);
          const rowIdx = parsedRows.findIndex((r) => r.lineId === lid);
          const liveLabel = rowIdx >= 0 ? buildBreadcrumb(rowIdx) : "";

          // Strictly preserve the historical snapshot recorded at event time;
          // only fall back to the live breadcrumb if a legacy snapshot lacks label text.
          const savedLeaf = typeof fp.leafText === "string" ? fp.leafText.trim() : "";
          const savedAnc = typeof fp.ancestorPath === "string" ? fp.ancestorPath.trim() : "";
          const savedLabel = typeof fp.label === "string" ? fp.label.trim() : "";
          const snapshotLabel =
            savedLabel ||
            (savedAnc && savedLeaf ? `${savedAnc} › ${savedLeaf}` : savedLeaf) ||
            liveLabel;
          if (!snapshotLabel) continue;

          const currentLabel =
            liveLabel && liveLabel !== snapshotLabel ? liveLabel : undefined;

          const savedCreStamp = typeof fp.createdAt === "string" ? fp.createdAt.trim() : "";
          const liveCreStamp = rowIdx >= 0 ? (parsedRows[rowIdx]?.creStamp?.trim() ?? "") : "";
          const indexedCreStamp =
            digestIndex.lineCreatedAt[`${id}:${lid}`]?.trim() ?? "";
          const effectiveCreStamp = savedCreStamp || liveCreStamp || indexedCreStamp;
          const createdYmd = extractStampYmd(effectiveCreStamp) ?? null;
          const isReentered =
            typeof fp.isReentered === "boolean"
              ? fp.isReentered
              : Boolean(fp.baselineState === "absent" && createdYmd && createdYmd < date);
          const dayRunInfo = getDayRunInfo(lid);

          let effectiveState: "done" | "doing" | "todo" =
            fp.state === "done" ? "done" : fp.state === "doing" ? "doing" : "todo";
          const fpUpdatedMs = Number.isFinite(fp.updatedAtMs) ? Number(fp.updatedAtMs) : 0;
          // Reconcile same-minute / day-end resets (e.g. #612 running -> not_started at 16:47)
          if (
            dayRunInfo.finalStatus === "not_started" &&
            effectiveState === "doing" &&
            (fpUpdatedMs === 0 || dayRunInfo.latestEventMs >= fpUpdatedMs)
          ) {
            effectiveState = "todo";
          }
          const checkInfo = resolveDayEndCheckState(lid, rowIdx);
          if (checkInfo.known && checkInfo.state === "done" && dayRunInfo.finalStatus !== "not_started") {
            effectiveState = "done";
          }
          const userChecked = effectiveState === "done";
          const runExtras = buildItemRunExtras(userChecked, dayRunInfo, savedLeaf || snapshotLabel, {
            historicalCheckKnown: true,
            currentLiveState: checkInfo.liveState,
            effectiveState
          });

          items.push({
            lineId: lid,
            state: effectiveState,
            isNewlyAdded: fp.baselineState === "absent" && !isReentered,
            ...(isReentered ? { isReentered: true } : {}),
            ...(fp.textEdited && effectiveState === "todo" ? { textEdited: true } : {}),
            ...(effectiveCreStamp ? { createdAt: effectiveCreStamp } : {}),
            label: snapshotLabel,
            ...(savedLeaf ? { leafText: savedLeaf } : {}),
            ...(savedAnc ? { ancestorPath: savedAnc } : {}),
            ...(currentLabel ? { currentLabel } : {}),
            ts: String(fp.ts || date),
            tsSource: "event",
            ...runExtras
          });
        }
      }

      parsedRows.forEach((row, idx) => {
        const historicOwner=ownership.historicalOwner(id,row.lineId,cutoff);
        if(historicOwner!==id) return;
        if (row.lineId && (coveredIds.has(row.lineId)||persisted?.netZeroLineIds?.[row.lineId])) return;
        const historicalLeaf = this.resolveHistoricalLineText(taskRunsLedger, id, row.lineId, date);
        const liveLabel = buildBreadcrumb(idx);
        const label = historicalLeaf ? buildBreadcrumb(idx, historicalLeaf) : liveLabel;
        const anc = buildAncestorPath(idx);
        const currentLabel = historicalLeaf && liveLabel !== label ? liveLabel : undefined;
        const dayRunInfo = getDayRunInfo(row.lineId);
        const liveState = getLiveRowState(idx);

        if (row.box === "x") {
          // Strict completion date check: if `doneStamp` exists, NEVER fall back to `updStamp`!
          const matchedDone = row.doneStamp
            ? matchesStamp(row.doneStamp)
            : matchesStamp(row.updStamp);
          if (matchedDone) {
            const hasExactDone = Boolean(row.doneStamp);
            if (row.lineId) coveredIds.add(row.lineId);
            const runExtras = buildItemRunExtras(true, dayRunInfo, historicalLeaf || row.text, {
              historicalCheckKnown: true,
              currentLiveState: liveState,
              effectiveState: "done"
            });
            items.push({
              lineId: row.lineId,
              state: "done",
              isNewlyAdded: false,
              label,
              ...(historicalLeaf ? { leafText: historicalLeaf } : {}),
              ...(anc ? { ancestorPath: anc } : {}),
              ...(currentLabel ? { currentLabel } : {}),
              ts: (row.doneStamp ? row.doneStamp : row.updStamp) || date,
              tsSource: hasExactDone ? "done" : "updated",
              ...(!hasExactDone ? { isFallbackTs: true } : {}),
              ...runExtras
            });
          }
        } else if (row.box === "-" || row.box === "~") {
          const effDoingStamp = row.doingStamp || row.updStamp || row.creStamp;
          if (matchesStamp(effDoingStamp)) {
            const tsSource: FootprintTsSource = row.doingStamp
              ? "doing"
              : row.updStamp
                ? "updated"
                : "created";
            if (row.lineId) coveredIds.add(row.lineId);
            const effState: "doing" | "todo" =
              dayRunInfo.finalStatus === "not_started" ? "todo" : "doing";
            const runExtras = buildItemRunExtras(false, dayRunInfo, historicalLeaf || row.text, {
              historicalCheckKnown: true,
              currentLiveState: liveState,
              effectiveState: effState
            });
            items.push({
              lineId: row.lineId,
              state: effState,
              isNewlyAdded: false,
              label,
              ...(historicalLeaf ? { leafText: historicalLeaf } : {}),
              ...(anc ? { ancestorPath: anc } : {}),
              ...(currentLabel ? { currentLabel } : {}),
              ts: effDoingStamp || date,
              tsSource,
              ...(tsSource !== "doing" ? { isFallbackTs: true } : {}),
              ...runExtras
            });
          }
        } else if (matchesStamp(row.creStamp) && !matchesStamp(meta.createdAt)) {
          if (row.lineId) coveredIds.add(row.lineId);
          const runExtras = buildItemRunExtras(false, dayRunInfo, historicalLeaf || row.text, {
            historicalCheckKnown: true,
            currentLiveState: liveState,
            effectiveState: "todo"
          });
          items.push({
            lineId: row.lineId,
            state: "todo",
            isNewlyAdded: true,
            label,
            ...(historicalLeaf ? { leafText: historicalLeaf } : {}),
            ...(anc ? { ancestorPath: anc } : {}),
            ...(currentLabel ? { currentLabel } : {}),
            ts: row.creStamp || date,
            tsSource: "created",
            ...runExtras
          });
        }
      });

      // Surface lines that had recorded task run attempts on `date` even if the live line's
      // doing/done timestamp belongs to an earlier/later date (e.g. failure + resubmission on Dec 11).
      for (const rec of Object.values(taskRunsLedger.byLine)) {
        if (coveredIds.has(rec.lineId)) continue;
        const dayRunInfo = dayRuns(rec,id);
        if (dayRunInfo.dayAttempts.length === 0) continue;
        if(persisted?.netZeroLineIds?.[rec.lineId]&&!dayRunInfo.dayAttempts.some(hasIndependentRunEvidence))continue;
        const rowIdx = parsedRows.findIndex((r) => r.lineId === rec.lineId);
        const historicalLeaf = this.resolveHistoricalLineText(taskRunsLedger, id, rec.lineId, date);
        const leafForCheck =
          historicalLeaf ||
          (rowIdx >= 0
            ? parsedRows[rowIdx].text
            : dayRunInfo.dayAttempts[dayRunInfo.dayAttempts.length - 1].sourceText || "");
        const effectiveAttempts = dayRunInfo.dayAttempts.filter(
          (a) => !(a.jobId && excludedNumber(leafForCheck, a.jobId) && !hasIndependentRunEvidence(a))
        );
        if (effectiveAttempts.length === 0) continue;
        coveredIds.add(rec.lineId);
        const liveLabel = rowIdx >= 0 ? buildBreadcrumb(rowIdx) : "";
        const label =
          (rowIdx >= 0
            ? historicalLeaf
                ? buildBreadcrumb(rowIdx, historicalLeaf)
                : liveLabel
            : historicalLeaf ||
              effectiveAttempts[effectiveAttempts.length - 1].sourceText ||
              rec.lineId) || rec.lineId;
        const latestRun = effectiveAttempts[effectiveAttempts.length - 1];
        const finalRunStatus = dayRunInfo.finalStatus ?? latestRun.status;
        const checkInfo = resolveDayEndCheckState(rec.lineId, rowIdx);
        const inferredState: "done" | "doing" | "todo" =
          finalRunStatus === "not_started" || finalRunStatus === "canceled"
            ? "todo"
            : checkInfo.checked === true
              ? "done"
              : finalRunStatus === "succeeded"
                ? "done"
                : "doing";
        const runExtras =
          rowIdx < 0 && ownership.owner(rec.projectId,rec.lineId)===id
            ? {
                runs: effectiveAttempts,
                statusConflict: true,
                reviewCodes: ["unmatched_historical_line" as const],
                reviewHint: normalizeReviewHint(["历史行未匹配，保留原记录，暂不计入"]),
                succeededJobCount: 0
              }
            : buildItemRunExtras(
                checkInfo.checked,
                dayRunInfo,
                historicalLeaf || parsedRows[rowIdx]?.text || label,
                {
                  historicalCheckKnown: checkInfo.known,
                  currentLiveState: checkInfo.liveState,
                  effectiveState: inferredState
                }
              );
        items.push({
          lineId: rec.lineId,
          state: inferredState,
          isNewlyAdded: false,
          label,
          ...(liveLabel && liveLabel !== label ? { currentLabel: liveLabel } : {}),
          ts: latestRun.startedAt || latestRun.endedAt || date,
          tsSource: "event",
          ...runExtras
        });
      }

      const logsToday: string[] = [];
      for (const rawLn of logBody.split(/\r?\n/)) {
        const m = rawLn.trim().match(/^-\s*`([^`]+)`\s*(.+)$/);
        if (m && matchesStamp(m[1])) {
          logsToday.push(`${m[1]} ${m[2].trim()}`);
        }
      }

      let noteUpdate: { ts: string; heading?: string; source?: "event" | "dated_heading" } | undefined;
      if (persisted?.noteUpdate && typeof persisted.noteUpdate === "object") {
        noteUpdate = {
          ts: String(persisted.noteUpdate.ts || date),
          ...(persisted.noteUpdate.heading ? { heading: String(persisted.noteUpdate.heading) } : {}),
          source: "event"
        };
      } else if (notesBody) {
        // Shared strict date-heading parser (rejects bare chapter numbers like 3.1, 4.4, 3.1.2)
        const refYmd = fileMtimeYmd >= date ? fileMtimeYmd : date;
        const headingMap = extractDatedNoteHeadings(notesBody, {
          refYmd,
          projectCreatedYmd
        });
        const matchedHeading = headingMap.get(date);
        if (matchedHeading) {
          noteUpdate = {
            ts: matchedHeading.hhmm ? `${date} ${matchedHeading.hhmm}` : date,
            heading: matchedHeading.heading,
            source: "dated_heading"
          };
        }
      }

      if (items.length > 0 || logsToday.length > 0 || noteUpdate) {
        const snapshotProjectTitle =
          typeof persisted?.projectTitle === "string" && persisted.projectTitle.trim()
            ? persisted.projectTitle.trim()
            : title;
        summaries.push({
          projectId: id,
          projectTitle: snapshotProjectTitle,
          ...(snapshotProjectTitle !== title ? { currentProjectTitle: title } : {}),
          archived,
          ...(meta.topicId && parentTopic
            ? {
                topicId: meta.topicId,
                topicTitle: parentTopic.title,
                ...(parentTopic.color ? { topicColor: parentTopic.color } : {})
              }
            : {}),
          items,
          logsToday,
          ...(noteUpdate ? { noteUpdate } : {})
        });
      }
    }

    return summaries;
  }

  private readDailyNoteSavedAt(date: string): string | undefined {
    try {
      const settingsPath = path.join(this.metaDir, "settings.json");
      if (!fs.existsSync(settingsPath)) return undefined;
      const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
      const map = parsed?.dailyNoteSavedAt;
      if (map && typeof map === "object" && typeof map[date] === "string" && map[date].trim()) {
        return map[date].trim();
      }
    } catch {
      // ignore malformed settings.json
    }
    return undefined;
  }

  private computeDailyNoteCutoffMeta(
    date: string,
    dailyNote: string | undefined,
    fileMtimeMs: number,
    projectFootprints: ProjectDayFootprintSummary[]
  ): { dailyNoteUpdatedAt?: string; hasFootprintsAfterDailyNote?: boolean } {
    if (!dailyNote || !dailyNote.trim()) return {};
    const savedStamp = this.readDailyNoteSavedAt(date);
    const savedMs = savedStamp ? this.parseFootprintStampMs(savedStamp, date) : 0;
    const cutoffMs = savedMs > 0 ? savedMs : fileMtimeMs;
    if (cutoffMs <= 0) return {};

    let maxFpMs = 0;
    for (const fp of projectFootprints) {
      for (const it of fp.items) {
        // Pure line-edit fallback timestamps (`updated`) are not real progress events
        // and must not falsely trigger post-cutoff reminders.
        if (it.isFallbackTs && it.tsSource === "updated") continue;
        const ms = this.parseFootprintStampMs(it.ts, date);
        if (ms > maxFpMs) maxFpMs = ms;
      }
      for (const lg of fp.logsToday) {
        const ms = this.parseFootprintStampMs(lg, date);
        if (ms > maxFpMs) maxFpMs = ms;
      }
      if (fp.noteUpdate?.ts) {
        const ms = this.parseFootprintStampMs(fp.noteUpdate.ts, date);
        if (ms > maxFpMs) maxFpMs = ms;
      }
    }

    return {
      dailyNoteUpdatedAt: new Date(cutoffMs).toISOString(),
      hasFootprintsAfterDailyNote: maxFpMs > cutoffMs
    };
  }

  public getDayFull(date: string): DailyNote {
    const base = this.getNoteByDate(date);
    const projectFootprints = this.getDayProjectFootprints(date);
    const filePath = this.notePath(date);
    const fileMtimeMs = fs.existsSync(filePath) ? fs.statSync(filePath).mtimeMs : 0;
    const cutoffMeta = this.computeDailyNoteCutoffMeta(
      date,
      base.dailyNote,
      fileMtimeMs,
      projectFootprints
    );
    return {
      ...base,
      ...cutoffMeta,
      ...(projectFootprints.length > 0 ? { projectFootprints } : {})
    };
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

  private parseFootprintStampMs(stamp: string | undefined, fallbackDate: string): number {
    if (!stamp) return 0;
    const rawTrim = stamp.trim();
    // Respect explicit ISO timezone suffixes (e.g. "2026-12-07T09:13:00Z" or "+08:00")
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(rawTrim)) {
      const parsedUtc = Date.parse(rawTrim);
      if (Number.isFinite(parsedUtc)) return parsedUtc;
    }
    const s = rawTrim.replace("T", " ");
    const fullMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (fullMatch) {
      const y = Number(fullMatch[1]);
      const m = Number(fullMatch[2]) - 1;
      const d = Number(fullMatch[3]);
      const hh = fullMatch[4] !== undefined ? Number(fullMatch[4]) : 0;
      const mm = fullMatch[5] !== undefined ? Number(fullMatch[5]) : 0;
      const ss = fullMatch[6] !== undefined ? Number(fullMatch[6]) : 0;
      return new Date(y, m, d, hh, mm, ss, 0).getTime();
    }
    const mdMatch = s.match(/^(\d{1,2})\.(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (mdMatch && DATE_RE.test(fallbackDate)) {
      const y = Number(fallbackDate.slice(0, 4));
      const m = Number(mdMatch[1]) - 1;
      const d = Number(mdMatch[2]);
      const hh = mdMatch[3] !== undefined ? Number(mdMatch[3]) : 0;
      const mm = mdMatch[4] !== undefined ? Number(mdMatch[4]) : 0;
      return new Date(y, m, d, hh, mm, 0, 0).getTime();
    }
    return 0;
  }

  public getChangesReportSince(
    sinceIso: string,
    opts?: { includeArchived?: boolean; cursor?: string }
  ): ChangesReport {
    this.ensureDirs();
    const parsedCursor = (() => {
      const rawCur = (opts?.cursor || "").trim();
      if (!rawCur) return null;
      const m = rawCur.match(/^v1:(\d+(?:\.\d+)?):(\d+)$/);
      if (!m) {
        throw new Error(`Invalid cursor "${rawCur}". Expected format "v1:<epochMs>:<seq>".`);
      }
      return { ms: Number(m[1]), seq: Number(m[2]) };
    })();

    const rawSinceMs = sinceIso ? Date.parse(sinceIso) : parsedCursor ? parsedCursor.ms : NaN;
    if (!Number.isFinite(rawSinceMs)) {
      throw new Error(`Invalid ISO timestamp "${sinceIso}". Expected e.g. "2026-11-25T00:00:00+08:00".`);
    }
    const sinceMs = parsedCursor ? Math.max(rawSinceMs, parsedCursor.ms) : rawSinceMs;
    const sinceYmd = formatYMD(new Date(sinceMs));
    const nowMs = this.getNow().getTime();
    const includeArchived = opts?.includeArchived ?? true;
    const allMigrations = this.getMigrations();

    const migrationsSince = allMigrations.filter((m) =>
      parsedCursor ? m.epochMs > parsedCursor.ms : m.epochMs >= sinceMs
    );
    const deletedItems = this.getDeletionsSince(parsedCursor ? parsedCursor.ms + 1 : sinceMs);
    const entries: ChangedFileEntry[] = [];

    const passesWindow = (ms: number, seq?: number): boolean => {
      if (!parsedCursor) return ms >= sinceMs;
      if (seq !== undefined && seq > parsedCursor.seq) return true;
      return ms > parsedCursor.ms;
    };

    const classifyEventChangeReason = (
      changeType: "added" | "revised" | "retracted",
      eventDate: string,
      recordedAtMs: number
    ): EventChangeReason => {
      if (changeType === "retracted") return "retracted";
      const recYmd = formatYMD(new Date(recordedAtMs));
      if (changeType === "added") {
        return recYmd > eventDate ? "backfill" : "today_new";
      }
      return recYmd > eventDate ? "historical_revision" : "same_day_edit";
    };

    // Asset state ledger for detecting deleted/missing assets even when Markdown text wasn't edited
    const prevAssetIndex = this.loadAssetIndex();
    const nextAssetIndex: Record<string, any> = { ...prevAssetIndex };
    let assetIndexDirty = false;

    const evaluateAssets = (assets: AssetVerification[], noteMtimeMs: number) => {
      let modifiedChanged = false;
      let missingChanged = false;
      let maxAssetMs = 0;

      for (const a of assets) {
        const prev = prevAssetIndex[a.path];
        if (a.exists && a.readable) {
          const shaChanged = Boolean(
            prev &&
              prev.exists &&
              prev.readable &&
              prev.sha256 &&
              a.sha256 &&
              prev.sha256 !== a.sha256
          );
          const restoredTransition = Boolean(prev && (!prev.exists || !prev.readable));

          const contentChangedAtMs: number | undefined = shaChanged
            ? Math.max(nowMs, a.mtimeMs ?? 0)
            : Number.isFinite(prev?.contentChangedAtMs)
              ? Number(prev.contentChangedAtMs)
              : undefined;
          const restoredAtMs: number | undefined = restoredTransition
            ? Math.max(nowMs, a.mtimeMs ?? 0)
            : Number.isFinite(prev?.restoredAtMs)
              ? Number(prev.restoredAtMs)
              : undefined;

          const mtimeHit = (a.mtimeMs ?? 0) >= sinceMs;
          const contentHit = contentChangedAtMs !== undefined && contentChangedAtMs >= sinceMs;
          const restoredHit = restoredAtMs !== undefined && restoredAtMs >= sinceMs;

          if (mtimeHit || contentHit || restoredHit) {
            modifiedChanged = true;
            if (mtimeHit) maxAssetMs = Math.max(maxAssetMs, a.mtimeMs ?? nowMs);
            if (contentHit) maxAssetMs = Math.max(maxAssetMs, contentChangedAtMs!);
            if (restoredHit) maxAssetMs = Math.max(maxAssetMs, restoredAtMs!);
          }
          if (
            !prev ||
            !prev.exists ||
            !prev.readable ||
            prev.sha256 !== a.sha256 ||
            prev.mtimeMs !== a.mtimeMs ||
            shaChanged ||
            restoredTransition
          ) {
            nextAssetIndex[a.path] = {
              exists: true,
              readable: true,
              sizeBytes: a.sizeBytes,
              sha256: a.sha256,
              mtimeMs: a.mtimeMs,
              ...(contentChangedAtMs !== undefined ? { contentChangedAtMs } : {}),
              ...(restoredAtMs !== undefined ? { restoredAtMs } : {}),
              seenAtMs: nowMs
            };
            assetIndexDirty = true;
          }
        } else {
          const dirMs = this.nearestExistingDirMtimeMs(a.path);
          if (prev && prev.exists && prev.readable) {
            // Confirmed existing -> missing/unreadable transition!
            const missingSinceMs = Math.max(nowMs, dirMs);
            nextAssetIndex[a.path] = {
              exists: a.exists,
              readable: a.readable,
              deletedTransition: true,
              missingSinceMs,
              seenAtMs: nowMs
            };
            assetIndexDirty = true;
            if (missingSinceMs >= sinceMs) {
              missingChanged = true;
              maxAssetMs = Math.max(maxAssetMs, missingSinceMs);
            }
          } else if (prev && prev.deletedTransition && Number.isFinite(prev.missingSinceMs)) {
            const missingSinceMs = Number(prev.missingSinceMs);
            if (missingSinceMs >= sinceMs) {
              missingChanged = true;
              maxAssetMs = Math.max(maxAssetMs, missingSinceMs);
            }
          } else if (!prev && dirMs >= sinceMs && dirMs > noteMtimeMs) {
            // Cold-start first scan: parent directory was modified after `sinceMs` and after `noteMtimeMs`
            nextAssetIndex[a.path] = {
              exists: a.exists,
              readable: a.readable,
              deletedTransition: true,
              missingSinceMs: dirMs,
              seenAtMs: nowMs
            };
            assetIndexDirty = true;
            missingChanged = true;
            maxAssetMs = Math.max(maxAssetMs, dirMs);
          } else if (!prev) {
            nextAssetIndex[a.path] = {
              exists: a.exists,
              readable: a.readable,
              deletedTransition: false,
              seenAtMs: nowMs
            };
            assetIndexDirty = true;
          }
        }
      }

      return { modifiedChanged, missingChanged, maxAssetMs };
    };

    // Inspect `.flownote/footprints.json` so footprint-only updates trigger daily incremental entries
    const fpMap = this.loadFootprintsMap();
    const fpFileMtimeMs = fs.existsSync(this.footprintsPath)
      ? fs.statSync(this.footprintsPath).mtimeMs
      : 0;

    const getDayFootprintMs = (date: string): number => {
      const bucket = fpMap[date];
      if (!bucket || typeof bucket !== "object") return 0;
      let maxMs = 0;
      let hasExplicitMs = false;
      for (const projEntry of Object.values<any>(bucket)) {
        if (!projEntry || typeof projEntry !== "object") continue;
        if (Number.isFinite(projEntry.updatedAtMs)) {
          hasExplicitMs = true;
          maxMs = Math.max(maxMs, Number(projEntry.updatedAtMs));
        }
        if (projEntry.noteUpdate && typeof projEntry.noteUpdate === "object") {
          if (Number.isFinite(projEntry.noteUpdate.updatedAtMs)) {
            hasExplicitMs = true;
            maxMs = Math.max(maxMs, Number(projEntry.noteUpdate.updatedAtMs));
          } else {
            const pMs = this.parseFootprintStampMs(projEntry.noteUpdate.ts, date);
            maxMs = Math.max(maxMs, pMs);
          }
        }
        if (projEntry.items && typeof projEntry.items === "object") {
          for (const it of Object.values<any>(projEntry.items)) {
            if (!it || typeof it !== "object") continue;
            if (Number.isFinite(it.updatedAtMs)) {
              hasExplicitMs = true;
              maxMs = Math.max(maxMs, Number(it.updatedAtMs));
            } else {
              const pMs = this.parseFootprintStampMs(it.ts, date);
              maxMs = Math.max(maxMs, pMs);
            }
          }
        }
      }
      // For legacy/hand-written footprints.json entries lacking millisecond `updatedAtMs`,
      // only credit `fpFileMtimeMs` when there is no earlier explicit HH:mm timestamp strictly before `sinceMs`
      if (
        !hasExplicitMs &&
        fpFileMtimeMs >= sinceMs &&
        (maxMs === 0 ? date >= sinceYmd : maxMs + 60_000 >= sinceMs)
      ) {
        maxMs = Math.max(maxMs, fpFileMtimeMs);
      }
      return maxMs;
    };

    // Scan projects first so we also know if any modified project produced fallback footprints or backfilled old dates
    const taskRunsLedger = this.loadTaskRunsLedger();
    const projectFootprintTouchedDates = new Map<string, { ms: number; seq: number }>();
    const projectFootprintEventDeltasByDate = new Map<string, DailyEventDelta[]>();
    const footprintClearedDates = new Set<string>();
    const EMPTY_FOOTPRINT_DIGEST = sha256Hex("__empty__");
    const prevDigestIndex = this.loadFootprintDigestIndex();
    const nextDigestIndex = {
      schemaVersion: 3,
      lastSeq: prevDigestIndex.lastSeq || 0,
      byProjectDate: { ...prevDigestIndex.byProjectDate },
      projectsSeen: { ...prevDigestIndex.projectsSeen },
      projectFileMeta: { ...prevDigestIndex.projectFileMeta },
      dailyFileMeta: { ...prevDigestIndex.dailyFileMeta },
      lineCreatedAt: { ...prevDigestIndex.lineCreatedAt }
    };
    const allocSeq = (): number => {
      nextDigestIndex.lastSeq += 1;
      return nextDigestIndex.lastSeq;
    };
    let maxReturnedMs = parsedCursor ? parsedCursor.ms : 0;
    const noteReturnedMs = (ms: number) => {
      if (Number.isFinite(ms) && ms > maxReturnedMs) maxReturnedMs = ms;
    };
    const markTouchedDate = (d: string, ms: number, seq = 0) => {
      const prev = projectFootprintTouchedDates.get(d);
      if (!prev) {
        projectFootprintTouchedDates.set(d, { ms, seq });
      } else {
        projectFootprintTouchedDates.set(d, {
          ms: Math.max(prev.ms, ms),
          seq: Math.max(prev.seq, seq)
        });
      }
    };
    let digestIndexDirty = false;
    // If migrating from an older index file (schema < 3), persist the upgraded schema v3 index cleanly
    if (fs.existsSync(this.footprintDigestIndexPath)) {
      try {
        const rawIdx = JSON.parse(fs.readFileSync(this.footprintDigestIndexPath, "utf8"));
        if (rawIdx?.schemaVersion !== 3) {
          digestIndexDirty = true;
        }
      } catch {
        digestIndexDirty = true;
      }
    }

    const pushDailyDelta = (date: string, delta: DailyEventDelta) => {
      let arr = projectFootprintEventDeltasByDate.get(date);
      if (!arr) {
        arr = [];
        projectFootprintEventDeltasByDate.set(date, arr);
      }
      arr.push(delta);
    };

    const extractStampYmdAndHm = (
      stamp: string | undefined
    ): { ymd: string; hhmm: string; normalized: string } | null => {
      if (!stamp) return null;
      const s = stamp.trim().replace("T", " ");
      const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2}))?/);
      if (!m || !DATE_RE.test(m[1])) return null;
      const hhmm = m[2] ? m[2].padStart(5, "0") : "";
      return { ymd: m[1], hhmm, normalized: hhmm ? `${m[1]} ${hhmm}` : m[1] };
    };

    const outlineLookup = this.buildOutlineLineLookup();
    const ownership=taskRunOwnership(allMigrations,outlineLookup);
    const boardLinkResolver = this.createBoardLinkResolver(outlineLookup);

    for (const f of fs.readdirSync(this.projectsDir).filter((name) => name.endsWith(".md"))) {
      const id = f.slice(0, -3);
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) continue;
      const fullPath = path.join(this.projectsDir, f);
      const stat = fs.statSync(fullPath);
      const raw = fs.readFileSync(fullPath, "utf8");
      const meta = parseProjectMetaFlags(raw);
      if (!includeArchived && meta.archived) continue;

      const parsedBoard = parseProjectBoard(raw, id);
      const rawWithoutBoard = parsedBoard.strippedBody;
      const nonBoardComparable = rawWithoutBoard.replace(
        /^<!--\s*project-meta:[^\n]*?-->/m,
        (metaComment) =>
          metaComment
            .replace(/\s+updated=[^\s>]*(?=\s|-->)/g, "")
            .replace(/\s+-->/, "-->")
            .replace(/\s+/g, " ")
      );
      const nonBoardSha = sha256Hex(nonBoardComparable);

      const notesAnchorIdx = rawWithoutBoard.indexOf("<!-- flownote:notes-start -->");
      const notesHdrMatch = rawWithoutBoard.match(/\r?\n##\s+任务笔记(?:\r?\n|$)/);
      const notesHdrIdx = notesHdrMatch?.index ?? -1;
      const notesSplit =
        notesAnchorIdx >= 0 ? notesAnchorIdx : notesHdrIdx >= 0 ? notesHdrIdx : -1;
      const beforeNotes = notesSplit >= 0 ? rawWithoutBoard.slice(0, notesSplit) : rawWithoutBoard;
      const notesBody =
        notesSplit >= 0
          ? rawWithoutBoard
              .slice(notesSplit)
              .replace(/^<!--\s*flownote:notes-start\s*-->\s*/i, "")
              .replace(/^\r?\n?##\s+任务笔记\s*/m, "")
              .trim()
          : "";
      const logSplit = beforeNotes.indexOf("\n## 进展手记");
      const mainBody = logSplit >= 0 ? beforeNotes.slice(0, logSplit) : beforeNotes;
      const logBody = logSplit >= 0 ? beforeNotes.slice(logSplit) : "";

      const textSha = sha256Hex(raw);
      const prevProjMeta = prevDigestIndex.projectFileMeta[id] as
        | (typeof prevDigestIndex.projectFileMeta)[string] & { nonBoardSha256?: string }
        | undefined;
      const projShaChanged = Boolean(prevProjMeta && prevProjMeta.sha256 !== textSha);
      let projFileSeq = prevProjMeta?.seq ?? 0;
      if (projShaChanged || (!prevProjMeta && stat.mtimeMs >= sinceMs)) {
        projFileSeq = allocSeq();
      }

      // Compute card-level incremental digests for NoteBoard projects
      type StoredCardDigest = {
        kind: BoardCardKind;
        contentSha256: string;
        metaSig: string;
        archived: boolean;
        x?: number;
        y?: number;
        version: number;
        changedAtMs: number;
        seq: number;
        lastChangeType?: "added" | "updated" | "archived" | "restored";
      };
      const prevBoardCards = prevProjMeta?.boardCards;
      let nextBoardCards: Record<string, StoredCardDigest> | undefined;
      let boardLayoutChangedAtMs = prevProjMeta?.boardLayoutChangedAtMs;
      let boardLayoutSeq = prevProjMeta?.boardLayoutSeq;
      let boardLayoutOnlyFlag = Boolean(prevProjMeta?.boardLayoutOnly);
      const resolvedCardMetaMap = new Map<
        string,
        { title: string; parent?: string; links: ResolvedBoardLink[] }
      >();

      if (parsedBoard.hasBoard && !parsedBoard.corrupted) {
        nextBoardCards = {};
        const currSnapshot: Record<
          string,
          {
            kind: BoardCardKind;
            contentSha256: string;
            metaSig: string;
            archived: boolean;
            x?: number;
            y?: number;
          }
        > = {};

        for (const card of Object.values(parsedBoard.allCards)) {
          if (
            card.id === "nSummary" &&
            !card.archived &&
            !(card.body || "").trim() &&
            card.links.length === 0 &&
            (!card.title.trim() || card.title.trim() === "总结笔记")
          ) {
            continue;
          }
          const parentCard = card.parent ? parsedBoard.allCards[card.parent] : undefined;
          const effectiveParent = parentCard && !parentCard.archived ? parentCard.id : undefined;
          const resolvedLinks = card.links.map((l) => boardLinkResolver(l));
          if (!card.archived) {
            resolvedCardMetaMap.set(card.id, {
              title: card.title.trim() || "未命名笔记",
              ...(effectiveParent ? { parent: effectiveParent } : {}),
              links: resolvedLinks
            });
          }
          const effBody = card.id === "main" ? notesBody : card.body || "";
          const contentSha256 = card.archived ? "" : sha256Hex(`${card.title.trim()}\n${effBody.trim()}`);
          const metaSig = card.archived
            ? ""
            : JSON.stringify({
                parent: effectiveParent || null,
                links: card.links.map((l) => ({ project: l.project, line: l.line }))
              });
          currSnapshot[card.id] = {
            kind: card.kind,
            contentSha256,
            metaSig,
            archived: card.archived,
            ...(card.x !== undefined ? { x: card.x } : {}),
            ...(card.y !== undefined ? { y: card.y } : {})
          };
        }

        if (!prevProjMeta) {
          const isInitialHit = !parsedCursor && stat.mtimeMs >= sinceMs;
          for (const [cid, snap] of Object.entries(currSnapshot)) {
            nextBoardCards[cid] = {
              ...snap,
              version: 1,
              changedAtMs: stat.mtimeMs,
              seq: !snap.archived && isInitialHit ? projFileSeq : 0,
              ...(!snap.archived && isInitialHit ? { lastChangeType: "added" as const } : {})
            };
          }
          boardLayoutOnlyFlag = false;
        } else if (!prevBoardCards) {
          // Seamless upgrade from v2.10.0 digest index: if file bytes did not change, seed silently with 0 re-imports!
          if (!projShaChanged) {
            for (const [cid, snap] of Object.entries(currSnapshot)) {
              nextBoardCards[cid] = {
                ...snap,
                version: 1,
                changedAtMs: prevProjMeta.mtimeMs,
                seq: prevProjMeta.seq
              };
            }
            boardLayoutOnlyFlag = false;
            digestIndexDirty = true;
          } else {
            const cMs = Math.max(nowMs, stat.mtimeMs);
            for (const [cid, snap] of Object.entries(currSnapshot)) {
              if (snap.archived) {
                nextBoardCards[cid] = {
                  ...snap,
                  version: 1,
                  changedAtMs: stat.mtimeMs,
                  seq: 0
                };
              } else {
                const cSeq = allocSeq();
                if (cSeq > projFileSeq) projFileSeq = cSeq;
                nextBoardCards[cid] = {
                  ...snap,
                  version: 1,
                  changedAtMs: cMs,
                  seq: cSeq,
                  lastChangeType: "updated"
                };
              }
            }
            boardLayoutOnlyFlag = false;
          }
        } else {
          let anyCardSemanticChange = false;
          let anyCoordMove = false;
          const allCardIds = new Set([...Object.keys(prevBoardCards), ...Object.keys(currSnapshot)]);
          for (const cid of allCardIds) {
            const prevC = prevBoardCards[cid];
            const currC = currSnapshot[cid];
            if (!prevC && currC) {
              if (currC.archived) {
                nextBoardCards[cid] = {
                  ...currC,
                  version: 1,
                  changedAtMs: stat.mtimeMs,
                  seq: 0
                };
              } else {
                anyCardSemanticChange = true;
                const cSeq = allocSeq();
                const cMs = Math.max(nowMs, stat.mtimeMs);
                if (cSeq > projFileSeq) projFileSeq = cSeq;
                nextBoardCards[cid] = {
                  ...currC,
                  version: 1,
                  changedAtMs: cMs,
                  seq: cSeq,
                  lastChangeType: "added"
                };
              }
            } else if (prevC && !currC) {
              if (!prevC.archived) {
                anyCardSemanticChange = true;
                const cSeq = allocSeq();
                const cMs = Math.max(nowMs, stat.mtimeMs);
                if (cSeq > projFileSeq) projFileSeq = cSeq;
                nextBoardCards[cid] = {
                  kind: prevC.kind,
                  contentSha256: "",
                  metaSig: "",
                  archived: true,
                  version: (prevC.version || 1) + 1,
                  changedAtMs: cMs,
                  seq: cSeq,
                  lastChangeType: "archived"
                };
              } else {
                nextBoardCards[cid] = prevC;
              }
            } else if (prevC && currC) {
              if (!prevC.archived && currC.archived) {
                anyCardSemanticChange = true;
                const cSeq = allocSeq();
                const cMs = Math.max(nowMs, stat.mtimeMs);
                if (cSeq > projFileSeq) projFileSeq = cSeq;
                nextBoardCards[cid] = {
                  kind: currC.kind,
                  contentSha256: "",
                  metaSig: "",
                  archived: true,
                  version: (prevC.version || 1) + 1,
                  changedAtMs: cMs,
                  seq: cSeq,
                  lastChangeType: "archived"
                };
              } else if (prevC.archived && !currC.archived) {
                anyCardSemanticChange = true;
                const cSeq = allocSeq();
                const cMs = Math.max(nowMs, stat.mtimeMs);
                if (cSeq > projFileSeq) projFileSeq = cSeq;
                nextBoardCards[cid] = {
                  ...currC,
                  version: (prevC.version || 1) + 1,
                  changedAtMs: cMs,
                  seq: cSeq,
                  lastChangeType: "restored"
                };
              } else if (!prevC.archived && !currC.archived) {
                if (
                  prevC.contentSha256 !== currC.contentSha256 ||
                  prevC.metaSig !== currC.metaSig
                ) {
                  anyCardSemanticChange = true;
                  const cSeq = allocSeq();
                  const cMs = Math.max(nowMs, stat.mtimeMs);
                  if (cSeq > projFileSeq) projFileSeq = cSeq;
                  nextBoardCards[cid] = {
                    ...currC,
                    version: (prevC.version || 1) + 1,
                    changedAtMs: cMs,
                    seq: cSeq,
                    lastChangeType: "updated"
                  };
                } else {
                  if (prevC.x !== currC.x || prevC.y !== currC.y) {
                    anyCoordMove = true;
                  }
                  nextBoardCards[cid] = {
                    ...prevC,
                    ...(currC.x !== undefined ? { x: currC.x } : {}),
                    ...(currC.y !== undefined ? { y: currC.y } : {})
                  };
                }
              } else {
                nextBoardCards[cid] = prevC;
              }
            }
          }
          if (projShaChanged) {
            if (anyCoordMove) {
              boardLayoutChangedAtMs = Math.max(nowMs, stat.mtimeMs);
              boardLayoutSeq = projFileSeq;
            }
            const nonBoardUnchanged =
              prevProjMeta.nonBoardSha256 !== undefined
                ? prevProjMeta.nonBoardSha256 === nonBoardSha
                : !anyCardSemanticChange;
            boardLayoutOnlyFlag = Boolean(anyCoordMove && !anyCardSemanticChange && nonBoardUnchanged);
          }
        }
      }

      if (
        !prevProjMeta ||
        projShaChanged ||
        prevProjMeta.mtimeMs !== stat.mtimeMs ||
        (!prevBoardCards && nextBoardCards) ||
        prevProjMeta.nonBoardSha256 !== nonBoardSha
      ) {
        nextDigestIndex.projectFileMeta[id] = {
          mtimeMs: stat.mtimeMs,
          sha256: textSha,
          seq: projFileSeq,
          nonBoardSha256: nonBoardSha,
          ...(nextBoardCards ? { boardCards: nextBoardCards } : {}),
          ...(boardLayoutChangedAtMs !== undefined ? { boardLayoutChangedAtMs } : {}),
          ...(boardLayoutSeq !== undefined ? { boardLayoutSeq } : {}),
          ...(boardLayoutOnlyFlag ? { boardLayoutOnly: true } : {})
        } as any;
        digestIndexDirty = true;
      }

      const assetPaths = extractAssetPaths(raw, this.baseDir);
      const assets = assetPaths.map((p) => this.inspectAsset(p));
      const assetEval = evaluateAssets(assets, stat.mtimeMs);
      const projMigrations = allMigrations.filter(
        (m) => m.sourceKind === "project" && m.sourceId === id
      );

      const contentChanged = parsedCursor
        ? projShaChanged || passesWindow(stat.mtimeMs, projFileSeq)
        : stat.mtimeMs >= sinceMs;
      const assetChanged = parsedCursor
        ? (assetEval.modifiedChanged || assetEval.missingChanged) && assetEval.maxAssetMs > parsedCursor.ms
        : assetEval.modifiedChanged || assetEval.missingChanged;
      const migrationChanged = projMigrations.some((m) =>
        parsedCursor ? m.epochMs > parsedCursor.ms : m.epochMs >= sinceMs
      );

      const supersededRun=(ev:{kind:string;lineId?:string;attemptId?:string},day:string)=>{
        if(ev.kind!=="run" || !ev.lineId || !ev.attemptId) return false;
        const rec=Object.values(taskRunsLedger.byLine).find(r=>r.lineId===ev.lineId && r.attempts.some(a=>a.attemptId===ev.attemptId));
        const raw=rec?.attempts.find(a=>a.attemptId===ev.attemptId);
        if(!raw || !rec) return false;
        return ownership.owner(rec.projectId,rec.lineId,ownership.eventTime(raw,day))!==id ||
          !!(raw.jobId && raw.statusHistory?.filter(e=>(e.occurredDate||e.ts?.slice(0,10))===day).length &&
          raw.statusHistory.filter(e=>(e.occurredDate||e.ts?.slice(0,10))===day).every(isOutlineRollup));
      };
      const projectCreatedYmd = extractStampYmdAndHm(meta.createdAt)?.ymd ?? "";

      type FactEntry = {
        eventId: string;
        kind: "task" | "run" | "log" | "note_heading" | "lifecycle";
        lineId?: string;
        attemptId?: string;
        jobId?: string;
        reviewHint?: string;
        artifactStatus?: TaskArtifactStatus;
        state?: string;
        taskStatus?: TaskRunStatus;
        textEdited?: boolean;
        occurredAt: string;
        factSig: string;
        factHash: string;
        stampMs: number;
        recordedAtMs?: number;
      };

      const dateBuckets = new Map<
        string,
        { facts: Map<string, FactEntry>; maxStampMs: number; stampHit: boolean }
      >();
      const recordFact = (
        d: string,
        hhmm: string,
        fact: Omit<FactEntry, "factHash" | "stampMs"> & { recordedAtMs?: number }
      ) => {
        if (!DATE_RE.test(d)) return;
        const fullStamp = hhmm ? `${d} ${hhmm}` : fact.occurredAt || d;
        const stampMs = this.parseFootprintStampMs(fullStamp, d);
        const hit =
          (contentChanged && (hhmm ? stampMs >= sinceMs : d > sinceYmd)) ||
          Boolean(fact.recordedAtMs && (parsedCursor ? fact.recordedAtMs > parsedCursor.ms : fact.recordedAtMs >= sinceMs));
        let bucket = dateBuckets.get(d);
        if (!bucket) {
          bucket = { facts: new Map(), maxStampMs: 0, stampHit: false };
          dateBuckets.set(d, bucket);
        }
        const factHash = sha256Hex(fact.factSig);
        bucket.facts.set(fact.eventId, {
          ...fact,
          factHash,
          stampMs
        });
        const effMs = Math.max(stampMs, fact.recordedAtMs ?? 0);
        if (effMs > bucket.maxStampMs) bucket.maxStampMs = effMs;
        if (hit) bucket.stampHit = true;
      };

      const parsedRows: Array<{
        indent: number;
        text: string;
        lineId: string;
        box?: string;
        doingStamp?: string;
        doneStamp?: string;
        updStamp?: string;
        creStamp?: string;
      }> = [];

      for (const rawLn of mainBody.split(/\r?\n/)) {
        const trimmedStart = rawLn.trimStart();
        if (!trimmedStart) continue;
        const idMatch = rawLn.match(/<!--\s*id:([a-zA-Z0-9_-]+)\s*-->/);
        const creMatch = rawLn.match(/<!--\s*created:([^>]+?)\s*-->/);
        if (idMatch && creMatch) {
          const lineKey = `${id}:${idMatch[1].trim()}`;
          const creVal = creMatch[1].trim();
          if (creVal && nextDigestIndex.lineCreatedAt[lineKey] !== creVal) {
            nextDigestIndex.lineCreatedAt[lineKey] = creVal;
            digestIndexDirty = true;
          }
        }
        const isDash = trimmedStart.startsWith("- ");
        const isNumbered = !isDash && /^\d+\.\s+/.test(trimmedStart);
        if (!isDash && !isNumbered) continue;
        const indent = this.getLineIndent(rawLn);
        const boxMatch = isDash ? trimmedStart.match(/^-\s*\[([ xX\-~])\]\s*/) : null;
        const doingMatch = rawLn.match(/<!--\s*doing:([^>]+?)\s*-->/);
        const doneMatch = rawLn.match(/<!--\s*done:([^>]+?)\s*-->/);
        const updMatch = rawLn.match(/<!--\s*updated:([^>]+?)\s*-->/);
        const cleanTxt = (isNumbered
          ? trimmedStart.replace(/^\d+\.\s+/, "")
          : trimmedStart.replace(/^-\s*(\[[ xX\-~]\]\s*)?/, "")
        )
          .replace(/\s*<!--[^>]*-->/g, "")
          .replace(/<[^>]+>/g, "")
          .trim();
        if (!cleanTxt) continue;
        parsedRows.push({
          indent,
          text: cleanTxt,
          lineId: idMatch ? idMatch[1].trim() : "",
          box: boxMatch ? boxMatch[1].toLowerCase() : undefined,
          doingStamp: doingMatch?.[1]?.trim(),
          doneStamp: doneMatch?.[1]?.trim(),
          updStamp: updMatch?.[1]?.trim(),
          creStamp: creMatch?.[1]?.trim()
        });
      }

      // 1. Include persisted event-time snapshots from `footprints.json` first so historical days
      //    never lose events when a task later advances to `done` on a subsequent date (aligning
      //    `get_changes_since.events` 1-to-1 with `get_day_full`!).
      const coveredFpLinesByDate = new Map<string, Set<string>>();
      const coveredFpNoteDates = new Set<string>();
      const fpTextByDateLine = new Map<string, string>();
      const projectEditedLinesInWindow: Array<{
        lineId: string;
        state: "todo" | "doing" | "done";
        textEdited?: boolean;
        occurredAt: string;
        text: string;
      }> = [];
      for (const [fpDate, dayProjMap] of Object.entries(fpMap)) {
        if (!DATE_RE.test(fpDate) || !dayProjMap || typeof dayProjMap !== "object") continue;
        const entry = dayProjMap[id];
        if (!entry || typeof entry !== "object") continue;
        if (entry.items && typeof entry.items === "object") {
          let seenSet = coveredFpLinesByDate.get(fpDate);
          if (!seenSet) {
            seenSet = new Set<string>();
            coveredFpLinesByDate.set(fpDate, seenSet);
          }
          for(const lid of Object.keys(entry.netZeroLineIds||{}))seenSet.add(lid);
          for (const fp of Object.values<any>(entry.items)) {
            if (!fp || !fp.lineId) continue;
            const lid = String(fp.lineId);
            seenSet.add(lid);
            const state: "todo" | "doing" | "done" =
              fp.state === "done" ? "done" : fp.state === "doing" ? "doing" : "todo";
            const isTextEdited = state === "todo" && Boolean(fp.textEdited);
            const transfer=allMigrations.find(m=>m.targetKind==="project"&&m.targetId===id&&formatYMD(new Date(m.epochMs))===fpDate&&m.items?.some(it=>it.id===lid));
            const transferred=transfer?.items.find(it=>it.id===lid);
            if(transferred&&fp.baselineState==="absent"&&state===(transferred.done?"done":transferred.doing?"doing":"todo")&&fp.leafText===transferred.text)continue;
            const rawTs = String(fp.ts || fpDate);
            const eff = extractStampYmdAndHm(rawTs);
            const occurredAt = eff?.normalized || rawTs;
            const snapLeaf = String(fp.leafText || fp.label || "").trim();
            fpTextByDateLine.set(`${fpDate}:${lid}`, snapLeaf);
            const recMs = Number.isFinite(fp.updatedAtMs)
              ? Number(fp.updatedAtMs)
              : Number.isFinite(entry.updatedAtMs)
                ? Number(entry.updatedAtMs)
                : undefined;
            recordFact(fpDate, eff?.hhmm || "", {
              eventId: `task:${id}:${lid}`,
              kind: "task",
              lineId: lid,
              state,
              ...(fp.taskStatus?{taskStatus:fp.taskStatus}:{}),
              ...(isTextEdited ? { textEdited: true } : {}),
              occurredAt,
              ...(recMs !== undefined ? { recordedAtMs: recMs } : {}),
              factSig: `task|${lid}|${state}|${isTextEdited ? "edited|" : ""}${occurredAt}|${snapLeaf}${fp.taskStatus?"|"+fp.taskStatus:""}`
            });
          }
        }
        for(const [lid,t] of Object.entries(entry.removedLineIds||{})){
          if(!Number.isFinite(t)||parsedRows.some(r=>r.lineId===lid))continue;
          const moved=allMigrations.some(m=>m.sourceKind==="project"&&m.sourceId===id&&m.items?.some(it=>it.id===lid));
          recordFact(fpDate,"",{
            eventId:`lifecycle:${id}:${lid}`,kind:"lifecycle",lineId:lid,state:moved?"moved":"removed",
            occurredAt:formatYMD(new Date(Number(t))),recordedAtMs:Number(t),
            factSig:`lifecycle|${lid}|${moved?"moved":"removed"}`
          });
        }
        if (entry.noteUpdate && typeof entry.noteUpdate === "object") {
          coveredFpNoteDates.add(fpDate);
          const rawTs = String(entry.noteUpdate.ts || fpDate);
          const eff = extractStampYmdAndHm(rawTs);
          const occurredAt = eff?.normalized || rawTs;
          const heading = String(entry.noteUpdate.heading || "").trim();
          const recMs = Number.isFinite(entry.noteUpdate.updatedAtMs)
            ? Number(entry.noteUpdate.updatedAtMs)
            : Number.isFinite(entry.updatedAtMs)
              ? Number(entry.updatedAtMs)
              : undefined;
          recordFact(fpDate, eff?.hhmm || "", {
            eventId: `note_heading:${id}:${fpDate}`,
            kind: "note_heading",
            occurredAt,
            ...(recMs !== undefined ? { recordedAtMs: recMs } : {}),
            factSig: `note_heading|${occurredAt}|${heading}`
          });
        }
      }

      // 2. Fallback scan of live Markdown outline rows (for lines not yet covered by `footprints.json` on that date).
      // Fact signatures are strictly decoupled from parent headings (ancestorPath), project title,
      // and sibling display order so renaming a section or reordering never re-emits old days!
      parsedRows.forEach((row) => {
        const stableId = row.lineId || `anon_${sha256Hex(row.text).slice(0, 10)}`;
        if (row.box === "x") {
          const eff = extractStampYmdAndHm(row.doneStamp ? row.doneStamp : row.updStamp);
          if (eff && !coveredFpLinesByDate.get(eff.ymd)?.has(stableId)) {
            const leafOnDate =
              this.resolveHistoricalLineText(taskRunsLedger, id, row.lineId, eff.ymd) || row.text;
            recordFact(eff.ymd, eff.hhmm, {
              eventId: `task:${id}:${stableId}`,
              kind: "task",
              lineId: row.lineId || stableId,
              state: "done",
              occurredAt: eff.normalized,
              factSig: `task|${stableId}|done|${eff.normalized}|${leafOnDate}`
            });
          }
        } else if (row.box === "-" || row.box === "~") {
          const eff = extractStampYmdAndHm(row.doingStamp || row.updStamp || row.creStamp);
          if (eff && !coveredFpLinesByDate.get(eff.ymd)?.has(stableId)) {
            const leafOnDate =
              this.resolveHistoricalLineText(taskRunsLedger, id, row.lineId, eff.ymd) || row.text;
            recordFact(eff.ymd, eff.hhmm, {
              eventId: `task:${id}:${stableId}`,
              kind: "task",
              lineId: row.lineId || stableId,
              state: "doing",
              occurredAt: eff.normalized,
              factSig: `task|${stableId}|doing|${eff.normalized}|${leafOnDate}`
            });
          }
        } else if (row.creStamp) {
          const eff = extractStampYmdAndHm(row.creStamp);
          if (eff && eff.ymd !== projectCreatedYmd && !coveredFpLinesByDate.get(eff.ymd)?.has(stableId)) {
            const leafOnDate =
              this.resolveHistoricalLineText(taskRunsLedger, id, row.lineId, eff.ymd) || row.text;
            recordFact(eff.ymd, eff.hhmm, {
              eventId: `task:${id}:${stableId}`,
              kind: "task",
              lineId: row.lineId || stableId,
              state: "todo",
              occurredAt: eff.normalized,
              factSig: `task|${stableId}|todo|${eff.normalized}|${leafOnDate}`
            });
          }
        }
      });

      // Include structured task run attempts on their respective occurredDate
      for (const rec of Object.values(taskRunsLedger.byLine)) {
        const live = parsedRows.find(row => row.lineId === rec.lineId);
        for (const raw of rec.attempts || []) {
          const dates = new Set([raw.occurredDate, ...(raw.statusHistory || []).map(e => e.occurredDate || e.ts?.slice(0, 10))]);
          for (const day of dates) {
            if (!day || !DATE_RE.test(day) || ownership.owner(rec.projectId,rec.lineId,ownership.eventTime(raw,day))!==id) continue;
            const attempt = resolveDayEndRunStatus([raw], day).dayAttempts[0];
            if (!attempt) continue;
            const events=attempt.statusHistory || [];
            const outlineOnly=!!(attempt.jobId && events.length && events.every(isOutlineRollup));
            const dayEntry=fpMap[day]?.[id];
            if(dayEntry?.netZeroLineIds?.[rec.lineId]&&!dayEntry?.items?.[rec.lineId]&&!hasIndependentRunEvidence(attempt))continue;
            const lineTextOnDay = live
              ? this.resolveHistoricalLineText(taskRunsLedger, id, rec.lineId, day) || live.text
              : "";
            if (
              live &&
              attempt.jobId &&
              excludedNumber(lineTextOnDay, attempt.jobId) &&
              !hasIndependentRunEvidence(attempt)
            ) {
              continue;
            }
            const knownDeparture=allMigrations.some(m=>m.sourceKind==="project"&&m.sourceId===id&&m.items?.some(it=>it.id===rec.lineId))||
              Object.values(fpMap).some(bucket=>bucket[id]?.removedLineIds?.[rec.lineId]);
            const rawMismatch = live ? jobMismatch(lineTextOnDay, attempt.jobId) : knownDeparture ? undefined : "历史行未匹配，保留原记录";
            const reviewHint = rawMismatch ? normalizeReviewHint([rawMismatch]) : undefined;

            const dayStamp = [attempt.startedAt, attempt.endedAt, attempt.statusHistory?.at(-1)?.at]
              .find(stamp => stamp?.startsWith(day));
            const stamp = extractStampYmdAndHm(dayStamp || day);
            const occurredAt = stamp?.normalized || attempt.occurredDate;
            const taskId="task:"+id+":"+rec.lineId;
            const taskFact=dateBuckets.get(day)?.facts.get(taskId);
            const outlineState=attempt.taskStatus || attempt.status;
            const comparable=outlineState==="succeeded"?"done":outlineState==="running"||outlineState==="queued"?"doing":"todo";
            if(outlineOnly || (!attempt.jobId && attempt.source==="ui_click" && !hasIndependentRunEvidence(attempt) &&
               taskFact?.state===comparable && taskFact.occurredAt===occurredAt)) {
              if(!taskFact) recordFact(day,stamp?.hhmm||"",{eventId:taskId,kind:"task",lineId:rec.lineId,state:comparable,
                taskStatus:outlineState,occurredAt,recordedAtMs:attempt.recordedAtMs,factSig:"outline_observation|"+rec.lineId+"|"+comparable+"|"+occurredAt});
              continue;
            }
            recordFact(attempt.occurredDate, stamp?.hhmm || "", {
              eventId: `run:${id}:${rec.lineId}:${attempt.attemptId}`,
              kind: "run",
              lineId: rec.lineId,
              attemptId: attempt.attemptId,
              jobId: live && excludedNumber(lineTextOnDay, attempt.jobId) ? undefined : attempt.jobId,
              reviewHint, artifactStatus: attempt.artifactStatus,
              state: attempt.status,
              occurredAt,
              recordedAtMs: attempt.recordedAtMs,
              factSig: `run|${rec.lineId}|${attempt.attemptId}|${attempt.jobId || ""}|${attempt.status}|${attempt.artifactStatus}|${attempt.failureReason || ""}|${attempt.summary || ""}|${attempt.receipt || ""}|${attempt.continuedFromAttemptId || ""}|${occurredAt}`
            });
          }
        }
      }

      for (const rawLn of logBody.split(/\r?\n/)) {
        const trimmed = rawLn.trim();
        const lm = trimmed.match(/^-\s*`([^`]+)`\s*(.+)$/);
        if (lm) {
          const eff = extractStampYmdAndHm(lm[1]);
          if (eff) {
            const logText = lm[2].trim();
            const logHash = sha256Hex(logText).slice(0, 12);
            recordFact(eff.ymd, eff.hhmm, {
              eventId: `log:${id}:${eff.normalized}:${logHash}`,
              kind: "log",
              occurredAt: eff.normalized,
              factSig: `log|${lm[1].trim()}|${logText}`
            });
          }
        }
      }

      // Shared strict dated-heading scan in `## 任务笔记` (rejects bare chapter numbers like 3.1 / 4.4 / 3.1.2)
      if (notesBody) {
        const headingMap = extractDatedNoteHeadings(notesBody, {
          refYmd: formatYMD(new Date(stat.mtimeMs)),
          projectCreatedYmd
        });
        for (const [hYmd, info] of headingMap.entries()) {
          if (coveredFpNoteDates.has(hYmd)) continue;
          const occurredAt = info.hhmm ? `${hYmd} ${info.hhmm}` : hYmd;
          recordFact(hYmd, info.hhmm, {
            eventId: `note_heading:${id}:${hYmd}`,
            kind: "note_heading",
            occurredAt,
            factSig: `note_heading|${occurredAt}|${info.heading}`
          });
        }
      }

      const projectPreviouslySeen = prevDigestIndex.projectsSeen[id] !== undefined;
      for (const [d, bucket] of dateBuckets.entries()) {
        // Order-independent canonical fact digest (sorted by eventId)
        const sortedEntries = Array.from(bucket.facts.values())
          .sort((a, b) => a.eventId.localeCompare(b.eventId))
          .map((e) => `${e.eventId}=${e.factHash}`);
        const digest = sha256Hex(sortedEntries.join("\n"));
        const key = `${id}:${d}`;
        const prev = prevDigestIndex.byProjectDate[key];
        const prevEvents = prev?.events || {};
        const nextEvents: Record<string, any> = {};

        const isColdStartBucket = !projectPreviouslySeen && !prev;
        let bucketChangedNow = false;
        let maxEventDetectedMs = 0;
        let maxEventSeq = Number(prev?.seq) || 0;

        for (const ev of bucket.facts.values()) {
          const prevEv = prevEvents[ev.eventId];
          if (!prevEv) {
            const isFresh =
              !isColdStartBucket &&
              (ev.recordedAtMs !== undefined
                ? parsedCursor
                  ? ev.recordedAtMs >= parsedCursor.ms
                  : ev.recordedAtMs >= sinceMs
                : contentChanged);
            const detectedAtMs = isFresh
              ? Math.max(nowMs, stat.mtimeMs, ev.recordedAtMs ?? 0)
              : Math.max(ev.stampMs, ev.recordedAtMs ?? 0);
            const recordedAtMs = ev.recordedAtMs ?? detectedAtMs;
            const evChangeReason = classifyEventChangeReason("added", d, recordedAtMs);
            const evSeq = isFresh ? allocSeq() : 0;
            nextEvents[ev.eventId] = {
              factHash: ev.factHash,
              version: 1,
              changeType: "added" as const,
              changeReason: evChangeReason,
              kind: ev.kind,
              ...(ev.lineId ? { lineId: ev.lineId } : {}),
              ...(ev.attemptId ? { attemptId: ev.attemptId } : {}),
              ...(ev.jobId ? { jobId: ev.jobId } : {}),
              ...(ev.reviewHint ? { reviewHint: ev.reviewHint } : {}),
              ...(ev.artifactStatus ? { artifactStatus: ev.artifactStatus } : {}),
              ...(ev.state ? { state: ev.state } : {}),
              ...(ev.taskStatus?{taskStatus:ev.taskStatus}:{}),
              ...(ev.textEdited ? { textEdited: true } : {}),
              occurredAt: ev.occurredAt,
              recordedAtMs,
              detectedAtMs,
              seq: evSeq
            };
            if (isFresh) bucketChangedNow = true;
            if (detectedAtMs > maxEventDetectedMs) maxEventDetectedMs = detectedAtMs;
            if (evSeq > maxEventSeq) maxEventSeq = evSeq;
          } else if (prevEv.changeType === "retracted" || prevEv.factHash !== ev.factHash) {
            const detectedAtMs = Math.max(nowMs, stat.mtimeMs, ev.recordedAtMs ?? 0);
            const recordedAtMs = ev.recordedAtMs ?? detectedAtMs;
            const nextChangeType =
              prevEv.changeType === "retracted" ? ("added" as const) : ("revised" as const);
            const evChangeReason = classifyEventChangeReason(nextChangeType, d, recordedAtMs);
            const evSeq = allocSeq();
            nextEvents[ev.eventId] = {
              factHash: ev.factHash,
              version: (Number(prevEv.version) || 1) + 1,
              changeType: nextChangeType,
              changeReason: evChangeReason,
              kind: ev.kind,
              ...(ev.lineId ? { lineId: ev.lineId } : {}),
              ...(ev.attemptId ? { attemptId: ev.attemptId } : {}),
              ...(ev.jobId ? { jobId: ev.jobId } : {}),
              ...(ev.reviewHint ? { reviewHint: ev.reviewHint } : {}),
              ...(ev.artifactStatus ? { artifactStatus: ev.artifactStatus } : {}),
              ...(ev.state ? { state: ev.state } : {}),
              ...(ev.taskStatus?{taskStatus:ev.taskStatus}:{}),
              ...(ev.textEdited ? { textEdited: true } : {}),
              occurredAt: ev.occurredAt,
              recordedAtMs,
              detectedAtMs,
              seq: evSeq
            };
            bucketChangedNow = true;
            if (detectedAtMs > maxEventDetectedMs) maxEventDetectedMs = detectedAtMs;
            if (evSeq > maxEventSeq) maxEventSeq = evSeq;
          } else {
            // Enrich old cached entries without emitting a new research event.
            nextEvents[ev.eventId] = { ...prevEv, reviewHint: ev.reviewHint, artifactStatus: ev.artifactStatus, jobId: ev.jobId };
            if (Number(prevEv.detectedAtMs) > maxEventDetectedMs) {
              maxEventDetectedMs = Number(prevEv.detectedAtMs);
            }
            if (Number(prevEv.seq) > maxEventSeq) {
              maxEventSeq = Number(prevEv.seq);
            }
          }
        }

        // Track individual retracted events within a still-non-empty date bucket
        for (const [prevEvId, prevEv] of Object.entries(prevEvents)) {
          if (bucket.facts.has(prevEvId)) continue;
          if (prevEv.changeType === "retracted") {
            nextEvents[prevEvId] = prevEv;
            if (Number(prevEv.detectedAtMs) > maxEventDetectedMs) {
              maxEventDetectedMs = Number(prevEv.detectedAtMs);
            }
            if (Number(prevEv.seq) > maxEventSeq) {
              maxEventSeq = Number(prevEv.seq);
            }
          } else if (contentChanged || supersededRun(prevEv,d)) {
            // A read-only feed cannot persist this tombstone. Base its timestamp on
            // unchanged evidence instead of wall time, so the cursor can acknowledge it.
            const correction=supersededRun(prevEv,d);
            const detectedAtMs = correction ? Math.max(stat.mtimeMs,prevEv.detectedAtMs || 0) : Math.max(nowMs, stat.mtimeMs);
            const evSeq = allocSeq();
            nextEvents[prevEvId] = {
              ...prevEv,
              ...(correction?{state:undefined,reviewHint:"仅撤回旧归属或大纲联动的作业解释；非新增作业结果"}:{}),
              version: (Number(prevEv.version) || 1) + 1,
              changeType: "retracted" as const,
              changeReason: "retracted" as const,
              recordedAtMs: detectedAtMs,
              detectedAtMs,
              seq: evSeq
            };
            bucketChangedNow = true;
            if (detectedAtMs > maxEventDetectedMs) maxEventDetectedMs = detectedAtMs;
            if (evSeq > maxEventSeq) maxEventSeq = evSeq;
          }
        }

        if (prev && !prev.cleared && prev.sha256 === digest && !bucketChangedNow) {
          // Unchanged date bucket: emit ONLY if its previously recorded change/stamp passes window/cursor
          const prevSeq = Number(prev.seq) || maxEventSeq;
          if (passesWindow(prev.changedAtMs, prevSeq)) {
            markTouchedDate(d, prev.changedAtMs, prevSeq);
          } else if (!parsedCursor && bucket.stampHit) {
            markTouchedDate(d, bucket.maxStampMs, prevSeq);
          }
        } else if (prev && (prev.cleared || prev.sha256 !== digest || bucketChangedNow)) {
          const changedAtMs = Math.max(nowMs, stat.mtimeMs, maxEventDetectedMs);
          const bucketSeq = maxEventSeq > 0 ? maxEventSeq : allocSeq();
          nextDigestIndex.byProjectDate[key] = {
            sha256: digest,
            changedAtMs,
            maxStampMs: bucket.maxStampMs,
            seq: bucketSeq,
            events: nextEvents
          };
          digestIndexDirty = true;
          if (passesWindow(changedAtMs, bucketSeq)) {
            markTouchedDate(d, changedAtMs, bucketSeq);
          }
        } else if (projectPreviouslySeen && (contentChanged || bucket.stampHit)) {
          const changedAtMs = Math.max(nowMs, stat.mtimeMs, maxEventDetectedMs);
          const bucketSeq = maxEventSeq > 0 ? maxEventSeq : allocSeq();
          nextDigestIndex.byProjectDate[key] = {
            sha256: digest,
            changedAtMs,
            maxStampMs: bucket.maxStampMs,
            seq: bucketSeq,
            events: nextEvents
          };
          digestIndexDirty = true;
          if (passesWindow(changedAtMs, bucketSeq)) {
            markTouchedDate(d, changedAtMs, bucketSeq);
          }
        } else {
          // Cold start for this project: seed changedAtMs with actual stamp timestamp so historical dates never false-alarm
          nextDigestIndex.byProjectDate[key] = {
            sha256: digest,
            changedAtMs: bucket.maxStampMs,
            maxStampMs: bucket.maxStampMs,
            seq: maxEventSeq,
            events: nextEvents
          };
          digestIndexDirty = true;
          if (!parsedCursor && bucket.stampHit) {
            markTouchedDate(d, bucket.maxStampMs, maxEventSeq);
          }
        }

        // Collect all event deltas passing the window/cursor for this date
        const activeEventsMap = nextEvents;
        for (const [evId, evMeta] of Object.entries(activeEventsMap)) {
          const detMs = Number(evMeta.detectedAtMs) || 0;
          const evSeq = Number(evMeta.seq) || 0;
          if (passesWindow(detMs, evSeq)) {
            const recMs = Number.isFinite(evMeta.recordedAtMs) ? Number(evMeta.recordedAtMs) : detMs;
            const evReason: EventChangeReason =
              evMeta.changeReason || classifyEventChangeReason(evMeta.changeType, d, recMs);
            noteReturnedMs(detMs);
            // Explain a task toggle without manufacturing a second job event. Limit
            // context to that specific historical day and that project/line/attempt.
            const contextRecord=evMeta.lineId && evMeta.changeType!=="retracted" && (evMeta.kind==="run" || evMeta.kind==="task")
              ? ownership.record(taskRunsLedger.byLine,id,evMeta.lineId,Date.parse(d+"T23:59:59.999"))?.[1] : undefined;
            const attempts=(contextRecord?.attempts||[]).filter(a=>a.jobId && (!evMeta.attemptId||a.attemptId===evMeta.attemptId));
            const dates=attempts.flatMap(a=>[a.occurredDate,...(a.statusHistory||[]).map(e=>e.occurredDate||e.ts?.slice(0,10)||"")]).filter(s=>s&&s<=d).sort();
            const context=dates.length?resolveDayEndRunStatus(attempts,dates.at(-1)!).dayAttempts.at(-1):undefined;
            pushDailyDelta(d, {
              eventId: evId,
              eventInstanceId: `${evId}@${d}`,
              version: Number(evMeta.version) || 1,
              changeType: evMeta.changeType,
              changeReason: evReason,
              kind: evMeta.kind,
              projectId: id,
              ...(evMeta.kind==="task"||evMeta.kind==="run"?{statusScope:evMeta.kind==="task"?"task" as const:"job" as const}:{}),
              ...(context?{jobId:context.jobId,jobStatus:context.status,
                lastExplicitStatusDate:context.lastExplicitStatusDate || context.occurredDate,
                hasIndependentReceipt:context.hasIndependentReceipt ?? hasIndependentRunEvidence(context)}:{}),
              ...(evMeta.lineId ? { lineId: evMeta.lineId } : {}),
              ...(evMeta.attemptId ? { attemptId: evMeta.attemptId } : {}),
              ...(evMeta.jobId ? { jobId: evMeta.jobId } : {}),
              ...(evMeta.reviewHint ? { reviewHint: evMeta.reviewHint } : {}),
              ...(evMeta.artifactStatus ? { artifactStatus: evMeta.artifactStatus } : {}),
              ...(evMeta.state ? { state: evMeta.state } : {}),
              ...(evMeta.taskStatus?{taskStatus:evMeta.taskStatus}:{}),
              ...(evMeta.textEdited ? { textEdited: true } : {}),
              eventDate: d,
              occurredDate: d,
              occurredAt: evMeta.occurredAt || d,
              recordedAt: new Date(recMs).toISOString(),
              detectedAt: new Date(detMs).toISOString(),
              ...(evSeq > 0 ? { seq: evSeq } : {})
            });
            if (evMeta.kind === "task" && evMeta.lineId && evMeta.changeType !== "retracted") {
              const rowMatch = parsedRows.find((r) => r.lineId === evMeta.lineId);
              const lineText =
                fpTextByDateLine.get(`${d}:${evMeta.lineId}`) || rowMatch?.text || "";
              const lineState: "todo" | "doing" | "done" =
                evMeta.state === "done"
                  ? "done"
                  : evMeta.state === "doing"
                    ? "doing"
                    : "todo";
              projectEditedLinesInWindow.push({
                lineId: evMeta.lineId,
                state: lineState,
                ...(evMeta.textEdited ? { textEdited: true } : {}),
                occurredAt: evMeta.occurredAt || d,
                text: lineText
              });
            }
          }
        }
      }

      // Handle dates whose fallback footprints were cleared (persisting repeatable tombstones!)
      if (projectPreviouslySeen) {
        const prefix = `${id}:`;
        for (const existingKey of Object.keys(prevDigestIndex.byProjectDate)) {
          if (!existingKey.startsWith(prefix)) continue;
          const existingDate = existingKey.slice(prefix.length);
          if (dateBuckets.has(existingDate)) continue;
          const prevEntry = prevDigestIndex.byProjectDate[existingKey];
          if (prevEntry?.cleared) {
            const prevSeq = Number(prevEntry.seq) || 0;
            if (passesWindow(prevEntry.changedAtMs, prevSeq)) {
              markTouchedDate(existingDate, prevEntry.changedAtMs, prevSeq);
              footprintClearedDates.add(existingDate);
              noteReturnedMs(prevEntry.changedAtMs);
              for (const [evId, evMeta] of Object.entries(prevEntry.events || {})) {
                const evSeq = Number(evMeta.seq) || prevSeq;
                pushDailyDelta(existingDate, {
                  eventId: evId,
                  eventInstanceId: `${evId}@${existingDate}`,
                  version: Number(evMeta.version) || 1,
                  changeType: "retracted",
                  changeReason: "retracted",
                  kind: evMeta.kind,
                  projectId: id,
                  ...(evMeta.lineId ? { lineId: evMeta.lineId } : {}),
                  ...(evMeta.attemptId ? { attemptId: evMeta.attemptId } : {}),
                  ...(evMeta.jobId ? { jobId: evMeta.jobId } : {}),
              ...(evMeta.reviewHint ? { reviewHint: evMeta.reviewHint } : {}),
              ...(evMeta.artifactStatus ? { artifactStatus: evMeta.artifactStatus } : {}),
                  ...(evMeta.state ? { state: evMeta.state } : {}),
              ...(evMeta.taskStatus?{taskStatus:evMeta.taskStatus}:{}),
                  eventDate: existingDate,
                  occurredDate: existingDate,
                  occurredAt: evMeta.occurredAt || existingDate,
                  recordedAt: new Date(prevEntry.changedAtMs).toISOString(),
                  detectedAt: new Date(prevEntry.changedAtMs).toISOString(),
                  ...(evSeq > 0 ? { seq: evSeq } : {})
                });
              }
            }
          } else if (contentChanged || Object.values(prevEntry?.events||{}).some(ev=>supersededRun(ev,existingDate))) {
            const onlyCorrections=Object.values(prevEntry?.events||{}).every(ev=>supersededRun(ev,existingDate));
            const changedAtMs = onlyCorrections ? Math.max(stat.mtimeMs,prevEntry.changedAtMs || 0) : Math.max(nowMs, stat.mtimeMs);
            const retractedEvents: Record<string, any> = {};
            let maxRetSeq = 0;
            for (const [evId, evMeta] of Object.entries(prevEntry?.events || {})) {
              const evSeq = allocSeq();
              if (evSeq > maxRetSeq) maxRetSeq = evSeq;
              retractedEvents[evId] = {
                ...evMeta,
                ...(supersededRun(evMeta,existingDate)?{state:undefined,reviewHint:"仅撤回旧归属或大纲联动的作业解释；非新增作业结果"}:{}),
                version: (Number(evMeta.version) || 1) + 1,
                changeType: "retracted" as const,
                changeReason: "retracted" as const,
                recordedAtMs: changedAtMs,
                detectedAtMs: changedAtMs,
                seq: evSeq
              };
            }
            const bucketSeq = maxRetSeq > 0 ? maxRetSeq : allocSeq();
            nextDigestIndex.byProjectDate[existingKey] = {
              sha256: EMPTY_FOOTPRINT_DIGEST,
              changedAtMs,
              maxStampMs: 0,
              cleared: true,
              seq: bucketSeq,
              events: retractedEvents
            };
            digestIndexDirty = true;
            if (passesWindow(changedAtMs, bucketSeq)) {
              markTouchedDate(existingDate, changedAtMs, bucketSeq);
              footprintClearedDates.add(existingDate);
              noteReturnedMs(changedAtMs);
              for (const [evId, evMeta] of Object.entries(retractedEvents)) {
                pushDailyDelta(existingDate, {
                  eventId: evId,
                  eventInstanceId: `${evId}@${existingDate}`,
                  version: Number(evMeta.version) || 1,
                  changeType: "retracted",
                  changeReason: "retracted",
                  kind: evMeta.kind,
                  projectId: id,
                  ...(evMeta.lineId ? { lineId: evMeta.lineId } : {}),
                  ...(evMeta.attemptId ? { attemptId: evMeta.attemptId } : {}),
                  ...(evMeta.jobId ? { jobId: evMeta.jobId } : {}),
              ...(evMeta.reviewHint ? { reviewHint: evMeta.reviewHint } : {}),
              ...(evMeta.artifactStatus ? { artifactStatus: evMeta.artifactStatus } : {}),
                  ...(supersededRun(evMeta,existingDate)?{reviewHint:"仅撤回旧归属或大纲联动的作业解释；非新增作业结果"}:evMeta.state ? { state: evMeta.state } : {}),
              ...(evMeta.taskStatus?{taskStatus:evMeta.taskStatus}:{}),
                  eventDate: existingDate,
                  occurredDate: existingDate,
                  occurredAt: evMeta.occurredAt || existingDate,
                  recordedAt: new Date(changedAtMs).toISOString(),
                  detectedAt: new Date(changedAtMs).toISOString(),
                  ...(evMeta.seq ? { seq: Number(evMeta.seq) } : {})
                });
              }
            }
          }
        }
      }

      if (nextDigestIndex.projectsSeen[id] !== stat.mtimeMs) {
        nextDigestIndex.projectsSeen[id] = stat.mtimeMs;
        digestIndexDirty = true;
      }

      if (contentChanged || assetChanged || migrationChanged) {
        const effectiveMs = Math.max(
          stat.mtimeMs,
          assetEval.maxAssetMs,
          ...projMigrations.map((m) => m.epochMs)
        );
        noteReturnedMs(effectiveMs);
        const changeReason: ChangeReason =
          contentChanged && assetChanged
            ? "content_and_asset"
            : assetEval.missingChanged && !contentChanged
              ? "asset_missing"
              : assetEval.modifiedChanged && !contentChanged
                ? "asset_modified"
                : !contentChanged && migrationChanged
                  ? "migration_out"
                  : "content";

        const touchedDateSet = new Set<string>(dateBuckets.keys());
        for (const [fpDate, dayMap] of Object.entries(fpMap)) {
          if (!DATE_RE.test(fpDate) || !dayMap || typeof dayMap !== "object") continue;
          const pEntry = (dayMap as Record<string, any>)[id];
          if (
            pEntry &&
            ((pEntry.items && Object.keys(pEntry.items).length > 0) || pEntry.noteUpdate)
          ) {
            touchedDateSet.add(fpDate);
          }
        }
        const datedFootprintDates = Array.from(touchedDateSet).sort();

        const changedCardsInWindow: ChangedCardEntry[] = [];
        if (nextBoardCards) {
          const orderedIds = [
            ...parsedBoard.activeCards.map((c) => c.id),
            ...Object.keys(nextBoardCards).filter(
              (cid) => !parsedBoard.activeCards.some((c) => c.id === cid)
            )
          ];
          for (const cid of orderedIds) {
            const cMeta = nextBoardCards[cid];
            if (!cMeta || !cMeta.lastChangeType) continue;
            const hit = parsedCursor
              ? passesWindow(cMeta.changedAtMs, cMeta.seq)
              : cMeta.changedAtMs >= sinceMs;
            if (!hit) continue;
            noteReturnedMs(cMeta.changedAtMs);
            if (cMeta.lastChangeType === "archived" || cMeta.archived) {
              changedCardsInWindow.push({
                cardId: cid,
                kind: cMeta.kind,
                changeType: "archived",
                version: cMeta.version
              });
            } else {
              const info = resolvedCardMetaMap.get(cid);
              changedCardsInWindow.push({
                cardId: cid,
                kind: cMeta.kind,
                changeType: cMeta.lastChangeType,
                version: cMeta.version,
                ...(info?.title ? { title: info.title } : {}),
                ...(info?.parent ? { parent: info.parent } : {}),
                ...(info?.links && info.links.length > 0 ? { links: info.links } : {}),
                contentSha256: cMeta.contentSha256,
                ...(cid === "nSummary" ? { isSummaryCard: true } : {})
              });
            }
          }
        }
        const layoutHit = Boolean(
          boardLayoutChangedAtMs !== undefined &&
            (parsedCursor
              ? passesWindow(boardLayoutChangedAtMs, boardLayoutSeq ?? 0)
              : boardLayoutChangedAtMs >= sinceMs)
        );
        const isLayoutOnlyHit = Boolean(
          layoutHit && boardLayoutOnlyFlag && changedCardsInWindow.length === 0
        );

        entries.push({
          kind: "project",
          id,
          title: meta.title || id,
          archived: meta.archived,
          changeReason,
          lastModified: new Date(effectiveMs).toISOString(),
          detectedAt: new Date(effectiveMs).toISOString(),
          sha256: textSha,
          bundleSha256: computeBundleSha256(textSha, assets),
          ...(datedFootprintDates.length > 0 ? { datedFootprintDates } : {}),
          ...(projectEditedLinesInWindow.length > 0 ? { editedLines: projectEditedLinesInWindow } : {}),
          ...(changedCardsInWindow.length > 0 ? { changedCards: changedCardsInWindow } : {}),
          ...(layoutHit ? { boardLayoutChanged: true } : {}),
          ...(isLayoutOnlyHit ? { boardLayoutOnly: true } : {}),
          ...(parsedBoard.corrupted && parsedBoard.warning
            ? { boardWarning: parsedBoard.warning }
            : {}),
          assetPaths,
          assets,
          ...(projMigrations.length > 0 ? { migratedOut: projMigrations } : {}),
          content: this.presentProjectContent(id, raw, outlineLookup)
        });
      }
    }

    // Union of daily/*.md files, footprints.json date keys, and dates with modified/cleared project footprints
    const candidateDailyDates = new Set<string>();
    for (const f of fs.readdirSync(this.dailyDir).filter((name) => name.endsWith(".md"))) {
      const date = f.slice(0, -3);
      if (DATE_RE.test(date)) candidateDailyDates.add(date);
    }
    for (const d of Object.keys(fpMap)) {
      if (DATE_RE.test(d)) candidateDailyDates.add(d);
    }
    for (const d of projectFootprintTouchedDates.keys()) {
      if (DATE_RE.test(d)) candidateDailyDates.add(d);
    }

    for (const date of Array.from(candidateDailyDates).sort()) {
      const fullPath = path.join(this.dailyDir, `${date}.md`);
      const fileExists = fs.existsSync(fullPath);
      const statMtimeMs = fileExists ? fs.statSync(fullPath).mtimeMs : 0;
      const raw = fileExists ? fs.readFileSync(fullPath, "utf8") : "";
      const textSha = sha256Hex(raw);
      let dailyFileSeq = 0;
      if (fileExists) {
        const prevDailyMeta = prevDigestIndex.dailyFileMeta[date];
        const dailyShaChanged = Boolean(prevDailyMeta && prevDailyMeta.sha256 !== textSha);
        dailyFileSeq = prevDailyMeta?.seq ?? 0;
        if (!prevDailyMeta || dailyShaChanged || prevDailyMeta.mtimeMs !== statMtimeMs) {
          if (dailyShaChanged || (!prevDailyMeta && statMtimeMs >= sinceMs)) {
            dailyFileSeq = allocSeq();
          }
          nextDigestIndex.dailyFileMeta[date] = {
            mtimeMs: statMtimeMs,
            sha256: textSha,
            seq: dailyFileSeq
          };
          digestIndexDirty = true;
        }
      }

      const assetPaths = raw ? extractAssetPaths(raw, this.baseDir) : [];
      const assets = assetPaths.map((p) => this.inspectAsset(p));
      const assetEval = evaluateAssets(assets, statMtimeMs);
      const dayMigrations = allMigrations.filter(
        (m) => m.sourceKind === "daily" && m.sourceId === date
      );

      const touchedInfo = projectFootprintTouchedDates.get(date);
      const fpMs = Math.max(getDayFootprintMs(date), touchedInfo?.ms ?? 0);
      const dayEventsRaw = projectFootprintEventDeltasByDate.get(date) || [];

      const contentChanged = fileExists
        ? parsedCursor
          ? passesWindow(statMtimeMs, dailyFileSeq)
          : statMtimeMs >= sinceMs
        : false;
      const assetChanged = parsedCursor
        ? (assetEval.modifiedChanged || assetEval.missingChanged) && assetEval.maxAssetMs > parsedCursor.ms
        : assetEval.modifiedChanged || assetEval.missingChanged;
      const migrationChanged = dayMigrations.some((m) =>
        parsedCursor ? m.epochMs > parsedCursor.ms : m.epochMs >= sinceMs
      );
      const footprintChanged = parsedCursor
        ? dayEventsRaw.length > 0 ||
          (touchedInfo !== undefined && passesWindow(touchedInfo.ms, touchedInfo.seq)) ||
          fpMs > parsedCursor.ms
        : fpMs >= sinceMs;

      if (contentChanged || assetChanged || migrationChanged || footprintChanged) {
        const { lines, dailyNote } = splitDailyRaw(raw);
        const dayFootprints = this.getDayProjectFootprints(date);
        const isClearedFootprint = footprintClearedDates.has(date) && dayFootprints.length === 0;
        if (
          !fileExists &&
          dayFootprints.length === 0 &&
          !fpMap[date] &&
          dayMigrations.length === 0 &&
          !isClearedFootprint
        ) {
          continue;
        }
        const effectiveMs = Math.max(
          statMtimeMs,
          fpMs,
          assetEval.maxAssetMs,
          ...dayMigrations.map((m) => m.epochMs)
        );
        noteReturnedMs(effectiveMs);
        const changeReason: ChangeReason =
          contentChanged && assetChanged
            ? "content_and_asset"
            : contentChanged && footprintChanged
              ? "content_and_footprint"
              : assetEval.missingChanged && !contentChanged
                ? "asset_missing"
                : assetEval.modifiedChanged && !contentChanged
                  ? "asset_modified"
                  : footprintChanged && !contentChanged
                    ? "project_footprint"
                    : !contentChanged && migrationChanged
                      ? "migration_out"
                      : "content";
        const cutoffMeta = this.computeDailyNoteCutoffMeta(
          date,
          dailyNote,
          statMtimeMs,
          dayFootprints
        );
        const dayEvents = [...dayEventsRaw].sort((a, b) =>
          a.eventInstanceId.localeCompare(b.eventInstanceId)
        );
        const refMap = new Map<string, Set<string>>();
        for (const ev of dayEvents) {
          let s = refMap.get(ev.projectId);
          if (!s) {
            s = new Set<string>();
            refMap.set(ev.projectId, s);
          }
          if (ev.lineId) s.add(ev.lineId);
        }
        if (refMap.size === 0) {
          for (const g of dayFootprints) {
            const s = new Set<string>();
            for (const it of g.items) {
              if (it.lineId) s.add(it.lineId);
            }
            refMap.set(g.projectId, s);
          }
        }
        const affectedProjectRefs = Array.from(refMap.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([projectId, lineIdSet]) => ({
            projectId,
            lineIds: Array.from(lineIdSet).sort()
          }));

        const occurredCandidates: string[] = [];
        for (const ev of dayEvents) {
          if (ev.occurredAt) occurredCandidates.push(ev.occurredAt);
        }
        if (occurredCandidates.length === 0) {
          for (const g of dayFootprints) {
            for (const it of g.items) {
              if (it.ts) occurredCandidates.push(it.ts);
            }
            if (g.noteUpdate?.ts) occurredCandidates.push(g.noteUpdate.ts);
          }
        }
        occurredCandidates.sort();
        const occurredAt =
          occurredCandidates.length > 0 ? occurredCandidates[occurredCandidates.length - 1] : date;
        const detectedIso = new Date(effectiveMs).toISOString();

        entries.push({
          kind: "daily",
          id: date,
          eventDate: date,
          occurredAt,
          detectedAt: detectedIso,
          ...(dayEvents.length > 0 ? { events: dayEvents } : {}),
          ...(affectedProjectRefs.length > 0 ? { affectedProjectRefs } : {}),
          changeReason,
          lastModified: detectedIso,
          sha256: textSha,
          bundleSha256: computeBundleSha256(textSha, assets, dayFootprints),
          outlineCount: lines.length,
          dailyNoteChars: dailyNote.trim().length,
          ...cutoffMeta,
          projectFootprintCount: dayFootprints.length,
          ...(isClearedFootprint ? { footprintCleared: true } : {}),
          ...(dayFootprints.length > 0 ? { projectFootprints: dayFootprints } : {}),
          assetPaths,
          assets,
          ...(dayMigrations.length > 0 ? { migratedOut: dayMigrations } : {}),
          outlineLines: lines,
          dailyNote
        });
      }
    }

    if (assetIndexDirty && process.env.FLOWNOTE_READONLY !== "true") {
      this.saveAssetIndex(nextAssetIndex);
    }
    if (digestIndexDirty && process.env.FLOWNOTE_READONLY !== "true") {
      this.saveFootprintDigestIndex(nextDigestIndex);
    }

    entries.sort((a, b) => b.lastModified.localeCompare(a.lastModified));
    const cursorMs = Math.max(nowMs, maxReturnedMs, parsedCursor?.ms ?? 0);
    const nextCursor = `v1:${cursorMs}:${nextDigestIndex.lastSeq}`;
    return {
      since: sinceIso,
      ...(opts?.cursor ? { cursor: opts.cursor } : {}),
      nextCursor,
      includeArchived,
      items: entries,
      deletedItems,
      migrations: migrationsSince
    };
  }

  public getChangesSince(
    sinceIso: string,
    opts?: { includeArchived?: boolean; cursor?: string }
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

  private isMemoQuoteLine(line: string): boolean {
    const t = line.trimStart();
    return t === ">" || t.startsWith("> ") || t.startsWith(">\t");
  }

  private formatNowStamp(now: Date = new Date()): string {
    return `${formatYMD(now)} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  }

  private formatNowIsoMinute(now: Date = new Date()): string {
    return `${formatYMD(now)}T${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  }

  private generateLineId(): string {
    return `l_${crypto.randomBytes(4).toString("hex")}`;
  }

  public toggleTodo(
    date: string,
    opts: { lineNumber?: number; keyword?: string; done?: boolean; status?: "todo" | "doing" | "done" }
  ): { note: DailyNote; updatedLine: number; lineText: string } {
    const filePath = this.notePath(date);
    const prevRaw = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
    const { lines, dailyNote } = splitDailyRaw(prevRaw);
    if (lines.length === 0) {
      throw new Error(`No entries found for date ${date}.`);
    }

    let targetIdx = -1;
    if (opts.lineNumber !== undefined) {
      targetIdx = opts.lineNumber - 1;
      if (targetIdx >= 0 && targetIdx < lines.length && this.isMemoQuoteLine(lines[targetIdx])) {
        throw new Error(`Line ${opts.lineNumber} on ${date} is an attached memo blockquote line, not a todo item.`);
      }
    } else if (opts.keyword) {
      const kw = opts.keyword.toLowerCase();
      targetIdx = lines.findIndex(
        (l) => !this.isMemoQuoteLine(l) && l.toLowerCase().includes(kw)
      );
    }

    if (targetIdx < 0 || targetIdx >= lines.length) {
      throw new Error(`Matching line not found on ${date}.`);
    }

    const original = lines[targetIdx];
    const indentLevel = this.getLineIndent(original);
    const leadingIndent = "  ".repeat(indentLevel);
    const isChecked = /^\s*-\s*\[[xX]\]/.test(original);
    const desiredStatus: "todo" | "doing" | "done" =
      opts.status ?? (opts.done !== undefined ? (opts.done ? "done" : "todo") : isChecked ? "todo" : "done");
    const stripped = original
      .replace(/^\s*-\s*(\[[ xX\-~]\]\s*)?/, "")
      .replace(/\s*<!--\s*(?:done|doing):\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?\s*-->/g, "")
      .trim();
    const stamp = this.formatNowStamp();
    const mark = desiredStatus === "done" ? "x" : desiredStatus === "doing" ? "-" : " ";
    const statusComment =
      desiredStatus === "done"
        ? ` <!-- done:${stamp} -->`
        : desiredStatus === "doing"
          ? ` <!-- doing:${stamp} -->`
          : "";
    const updated = `${leadingIndent}- [${mark}] ${stripped}${statusComment}`;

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
      if (parentIdx >= 0 && parentIdx < lines.length && this.isMemoQuoteLine(lines[parentIdx])) {
        throw new Error(`Line ${opts.parentLineNumber} on ${date} is an attached memo blockquote line, not a parent item.`);
      }
    } else if (opts.parentKeyword) {
      const kw = opts.parentKeyword.toLowerCase();
      parentIdx = lines.findIndex(
        (l) => !this.isMemoQuoteLine(l) && l.toLowerCase().includes(kw)
      );
    }

    if (parentIdx < 0 || parentIdx >= lines.length) {
      throw new Error(`Matching parent line not found on ${date}.`);
    }

    const parentIndent = this.getLineIndent(lines[parentIdx]);
    if (parentIndent >= 9) {
      throw new Error("Maximum nesting depth (10 levels) reached.");
    }

    // Insert right after the parent's attached memo block AND its entire contiguous subtree
    let insertIdx = parentIdx + 1;
    while (
      insertIdx < lines.length &&
      (this.isMemoQuoteLine(lines[insertIdx]) || this.getLineIndent(lines[insertIdx]) > parentIndent)
    ) {
      insertIdx += 1;
    }

    const childIndent = parentIndent + 1;
    const prefix = "  ".repeat(childIndent);
    const asTodo = opts.asTodo ?? true;
    const body = cleaned.replace(/^\s*-\s*(\[[ xX\-~]\]\s*)?/, "").trim();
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

  public updateNoteLine(date: string, lineNumber: number, newContent: string,expectedLine?:string): DailyNote {
    const filePath = this.notePath(date);
    const prevRaw = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
    const { lines, dailyNote } = splitDailyRaw(prevRaw);
    const idx = lineNumber - 1;
    if (idx < 0 || idx >= lines.length) {
      throw new Error(`Line ${lineNumber} out of range (1..${lines.length}) for ${date}.`);
    }
    if(expectedLine!==undefined && lines[idx]!==expectedLine) this.preserveWriteConflict("daily",date,expectedLine,lines[idx],newContent);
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
      const notesChars =
        notesBody.length +
        parseProjectBoard(raw, id).activeCards.reduce(
          (sum, c) => sum + (c.id === "main" ? 0 : c.body?.length || 0),
          0
        );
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
        ...(meta.kind ? { kind: meta.kind } : {}),
        ...(meta.topicId ? { topicId: meta.topicId } : {}),
        ...(meta.color ? { color: meta.color } : {}),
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

    // Resolve topicTitle on child tasks and aggregate child task stats into each Topic summary
    const byId = new Map<string, ProjectSummary>();
    for (const p of out) byId.set(p.id, p);
    for (const p of out) {
      if (p.topicId) {
        const parent = byId.get(p.topicId);
        if (parent && parent.kind === "topic") {
          p.topicTitle = parent.title;
          parent.totalTodos += p.totalTodos;
          parent.doingCount += p.doingCount;
          parent.doneCount += p.doneCount;
          parent.childTaskCount = (parent.childTaskCount ?? 0) + 1;
        }
      }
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

  private touchProjectMetaUpdated(raw: string, now: Date = new Date()): string {
    const updVal = this.formatNowIsoMinute(now);
    const metaRe = /(<!--\s*project-meta:)([^>]*?)(-->)/;
    if (!metaRe.test(raw)) return raw;
    return raw.replace(metaRe, (_full, open, body, close) => {
      if (/\bupdated=[^\s>]+/.test(body)) {
        return `${open}${body.replace(/\bupdated=[^\s>]+/, `updated=${updVal}`)}${close}`;
      }
      return `${open}${body.trimEnd()} updated=${updVal} ${close}`;
    });
  }

  private splitProjectOutlineSections(raw: string): {
    prefixPart: string;
    outlineLines: string[];
    suffixPart: string;
  } {
    const norm = raw.replace(/\r\n/g, "\n");
    const notesAnchorIdx = norm.indexOf("<!-- flownote:notes-start -->");
    const notesHdrIdx = norm.indexOf("\n## 任务笔记\n");
    const notesSplit =
      notesAnchorIdx >= 0 ? notesAnchorIdx : notesHdrIdx >= 0 ? notesHdrIdx : -1;
    const beforeNotes = notesSplit >= 0 ? norm.slice(0, notesSplit) : norm;
    const logIdx = beforeNotes.indexOf("\n## 进展手记");
    const outlineSectionEnd = logIdx >= 0 ? logIdx : notesSplit >= 0 ? notesSplit : norm.length;

    const headAndOutline = norm.slice(0, outlineSectionEnd);
    const suffixPart = norm.slice(outlineSectionEnd);

    const outlineHdrRe = /^##\s+任务大纲\s*$/m;
    const hdrMatch = headAndOutline.match(outlineHdrRe);
    if (hdrMatch && hdrMatch.index !== undefined) {
      const hdrEnd = hdrMatch.index + hdrMatch[0].length;
      const prefixPart = headAndOutline.slice(0, hdrEnd);
      const bodyRaw = headAndOutline.slice(hdrEnd).replace(/^\n+/, "").replace(/\n+$/, "");
      const outlineLines = bodyRaw ? bodyRaw.split("\n") : [];
      return { prefixPart, outlineLines, suffixPart };
    }

    // Legacy project file without explicit `## 任务大纲` header
    const rawLines = headAndOutline.split("\n");
    let firstItemIdx = 0;
    while (firstItemIdx < rawLines.length) {
      const t = rawLines[firstItemIdx].trim();
      if (!t || t.startsWith("# ") || t.startsWith("## ") || /^<!--\s*project-meta:/.test(t)) {
        firstItemIdx++;
      } else {
        break;
      }
    }
    const prefixPart = `${rawLines.slice(0, firstItemIdx).join("\n").trimEnd()}\n\n## 任务大纲`;
    const outlineLines = rawLines
      .slice(firstItemIdx)
      .join("\n")
      .replace(/^\n+/, "")
      .replace(/\n+$/, "")
      .split("\n")
      .filter((l) => l.trim().length > 0);
    return { prefixPart, outlineLines, suffixPart };
  }

  private joinProjectOutlineSections(
    prefixPart: string,
    outlineLines: string[],
    suffixPart: string,
    now: Date = new Date()
  ): string {
    const cleanPrefix = this.touchProjectMetaUpdated(prefixPart.trimEnd(), now);
    const body = outlineLines.join("\n").trimEnd();
    const head = body ? `${cleanPrefix}\n${body}` : cleanPrefix;
    const cleanSuffix = suffixPart.replace(/^\n+/, "").trimEnd();
    return cleanSuffix ? `${head}\n\n${cleanSuffix}\n` : `${head}\n`;
  }

  private getOutlineMemoEnd(outlineLines: string[], itemIdx: number): number {
    let i = itemIdx + 1;
    while (i < outlineLines.length && this.isMemoQuoteLine(outlineLines[i])) {
      i += 1;
    }
    return i;
  }

  private getOutlineSubtreeEnd(outlineLines: string[], itemIdx: number): number {
    const baseIndent = this.getLineIndent(outlineLines[itemIdx]);
    let i = this.getOutlineMemoEnd(outlineLines, itemIdx);
    while (i < outlineLines.length) {
      if (this.isMemoQuoteLine(outlineLines[i])) {
        i += 1;
        continue;
      }
      if (this.getLineIndent(outlineLines[i]) <= baseIndent) break;
      i += 1;
    }
    return i;
  }

  private stripOutlineLineCleanText(rawLine: string): string {
    const trimmed = rawLine.trimStart();
    return trimmed
      .replace(/^-\s*\[[ xX\-~]\]\s*/, "")
      .replace(/^[-*•]\s+/, "")
      .replace(/^\d+\.\s+/, "")
      .replace(/\s*<!--[^>]*-->/g, "")
      .replace(/<[^>]+>/g, "")
      .trim();
  }

  private computeOutlineAncestorPath(outlineLines: string[], targetIdx: number): string | undefined {
    const depth = this.getLineIndent(outlineLines[targetIdx]);
    if (depth <= 0) return undefined;
    const chain: string[] = [];
    let need = depth - 1;
    for (let i = targetIdx - 1; i >= 0 && need >= 0; i--) {
      if (this.isMemoQuoteLine(outlineLines[i])) continue;
      const ind = this.getLineIndent(outlineLines[i]);
      if (ind <= need) {
        const txt = this.stripOutlineLineCleanText(outlineLines[i]);
        if (txt) chain.unshift(txt);
        need = ind - 1;
      }
    }
    return chain.length > 0 ? chain.join(" › ") : undefined;
  }

  private locateProjectOutlineIndex(
    outlineLines: string[],
    opts: { lineId?: string; keyword?: string; parentKeyword?: string }
  ): number {
    if (opts.lineId && opts.lineId.trim()) {
      const targetId = opts.lineId.trim();
      const idx = outlineLines.findIndex((ln) => {
        if (this.isMemoQuoteLine(ln)) return false;
        const m = ln.match(/<!--\s*id:([A-Za-z0-9_-]{2,64})\s*-->/);
        return m ? m[1] === targetId : false;
      });
      if (idx < 0) {
        throw new Error(`Outline item with id "${targetId}" not found in project.`);
      }
      return idx;
    }

    if (!opts.keyword || !opts.keyword.trim()) {
      throw new Error("Must provide either line_id or keyword to locate an outline item.");
    }
    const kw = opts.keyword.trim().toLowerCase();

    let searchStart = 0;
    let searchEnd = outlineLines.length;
    if (opts.parentKeyword && opts.parentKeyword.trim()) {
      const pkw = opts.parentKeyword.trim().toLowerCase();
      const parentIdx = outlineLines.findIndex(
        (ln) => !this.isMemoQuoteLine(ln) && this.stripOutlineLineCleanText(ln).toLowerCase().includes(pkw)
      );
      if (parentIdx < 0) {
        throw new Error(`Parent item matching "${opts.parentKeyword}" not found in project.`);
      }
      searchStart = this.getOutlineMemoEnd(outlineLines, parentIdx);
      searchEnd = this.getOutlineSubtreeEnd(outlineLines, parentIdx);
    }

    for (let i = searchStart; i < searchEnd; i++) {
      if (this.isMemoQuoteLine(outlineLines[i])) continue;
      if (this.stripOutlineLineCleanText(outlineLines[i]).toLowerCase().includes(kw)) {
        return i;
      }
    }
    throw new Error(
      opts.parentKeyword
        ? `Item matching "${opts.keyword}" under "${opts.parentKeyword}" not found in project.`
        : `Item matching "${opts.keyword}" not found in project.`
    );
  }

  private formatMemoQuoteBlock(
    itemIndent: number,
    memoText: string,
    createdIso: string,
    updatedIso: string
  ): string[] {
    const clean = memoText.replace(/\r\n/g, "\n").replace(/\n+$/, "");
    if (!clean.trim()) return [];
    const memoPrefix = `${"  ".repeat(itemIndent)}  `;
    const out = [`${memoPrefix}> <!-- memo: created=${createdIso} updated=${updatedIso} -->`];
    for (const sub of clean.split("\n")) {
      out.push(sub.length > 0 ? `${memoPrefix}> ${sub}` : `${memoPrefix}>`);
    }
    return out;
  }

  public addProjectItem(
    idOrKeyword: string,
    opts: {
      content: string;
      parentId?: string;
      parentKeyword?: string;
      itemType?: "todo" | "numbered" | "bullet" | "plain";
      status?: "todo" | "doing" | "done";
      memo?: string;
    }
  ): { id: string; projectTitle: string; lineId: string; lineText: string; indent: number } {
    const cleaned = (opts.content || "").replace(/\r?\n/g, " ").trim();
    if (!cleaned) {
      throw new Error("Item content cannot be empty.");
    }
    const { id, content: prevRaw } = this.getProject(idOrKeyword);
    const meta = parseProjectMetaFlags(prevRaw);
    const projectTitle = meta.title || id;
    const filePath = this.projectPath(id);
    const { prefixPart, outlineLines, suffixPart } = this.splitProjectOutlineSections(prevRaw);

    let insertIdx = outlineLines.length;
    let targetIndent = 0;
    if (opts.parentId || opts.parentKeyword) {
      const parentIdx = this.locateProjectOutlineIndex(outlineLines, {
        lineId: opts.parentId,
        keyword: opts.parentKeyword
      });
      const parentIndent = this.getLineIndent(outlineLines[parentIdx]);
      if (parentIndent >= 9) {
        throw new Error("Maximum nesting depth (10 levels) reached.");
      }
      targetIndent = parentIndent + 1;
      insertIdx = this.getOutlineSubtreeEnd(outlineLines, parentIdx);
    }

    const now = this.getNow();
    const stamp = this.formatNowStamp(now);
    const isoMinute = this.formatNowIsoMinute(now);
    const lineId = this.generateLineId();
    const itemType = opts.itemType ?? "todo";
    const status = opts.status ?? "todo";
    const pad = "  ".repeat(targetIndent);
    const body = cleaned
      .replace(/^-\s*\[[ xX\-~]\]\s*/, "")
      .replace(/^[-*•]\s+/, "")
      .trim();

    let statusMeta = "";
    let formattedLine: string;
    if (itemType === "todo") {
      const mark = status === "done" ? "x" : status === "doing" ? "-" : " ";
      if (status === "done") statusMeta = ` <!-- done:${stamp} -->`;
      else if (status === "doing") statusMeta = ` <!-- doing:${stamp} -->`;
      formattedLine = `${pad}- [${mark}] ${body} <!-- id:${lineId} --> <!-- created:${stamp} -->${statusMeta}`;
    } else if (itemType === "numbered") {
      let seq = 1;
      for (let i = insertIdx - 1; i >= 0; i--) {
        if (this.isMemoQuoteLine(outlineLines[i])) continue;
        const ind = this.getLineIndent(outlineLines[i]);
        if (ind < targetIndent) break;
        if (ind === targetIndent && /^\d+\.\s+/.test(outlineLines[i].trimStart())) {
          const m = outlineLines[i].trimStart().match(/^(\d+)\.\s+/);
          if (m) seq = Number(m[1]) + 1;
          break;
        }
      }
      formattedLine = `${pad}${seq}. ${body.replace(/^\d+\.\s+/, "")} <!-- id:${lineId} --> <!-- created:${stamp} -->`;
    } else if (itemType === "bullet") {
      formattedLine = `${pad}- ${body} <!-- id:${lineId} --> <!-- created:${stamp} -->`;
    } else {
      formattedLine = `${pad}${body} <!-- id:${lineId} --> <!-- created:${stamp} -->`;
    }

    const memoLines = opts.memo?.trim()
      ? this.formatMemoQuoteBlock(targetIndent, opts.memo, isoMinute, isoMinute)
      : [];

    const nextOutline = [...outlineLines];
    nextOutline.splice(insertIdx, 0, formattedLine, ...memoLines);
    const nextRaw = this.joinProjectOutlineSections(prefixPart, nextOutline, suffixPart, now);

    this.recordHistory("add_project_item", id, prevRaw, nextRaw);
    this.atomicWrite(filePath, nextRaw);
    this.syncFileMtimeIfCustomClock(filePath, now);

    if (itemType === "todo") {
      const ancestorPath = this.computeOutlineAncestorPath(nextOutline, insertIdx);
      this.recordProjectLineFootprint(
        id,
        projectTitle,
        {
          lineId,
          state: status,
          baselineState: "absent",
          leafText: body,
          ancestorPath,
          createdAt: stamp
        },
        now
      );
    }

    return { id, projectTitle, lineId, lineText: formattedLine, indent: targetIndent };
  }

  public updateProjectItem(
    idOrKeyword: string,
    opts: {
      lineId?: string;
      keyword?: string;
      parentKeyword?: string;
      newText?: string;
      expectedText?:string;
      expectedStatus?:"todo"|"doing"|"done";
      status?: "todo" | "doing" | "done";
    }
  ): { id: string; projectTitle: string; lineId: string; lineText: string; unchanged?: boolean } {
    if (opts.newText === undefined && opts.status === undefined) {
      throw new Error("Must provide new_text and/or status to update_project_item.");
    }
    const { id, content: prevRaw } = this.getProject(idOrKeyword);
    const meta = parseProjectMetaFlags(prevRaw);
    const projectTitle = meta.title || id;
    const filePath = this.projectPath(id);
    const { prefixPart, outlineLines, suffixPart } = this.splitProjectOutlineSections(prevRaw);

    const targetIdx = this.locateProjectOutlineIndex(outlineLines, {
      lineId: opts.lineId,
      keyword: opts.keyword,
      parentKeyword: opts.parentKeyword
    });
    const original = outlineLines[targetIdx];
    const indent = this.getLineIndent(original);
    const pad = "  ".repeat(indent);
    const trimmed = original.trimStart();

    // Extract & preserve existing metadata comments
    const idMatch = trimmed.match(/<!--\s*id:([A-Za-z0-9_-]{2,64})\s*-->/);
    const fromMatch = trimmed.match(/<!--\s*from:([A-Za-z0-9_.:-]{2,80})\s*-->/);
    const originMatch = trimmed.match(/<!--\s*origin:([^>]+?)\s*-->/);
    const createdMatch = trimmed.match(/<!--\s*created:([^>]+?)\s*-->/);
    const doingMatch = trimmed.match(/<!--\s*doing:([^>]+?)\s*-->/);
    const doneMatch = trimmed.match(/<!--\s*done:([^>]+?)\s*-->/);
    const statusMatch = trimmed.match(/<!--\s*status:(not_started|queued|running|succeeded|failed|canceled)\s*-->/);
    const numMatch = trimmed.match(/<!--\s*num:(arabic|chinese|circled|paren|roman|alpha)\s*-->/);
    const scheduleMatch = trimmed.match(/<!--\s*sched:(\d{4}-\d{2}-\d{2}:[A-Za-z0-9%._!~*'()\-]+)\s*-->/);
    const hasNomove = /<!--\s*nomove\s*-->/.test(trimmed);

    const lineId = idMatch?.[1] || this.generateLineId();
    const now = this.getNow();
    const stamp = this.formatNowStamp(now);
    const createdVal = createdMatch?.[1]?.trim() || stamp;

    const todoMatch = trimmed.match(/^-\s*\[([ xX\-~])\]\s*/);
    const numPrefixMatch = !todoMatch ? trimmed.match(/^(\d+)\.\s+/) : null;
    const bulletMatch = !todoMatch && !numPrefixMatch ? trimmed.match(/^[-*•]\s+/) : null;

    const prevTodoState: "todo" | "doing" | "done" = todoMatch
      ? todoMatch[1].toLowerCase() === "x"
        ? "done"
        : todoMatch[1] === "-" || todoMatch[1] === "~"
          ? "doing"
          : "todo"
      : "todo";

    const currentBody = trimmed
      .replace(/^-\s*\[[ xX\-~]\]\s*/, "")
      .replace(/^\d+\.\s+/, "")
      .replace(/^[-*•]\s+/, "")
      .replace(/\s*<!--[^>]*-->/g, "")
      .trim();

    if(opts.newText!==undefined&&opts.expectedText!==undefined&&opts.expectedText.trim()!==currentBody) this.preserveWriteConflict("project",id,opts.expectedText,currentBody,opts.newText);
    if(opts.status!==undefined&&opts.expectedStatus!==undefined&&opts.expectedStatus!==prevTodoState) this.preserveWriteConflict("project",id,opts.expectedStatus,prevTodoState,opts.status);
    const nextBody =
      opts.newText !== undefined
        ? opts.newText.replace(/\r?\n/g, " ").trim()
        : currentBody;
    if (!nextBody) {
      throw new Error("Updated item text cannot be empty.");
    }

    const nextStatus = opts.status ?? prevTodoState;
    const isTodoAfter = Boolean(todoMatch) || opts.status !== undefined;
    const textChanged = nextBody !== currentBody;
    const statusChanged = opts.status !== undefined && nextStatus !== prevTodoState;
    const typeChanged = !todoMatch && opts.status !== undefined;

    // Idempotent no-op guard: saving identical text & status emits zero new events or timestamp noise
    if (!textChanged && !statusChanged && !typeChanged) {
      return { id, projectTitle, lineId, lineText: original, unchanged: true };
    }

    let lead: string;
    if (isTodoAfter) {
      const mark = nextStatus === "done" ? "x" : nextStatus === "doing" ? "-" : " ";
      lead = `${pad}- [${mark}] `;
    } else if (numPrefixMatch) {
      lead = `${pad}${numPrefixMatch[1]}. `;
    } else if (bulletMatch) {
      lead = `${pad}- `;
    } else {
      lead = pad;
    }

    const metaParts: string[] = [`<!-- id:${lineId} -->`];
    if (fromMatch?.[1]) metaParts.push(`<!-- from:${fromMatch[1]} -->`);
    if (originMatch?.[1]) metaParts.push(`<!-- origin:${originMatch[1].trim()} -->`);
    metaParts.push(`<!-- created:${createdVal} -->`);
    if (stamp !== createdVal) metaParts.push(`<!-- updated:${stamp} -->`);

    if (isTodoAfter) {
      if (nextStatus === "doing") {
        const doingTs = opts.status === "doing" && prevTodoState !== "doing"
          ? stamp
          : doingMatch?.[1]?.trim() || stamp;
        metaParts.push(`<!-- doing:${doingTs} -->`);
      } else if (nextStatus === "done") {
        const doneTs = opts.status === "done" && prevTodoState !== "done"
          ? stamp
          : doneMatch?.[1]?.trim() || stamp;
        metaParts.push(`<!-- done:${doneTs} -->`);
      }
      if (statusMatch?.[1] && opts.status === undefined) {
        metaParts.push(`<!-- status:${statusMatch[1]} -->`);
      }
    } else if (statusMatch?.[1]) {
      if (doingMatch?.[1]) metaParts.push(`<!-- doing:${doingMatch[1].trim()} -->`);
      if (doneMatch?.[1]) metaParts.push(`<!-- done:${doneMatch[1].trim()} -->`);
      metaParts.push(`<!-- status:${statusMatch[1]} -->`);
    }
    if (numMatch?.[1]) metaParts.push(`<!-- num:${numMatch[1]} -->`);
    if (scheduleMatch?.[1]) metaParts.push("<!-- sched:" + scheduleMatch[1] + " -->");
    if (hasNomove) metaParts.push(`<!-- nomove -->`);

    const updMatch = trimmed.match(/<!--\s*updated:([^>]+?)\s*-->/);
    const todayYmd = formatYMD(now);
    const prevEffectiveTs =
      (prevTodoState === "done" ? doneMatch?.[1] || updMatch?.[1] : undefined) ||
      (prevTodoState === "doing" ? doingMatch?.[1] || updMatch?.[1] || createdMatch?.[1] : undefined) ||
      updMatch?.[1] ||
      createdMatch?.[1] ||
      "";
    const prevYmdMatch = prevEffectiveTs.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    const prevDateYmd = prevYmdMatch ? prevYmdMatch[1] : "";

    // Preserve pre-overwrite wording for earlier historical dates so editing a job ID on Day N+1
    // (e.g. 106713 -> 107038) NEVER retroactively overwrites Day N even for Markdown-only tasks!
    if (textChanged && prevDateYmd && prevDateYmd !== todayYmd) {
      const ledger = this.loadTaskRunsLedger();
      const key=taskRunOwnership(this.getMigrations(),this.buildOutlineLineLookup()).record(ledger.byLine,id,lineId)?.[0]||`${id}:${lineId}`;
      const existingRec: TaskLineRunRecord = ledger.byLine[key] || {
        projectId: id,
        lineId,
        attempts: []
      };
      const revisions = [...(existingRec.revisions || [])];
      if (!revisions.some((r) => r.date === prevDateYmd)) {
        revisions.push({
          date: prevDateYmd,
          ts: prevEffectiveTs.trim() || prevDateYmd,
          text: currentBody,
          recordedAtMs: now.getTime()
        });
        ledger.byLine[key] = { ...existingRec, revisions };
        this.saveTaskRunsLedger(ledger);
        this.syncFileMtimeIfCustomClock(this.taskRunsPath, now);
      }
    }

    const updatedLine = `${lead}${nextBody} ${metaParts.join(" ")}`;
    const nextOutline = [...outlineLines];
    nextOutline[targetIdx] = updatedLine;

    const nextRaw = this.joinProjectOutlineSections(prefixPart, nextOutline, suffixPart, now);
    this.recordHistory("update_project_item", id, prevRaw, nextRaw);
    this.atomicWrite(filePath, nextRaw);
    this.syncFileMtimeIfCustomClock(filePath, now);

    // P1-1: Record a same-day OR cross-day footprint for ANY effective text or status change.
    // Non-active `todo` lines whose text was edited without changing status are tagged `textEdited: true`
    // so they appear in deltas/revisions without polluting active `doing` lists.
    if (isTodoAfter || textChanged) {
      const ancestorPath = this.computeOutlineAncestorPath(nextOutline, targetIdx);
      const isTextOnlyOnTodo = !statusChanged && !typeChanged && nextStatus === "todo" && textChanged;
      this.recordProjectLineFootprint(
        id,
        projectTitle,
        {
          lineId,
          state: nextStatus,
          baselineState: prevTodoState,
          previousLeafText:currentBody,
          leafText: nextBody,
          ancestorPath,
          createdAt: createdVal,
          ...(isTextOnlyOnTodo ? { textEdited: true } : {})
        },
        now
      );
    }

    return { id, projectTitle, lineId, lineText: updatedLine };
  }

  public recordTaskRun(
    idOrKeyword: string,
    opts: {
      lineId?: string;
      keyword?: string;
      parentKeyword?: string;
      jobId?: string;
      scheduler?: string;
      cluster?: string;
      arrayIndex?: string;
      newSubmission?: boolean;
      source?: "ui_click" | "mcp_receipt" | "manual_edit";
      startedAt?: string;
      endedAt?: string;
      occurredDate?: string;
      status?: TaskRunStatus;
      artifactStatus?: TaskArtifactStatus;
      summary?: string;
      failureReason?: string;
      receipt?: string;
      continuedFromAttemptId?: string;
      sourceText?: string;
      idempotencyKey?: string;
      updateLineText?: string;
      previousRunUpdate?: {
        attemptId?: string;
        status?: TaskRunStatus;
        artifactStatus?: TaskArtifactStatus;
        endedAt?: string;
        failureReason?: string;
        summary?: string;
        receipt?: string;
      };
    }
  ): {
    id: string;
    projectTitle: string;
    lineId: string;
    deduplicated: boolean;
    attempt: TaskRunAttempt;
    currentAttemptId: string;
    attempts: TaskRunAttempt[];
    deduplicatedRuns: DeduplicatedJobRun[];
  } {
    const { id, content: prevRaw } = this.getProject(idOrKeyword);
    const meta = parseProjectMetaFlags(prevRaw);
    const projectTitle = meta.title || id;
    const { prefixPart, outlineLines, suffixPart } = this.splitProjectOutlineSections(prevRaw);
    const targetIdx = this.locateProjectOutlineIndex(outlineLines, {
      lineId: opts.lineId,
      keyword: opts.keyword,
      parentKeyword: opts.parentKeyword
    });
    const original = outlineLines[targetIdx];
    const trimmed = original.trimStart();
    const idMatch = trimmed.match(/<!--\s*id:([A-Za-z0-9_-]{2,64})\s*-->/);
    const lineId = idMatch?.[1] || this.generateLineId();

    const currentBody = trimmed
      .replace(/^-\s*\[[ xX\-~]\]\s*/, "")
      .replace(/^\d+\.\s+/, "")
      .replace(/^[-*•]\s+/, "")
      .replace(/\s*<!--[^>]*-->/g, "")
      .trim();

    const now = this.getNow();
    const rawNowMs = now.getTime();
    const nowIso = now.toISOString();
    const occurredDate =
      opts.occurredDate && DATE_RE.test(opts.occurredDate)
        ? opts.occurredDate
        : opts.startedAt && DATE_RE.test(opts.startedAt.slice(0, 10))
          ? opts.startedAt.slice(0, 10)
          : opts.endedAt && DATE_RE.test(opts.endedAt.slice(0, 10))
            ? opts.endedAt.slice(0, 10)
            : formatYMD(now);

    const ledger = this.loadTaskRunsLedger();
    const key=taskRunOwnership(this.getMigrations(),this.buildOutlineLineLookup()).record(ledger.byLine,id,lineId)?.[0]||`${id}:${lineId}`;
    const rec: TaskLineRunRecord = ledger.byLine[key]
      ? {
          ...ledger.byLine[key],
          attempts: [...(ledger.byLine[key].attempts || [])],
          ...(ledger.byLine[key].revisions ? { revisions: [...ledger.byLine[key].revisions!] } : {})
        }
      : {
          projectId: id,
          lineId,
          attempts: []
        };

    // Compute strictly monotonic seq & recordedAtMs for deterministic same-minute ordering (#612)
    let maxExistingSeq = 0;
    let maxExistingMs = 0;
    for (const a of rec.attempts) {
      if (Number.isFinite(a.seq) && Number(a.seq) > maxExistingSeq) maxExistingSeq = Number(a.seq);
      if (Number.isFinite(a.recordedAtMs) && a.recordedAtMs > maxExistingMs) maxExistingMs = a.recordedAtMs;
      if (Array.isArray(a.statusHistory)) {
        for (const ev of a.statusHistory) {
          if (Number.isFinite(ev.seq) && Number(ev.seq) > maxExistingSeq) maxExistingSeq = Number(ev.seq);
          if (Number.isFinite(ev.recordedAtMs) && ev.recordedAtMs > maxExistingMs) maxExistingMs = ev.recordedAtMs;
        }
      }
    }
    const nextSeq = maxExistingSeq + 1;
    const effNowMs = Math.max(rawNowMs, maxExistingMs);

    // 1. Exact idempotencyKey retry protection
    if (opts.idempotencyKey) {
      const existing = rec.attempts.find((a) => a.idempotencyKey === opts.idempotencyKey);
      if (existing) {
        rec.currentAttemptId = rec.currentAttemptId || existing.attemptId;
        ledger.byLine[key] = rec;
        this.saveTaskRunsLedger(ledger);
        return {
          id,
          projectTitle,
          lineId,
          deduplicated: true,
          attempt: existing,
          currentAttemptId: rec.currentAttemptId,
          attempts: rec.attempts,
          deduplicatedRuns: deduplicateLineRuns(rec.attempts)
        };
      }
    }

    const incomingJobId = opts.jobId?.trim() || undefined;
    const incomingCluster = opts.cluster?.trim() || undefined;
    const incomingArrayIndex = opts.arrayIndex?.trim() || undefined;
    const incomingReceipt = opts.receipt?.trim() || undefined;
    const incomingStartedAt = opts.startedAt?.trim() || undefined;
    const incomingEndedAt = opts.endedAt?.trim() || undefined;
    let incomingStatus: TaskRunStatus = opts.status ?? "unknown";
    const incomingArtifact: TaskArtifactStatus = opts.artifactStatus ?? "unknown";
    const incomingSource = opts.source ?? (incomingReceipt ? "mcp_receipt" : undefined);

    // 2. Semantic submission matching (P1-2): collapse duplicate receipts (e.g. 108929) and attach
    //    lifecycle transitions / receipt backfills to the same submission (e.g. 108931, 109032)
    //    without merging distinct jobIds, distinct clusters, distinct arrayIndex, or explicit newSubmission.
    const matchedSubmission = findMatchingSubmissionAttempt(rec.attempts, {
      jobId: incomingJobId,
      cluster: incomingCluster,
      arrayIndex: incomingArrayIndex,
      receipt: incomingReceipt,
      startedAt: incomingStartedAt,
      endedAt: incomingEndedAt,
      occurredDate,
      scheduler: opts.scheduler,
      newSubmission: opts.newSubmission
    });

    if (matchedSubmission) {
      const existing = { ...matchedSubmission.attempt };
      const norm = (s?: string) => (s || "").trim().toLowerCase();
      const prevHist: TaskRunStatusEvent[] =
        Array.isArray(existing.statusHistory) && existing.statusHistory.length > 0
          ? [...existing.statusHistory]
          : [
              {
                status: existing.status,
                occurredDate: existing.occurredDate,
                at: existing.endedAt || existing.startedAt || existing.recordedAt || existing.occurredDate,
                recordedAtMs: existing.recordedAtMs,
                seq: existing.seq ?? 0,
                ...(existing.summary ? { summary: existing.summary } : {}),
                ...(existing.receipt ? { receipt: existing.receipt } : {}),
                ...(existing.source ? { source: existing.source } : {})
              }
            ];

      if (opts.status === undefined) incomingStatus = existing.status;
      const prior = prevHist.at(-1)!;
      prevHist[prevHist.length - 1] = { ...prior, startedAt: existing.startedAt, endedAt: existing.endedAt, artifactStatus: existing.artifactStatus };
      // Replaying an older registration must not reopen a confirmed terminal attempt.
      const stale = activeStatus(incomingStatus) && hasTerminalReceipt(existing) &&
        (incomingSource !== "mcp_receipt" || (!!incomingStartedAt && !!existing.endedAt && incomingStartedAt <= existing.endedAt));
      const replay = activeStatus(existing.status) && !activeStatus(incomingStatus) && prevHist.slice(0,-1).some(e =>
        e.status === incomingStatus && ((!!incomingReceipt && e.receipt === incomingReceipt && (!incomingEndedAt || e.endedAt === incomingEndedAt))
          || (!!incomingEndedAt && e.endedAt === incomingEndedAt && e.source === incomingSource)));
      const oldClick = activeStatus(existing.status) && incomingSource === "ui_click" && !activeStatus(incomingStatus) &&
        (occurredDate < existing.occurredDate || (!!incomingEndedAt && prevHist.some(e => e.status === incomingStatus && e.endedAt === incomingEndedAt)));
      if (stale || oldClick || replay) return {
        id, projectTitle, lineId, deduplicated: true, attempt: existing,
        currentAttemptId: rec.currentAttemptId || existing.attemptId, attempts: rec.attempts,
        deduplicatedRuns: deduplicateLineRuns(rec.attempts)
      };
      const isSameStatus = existing.status === incomingStatus;
      const isDuplicateRetry =
        isSameStatus &&
        (!incomingReceipt || !existing.receipt || norm(incomingReceipt) === norm(existing.receipt)) &&
        (!incomingStartedAt || !existing.startedAt || incomingStartedAt === existing.startedAt) &&
        (!incomingEndedAt || !existing.endedAt || incomingEndedAt === existing.endedAt) &&
        (incomingArtifact === "unknown" || existing.artifactStatus === incomingArtifact);

      // Enrich missing credible fields even on duplicate/receipt backfill
      let enriched = false;
      if (incomingCluster && !existing.cluster) {
        existing.cluster = incomingCluster;
        enriched = true;
      }
      if (incomingArrayIndex && !existing.arrayIndex) {
        existing.arrayIndex = incomingArrayIndex;
        enriched = true;
      }
      if (opts.scheduler?.trim() && !existing.scheduler) {
        existing.scheduler = opts.scheduler.trim();
        enriched = true;
      }
      if (incomingReceipt && !existing.receipt) {
        existing.receipt = incomingReceipt;
        enriched = true;
      }
      if (incomingSource === "mcp_receipt" && !hasTerminalReceipt(matchedSubmission.attempt) &&
          existing.source === "ui_click" && existing.artifactStatus === "complete" && incomingArtifact === "unknown") {
        existing.artifactStatus = "unknown";
        enriched = true;
      }
      if (incomingSource && incomingSource !== existing.source && (!hasTerminalReceipt(matchedSubmission.attempt) || incomingSource === "mcp_receipt")) {
        existing.source = incomingSource;
        enriched = true;
      }
      if (incomingStartedAt && incomingStartedAt !== existing.startedAt &&
        (!existing.startedAt || existing.startedAt === existing.endedAt ||
         (incomingSource !== "ui_click" && incomingEndedAt && computeRunDuration(incomingStartedAt, incomingEndedAt).durationKnown))) {
        existing.startedAt = incomingStartedAt;
        enriched = true;
      }
      if (!activeStatus(incomingStatus) && incomingEndedAt && (!existing.endedAt || incomingEndedAt !== existing.endedAt)) {
        existing.endedAt = incomingEndedAt;
        enriched = true;
      }
      if (incomingArtifact !== "unknown" && existing.artifactStatus !== incomingArtifact) {
        existing.artifactStatus = incomingArtifact;
        enriched = true;
      }
      if (opts.summary?.trim() && opts.summary.trim() !== existing.summary) {
        existing.summary = opts.summary.trim();
        enriched = true;
      }
      if (opts.failureReason?.trim() && opts.failureReason.trim() !== existing.failureReason) {
        existing.failureReason = opts.failureReason.trim();
        enriched = true;
      }
      if (opts.idempotencyKey && !existing.idempotencyKey) {
        existing.idempotencyKey = opts.idempotencyKey;
        enriched = true;
      }
      if (activeStatus(incomingStatus)) {
        existing.endedAt = undefined;
        if (existing.artifactStatus === "complete" && incomingArtifact !== "complete" && !hasTerminalReceipt(matchedSubmission.attempt)) existing.artifactStatus = "unknown";
      }
      existing.submissionKey = buildSubmissionKey(existing);

      if (isDuplicateRetry) {
        if (enriched) {
          existing.recordedAt = nowIso;
          existing.recordedAtMs = effNowMs;
          existing.seq = nextSeq;
          existing.statusHistory = [...prevHist.slice(0, -1), {
            ...prevHist.at(-1)!, source: existing.source, receipt: existing.receipt, summary: existing.summary,
            startedAt: existing.startedAt, endedAt: existing.endedAt, artifactStatus: existing.artifactStatus
          }];
          rec.attempts[matchedSubmission.index] = existing;
          rec.currentAttemptId ||= existing.attemptId;
          ledger.byLine[key] = rec;
          this.saveTaskRunsLedger(ledger);
          this.syncFileMtimeIfCustomClock(this.taskRunsPath, now);
        }
        return {
          id,
          projectTitle,
          lineId,
          deduplicated: true,
          attempt: existing,
          currentAttemptId: rec.currentAttemptId || existing.attemptId,
          attempts: rec.attempts,
          deduplicatedRuns: deduplicateLineRuns(rec.attempts)
        };
      }

      // Same submission, new lifecycle state transition (e.g. queued -> running -> succeeded)
      const transitionEvent: TaskRunStatusEvent = {
        status: incomingStatus,
        startedAt: existing.startedAt, endedAt: existing.endedAt, artifactStatus: existing.artifactStatus,
        occurredDate,
        at: incomingEndedAt || incomingStartedAt || nowIso,
        recordedAtMs: effNowMs,
        seq: nextSeq,
        ...(opts.summary?.trim() ? { summary: opts.summary.trim() } : {}),
        ...(incomingReceipt ? { receipt: incomingReceipt } : {}),
        ...(incomingSource ? { source: incomingSource } : {})
      };
      existing.status = incomingStatus;
      existing.occurredDate = occurredDate;
      existing.recordedAt = nowIso;
      existing.recordedAtMs = effNowMs;
      existing.seq = nextSeq;
      existing.statusHistory = [...prevHist, transitionEvent];
      rec.attempts[matchedSubmission.index] = existing;
      if (!rec.currentAttemptId || matchedSubmission.index === rec.attempts.length - 1) rec.currentAttemptId = existing.attemptId;
      ledger.byLine[key] = rec;
      this.saveTaskRunsLedger(ledger);
      this.syncFileMtimeIfCustomClock(this.taskRunsPath, now);
      return {
        id,
        projectTitle,
        lineId,
        deduplicated: false,
        attempt: existing,
        currentAttemptId: rec.currentAttemptId,
        attempts: rec.attempts,
        deduplicatedRuns: deduplicateLineRuns(rec.attempts)
      };
    }

    // Optionally finalize/update the previous attempt in the same atomic transaction (e.g. failed 106713)
    let autoPrevAttemptId = opts.continuedFromAttemptId;
    if (opts.previousRunUpdate) {
      const pu = opts.previousRunUpdate;
      const targetPrev = pu.attemptId
        ? rec.attempts.find((a) => a.attemptId === pu.attemptId)
        : rec.currentAttemptId
          ? rec.attempts.find((a) => a.attemptId === rec.currentAttemptId)
          : rec.attempts[rec.attempts.length - 1];
      if (targetPrev) {
        if (!autoPrevAttemptId) autoPrevAttemptId = targetPrev.attemptId;
        const prevStatusBeforeUpdate = targetPrev.status;
        if (pu.status) targetPrev.status = pu.status;
        if (pu.artifactStatus) targetPrev.artifactStatus = pu.artifactStatus;
        if (pu.endedAt !== undefined) targetPrev.endedAt = pu.endedAt;
        if (pu.failureReason !== undefined) targetPrev.failureReason = pu.failureReason;
        if (pu.summary !== undefined) targetPrev.summary = pu.summary;
        if (pu.receipt !== undefined) targetPrev.receipt = pu.receipt;
        if (pu.status && pu.status !== prevStatusBeforeUpdate) {
          const baseHist: TaskRunStatusEvent[] =
            Array.isArray(targetPrev.statusHistory) && targetPrev.statusHistory.length > 0
              ? [...targetPrev.statusHistory]
              : [
                  {
                    status: prevStatusBeforeUpdate,
                    occurredDate: targetPrev.occurredDate,
                    at:
                      targetPrev.endedAt ||
                      targetPrev.startedAt ||
                      targetPrev.recordedAt ||
                      targetPrev.occurredDate,
                    recordedAtMs: targetPrev.recordedAtMs,
                    seq: targetPrev.seq ?? 0
                  }
                ];
          baseHist.push({
            status: pu.status,
            occurredDate: targetPrev.occurredDate,
            at: pu.endedAt || nowIso,
            recordedAtMs: effNowMs,
            seq: nextSeq,
            ...(pu.summary ? { summary: pu.summary } : {}),
            ...(pu.receipt ? { receipt: pu.receipt } : {})
          });
          targetPrev.statusHistory = baseHist;
        }
        targetPrev.recordedAt = nowIso;
        targetPrev.recordedAtMs = effNowMs;
        targetPrev.seq = nextSeq;
      }
    } else if (!autoPrevAttemptId && rec.currentAttemptId) {
      autoPrevAttemptId = rec.currentAttemptId;
    }

    const attemptSeq = opts.previousRunUpdate ? nextSeq + 1 : nextSeq;
    const attemptId = `run_${effNowMs.toString(36)}_${crypto.randomBytes(2).toString("hex")}`;
    const baseSubKey = buildSubmissionKey({
      jobId: incomingJobId,
      cluster: incomingCluster,
      arrayIndex: incomingArrayIndex,
      attemptId
    });
    const submissionKey = opts.newSubmission ? `${baseSubKey}#sub:${attemptId}` : baseSubKey;
    const initialStatusEvent: TaskRunStatusEvent = {
      startedAt: incomingStartedAt, endedAt: activeStatus(incomingStatus) ? undefined : incomingEndedAt, artifactStatus: incomingArtifact,
      status: incomingStatus,
      occurredDate,
      at: incomingEndedAt || incomingStartedAt || nowIso,
      recordedAtMs: effNowMs,
      seq: attemptSeq,
      ...(opts.summary?.trim() ? { summary: opts.summary.trim() } : {}),
      ...(incomingReceipt ? { receipt: incomingReceipt } : {}),
      ...(incomingSource ? { source: incomingSource } : {})
    };
    const attempt: TaskRunAttempt = {
      attemptId,
      ...(incomingJobId ? { jobId: incomingJobId } : {}),
      ...(opts.scheduler ? { scheduler: opts.scheduler.trim() } : {}),
      ...(incomingCluster ? { cluster: incomingCluster } : {}),
      ...(incomingArrayIndex ? { arrayIndex: incomingArrayIndex } : {}),
      submissionKey,
      ...(incomingSource ? { source: incomingSource } : {}),
      // Never fabricate startedAt when omitted!
      ...(incomingStartedAt ? { startedAt: incomingStartedAt } : {}),
      ...(incomingEndedAt && !activeStatus(incomingStatus) ? { endedAt: incomingEndedAt } : {}),
      occurredDate,
      status: incomingStatus,
      artifactStatus: incomingArtifact,
      ...(opts.summary ? { summary: opts.summary.trim() } : {}),
      ...(opts.failureReason ? { failureReason: opts.failureReason.trim() } : {}),
      ...(incomingReceipt ? { receipt: incomingReceipt } : {}),
      ...(autoPrevAttemptId ? { continuedFromAttemptId: autoPrevAttemptId } : {}),
      sourceText: (opts.sourceText || currentBody).trim(),
      ...(opts.idempotencyKey ? { idempotencyKey: opts.idempotencyKey } : {}),
      statusHistory: [initialStatusEvent],
      seq: attemptSeq,
      recordedAt: nowIso,
      recordedAtMs: effNowMs
    };

    // Preserve pre-edit text snapshot for the line's previous date before changing outline text
    if (opts.updateLineText && opts.updateLineText.trim() && opts.updateLineText.trim() !== currentBody) {
      const doneMatch = trimmed.match(/<!--\s*done:([^>]+?)\s*-->/);
      const doingMatch = trimmed.match(/<!--\s*doing:([^>]+?)\s*-->/);
      const updMatch = trimmed.match(/<!--\s*updated:([^>]+?)\s*-->/);
      const creMatch = trimmed.match(/<!--\s*created:([^>]+?)\s*-->/);
      const prevTs = (doneMatch?.[1] || doingMatch?.[1] || updMatch?.[1] || creMatch?.[1] || "").trim();
      const prevDateM = prevTs.match(/^(\d{4}-\d{2}-\d{2})/);
      const prevDate = prevDateM ? prevDateM[1] : "";
      if (prevDate && prevDate !== occurredDate) {
        rec.revisions = rec.revisions || [];
        if (!rec.revisions.some((r) => r.date === prevDate)) {
          rec.revisions.push({
            date: prevDate,
            ts: prevTs || prevDate,
            text: currentBody,
            recordedAtMs: effNowMs,
            seq: nextSeq
          });
        }
      }
    }

    rec.attempts.push(attempt);
    rec.currentAttemptId = attemptId;
    ledger.byLine[key] = rec;
    this.saveTaskRunsLedger(ledger);
    this.syncFileMtimeIfCustomClock(this.taskRunsPath, now);

    // Optionally update outline display text to point to the latest run (preserving id & existing stamps)
    if (opts.updateLineText && opts.updateLineText.trim() && opts.updateLineText.trim() !== currentBody) {
      const nextText = opts.updateLineText.replace(/\r?\n/g, " ").trim();
      const indent = this.getLineIndent(original);
      const pad = "  ".repeat(indent);
      const metaComments = trimmed.match(/<!--[^>]*-->/g) || [];
      const hasId = metaComments.some((c) => /^<!--\s*id:/.test(c));
      const allComments = hasId ? metaComments : [`<!-- id:${lineId} -->`, ...metaComments];
      const todoMatch = trimmed.match(/^-\s*\[([ xX\-~])\]\s*/);
      const numMatch = !todoMatch ? trimmed.match(/^(\d+)\.\s+/) : null;
      const bulletMatch = !todoMatch && !numMatch ? trimmed.match(/^[-*•]\s+/) : null;
      const lead = todoMatch
        ? `${pad}- [${todoMatch[1]}] `
        : numMatch
          ? `${pad}${numMatch[1]}. `
          : bulletMatch
            ? `${pad}- `
            : pad;
      const nextOutline = [...outlineLines];
      nextOutline[targetIdx] = `${lead}${nextText} ${allComments.join(" ")}`;
      const nextRaw = this.joinProjectOutlineSections(prefixPart, nextOutline, suffixPart, now);
      this.recordHistory("record_task_run", id, prevRaw, nextRaw);
      this.atomicWrite(this.projectPath(id), nextRaw);
      this.syncFileMtimeIfCustomClock(this.projectPath(id), now);
    }

    return {
      id,
      projectTitle,
      lineId,
      deduplicated: false,
      attempt,
      currentAttemptId: attemptId,
      attempts: rec.attempts,
      deduplicatedRuns: deduplicateLineRuns(rec.attempts)
    };
  }

  public setProjectItemMemo(
    idOrKeyword: string,
    opts: {
      lineId?: string;
      keyword?: string;
      parentKeyword?: string;
      memo: string;
      mode?: "replace" | "append";
      expectedMemo?:string;
    }
  ): { id: string; projectTitle: string; lineId: string; memo: string } {
    const incoming = (opts.memo || "").replace(/\r\n/g, "\n").trim();
    const mode = opts.mode ?? "append";
    const { id, content: prevRaw } = this.getProject(idOrKeyword);
    const meta = parseProjectMetaFlags(prevRaw);
    const projectTitle = meta.title || id;
    const filePath = this.projectPath(id);
    const { prefixPart, outlineLines, suffixPart } = this.splitProjectOutlineSections(prevRaw);

    const targetIdx = this.locateProjectOutlineIndex(outlineLines, {
      lineId: opts.lineId,
      keyword: opts.keyword,
      parentKeyword: opts.parentKeyword
    });
    const targetLine = outlineLines[targetIdx];
    const lineId = targetLine.match(/<!--\s*id:([A-Za-z0-9_-]{2,64})\s*-->/)?.[1] || "";
    const indent = this.getLineIndent(targetLine);
    const memoEnd = this.getOutlineMemoEnd(outlineLines, targetIdx);
    const existingMemoLines = outlineLines.slice(targetIdx + 1, memoEnd);

    let existingCreatedIso = "";
    const existingBodyLines: string[] = [];
    const preservedLogLines: string[] = [];
    let inLogBlock = false;
    for (const ln of existingMemoLines) {
      const t = ln.trimStart();
      const body = t === ">" ? "" : t.startsWith("> ") ? t.slice(2) : t.slice(1);
      const bTrim = body.trim();
      const mMeta = bTrim.match(/^<!--\s*memo:([^>]+?)\s*-->$/);
      if (mMeta) {
        const cm = mMeta[1].match(/created=([^\s]+)/);
        if (cm) existingCreatedIso = cm[1];
        continue;
      }
      if (/^<!--\s*memo-log:/.test(bTrim)) {
        inLogBlock = true;
      }
      if (inLogBlock) {
        preservedLogLines.push(ln);
      } else {
        existingBodyLines.push(body);
      }
    }

    const now = new Date();
    const nowIso = this.formatNowIsoMinute(now);
    const createdIso = existingCreatedIso || nowIso;
    const prevFree = existingBodyLines.join("\n").trim();
    if(mode==="replace"&&opts.expectedMemo!==undefined&&opts.expectedMemo.trim()!==prevFree) this.preserveWriteConflict("memo",id,opts.expectedMemo,prevFree,incoming);
    const finalMemo =
      mode === "replace"
        ? incoming
        : prevFree && incoming
          ? `${prevFree}\n\n${incoming}`
          : incoming || prevFree;

    const newMemoBlock = finalMemo
      ? this.formatMemoQuoteBlock(indent, finalMemo, createdIso, nowIso)
      : [];
    const replacementBlock = [...newMemoBlock, ...preservedLogLines];

    const nextOutline = [
      ...outlineLines.slice(0, targetIdx + 1),
      ...replacementBlock,
      ...outlineLines.slice(memoEnd)
    ];

    const nextRaw = this.joinProjectOutlineSections(prefixPart, nextOutline, suffixPart, now);
    this.recordHistory("set_project_item_memo", id, prevRaw, nextRaw);
    this.atomicWrite(filePath, nextRaw);
    return { id, projectTitle, lineId, memo: finalMemo };
  }

  public setDailyItemMemo(
    date: string,
    opts: {
      lineId?: string;
      lineNumber?: number;
      keyword?: string;
      memo: string;
      mode?: "replace" | "append";
      expectedMemo?:string;
    }
  ): { date: string; lineIndex: number; lineId: string; memo: string } {
    const cleanDate = date.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      throw new Error(`Invalid date format "${date}". Expected YYYY-MM-DD.`);
    }
    const incoming = (opts.memo || "").replace(/\r\n/g, "\n").trim();
    const mode = opts.mode ?? "append";
    const filePath = this.notePath(cleanDate);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Daily note for ${cleanDate} does not exist.`);
    }
    const prevRaw = fs.readFileSync(filePath, "utf-8").replace(/\r\n/g, "\n");
    const allLines = prevRaw.split("\n");
    const dailyHeadingIdx = allLines.findIndex((l) => /^##\s*当日随记\s*$/.test(l.trim()));
    const outlineLines = dailyHeadingIdx >= 0 ? allLines.slice(0, dailyHeadingIdx) : allLines;
    const suffixLines = dailyHeadingIdx >= 0 ? allLines.slice(dailyHeadingIdx) : [];

    let targetIdx = -1;
    if (opts.lineId) {
      const needle = opts.lineId.trim();
      targetIdx = outlineLines.findIndex((l) => {
        const m = l.match(/<!--\s*id:([A-Za-z0-9_-]{2,64})\s*-->/);
        return m && m[1] === needle;
      });
    } else if (typeof opts.lineNumber === "number" && opts.lineNumber >= 1) {
      let seen = 0;
      for (let i = 0; i < outlineLines.length; i++) {
        const t = outlineLines[i].trimStart();
        if (!t || t.startsWith(">") || /^#\s+/.test(t)) continue;
        seen += 1;
        if (seen === opts.lineNumber) {
          targetIdx = i;
          break;
        }
      }
    } else if (opts.keyword) {
      const kw = opts.keyword.trim().toLowerCase();
      targetIdx = outlineLines.findIndex((l) => {
        const t = l.trimStart();
        if (!t || t.startsWith(">") || /^#\s+/.test(t)) return false;
        return t.toLowerCase().includes(kw);
      });
    }

    if (targetIdx < 0) {
      throw new Error(`Could not locate target daily item in ${cleanDate}.`);
    }

    const targetLine = outlineLines[targetIdx];
    const lineId = targetLine.match(/<!--\s*id:([A-Za-z0-9_-]{2,64})\s*-->/)?.[1] || "";
    const indent = this.getLineIndent(targetLine);
    const memoEnd = this.getOutlineMemoEnd(outlineLines, targetIdx);
    const existingMemoLines = outlineLines.slice(targetIdx + 1, memoEnd);

    let existingCreatedIso = "";
    const existingBodyLines: string[] = [];
    const preservedLogLines: string[] = [];
    let inLogBlock = false;
    for (const ln of existingMemoLines) {
      const t = ln.trimStart();
      const body = t === ">" ? "" : t.startsWith("> ") ? t.slice(2) : t.slice(1);
      const bTrim = body.trim();
      const mMeta = bTrim.match(/^<!--\s*memo:([^>]+?)\s*-->$/);
      if (mMeta) {
        const cm = mMeta[1].match(/created=([^\s]+)/);
        if (cm) existingCreatedIso = cm[1];
        continue;
      }
      if (/^<!--\s*memo-log:/.test(bTrim)) {
        inLogBlock = true;
      }
      if (inLogBlock) {
        preservedLogLines.push(ln);
      } else {
        existingBodyLines.push(body);
      }
    }

    const now = new Date();
    const nowIso = this.formatNowIsoMinute(now);
    const createdIso = existingCreatedIso || nowIso;
    const prevFree = existingBodyLines.join("\n").trim();
    if(mode==="replace"&&opts.expectedMemo!==undefined&&opts.expectedMemo.trim()!==prevFree) this.preserveWriteConflict("memo",cleanDate,opts.expectedMemo,prevFree,incoming);
    const finalMemo =
      mode === "replace"
        ? incoming
        : prevFree && incoming
          ? `${prevFree}\n\n${incoming}`
          : incoming || prevFree;

    const newMemoBlock = finalMemo
      ? this.formatMemoQuoteBlock(indent, finalMemo, createdIso, nowIso)
      : [];
    const replacementBlock = [...newMemoBlock, ...preservedLogLines];

    const nextOutline = [
      ...outlineLines.slice(0, targetIdx + 1),
      ...replacementBlock,
      ...outlineLines.slice(memoEnd)
    ];

    const nextRaw = [...nextOutline, ...suffixLines].join("\n");
    this.recordHistory("set_daily_item_memo", cleanDate, prevRaw, nextRaw);
    this.atomicWrite(filePath, nextRaw);
    return { date: cleanDate, lineIndex: targetIdx + 1, lineId, memo: finalMemo };
  }

  public deleteProjectItem(
    idOrKeyword: string,
    opts: {
      lineId?: string;
      keyword?: string;
      parentKeyword?: string;
      includeChildren?: boolean;
    }
  ): { id: string; projectTitle: string; removedCount: number; removedText: string } {
    const { id, content: prevRaw } = this.getProject(idOrKeyword);
    const meta = parseProjectMetaFlags(prevRaw);
    const projectTitle = meta.title || id;
    const filePath = this.projectPath(id);
    const { prefixPart, outlineLines, suffixPart } = this.splitProjectOutlineSections(prevRaw);

    const targetIdx = this.locateProjectOutlineIndex(outlineLines, {
      lineId: opts.lineId,
      keyword: opts.keyword,
      parentKeyword: opts.parentKeyword
    });
    const removedText = this.stripOutlineLineCleanText(outlineLines[targetIdx]);
    const memoEnd = this.getOutlineMemoEnd(outlineLines, targetIdx);
    const subtreeEnd = this.getOutlineSubtreeEnd(outlineLines, targetIdx);
    const childOutlineCount = outlineLines
      .slice(memoEnd, subtreeEnd)
      .filter((ln) => !this.isMemoQuoteLine(ln)).length;

    if (childOutlineCount > 0 && !opts.includeChildren) {
      throw new Error(
        `Refusing to delete "${removedText}" because it has ${childOutlineCount} nested child item(s). Pass include_children: true to delete the entire subtree.`
      );
    }

    const deleteEnd = opts.includeChildren ? subtreeEnd : memoEnd;
    const nextOutline = [
      ...outlineLines.slice(0, targetIdx),
      ...outlineLines.slice(deleteEnd)
    ];
    const nextRaw = this.joinProjectOutlineSections(prefixPart, nextOutline, suffixPart);
    this.recordHistory("delete_project_item", id, prevRaw, nextRaw);
    this.atomicWrite(filePath, nextRaw);
    const now=this.getNow(),ymd=formatYMD(now),ms=now.getTime();
    const map=this.loadFootprintsMap(),bucket={...(map[ymd]||{})};
    const entry=bucket[id]||{projectId:id,projectTitle,items:{}};
    const items={...(entry.items||{})},removedLineIds={...(entry.removedLineIds||{})},netZeroLineIds={...(entry.netZeroLineIds||{})};
    for(const ln of outlineLines.slice(targetIdx,deleteEnd)){
      const lid=ln.match(/<!--\s*id:([A-Za-z0-9_-]+)\s*-->/)?.[1];
      if(!lid)continue;
      if(items[lid]?.baselineState!=="absent")removedLineIds[lid]=ms;
      delete items[lid];delete netZeroLineIds[lid];
    }
    bucket[id]={...entry,items,removedLineIds,netZeroLineIds,updatedAtMs:ms};
    map[ymd]=bucket;this.atomicWrite(this.footprintsPath,JSON.stringify(map,null,2));
    this.syncFileMtimeIfCustomClock(this.footprintsPath,now);

    return {
      id,
      projectTitle,
      removedCount: 1 + (opts.includeChildren ? childOutlineCount : 0),
      removedText
    };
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

    const joined = notesSection ? `${nextHead}\n\n${notesSection.trimEnd()}\n` : `${nextHead}\n`;
    const nextRaw = this.touchProjectMetaUpdated(joined, now);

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
    const now = new Date();
    const meta = parseProjectMetaFlags(prevRaw);
    const notesAnchor = "<!-- flownote:notes-start -->";
    let joined: string;
    if (prevRaw.includes(notesAnchor) || prevRaw.includes("\n## 任务笔记\n")) {
      joined = `${prevRaw.trimEnd()}\n\n${body}\n`;
    } else {
      joined = `${prevRaw.trimEnd()}\n\n${notesAnchor}\n## 任务笔记\n\n${body}\n`;
    }
    const nextRaw = this.touchProjectMetaUpdated(joined, now);
    this.recordHistory("append_project_note", id, prevRaw, nextRaw);
    this.atomicWrite(filePath, nextRaw);
    this.recordProjectNoteFootprint(id, meta.title || id, body, now);
    return { id, appended: body };
  }

  private resolveTopicColorInput(rawColor?: string): string | undefined {
    if (!rawColor || !rawColor.trim()) return undefined;
    const c = rawColor.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(c)) return c.toLowerCase();
    const presets: Record<string, string> = {
      jade: "#3f8f63",
      indigo: "#4f78c4",
      amber: "#c98a2e",
      plum: "#8d5bb8",
      cinnabar: "#c45a5a",
      teal: "#2f9499",
      cobalt: "#3865e5",
      tangerine: "#df5708",
      berry: "#d81b60",
      sprout: "#75871e",
      linen: "#8c6244",
      mica: "#6e7885"
    };
    return presets[c.toLowerCase()];
  }

  private patchProjectMetaFlags(
    raw: string,
    patch: {
      archived?: boolean;
      topicId?: string | null;
      color?: string | null;
      kind?: "topic" | "task";
    },
    now: Date = new Date()
  ): string {
    const updVal = this.formatNowIsoMinute(now);
    const metaRe = /(<!--\s*project-meta:)([^>]*?)(-->)/;
    const buildBody = (origBody: string): string => {
      let body = origBody.trim();
      const setOrRemove = (key: string, val: string | null | undefined) => {
        if (val === undefined) return;
        const re = new RegExp(`(?:^|\\s)${key}=[^\\s>]+`, "g");
        body = body.replace(re, "").trim();
        if (val !== null && val !== "") {
          body = `${body} ${key}=${val}`.trim();
        }
      };
      setOrRemove("updated", updVal);
      if (patch.archived !== undefined) {
        setOrRemove("archived", patch.archived ? "true" : "false");
      }
      if (patch.kind !== undefined) {
        setOrRemove("kind", patch.kind === "topic" ? "topic" : null);
      }
      if (patch.topicId !== undefined) {
        setOrRemove("topic", patch.topicId);
      }
      if (patch.color !== undefined) {
        setOrRemove("color", patch.color);
      }
      return body;
    };
    if (metaRe.test(raw)) {
      return raw.replace(metaRe, (_full, open, body, close) => `${open} ${buildBody(body)} ${close}`);
    }
    const createdVal = this.formatNowIsoMinute(now);
    const base = `created=${createdVal} archived=${patch.archived ? "true" : "false"}`;
    const metaLine = `<!-- project-meta: ${buildBody(base)} -->`;
    const lines = raw.replace(/\r\n/g, "\n").split("\n");
    if (lines.length > 0 && lines[0].startsWith("# ")) {
      lines.splice(1, 0, metaLine);
      return lines.join("\n");
    }
    return `${metaLine}\n${raw}`;
  }

  private readSettingsJson(): Record<string, any> {
    const settingsPath = path.join(this.metaDir, "settings.json");
    if (!fs.existsSync(settingsPath)) return {};
    try {
      const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  private writeSettingsJson(settings: Record<string, any>): void {
    this.ensureDirs();
    const settingsPath = path.join(this.metaDir, "settings.json");
    this.atomicWrite(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);
  }

  private cleanupTaskFromTopicQueues(taskId: string, topicId?: string): void {
    const settings = this.readSettingsJson();
    const layouts = settings.topicQueueLayouts;
    if (!layouts || typeof layouts !== "object") return;
    let changed = false;
    const targetTopics = topicId ? [topicId] : Object.keys(layouts);
    for (const tid of targetTopics) {
      const layout = layouts[tid];
      if (!layout || typeof layout !== "object") continue;
      if (layout.manualAssignments && taskId in layout.manualAssignments) {
        delete layout.manualAssignments[taskId];
        changed = true;
      }
      if (layout.cardColors && taskId in layout.cardColors) {
        delete layout.cardColors[taskId];
        changed = true;
      }
      if (Array.isArray(layout.queues)) {
        for (const q of layout.queues) {
          if (Array.isArray(q.taskIds) && q.taskIds.includes(taskId)) {
            q.taskIds = q.taskIds.filter((x: string) => x !== taskId);
            changed = true;
          }
        }
      }
    }
    if (changed) {
      this.writeSettingsJson(settings);
    }
  }

  public createTopic(opts: {
    title: string;
    color?: string;
    notes?: string;
    id?: string;
  }): { id: string; title: string; color: string; filePath: string } {
    this.ensureDirs();
    const title = opts.title.replace(/\r?\n/g, " ").trim();
    if (!title) throw new Error("Topic title cannot be empty.");
    const id =
      opts.id && opts.id.trim()
        ? opts.id.trim()
        : `topic_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    if (!/^[a-zA-Z0-9_-]{2,64}$/.test(id)) {
      throw new Error(`Invalid topic id: ${id}`);
    }
    const filePath = this.projectPath(id);
    if (fs.existsSync(filePath)) {
      throw new Error(`Topic or project already exists with id: ${id}`);
    }
    const color = this.resolveTopicColorInput(opts.color) || "#3f8f63";
    const now = new Date();
    const createdToken = this.formatNowIsoMinute(now);
    const parts: string[] = [
      `# ${title}`,
      `<!-- project-meta: created=${createdToken} archived=false kind=topic color=${color} -->`,
      "",
      "## 任务大纲"
    ];
    if (opts.notes && opts.notes.trim()) {
      parts.push("", "<!-- flownote:notes-start -->", "## 任务笔记", "", opts.notes.replace(/\r\n/g, "\n").trimEnd());
    }
    const raw = `${parts.join("\n")}\n`;
    this.recordHistory("create_topic", id, "", raw);
    this.atomicWrite(filePath, raw);
    return { id, title, color, filePath };
  }

  public createProject(opts: {
    title: string;
    topicIdOrTitle?: string;
    items?: Array<string | { text: string; status?: "todo" | "doing" | "done"; indent?: number }>;
    notes?: string;
    color?: string;
    rootLineMode?: "todo" | "numbered";
    id?: string;
  }): { id: string; title: string; topicId?: string; itemCount: number; filePath: string } {
    this.ensureDirs();
    const title = opts.title.replace(/\r?\n/g, " ").trim();
    if (!title) throw new Error("Project title cannot be empty.");
    const id =
      opts.id && opts.id.trim()
        ? opts.id.trim()
        : `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    if (!/^[a-zA-Z0-9_-]{2,64}$/.test(id)) {
      throw new Error(`Invalid project id: ${id}`);
    }
    const filePath = this.projectPath(id);
    if (fs.existsSync(filePath)) {
      throw new Error(`Project already exists with id: ${id}`);
    }

    let resolvedTopicId: string | undefined;
    if (opts.topicIdOrTitle && opts.topicIdOrTitle.trim()) {
      const parent = this.getProject(opts.topicIdOrTitle.trim());
      const pMeta = parseProjectMetaFlags(parent.content);
      if (pMeta.kind !== "topic") {
        throw new Error(`Target "${parent.id}" is not a topic (kind=topic).`);
      }
      resolvedTopicId = parent.id;
    }

    const color = this.resolveTopicColorInput(opts.color);
    const now = new Date();
    const createdToken = this.formatNowIsoMinute(now);
    const stampSpace = createdToken.replace("T", " ");
    const topicToken = resolvedTopicId ? ` topic=${resolvedTopicId}` : "";
    const colorToken = color ? ` color=${color}` : "";
    const rootModeToken = opts.rootLineMode === "numbered" ? " rootMode=numbered" : "";

    const parts: string[] = [
      `# ${title}`,
      `<!-- project-meta: created=${createdToken} archived=false${topicToken}${colorToken}${rootModeToken} -->`,
      "",
      "## 任务大纲"
    ];

    const outlineItems = opts.items || [];
    let itemCount = 0;
    for (const rawItem of outlineItems) {
      const text = (typeof rawItem === "string" ? rawItem : rawItem.text).replace(/\r?\n/g, " ").trim();
      if (!text) continue;
      const status = typeof rawItem === "string" ? "todo" : rawItem.status || "todo";
      const indent =
        typeof rawItem === "string" ? 0 : Math.max(0, Math.min(9, Math.floor(rawItem.indent ?? 0)));
      const box = status === "done" ? "x" : status === "doing" ? "-" : " ";
      const lineId = `l_${Math.random().toString(36).slice(2, 10)}`;
      const statusMeta =
        status === "done"
          ? ` <!-- done:${stampSpace} -->`
          : status === "doing"
            ? ` <!-- doing:${stampSpace} -->`
            : "";
      parts.push(
        `${"  ".repeat(indent)}- [${box}] ${text} <!-- id:${lineId} --> <!-- created:${stampSpace} -->${statusMeta}`
      );
      itemCount += 1;
    }

    if (opts.notes && opts.notes.trim()) {
      parts.push("", "<!-- flownote:notes-start -->", "## 任务笔记", "", opts.notes.replace(/\r\n/g, "\n").trimEnd());
    }
    const raw = `${parts.join("\n")}\n`;
    this.recordHistory("create_project", id, "", raw);
    this.atomicWrite(filePath, raw);
    return { id, title, ...(resolvedTopicId ? { topicId: resolvedTopicId } : {}), itemCount, filePath };
  }

  public archiveProject(
    idOrTitle: string,
    archived = true
  ): { id: string; title: string; archived: boolean } {
    const { id, content: prevRaw } = this.getProject(idOrTitle);
    const meta = parseProjectMetaFlags(prevRaw);
    const now = new Date();
    const nextRaw = this.patchProjectMetaFlags(prevRaw, { archived }, now);
    this.recordHistory("archive_project", id, prevRaw, nextRaw);
    this.atomicWrite(this.projectPath(id), nextRaw);
    return { id, title: meta.title || id, archived };
  }

  public moveTaskToTopic(
    projectIdOrTitle: string,
    topicIdOrTitle: string | null
  ): { id: string; title: string; prevTopicId?: string; topicId?: string; topicTitle?: string } {
    const { id, content: prevRaw } = this.getProject(projectIdOrTitle);
    const meta = parseProjectMetaFlags(prevRaw);
    if (meta.kind === "topic") {
      throw new Error(`Cannot move topic "${meta.title || id}" (${id}) inside another topic.`);
    }

    let nextTopicId: string | null = null;
    let nextTopicTitle: string | undefined;
    if (topicIdOrTitle && topicIdOrTitle.trim()) {
      const targetTopic = this.getProject(topicIdOrTitle.trim());
      const tMeta = parseProjectMetaFlags(targetTopic.content);
      if (tMeta.kind !== "topic") {
        throw new Error(`Target "${targetTopic.id}" is not a topic (kind=topic).`);
      }
      nextTopicId = targetTopic.id;
      nextTopicTitle = tMeta.title || targetTopic.id;
    }

    const now = new Date();
    const nextRaw = this.patchProjectMetaFlags(prevRaw, { topicId: nextTopicId }, now);
    this.recordHistory("move_task_to_topic", id, prevRaw, nextRaw);
    this.atomicWrite(this.projectPath(id), nextRaw);

    if (meta.topicId && meta.topicId !== nextTopicId) {
      this.cleanupTaskFromTopicQueues(id, meta.topicId);
    }

    return {
      id,
      title: meta.title || id,
      ...(meta.topicId ? { prevTopicId: meta.topicId } : {}),
      ...(nextTopicId ? { topicId: nextTopicId, topicTitle: nextTopicTitle } : {})
    };
  }

  public deleteProject(idOrTitle: string): {
    id: string;
    title: string;
    kind: "topic" | "task";
    trashKey: string;
    detachedChildIds: string[];
  } {
    this.ensureDirs();
    const { id, content: raw } = this.getProject(idOrTitle);
    const meta = parseProjectMetaFlags(raw);
    const title = meta.title || id;
    const isTopic = meta.kind === "topic";
    const filePath = this.projectPath(id);
    const now = new Date();
    const epochMs = now.getTime();
    const deletedAt = now.toISOString();
    const trashKey = `${id}__${epochMs}`;
    const trashDir = path.join(this.metaDir, "trash");
    fs.mkdirSync(trashDir, { recursive: true });

    // 1. Soft-delete Markdown + metadata into .flownote/trash/ (100% compatible with desktop Trash UI)
    const preview = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((t) => t && !t.startsWith("#") && !t.startsWith("<!--"))
      .slice(0, 2)
      .join(" · ")
      .slice(0, 120);
    this.atomicWrite(path.join(trashDir, `${trashKey}.md`), raw);
    this.atomicWrite(
      path.join(trashDir, `${trashKey}.json`),
      `${JSON.stringify({ trashKey, id, title, deletedAt, epochMs, preview }, null, 2)}\n`
    );

    // 2. Backup & strip this project's slice from .flownote/footprints.json
    const fpMap = this.loadFootprintsMap() as Record<string, Record<string, any>>;
    const savedSlice: Record<string, any> = {};
    let fpChanged = false;
    for (const [dKey, bucket] of Object.entries(fpMap)) {
      if (bucket && typeof bucket === "object" && id in bucket) {
        savedSlice[dKey] = bucket[id];
        delete bucket[id];
        fpChanged = true;
        if (Object.keys(bucket).length === 0) {
          delete fpMap[dKey];
        }
      }
    }
    if (Object.keys(savedSlice).length > 0) {
      this.atomicWrite(
        path.join(trashDir, `${trashKey}.footprints`),
        `${JSON.stringify(savedSlice, null, 2)}\n`
      );
    }
    if (fpChanged) {
      this.atomicWrite(this.footprintsPath, `${JSON.stringify(fpMap, null, 2)}\n`);
    }

    // 3. If deleting a Topic, detach child tasks cleanly (never delete child tasks)
    const detachedChildIds: string[] = [];
    if (isTopic) {
      for (const f of fs.readdirSync(this.projectsDir).filter((n) => n.endsWith(".md"))) {
        const cid = f.slice(0, -3);
        if (cid === id) continue;
        const cPath = path.join(this.projectsDir, f);
        const cRaw = fs.readFileSync(cPath, "utf8");
        const cMeta = parseProjectMetaFlags(cRaw);
        if (cMeta.topicId === id) {
          const updatedChild = this.patchProjectMetaFlags(cRaw, { topicId: null }, now);
          this.recordHistory("detach_child_on_topic_delete", cid, cRaw, updatedChild);
          this.atomicWrite(cPath, updatedChild);
          detachedChildIds.push(cid);
        }
      }
      const settings = this.readSettingsJson();
      if (settings.topicQueueLayouts && id in settings.topicQueueLayouts) {
        delete settings.topicQueueLayouts[id];
        this.writeSettingsJson(settings);
      }
    } else {
      this.cleanupTaskFromTopicQueues(id, meta.topicId);
    }

    // 4. Record in deletions.jsonl & remove active Markdown file
    fs.appendFileSync(
      this.deletionsLogPath,
      `${JSON.stringify({
        ts: deletedAt,
        epochMs,
        kind: "project",
        id,
        title,
        trashKey,
        reason: "deleted_by_mcp"
      })}\n`,
      "utf8"
    );
    this.recordHistory("delete_project", id, raw, "");
    fs.unlinkSync(filePath);

    return {
      id,
      title,
      kind: isTopic ? "topic" : "task",
      trashKey,
      detachedChildIds
    };
  }

  public manageTopicQueues(
    topicIdOrTitle: string,
    opts: {
      action:
        | "inspect"
        | "add_queue"
        | "rename_queue"
        | "delete_queue"
        | "move_task"
        | "reset_auto"
        | "set_layout";
      queueIdOrName?: string;
      name?: string;
      color?: string;
      taskIdOrTitle?: string;
      beforeTaskIdOrTitle?: string;
      laneHeight?: number;
      horizontalMode?: "fit" | "scroll";
    }
  ): {
    topicId: string;
    topicTitle: string;
    action: string;
    layout: {
      categoryVersion: 1;
      queues: Array<{
        id: string;
        name: string;
        color: string;
        activityRule?: "sustained" | "recent" | "quiet";
        width?: number;
        taskIds: string[];
      }>;
      manualAssignments: Record<string, string>;
      cardColors?: Record<string, string>;
      laneHeight?: number;
      horizontalMode?: "fit" | "scroll";
    };
    childTasks: Array<{ id: string; title: string; pinnedQueueId?: string }>;
  } {
    const topic = this.getProject(topicIdOrTitle);
    const tMeta = parseProjectMetaFlags(topic.content);
    if (tMeta.kind !== "topic") {
      throw new Error(`Target "${topic.id}" is not a topic (kind=topic).`);
    }
    const topicId = topic.id;
    const topicTitle = tMeta.title || topicId;

    const childTasksRaw: Array<{ id: string; title: string }> = [];
    for (const f of fs.readdirSync(this.projectsDir).filter((n) => n.endsWith(".md")).sort()) {
      const cid = f.slice(0, -3);
      if (cid === topicId) continue;
      const cRaw = fs.readFileSync(path.join(this.projectsDir, f), "utf8");
      const cMeta = parseProjectMetaFlags(cRaw);
      if (cMeta.topicId === topicId && !cMeta.archived) {
        childTasksRaw.push({ id: cid, title: cMeta.title || cid });
      }
    }

    const settings = this.readSettingsJson();
    const allLayouts: Record<string, any> =
      settings.topicQueueLayouts && typeof settings.topicQueueLayouts === "object"
        ? { ...settings.topicQueueLayouts }
        : {};

    const defaultQueues = () => [
      {
        id: "activity_sustained",
        name: "最活跃任务",
        color: "#28715d",
        activityRule: "sustained" as const,
        taskIds: [] as string[]
      },
      {
        id: "activity_recent",
        name: "一般活跃任务",
        color: "#386ab0",
        activityRule: "recent" as const,
        taskIds: [] as string[]
      },
      {
        id: "activity_quiet",
        name: "待启动",
        color: "#956914",
        activityRule: "quiet" as const,
        taskIds: [] as string[]
      }
    ];

    const existing = allLayouts[topicId];
    const layout: {
      categoryVersion: 1;
      queues: Array<{
        id: string;
        name: string;
        color: string;
        activityRule?: "sustained" | "recent" | "quiet";
        width?: number;
        taskIds: string[];
      }>;
      manualAssignments: Record<string, string>;
      cardColors?: Record<string, string>;
      laneHeight?: number;
      horizontalMode?: "fit" | "scroll";
    } = {
      categoryVersion: 1,
      queues:
        existing && Array.isArray(existing.queues) && existing.queues.length > 0
          ? existing.queues.map((q: any) => ({
              id: String(q.id),
              name: String(q.name ?? ""),
              color: String(q.color || "#3f8f63"),
              ...(q.activityRule ? { activityRule: q.activityRule } : {}),
              ...(typeof q.width === "number" ? { width: q.width } : {}),
              taskIds: Array.isArray(q.taskIds) ? q.taskIds.map(String) : []
            }))
          : defaultQueues(),
      manualAssignments:
        existing && existing.manualAssignments && typeof existing.manualAssignments === "object"
          ? { ...existing.manualAssignments }
          : {},
      ...(existing?.cardColors && typeof existing.cardColors === "object"
        ? { cardColors: { ...existing.cardColors } }
        : {}),
      ...(typeof existing?.laneHeight === "number" ? { laneHeight: existing.laneHeight } : {}),
      ...(existing?.horizontalMode === "fit" || existing?.horizontalMode === "scroll"
        ? { horizontalMode: existing.horizontalMode }
        : {})
    };

    const findQueue = (qKey?: string) => {
      const needle = (qKey || "").trim();
      if (!needle) return undefined;
      const lower = needle.toLowerCase();
      return (
        layout.queues.find((q) => q.id === needle) ||
        layout.queues.find((q) => q.name.trim().toLowerCase() === lower) ||
        layout.queues.find((q) => q.name.trim().toLowerCase().includes(lower))
      );
    };

    const resolveChildTask = (tKey?: string) => {
      const needle = (tKey || "").trim();
      if (!needle) return undefined;
      const lower = needle.toLowerCase();
      return (
        childTasksRaw.find((t) => t.id === needle) ||
        childTasksRaw.find((t) => t.title.toLowerCase() === lower) ||
        childTasksRaw.find((t) => t.title.toLowerCase().includes(lower))
      );
    };

    let dirty = false;

    if (opts.action === "add_queue") {
      const name = (opts.name || "").trim();
      if (!name) throw new Error("Queue name cannot be empty for add_queue.");
      const color = this.resolveTopicColorInput(opts.color) || "#3f8f63";
      const qid = `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      layout.queues.push({ id: qid, name, color, taskIds: [] });
      dirty = true;
    } else if (opts.action === "rename_queue") {
      const target = findQueue(opts.queueIdOrName);
      if (!target) throw new Error(`Queue not found: ${opts.queueIdOrName || "(empty)"}`);
      if (opts.name !== undefined) {
        target.name = opts.name.trim();
        dirty = true;
      }
      const nextColor = this.resolveTopicColorInput(opts.color);
      if (nextColor) {
        target.color = nextColor;
        dirty = true;
      }
    } else if (opts.action === "delete_queue") {
      if (layout.queues.length <= 1) {
        throw new Error("Cannot delete the last remaining queue in a topic.");
      }
      const target = findQueue(opts.queueIdOrName);
      if (!target) throw new Error(`Queue not found: ${opts.queueIdOrName || "(empty)"}`);
      layout.queues = layout.queues.filter((q) => q.id !== target.id);
      for (const [tid, qid] of Object.entries(layout.manualAssignments)) {
        if (qid === target.id) {
          delete layout.manualAssignments[tid];
        }
      }
      dirty = true;
    } else if (opts.action === "move_task") {
      const task = resolveChildTask(opts.taskIdOrTitle);
      if (!task) {
        throw new Error(
          `Child task "${opts.taskIdOrTitle || "(empty)"}" not found inside topic "${topicTitle}" (${topicId}).`
        );
      }
      const targetQ = findQueue(opts.queueIdOrName);
      if (!targetQ) {
        throw new Error(`Target queue not found: ${opts.queueIdOrName || "(empty)"}`);
      }
      for (const q of layout.queues) {
        q.taskIds = q.taskIds.filter((x) => x !== task.id);
      }
      const beforeTask = opts.beforeTaskIdOrTitle
        ? resolveChildTask(opts.beforeTaskIdOrTitle)
        : undefined;
      if (beforeTask && targetQ.taskIds.includes(beforeTask.id)) {
        const idx = targetQ.taskIds.indexOf(beforeTask.id);
        targetQ.taskIds.splice(idx, 0, task.id);
      } else {
        targetQ.taskIds.push(task.id);
      }
      layout.manualAssignments[task.id] = targetQ.id;
      dirty = true;
    } else if (opts.action === "reset_auto") {
      if (opts.taskIdOrTitle && opts.taskIdOrTitle.trim()) {
        const task = resolveChildTask(opts.taskIdOrTitle);
        if (!task) throw new Error(`Child task not found: ${opts.taskIdOrTitle}`);
        delete layout.manualAssignments[task.id];
      } else {
        layout.manualAssignments = {};
      }
      dirty = true;
    } else if (opts.action === "set_layout") {
      if (typeof opts.laneHeight === "number" && Number.isFinite(opts.laneHeight)) {
        layout.laneHeight = Math.max(120, Math.min(520, Math.round(opts.laneHeight)));
        dirty = true;
      }
      if (opts.horizontalMode === "fit" || opts.horizontalMode === "scroll") {
        layout.horizontalMode = opts.horizontalMode;
        dirty = true;
      }
    }

    if (dirty) {
      allLayouts[topicId] = layout;
      settings.topicQueueLayouts = allLayouts;
      this.writeSettingsJson(settings);
    }

    return {
      topicId,
      topicTitle,
      action: opts.action,
      layout,
      childTasks: childTasksRaw.map((t) => ({
        id: t.id,
        title: t.title,
        ...(layout.manualAssignments[t.id] ? { pinnedQueueId: layout.manualAssignments[t.id] } : {})
      }))
    };
  }
}
