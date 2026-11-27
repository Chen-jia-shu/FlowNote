import { MAX_INDENT, type NoteLine } from "./types";
import { normalizeLineIndents, stripHtml, uid } from "./utils";

export const DRAG_INDENT_STEP_PX = 28;
export const DRAG_INDENT_DEADZONE_PX = 18;

/**
 * Compute desired target indent relative to the initial indent at drag start:
 * - Holding `Shift` locks the item strictly to its original indent level (pure vertical reorder).
 * - Within `±DRAG_INDENT_DEADZONE_PX` (±18px), magnetically holds the original indent so normal
 *   vertical dragging never accidentally jumps levels.
 * - Beyond the deadzone, steps smoothly by 1 level per `DRAG_INDENT_STEP_PX` (28px).
 */
export function computeDesiredIndentFromDrag(
  startIndent: number,
  dx: number,
  shiftLocked = false
): number {
  const clampedStart = Math.max(0, Math.min(MAX_INDENT, startIndent));
  if (shiftLocked) return clampedStart;
  if (Math.abs(dx) <= DRAG_INDENT_DEADZONE_PX) return clampedStart;
  const effectiveDx = dx > 0 ? dx - DRAG_INDENT_DEADZONE_PX : dx + DRAG_INDENT_DEADZONE_PX;
  const stepDelta = Math.round(effectiveDx / DRAG_INDENT_STEP_PX);
  return Math.max(0, Math.min(MAX_INDENT, clampedStart + stepDelta));
}

export function getSubtreeEndIndex(lines: NoteLine[], rootIdx: number): number {
  const root = lines[rootIdx];
  if (!root || root.type === "image") return rootIdx + 1;
  const baseIndent = Math.max(0, Math.min(MAX_INDENT, root.indent ?? 0));
  let end = rootIdx + 1;
  while (end < lines.length) {
    if (lines[end].type === "image") break;
    if ((lines[end].indent ?? 0) <= baseIndent) break;
    end += 1;
  }
  return end;
}

export function getDragSliceRange(
  lines: NoteLine[],
  rootIdx: number,
  singleOnly: boolean
): [number, number] {
  if (rootIdx < 0 || rootIdx >= lines.length) return [0, 0];
  if (singleOnly || lines[rootIdx].type === "image") {
    return [rootIdx, rootIdx + 1];
  }
  return [rootIdx, getSubtreeEndIndex(lines, rootIdx)];
}

export interface LineDropPlacement {
  kind: "lines";
  containerKey: string;
  containerType: "project" | "day";
  targetId: string; // projectId or ymd
  effectiveRemGap: number;
  targetIndent: number;
  minIndent: number;
  maxIndent: number;
  indicatorTop: number;
  indicatorBaseLeft: number;
  indicatorLeft: number;
  indicatorRight: number;
  targetParentId: string | null;
  targetParentTitle: string | null;
  parentAnchor?: { x: number; bottom: number } | null;
  shiftLocked?: boolean;
  uncollapseLineId: string | null;
  hoverCollapsedLineId: string | null;
  smartMoved: boolean;
  crossDayLabel?: string;
}

export interface BoxDropPlacement {
  kind: "empty-day" | "project-tab";
  targetId: string; // ymd or projectId or "__new__"
  label: string;
  rect: { top: number; left: number; width: number; height: number };
}

export type DropPlacement = LineDropPlacement | BoxDropPlacement;

interface RemainingEntry {
  line: NoteLine;
  origIdx: number;
}

interface VisibleRemainingRow {
  line: NoteLine;
  remIdx: number;
  subEndInRem: number;
  isCollapsed: boolean;
  rect: DOMRect;
}

/**
 * Compute pixel-accurate 2D Notion-style drop placement (vertical gap + horizontal indent level)
 * inside a target outline list container.
 */
