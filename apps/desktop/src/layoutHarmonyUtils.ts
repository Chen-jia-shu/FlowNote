/**
 * FlowNote v2.11.0 Global Layout & Visual Harmony helpers.
 * Pure, deterministic utilities for:
 * - Segmented stage persistence & automatic search/summary jump routing
 * - 1D/2D responsive swimlane grid drag hit-testing
 * - Small-window single-bar vs wide-window docked-sidebar chrome resolution
 * - On-demand floating format capsule focus-target detection
 */

export type ProjectStage = "tasks" | "board" | "logs" | "split";

const PROJECT_STAGE_STORAGE_KEY = "flownote_project_stage_v1";

function safeReadStageMap(): Record<string, ProjectStage> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(PROJECT_STAGE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, ProjectStage> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (v === "tasks" || v === "board" || v === "logs" || v === "split") {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function readStoredProjectStage(projectId: string): ProjectStage {
  if (!projectId) return "tasks";
  const map = safeReadStageMap();
  return map[projectId] || "tasks";
}

export function writeStoredProjectStage(projectId: string, stage: ProjectStage): void {
  if (!projectId || typeof window === "undefined") return;
  try {
    const map = safeReadStageMap();
    map[projectId] = stage;
    const keys = Object.keys(map);
    if (keys.length > 120) {
      for (const oldKey of keys.slice(0, keys.length - 120)) {
        delete map[oldKey];
      }
    }
    window.localStorage.setItem(PROJECT_STAGE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore private-mode / quota storage errors
  }
}

export function resolveStageForSearchJump(
  currentStage: ProjectStage,
  hitKind: string
): ProjectStage {
  if (hitKind === "project-note") {
    return currentStage === "split" ? "split" : "board";
  }
  if (hitKind === "project-log") {
    return currentStage === "split" ? "split" : "logs";
  }
  if (hitKind === "project-line" || hitKind === "project-memo") {
    return currentStage === "split" ? "split" : "tasks";
  }
  return currentStage;
}

export function resolveStageForJumpSignal(
  currentStage: ProjectStage,
  signal: { lineId?: string; focusNotes?: boolean } | null | undefined
): ProjectStage {
  if (!signal) return currentStage;
  if (signal.focusNotes) {
    return currentStage === "split" ? "split" : "board";
  }
  if (signal.lineId) {
    return currentStage === "split" ? "split" : "tasks";
  }
  return currentStage;
}

export function resolveStageForSummary(currentStage: ProjectStage): ProjectStage {
  return currentStage === "split" ? "split" : "board";
}

export interface GridCardRect {
  id: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Resolves the insertion target (`beforeId` or `null` for end-of-lane) for both
 * classic 1-column vertical swimlanes and responsive multi-column wide swimlane grids.
 */
export function resolveGridDropBeforeId(
  cards: GridCardRect[],
  x: number,
  y: number
): string | null {
  if (cards.length === 0) return null;

  // Group DOM-ordered cards into visual rows based on vertical overlap
  const rows: GridCardRect[][] = [];
  for (const card of cards) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow) {
      rows.push([card]);
      continue;
    }
    const ref = lastRow[0];
    const overlap = Math.min(ref.bottom, card.bottom) - Math.max(ref.top, card.top);
    const minH = Math.max(1, Math.min(ref.bottom - ref.top, card.bottom - card.top));
    if (overlap > minH * 0.35) {
      lastRow.push(card);
    } else {
      rows.push([card]);
    }
  }

  for (const row of rows) {
    const rowTop = Math.min(...row.map((c) => c.top));
    const rowBottom = Math.max(...row.map((c) => c.bottom));

    if (row.length === 1) {
      if (y < (rowTop + rowBottom) / 2) {
        return row[0].id;
      }
      continue;
    }

    if (y < rowTop) {
      return row[0].id;
    }
    if (y <= rowBottom) {
      for (const card of row) {
        if (x < (card.left + card.right) / 2) {
          return card.id;
        }
      }
      // Pointer is past the horizontal midpoint of the last card in this row:
      // continue so the next row's first card (or end-of-lane null) is picked.
    }
  }

  return null;
}

export interface NavChromeResolution {
  effectiveNavLayout: "sidebar" | "topbar";
  canDockSidebar: boolean;
  showTopTabBar: boolean;
  isCompactViewport: boolean;
}

/**
 * Resolves navigation chrome cleanly across narrow sticky (< 560px), standard, and wide viewports.
 * In auto mode on narrow sticky windows, merges page navigation into the single 38px header bar
 * (via left drawer + current-page pill) instead of stacking a second 44-56px tab strip.
 * Explicit user "topbar" preference is always respected.
 */
export function resolveEffectiveNavChrome(input: {
  navLayoutMode: "auto" | "sidebar" | "topbar";
  headerTier: "wide" | "standard" | "narrow";
  windowWidth: number;
  effectiveUiScale: number;
}): NavChromeResolution {
  const scaledWidth = input.windowWidth / Math.max(1, input.effectiveUiScale);
  const isCompactViewport = input.windowWidth < 560 || input.headerTier === "narrow" || scaledWidth < 560;

  const effectiveNavLayout: "sidebar" | "topbar" =
    input.navLayoutMode === "topbar"
      ? "topbar"
      : input.navLayoutMode === "sidebar"
        ? "sidebar"
        : scaledWidth >= 960
          ? "sidebar"
          : "topbar";

  const canDockSidebar = effectiveNavLayout === "sidebar" && scaledWidth >= (input.navLayoutMode==="sidebar"?720:960);
  const showTopTabBar =
    input.navLayoutMode === "topbar" ||
    (input.navLayoutMode !== "auto" && effectiveNavLayout === "topbar" && !isCompactViewport);

  return {
    effectiveNavLayout,
    canDockSidebar,
    showTopTabBar,
    isCompactViewport
  };
}

export interface MinimalClosableElement {
  closest?: (selector: string) => unknown;
  tagName?: string;
  isContentEditable?: boolean;
}

/**
 * Returns true when focus is inside an editable outline line or rich Markdown notes editor
 * that benefits from the floating formatting capsule (bold/italic/color/checklist/indent/image).
 * Returns false on search bars, title inputs, filter inputs, NoteBoard canvas, or Kanban cards.
 */
export function isFormatCapsuleEditableTarget(
  target: MinimalClosableElement | null | undefined
): boolean {
  if (!target || typeof target.closest !== "function") return false;
  if (target.closest("[data-fn-format-capsule='true']")) return true;
  if (target.closest("[data-inline-color-control='true']")) return true;

  // Exclude search boxes, title inputs, log inputs, and topic filter inputs
  if (
    target.closest(".fn-search-drawer") ||
    target.closest("[data-search-project-title]") ||
    target.closest(".tf-category-board") ||
    target.closest(".nb-bar") ||
    target.closest(".nb-picker")
  ) {
    return false;
  }

  // Active inside Markdown Notes Editor (textarea or contenteditable preview editor)
  const inNotesEditor = Boolean(target.closest('[data-fn-notes-editor="true"]'));
  if (inNotesEditor) {
    const tag = (target.tagName || "").toUpperCase();
    return tag === "TEXTAREA" || Boolean(target.isContentEditable) || Boolean(target.closest('[contenteditable="true"]'));
  }

  // Active inside Time Flow / Project Outline editable line
  if (
    target.closest(".line-editor") ||
    target.closest('[data-outline-row-id] [contenteditable="true"]') ||
    target.closest('[data-line-id] [contenteditable="true"]')
  ) {
    return true;
  }

  return false;
}

/** Layout preference survives narrower windows; only its effective presentation changes. */
export function resolveWorkspacePresentation(width:number,scale:number,mode:"tree"|"split",sidebarOpen:boolean,overviewEnabled:boolean,sidebarWidth:number){
  const scaled=width/Math.max(1,scale),split=sidebarOpen&&mode==="split"&&scaled>=1280;
  const chromeHeight=scaled>=1400?56:scaled>=960?48:46;
  const overview=sidebarOpen&&overviewEnabled&&scaled>=1500&&(width-sidebarWidth-(split?144*scale:0)-200*scale)>=800*scale;
  return {hierarchy:split?"split" as const:"tree" as const,offersSplit:sidebarOpen&&scaled>=1280,chromeHeight,overview};
}
