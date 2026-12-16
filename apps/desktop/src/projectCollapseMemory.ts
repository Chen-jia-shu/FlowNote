import type { NoteLine } from "./types";
import { stripHtml } from "./utils";

export const PROJECT_COLLAPSE_STORAGE_KEY = "flownote:project-collapsed-parents:v1";

/**
 * Build a stable fallback signature from indent + plain text so collapsed branches
 * still restore cleanly even if a Markdown file was re-imported or edited externally
 * without preserving inline `id` tokens.
 */
export function buildLineCollapseTextKey(line: Pick<NoteLine, "indent" | "html">): string {
  const text = stripHtml(line.html || "").trim().slice(0, 60);
  if (!text) return "";
  return `txt:${line.indent ?? 0}:${text}`;
}

/**
 * Serialize runtime `{ [lineId]: boolean }` into a pruned dual-key persisted record
 * containing both `id:<lineId>` and `txt:<indent>:<text60>` entries for every collapsed row.
 */
export function serializeProjectCollapsedMap(
  lines: NoteLine[],
  runtimeCollapsed: Record<string, boolean>
): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const line of lines) {
    if (line.type === "image") continue;
    if (!runtimeCollapsed[line.id]) continue;
    out[`id:${line.id}`] = true;
    const txtKey = buildLineCollapseTextKey(line);
    if (txtKey) out[txtKey] = true;
  }
  return out;
}

/**
 * Hydrate runtime `{ [lineId]: boolean }` for a project's current lines from a persisted
 * dual-key map (matching by `id:<lineId>`, `txt:<indent>:<text60>`, or legacy raw `lineId`).
 */
export function resolveProjectCollapsedMap(
  lines: NoteLine[],
  persistedMap?: Record<string, boolean> | null
): Record<string, boolean> {
  const runtime: Record<string, boolean> = {};
  if (!persistedMap || Object.keys(persistedMap).length === 0) return runtime;
  for (const line of lines) {
    if (line.type === "image") continue;
    const byId = Boolean(persistedMap[`id:${line.id}`] || persistedMap[line.id]);
    const txtKey = buildLineCollapseTextKey(line);
    const byText = Boolean(txtKey && persistedMap[txtKey]);
    if (byId || byText) {
      runtime[line.id] = true;
    }
  }
  return runtime;
}

/**
 * Pick the authoritative persisted map for a project:
 * `settings.collapsedProjectParents` (when present for `projectId`) wins over localStorage fallback.
 */
export function pickPersistedProjectCollapseEntry(
  projectId: string,
  settingsStore?: Record<string, Record<string, boolean>> | null,
  localStore?: Record<string, Record<string, boolean>> | null
): Record<string, boolean> {
  if (settingsStore && Object.prototype.hasOwnProperty.call(settingsStore, projectId)) {
    return settingsStore[projectId] || {};
  }
  if (localStore && Object.prototype.hasOwnProperty.call(localStore, projectId)) {
    return localStore[projectId] || {};
  }
  return {};
}

export function readLocalProjectCollapseStore(): Record<string, Record<string, boolean>> {
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem(PROJECT_COLLAPSE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function writeLocalProjectCollapseEntry(
  projectId: string,
  serialized: Record<string, boolean>
): void {
  try {
    if (typeof localStorage === "undefined") return;
    const all = readLocalProjectCollapseStore();
    if (Object.keys(serialized).length === 0) {
      delete all[projectId];
    } else {
      all[projectId] = serialized;
    }
    localStorage.setItem(PROJECT_COLLAPSE_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore quota / SSR errors
  }
}