export function computeListDropPlacement(params: {
  containerKey: string;
  containerType: "project" | "day";
  targetId: string;
  lines: NoteLine[];
  collapsedIds: Set<string>;
  excludeRange: [number, number] | null;
  isDraggingImage: boolean;
  singleOnly: boolean;
  listEl: HTMLElement;
  clientX: number;
  clientY: number;
  crossDayLabel?: string;
  /** Desired indent computed relative to grab start (Notion-style). Falls back to absolute X if omitted. */
  desiredIndent?: number;
  shiftLocked?: boolean;
}): LineDropPlacement {
  const {
    containerKey,
    containerType,
    targetId,
    lines,
    collapsedIds,
    excludeRange,
    isDraggingImage,
    singleOnly,
    listEl,
    clientX,
    clientY,
    crossDayLabel,
    desiredIndent: desiredIndentParam,
    shiftLocked
  } = params;

  const listRect = listEl.getBoundingClientRect();
  const indicatorBaseLeft = listRect.left + 18;
  const indicatorRight = Math.max(indicatorBaseLeft + 40, listRect.right - 4);

  const remEntries: RemainingEntry[] = [];
  lines.forEach((line, idx) => {
    if (excludeRange && idx >= excludeRange[0] && idx < excludeRange[1]) return;
    remEntries.push({ line, origIdx: idx });
  });

  const remLines = remEntries.map((e) => e.line);

  // Determine hidden rows & subtree end indices inside `remLines`
  const hiddenRemIndices = new Set<number>();
  const stack: Array<{ id: string; indent: number; collapsed: boolean }> = [];
  remLines.forEach((line, rIdx) => {
    if (line.type === "image") {
      stack.length = 0;
      return;
    }
    const depth = Math.max(0, Math.min(MAX_INDENT, line.indent ?? 0));
    while (stack.length > 0 && stack[stack.length - 1].indent >= depth) {
      stack.pop();
    }
    if (stack.some((a) => a.collapsed)) {
      hiddenRemIndices.add(rIdx);
    }
    stack.push({ id: line.id, indent: depth, collapsed: collapsedIds.has(line.id) });
  });

  const visRows: VisibleRemainingRow[] = [];
  remLines.forEach((line, rIdx) => {
    if (hiddenRemIndices.has(rIdx)) return;
    const rowEl = listEl.querySelector<HTMLElement>(`[data-outline-row-id="${line.id}"]`);
    if (!rowEl) return;
    const subEndInRem = getSubtreeEndIndex(remLines, rIdx);
    visRows.push({
      line,
      remIdx: rIdx,
      subEndInRem,
      isCollapsed: collapsedIds.has(line.id) && subEndInRem > rIdx + 1,
      rect: rowEl.getBoundingClientRect()
    });
  });

  if (visRows.length === 0) {
    return {
      kind: "lines",
      containerKey,
      containerType,
      targetId,
      effectiveRemGap: 0,
      targetIndent: 0,
      minIndent: 0,
      maxIndent: 0,
      indicatorTop: listRect.top + 4,
      indicatorBaseLeft,
      indicatorLeft: indicatorBaseLeft,
      indicatorRight,
      targetParentId: null,
      targetParentTitle: null,
      parentAnchor: null,
      shiftLocked,
      uncollapseLineId: null,
      hoverCollapsedLineId: null,
      smartMoved: false,
      crossDayLabel
    };
  }

  // Detect hover over a collapsed parent row (for 450ms auto-expand)
  let hoverCollapsedLineId: string | null = null;
  for (const vr of visRows) {
    if (
      vr.isCollapsed &&
      clientY >= vr.rect.top + vr.rect.height * 0.2 &&
      clientY <= vr.rect.bottom
    ) {
      hoverCollapsedLineId = vr.line.id;
      break;
    }
  }

  // Vertical slot index among visible rows [0 .. visRows.length]
  let visGap = visRows.length;
  for (let v = 0; v < visRows.length; v++) {
    const mid = visRows[v].rect.top + visRows[v].rect.height / 2;
    if (clientY < mid) {
      visGap = v;
      break;
    }
  }

  const minIndent = 0;
  let maxIndent = 0;
  if (!isDraggingImage && visGap > 0) {
    const aboveVis = visRows[visGap - 1];
    if (aboveVis.line.type !== "image") {
      const aboveIndent = Math.max(0, Math.min(MAX_INDENT, aboveVis.line.indent ?? 0));
      maxIndent = Math.min(MAX_INDENT, aboveIndent + 1);
    }
  }

  const relX = clientX - (indicatorBaseLeft + 4);
  const desiredIndent = Math.max(
    0,
    Math.min(
      MAX_INDENT,
      desiredIndentParam !== undefined
        ? desiredIndentParam
        : Math.round(relX / DRAG_INDENT_STEP_PX)
    )
  );
  const targetIndent = isDraggingImage
    ? 0
    : Math.max(minIndent, Math.min(maxIndent, desiredIndent));

  let effectiveRemGap = 0;
  let uncollapseLineId: string | null = null;
  if (visGap === 0) {
    effectiveRemGap = 0;
  } else {
    const aboveVis = visRows[visGap - 1];
    const aboveIndent = aboveVis.line.type === "image" ? 0 : (aboveVis.line.indent ?? 0);
    if (aboveVis.isCollapsed) {
      effectiveRemGap = aboveVis.subEndInRem;
      if (targetIndent > aboveIndent) {
        uncollapseLineId = aboveVis.line.id;
      }
    } else {
      effectiveRemGap = aboveVis.remIdx + 1;
    }
  }

  // Smart Outdent protection (default subtree mode):
  // If pulling an item left to a shallower indent while still in the middle of deeper siblings,
  // advance past those deeper siblings so they stay under their original parent!
  let smartMoved = false;
  if (!singleOnly && !isDraggingImage) {
    while (
      effectiveRemGap < remLines.length &&
      remLines[effectiveRemGap].type !== "image" &&
      (remLines[effectiveRemGap].indent ?? 0) > targetIndent
    ) {
      effectiveRemGap += 1;
      smartMoved = true;
    }
  }

  // Map `effectiveRemGap` back to exact visual Y position
  let effVisGap = visRows.length;
  for (let v = 0; v < visRows.length; v++) {
    if (visRows[v].remIdx >= effectiveRemGap) {
      effVisGap = v;
      break;
    }
  }

  let indicatorTop: number;
  if (effVisGap === 0) {
    indicatorTop = visRows[0].rect.top - 2;
  } else if (effVisGap >= visRows.length) {
    indicatorTop = visRows[visRows.length - 1].rect.bottom + 2;
  } else {
    indicatorTop = (visRows[effVisGap - 1].rect.bottom + visRows[effVisGap].rect.top) / 2;
  }

  const indicatorLeft =
    indicatorBaseLeft + targetIndent * 14 + (targetIndent > 0 ? 10 : 0);

  // Locate target parent line and its checkbox/marker anchor for `targetIndent > 0`
  let targetParentId: string | null = null;
  let targetParentTitle: string | null = null;
  let parentAnchor: { x: number; bottom: number } | null = null;
  if (targetIndent > 0) {
    for (let i = effectiveRemGap - 1; i >= 0; i--) {
      if (remLines[i].type === "image") break;
      const ind = Math.max(0, Math.min(MAX_INDENT, remLines[i].indent ?? 0));
      if (ind === targetIndent - 1) {
        targetParentId = remLines[i].id;
        targetParentTitle = stripHtml(remLines[i].html) || "未命名父项";
        const parentRowEl = listEl.querySelector<HTMLElement>(
          `[data-outline-row-id="${targetParentId}"]`
        );
        if (parentRowEl) {
          const anchorEl = parentRowEl.querySelector<HTMLElement>("[data-checkbox-anchor]");
          if (anchorEl) {
            const ar = anchorEl.getBoundingClientRect();
            parentAnchor = { x: ar.left + ar.width / 2, bottom: ar.bottom + 1 };
          } else {
            const pr = parentRowEl.getBoundingClientRect();
            parentAnchor = { x: pr.left + 8, bottom: pr.bottom };
          }
        }
        break;
      }
      if (ind < targetIndent - 1) break;
    }
  }

  return {
    kind: "lines",
    containerKey,
    containerType,
    targetId,
    effectiveRemGap,
    targetIndent,
    minIndent,
    maxIndent,
    indicatorTop,
    indicatorBaseLeft,
    indicatorLeft,
    indicatorRight,
    targetParentId,
    targetParentTitle,
    parentAnchor,
    shiftLocked,
    uncollapseLineId,
    hoverCollapsedLineId,
    smartMoved,
    crossDayLabel
  };
}

/** Shift a dragged slice to `targetIndent` while preserving internal relative hierarchy */
export function shiftSliceToIndent(slice: NoteLine[], targetIndent: number): NoteLine[] {
  if (slice.length === 0) return [];
  const baseIndent = slice[0].type === "image" ? 0 : Math.max(0, slice[0].indent ?? 0);
  const delta = targetIndent - baseIndent;
  return slice.map((item, idx) => {
    if (item.type === "image") {
      return { ...item, indent: 0, syncVersion: (item.syncVersion ?? 0) + 1 };
    }
    const nextIndent =
      idx === 0
        ? targetIndent
        : Math.max(0, Math.min(MAX_INDENT, (item.indent ?? 0) + delta));
    return {
      ...item,
      indent: nextIndent,
      syncVersion: (item.syncVersion ?? 0) + 1
    };
  });
}

/** Remove a slice `[start, end)` from `sourceLines`, safely promoting direct children if `singleOnly` removed a parent */
export function removeDragSlice(
  sourceLines: NoteLine[],
  range: [number, number],
  singleOnly: boolean
): NoteLine[] {
  const [start, end] = range;
  if (start < 0 || end <= start || start >= sourceLines.length) return sourceLines;
  let working = [...sourceLines];
  if (singleOnly && working[start].type !== "image") {
    const subEnd = getSubtreeEndIndex(working, start);
    if (subEnd > start + 1) {
      working = working.map((l, idx) =>
        idx > start && idx < subEnd && l.type !== "image"
          ? { ...l, indent: Math.max(0, (l.indent ?? 0) - 1) }
          : l
      );
    }
  }
  working.splice(start, end - start);
  return normalizeLineIndents(working);
}

/** Apply a drop inside the same list container */
export function applySameListDrop(
  lines: NoteLine[],
  range: [number, number],
  singleOnly: boolean,
  effectiveRemGap: number,
  targetIndent: number,
  stampUpdatedAt?: string
): NoteLine[] {
  const [start, end] = range;
  if (start < 0 || end <= start) return lines;
  const movingRaw = lines.slice(start, end);
  // Check if nothing actually changed (same slot & same indent)
  if (effectiveRemGap === start && (movingRaw[0].indent ?? 0) === targetIndent) {
    return lines;
  }

  let rem = lines.filter((_, i) => i < start || i >= end);
  if (singleOnly && lines[start].type !== "image") {
    const origSubEnd = getSubtreeEndIndex(lines, start);
    const childCount = origSubEnd - (start + 1);
    if (childCount > 0) {
      // Children now sit at indices [start .. start + childCount) inside `rem`
      // Only promote if moving away from right above them
      if (effectiveRemGap !== start) {
        rem = rem.map((l, idx) =>
          idx >= start && idx < start + childCount && l.type !== "image"
            ? { ...l, indent: Math.max(0, (l.indent ?? 0) - 1) }
            : l
        );
      }
    }
  }

  const shifted = shiftSliceToIndent(movingRaw, targetIndent).map((l, idx) =>
    stampUpdatedAt && idx === 0 && l.type !== "image"
      ? {
          ...l,
          createdAt: l.createdAt || l.origin || stampUpdatedAt,
          updatedAt: stampUpdatedAt
        }
      : l
  );

  const clampedGap = Math.max(0, Math.min(rem.length, effectiveRemGap));
  rem.splice(clampedGap, 0, ...shifted);
  return normalizeLineIndents(rem);
}

/** Move a block (and its subtree) up or down via keyboard (`Alt + Shift + ArrowUp/ArrowDown`) */
export function moveBlockByKeyboard(
  lines: NoteLine[],
  lineId: string,
  dir: "up" | "down"
): NoteLine[] | null {
  const idx = lines.findIndex((l) => l.id === lineId);
  if (idx === -1) return null;
  const subEnd = getSubtreeEndIndex(lines, idx);
  const moving = lines.slice(idx, subEnd);
  const rem = lines.filter((_, i) => i < idx || i >= subEnd);

  if (dir === "up") {
    if (idx === 0) return null;
    // Try to jump above previous sibling subtree if same indent, otherwise 1 slot up
    const curIndent = moving[0].indent ?? 0;
    let targetGap = idx - 1;
    if (lines[idx - 1].type !== "image" && (lines[idx - 1].indent ?? 0) > curIndent) {
      for (let p = idx - 1; p >= 0; p--) {
        if (lines[p].type === "image") break;
        if ((lines[p].indent ?? 0) === curIndent) {
          targetGap = p;
          break;
        }
        if ((lines[p].indent ?? 0) < curIndent) break;
      }
    }
    const bumped = moving.map((m) => ({ ...m, syncVersion: (m.syncVersion ?? 0) + 1 }));
    rem.splice(Math.max(0, targetGap), 0, ...bumped);
    return normalizeLineIndents(rem);
  } else {
    if (subEnd >= lines.length) return null;
    // Jump past the next item's subtree in `rem` (which sits at index `idx` in `rem`)
    const nextSubEndInRem = getSubtreeEndIndex(rem, idx);
    const targetGap = Math.min(rem.length, nextSubEndInRem);
    const bumped = moving.map((m) => ({ ...m, syncVersion: (m.syncVersion ?? 0) + 1 }));
    rem.splice(targetGap, 0, ...bumped);
    return normalizeLineIndents(rem);
  }
}

/**
 * Normalize a multi-line selection slice so its shallowest non-image item starts at indent 0,
 * preserving all internal parent-child relative nesting. Assigns fresh IDs when `cloneIds` is true.
 */
export function normalizeSelectionSlice(slice: NoteLine[], cloneIds: boolean): NoteLine[] {
  if (slice.length === 0) return [];
  let minIndent = MAX_INDENT;
  let hasText = false;
  for (const item of slice) {
    if (item.type !== "image") {
      hasText = true;
      const d = Math.max(0, Math.min(MAX_INDENT, item.indent ?? 0));
      if (d < minIndent) minIndent = d;
    }
  }
  const shift = hasText ? minIndent : 0;
  const shifted = slice.map((item) => ({
    ...item,
    id: cloneIds ? uid() : item.id,
    indent: item.type === "image" ? 0 : Math.max(0, Math.min(MAX_INDENT, (item.indent ?? 0) - shift)),
    syncVersion: (item.syncVersion ?? 0) + 1
  }));
  return normalizeLineIndents(shifted);
}

/** Collect all visible `[data-outline-row-key]` keys in DOM order between `anchorKey` and `currentKey` (inclusive) */
export function collectRowKeyRange(
  containerEl: HTMLElement | null,
  anchorKey: string,
  currentKey: string
): string[] {
  if (!containerEl) return [currentKey];
  const els = Array.from(containerEl.querySelectorAll<HTMLElement>("[data-outline-row-key]"));
  const keys = els.map((el) => el.dataset.outlineRowKey || "").filter(Boolean);
  const aIdx = keys.indexOf(anchorKey);
  const bIdx = keys.indexOf(currentKey);
  if (aIdx === -1 || bIdx === -1) return [currentKey];
  const start = Math.min(aIdx, bIdx);
  const end = Math.max(aIdx, bIdx);
  return keys.slice(start, end + 1);
}

/** Find the visible `[data-outline-row-key]` element closest to vertical coordinate `clientY` */
export function findClosestRowKeyByY(
  containerEl: HTMLElement | null,
  clientY: number
): string | null {
  if (!containerEl) return null;
  const els = Array.from(containerEl.querySelectorAll<HTMLElement>("[data-outline-row-key]"));
  if (els.length === 0) return null;
  let bestKey: string | null = null;
  let bestDist = Infinity;
  for (const el of els) {
    const key = el.dataset.outlineRowKey;
    if (!key) continue;
    const r = el.getBoundingClientRect();
    if (clientY >= r.top && clientY <= r.bottom) {
      return key;
    }
    const dist = clientY < r.top ? r.top - clientY : clientY - r.bottom;
    if (dist < bestDist) {
      bestDist = dist;
      bestKey = key;
    }
  }
  return bestKey;
}

