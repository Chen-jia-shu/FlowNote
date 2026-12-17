import React from "react";
import { MAX_INDENT, type NoteLine, type TreeGuideStyle } from "../types";
import { hexToRgba, isLightColor, stripHtml } from "../utils";

/**
 * Shared Outline Tree Geometry Constants (Single Source of Truth):
 * - At indent `d` (0..9), the Checkbox/Bullet anchor left edge sits at:
 *     `OUTLINE_ROOT_FOLD_SLOT_PX + d * OUTLINE_TREE_STEP_PX` = `34 + d * 28` px.
 * - That leaves:
 *   - `0..13px`: dedicated left-edge `DragGrip` (`⋮⋮`) column (never overlaps tree spines or fold chevrons)
 *   - `markerLeft - 20 .. markerLeft`: spacious `20×22px` `OutlineFoldChevron` hit target
 * - The parent checkbox at `lvl - 1` has its horizontal center at:
 *     `spineX = 34 + (lvl - 1) * 28 + 7` (`41px` for L0->L1, `69px` for L1->L2, etc.),
 *   leaving `21px` of clean horizontal clearance before the child checkbox at `34 + lvl * 28` (`62px`).
 */
export const OUTLINE_TREE_STEP_PX = 28;
export const OUTLINE_ROOT_FOLD_SLOT_PX = 34;
export const OUTLINE_MARKER_WIDTH_PX = 15;

export function getMarkerLeftPx(depth: number): number {
  return OUTLINE_ROOT_FOLD_SLOT_PX + Math.max(0, Math.min(MAX_INDENT, depth)) * OUTLINE_TREE_STEP_PX;
}

export function getSpineCenterPx(parentDepth: number): number {
  return getMarkerLeftPx(parentDepth) + 7;
}

export interface OutlineLevelGuide {
  level: number;
  spineX: number;
  ownerId: string;
  ownerTitle: string;
  /** True when `ownerId` still has at least one visible descendant at indent >= `level` below this row */
  continuesBelow: boolean;
  /** True when the active/hovered ancestor thread passes vertically through this level on this row */
  activeSpine: boolean;
  /** True when this row (`level === depth`) is the exact hop target along the active/hovered ancestor thread */
  activeElbow: boolean;
}

export interface OutlineRowTreeInfo {
  depth: number;
  hasSubtasks: boolean;
  isCollapsed: boolean;
  isNumbered?: boolean;
  /** Starter vertical stem right below an expanded parent's checkbox so wrapped multi-line parents still connect cleanly */
  showStarterStem: boolean;
  starterStemActive: boolean;
  inActiveAncestorChain: boolean;
  inHoveredSpineSubtree: boolean;
  guides: OutlineLevelGuide[];
}

export interface ComputedOutlineTree {
  rowInfoById: Map<string, OutlineRowTreeInfo>;
  parentStats: Map<string, { total: number; todoTotal: number; todoDone: number; todoDoing: number }>;
  hiddenIndices: Set<number>;
}

/**
 * Resolve a crisp, high-legibility accent color for active ancestor threads & hovered spines
 * across all 10+ light/dark themes (even when `headerColor` is very dark like `#26292c` or very pale).
 */
export function resolveTreeThreadColor(headerColor: string, bgIsLight: boolean): string {
  const hdrLight = isLightColor(headerColor);
  if (bgIsLight && hdrLight) {
    return "#2f6f4e";
  }
  if (!bgIsLight && !hdrLight) {
    // Check if headerColor is too dark to stand out on a dark background
    const clean = (headerColor || "").replace("#", "");
    if (clean.length === 6) {
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 95) {
        return "#6fd095";
      }
    }
  }
  return headerColor;
}

/**
 * Pure, deterministic O(N * D) tree geometry & active-thread computation for an outline list.
 */
export function computeOutlineTree(
  lines: NoteLine[],
  isCollapsedFn: (line: NoteLine) => boolean,
  activeLineId: string | null,
  hoveredSpineOwnerId: string | null
): ComputedOutlineTree {
  const n = lines.length;
  const parentIdx = new Array<number>(n).fill(-1);
  const hasChildren = new Array<boolean>(n).fill(false);
  const hiddenIndices = new Set<number>();
  const parentStats = new Map<
    string,
    { total: number; todoTotal: number; todoDone: number; todoDoing: number }
  >();

  const stack: Array<{ idx: number; id: string; indent: number; collapsed: boolean }> = [];

  for (let i = 0; i < n; i++) {
    const line = lines[i];
    if (line.type === "image") {
      stack.length = 0;
      continue;
    }
    const depth = Math.max(0, Math.min(MAX_INDENT, line.indent ?? 0));
    while (stack.length > 0 && stack[stack.length - 1].indent >= depth) {
      stack.pop();
    }
    if (stack.length > 0) {
      const immediateParent = stack[stack.length - 1];
      parentIdx[i] = immediateParent.idx;
      hasChildren[immediateParent.idx] = true;
    }
    if (stack.some((anc) => anc.collapsed)) {
      hiddenIndices.add(i);
    }
    for (const anc of stack) {
      const st = parentStats.get(anc.id) || {
        total: 0,
        todoTotal: 0,
        todoDone: 0,
        todoDoing: 0
      };
      st.total += 1;
      if (line.type === "todo") {
        if (line.taskStatus !== "canceled") {
          st.todoTotal += 1;
          if (line.done) st.todoDone += 1;
          else if (line.doing) st.todoDoing += 1;
        }
      } else if (
        line.type === "numbered" &&
        line.taskStatus &&
        line.taskStatus !== "not_started" &&
        line.taskStatus !== "canceled"
      ) {
        st.todoTotal += 1;
        if (line.taskStatus === "succeeded") st.todoDone += 1;
        else st.todoDoing += 1;
      }
      parentStats.set(anc.id, st);
    }
    stack.push({
      idx: i,
      id: line.id,
      indent: depth,
      collapsed: Boolean(isCollapsedFn(line))
    });
  }

  // Collect visible non-image row indices in display order
  const visibleIndices: number[] = [];
  const origToVisPos = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    if (hiddenIndices.has(i)) continue;
    if (lines[i].type === "image") continue;
    origToVisPos.set(i, visibleIndices.length);
    visibleIndices.push(i);
  }

  // Build active ancestor chain: map each level `0..activeDepth` -> unique ancestor origIdx
  const activeAncestorIds = new Set<string>();
  const activeNodeAtDepth = new Map<number, number>();
  if (activeLineId) {
    const actOrigIdx = lines.findIndex((l) => l.id === activeLineId);
    if (actOrigIdx >= 0 && !hiddenIndices.has(actOrigIdx) && lines[actOrigIdx].type !== "image") {
      let cur = actOrigIdx;
      while (cur >= 0) {
        const d = Math.max(0, Math.min(MAX_INDENT, lines[cur].indent ?? 0));
        activeAncestorIds.add(lines[cur].id);
        activeNodeAtDepth.set(d, cur);
        cur = parentIdx[cur];
      }
    }
  }

  // Build hovered-spine subtree set (for gentle row tint preview before click-to-fold)
  const spineHoverSubtreeIds = new Set<string>();
  if (hoveredSpineOwnerId) {
    for (const i of visibleIndices) {
      let cur = parentIdx[i];
      while (cur >= 0) {
        if (lines[cur].id === hoveredSpineOwnerId) {
          spineHoverSubtreeIds.add(lines[i].id);
          break;
        }
        cur = parentIdx[cur];
      }
    }
  }

  // Helper: check if `descOrigIdx` has `ancOrigIdx` at `ancDepth` in its parent chain
  const hasAncestor = (descOrigIdx: number, ancOrigIdx: number, ancDepth: number): boolean => {
    let cur = descOrigIdx;
    while (cur >= 0) {
      const d = Math.max(0, Math.min(MAX_INDENT, lines[cur].indent ?? 0));
      if (cur === ancOrigIdx) return true;
      if (d <= ancDepth) break;
      cur = parentIdx[cur];
    }
    return false;
  };

  const rowInfoById = new Map<string, OutlineRowTreeInfo>();

  for (let vPos = 0; vPos < visibleIndices.length; vPos++) {
    const origIdx = visibleIndices[vPos];
    const line = lines[origIdx];
    const depth = Math.max(0, Math.min(MAX_INDENT, line.indent ?? 0));
    const hasSub = hasChildren[origIdx];
    const collapsed = Boolean(isCollapsedFn(line));

    // Starter stem: shown when this item has visible expanded children right below
    const showStarterStem = hasSub && !collapsed;
    // Starter stem is active if `origIdx` is in the active chain AND there is a next hop at `depth + 1`!
    const starterStemActive =
      showStarterStem &&
      activeNodeAtDepth.get(depth) === origIdx &&
      activeNodeAtDepth.has(depth + 1);

    const guides: OutlineLevelGuide[] = [];

    for (let lvl = 1; lvl <= depth; lvl++) {
      // Find the ancestor at `lvl - 1`
      let ownerIdx = origIdx;
      while (ownerIdx >= 0 && Math.max(0, Math.min(MAX_INDENT, lines[ownerIdx].indent ?? 0)) >= lvl) {
        ownerIdx = parentIdx[ownerIdx];
      }
      if (ownerIdx < 0) continue;

      const ownerLine = lines[ownerIdx];
      const ownerTitle = stripHtml(ownerLine.html).trim() || "上级待办";

      // Check if `ownerIdx` has any visible descendant at indent >= `lvl` AFTER `vPos`
      // without crossing an image row or a shallower list break
      let continuesBelow = false;
      for (let nxtV = vPos + 1; nxtV < visibleIndices.length; nxtV++) {
        const nxtOrig = visibleIndices[nxtV];
        // Check if an image intervened between origIdx and nxtOrig
        let imageBetween = false;
        for (let scan = origIdx + 1; scan < nxtOrig; scan++) {
          if (lines[scan].type === "image") {
            imageBetween = true;
            break;
          }
        }
        if (imageBetween) break;

        const nxtDepth = Math.max(0, Math.min(MAX_INDENT, lines[nxtOrig].indent ?? 0));
        if (nxtDepth < lvl) break;
        if (hasAncestor(nxtOrig, ownerIdx, lvl - 1)) {
          // For pass-through levels (`lvl < depth`) or sibling level (`lvl === depth`),
          // the spine at `lvl` continues only if `ownerIdx` has another direct child at `lvl`
          // OR (when `lvl < depth` and current subtree hasn't finished) wait:
          // Think! In `tree` (`│`), at `lvl < depth`, should `ownerIdx`'s vertical spine appear ONLY if `ownerIdx` has ANOTHER child at `indent === lvl` later, OR until `ownerIdx`'s last child?
          // In `tree`, once you pass `ownerIdx`'s LAST direct child at `indent === lvl`, `ownerIdx`'s spine at `lvl` STOPS (`└──` has NO `│` below it for its own children!).
          if (nxtDepth === lvl) {
            continuesBelow = true;
            break;
          }
        }
      }

      // Active path precision:
      // `hopTargetIdx` is the unique node in `activeNodeAtDepth` at `lvl` whose parent is `ownerIdx`!
      const hopTargetIdx =
        activeNodeAtDepth.get(lvl - 1) === ownerIdx ? activeNodeAtDepth.get(lvl) : undefined;
      const hopVisPos = hopTargetIdx !== undefined ? origToVisPos.get(hopTargetIdx) : undefined;

      const activeElbow = lvl === depth && hopTargetIdx === origIdx;
      const activeSpine =
        hopVisPos !== undefined && vPos < hopVisPos && vPos > (origToVisPos.get(ownerIdx) ?? -1);

      guides.push({
        level: lvl,
        spineX: getSpineCenterPx(lvl - 1),
        ownerId: ownerLine.id,
        ownerTitle,
        continuesBelow,
        activeSpine,
        activeElbow
      });
    }

    rowInfoById.set(line.id, {
      depth,
      hasSubtasks: hasSub,
      isCollapsed: collapsed,
      isNumbered: line.type === "numbered",
      showStarterStem,
      starterStemActive,
      inActiveAncestorChain: activeAncestorIds.has(line.id),
      inHoveredSpineSubtree: spineHoverSubtreeIds.has(line.id),
      guides
    });
  }

  return { rowInfoById, parentStats, hiddenIndices };
}

interface OutlineRowTreeGuidesProps {
  info: OutlineRowTreeInfo | undefined;
  styleMode: TreeGuideStyle;
  threadColor: string;
  bgIsLight: boolean;
  hoveredSpineOwnerId: string | null;
  onHoverSpineOwner: (ownerId: string | null) => void;
  onToggleCollapseById: (ownerId: string) => void;
}

/**
 * Renders Plan A (rounded tree `│ + ├─ + ╰─`), minimal vertical rails, or classic right-angle tree
 * guides inside a relative outline row, with ancestor-thread highlighting and click-spine-to-fold.
 */
export const OutlineRowTreeGuides: React.FC<OutlineRowTreeGuidesProps> = ({
  info,
  styleMode,
  threadColor,
  bgIsLight,
  hoveredSpineOwnerId,
  onHoverSpineOwner,
  onToggleCollapseById
}) => {
  if (!info || styleMode === "off") return null;

  const baseColor = bgIsLight
    ? styleMode === "classic"
      ? "rgba(32, 30, 26, 0.30)"
      : "rgba(32, 30, 26, 0.19)"
    : styleMode === "classic"
      ? "rgba(235, 238, 242, 0.28)"
      : "rgba(235, 238, 242, 0.18)";

  const parentOwnSpineX = getSpineCenterPx(info.depth);
  const starterHovered = hoveredSpineOwnerId === null ? false : false; // starter stem belongs to current row itself

  return (
    <>
      {/* 1. Starter stem under an expanded parent's marker (starts cleanly below ordered numerals & checkboxes) */}
      {info.showStarterStem && (
        <div
          className="pointer-events-none absolute bottom-0 transition-colors"
          style={{
            left: `${parentOwnSpineX}px`,
            top: info.isNumbered ? "calc(1.38em + 5px)" : "calc(1.18em + 4px)",
            width: info.starterStemActive ? "1.6px" : "1px",
            backgroundColor: info.starterStemActive ? threadColor : baseColor
          }}
        />
      )}

      {/* 2. Ancestor pass-through spines (`lvl < depth`) & current-level elbow (`lvl === depth`) */}
      {info.guides.map((g) => {
        const isCurrentLevel = g.level === info.depth;
        const isSpineHovered = hoveredSpineOwnerId === g.ownerId;
        const highlightSpine = isSpineHovered || g.activeSpine;
        const highlightElbow = isSpineHovered || g.activeElbow;

        const spineStrokeW = highlightSpine ? 1.65 : 1;
        const elbowStrokeW = highlightElbow ? 1.65 : 1;
        const spineColor = highlightSpine ? threadColor : baseColor;
        const elbowColor = highlightElbow ? threadColor : baseColor;

        // Horizontal reach of the `╰─` elbow from `g.spineX` (`+7px` of parent) toward child marker (`+28px`)
        // Leaves generous clearance when child itself has a `20×22px` fold chevron right before its checkbox!
        const elbowWidth = info.hasSubtasks ? 5 : 17;
        const cornerRadius = styleMode === "rounded" ? "5.5px" : "0px";

        if (!isCurrentLevel) {
          // Ancestor pass-through level: only draw if `continuesBelow` OR `g.activeSpine`!
          if (!g.continuesBelow && !g.activeSpine) return null;
          return (
            <button
              key={g.level}
              type="button"
              tabIndex={-1}
              data-tree-spine="true"
              title={`点击折叠「${g.ownerTitle.slice(0, 18)}」`}
              onMouseEnter={() => onHoverSpineOwner(g.ownerId)}
              onMouseLeave={() => onHoverSpineOwner(null)}
              onClick={(e) => {
                e.stopPropagation();
                onHoverSpineOwner(null);
                onToggleCollapseById(g.ownerId);
              }}
              className="absolute top-0 bottom-0 z-10 cursor-pointer bg-transparent border-0 p-0 focus:outline-none"
              style={{ left: `${g.spineX - 5}px`, width: "11px" }}
            >
              <span
                className="pointer-events-none absolute top-0 bottom-0 left-[5px] transition-colors"
                style={{
                  width: `${spineStrokeW}px`,
                  backgroundColor: spineColor
                }}
              />
            </button>
          );
        }

        // `isCurrentLevel` (`g.level === info.depth`)
        if (styleMode === "minimal") {
          return (
            <React.Fragment key={g.level}>
              <button
                type="button"
                tabIndex={-1}
                data-tree-spine="true"
                title={`点击折叠「${g.ownerTitle.slice(0, 18)}」`}
                onMouseEnter={() => onHoverSpineOwner(g.ownerId)}
                onMouseLeave={() => onHoverSpineOwner(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  onHoverSpineOwner(null);
                  onToggleCollapseById(g.ownerId);
                }}
                className="absolute top-0 bottom-0 z-10 cursor-pointer bg-transparent border-0 p-0 focus:outline-none"
                style={{ left: `${g.spineX - 5}px`, width: "11px" }}
              >
                <span
                  className="pointer-events-none absolute top-0 left-[5px] transition-colors"
                  style={{
                    height: g.continuesBelow ? "100%" : "14px",
                    width: `${highlightSpine || highlightElbow ? 1.65 : 1}px`,
                    backgroundColor: highlightSpine || highlightElbow ? threadColor : baseColor
                  }}
                />
              </button>
              {highlightElbow && (
                <div
                  className="pointer-events-none absolute top-0 z-10"
                  style={{
                    left: `${g.spineX}px`,
                    width: `${elbowWidth}px`,
                    height: "13.5px",
                    borderLeft: `${elbowStrokeW}px solid ${elbowColor}`,
                    borderBottom: `${elbowStrokeW}px solid ${elbowColor}`,
                    borderBottomLeftRadius: "5.5px"
                  }}
                />
              )}
            </React.Fragment>
          );
        }

        // Plan A ("rounded") and "classic":
        // 1. If `g.continuesBelow`, draw full-height vertical continuation spine (`├─`)
        // 2. Always draw the `╰─` (or直角 `└─`) elbow from `top: 0` to checkbox vertical center (`13.5px`)
        return (
          <React.Fragment key={g.level}>
            {g.continuesBelow && (
              <button
                type="button"
                tabIndex={-1}
                data-tree-spine="true"
                title={`点击折叠「${g.ownerTitle.slice(0, 18)}」`}
                onMouseEnter={() => onHoverSpineOwner(g.ownerId)}
                onMouseLeave={() => onHoverSpineOwner(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  onHoverSpineOwner(null);
                  onToggleCollapseById(g.ownerId);
                }}
                className="absolute top-0 bottom-0 z-10 cursor-pointer bg-transparent border-0 p-0 focus:outline-none"
                style={{ left: `${g.spineX - 5}px`, width: "11px" }}
              >
                <span
                  className="pointer-events-none absolute top-0 bottom-0 left-[5px] transition-colors"
                  style={{
                    width: `${spineStrokeW}px`,
                    backgroundColor: spineColor
                  }}
                />
              </button>
            )}
            <button
              type="button"
              tabIndex={-1}
              data-tree-spine="true"
              title={`点击折叠「${g.ownerTitle.slice(0, 18)}」`}
              onMouseEnter={() => onHoverSpineOwner(g.ownerId)}
              onMouseLeave={() => onHoverSpineOwner(null)}
              onClick={(e) => {
                e.stopPropagation();
                onHoverSpineOwner(null);
                onToggleCollapseById(g.ownerId);
              }}
              className="absolute top-0 z-10 cursor-pointer bg-transparent p-0 focus:outline-none"
              style={{
                left: `${g.spineX}px`,
                width: `${elbowWidth}px`,
                height: "13.5px",
                borderTop: "none",
                borderRight: "none",
                borderLeft: `${elbowStrokeW}px solid ${elbowColor}`,
                borderBottom: `${elbowStrokeW}px solid ${elbowColor}`,
                borderBottomLeftRadius: cornerRadius
              }}
            />
          </React.Fragment>
        );
      })}
      {starterHovered && null}
    </>
  );
};

interface OutlineFoldChevronProps {
  depth: number;
  hasSubtasks: boolean;
  isCollapsed: boolean;
  accentColor: string;
  onToggle: () => void;
}

/**
 * Absolutely positioned fold chevron placed immediately to the left of the row's checkbox
 * (`getMarkerLeftPx(depth) - 20px`) with a generous `20×22px` click target and crisp SVG chevron,
 * so presence/absence of subtasks NEVER shifts the checkbox column and folding is effortless.
 */
export const OutlineFoldChevron: React.FC<OutlineFoldChevronProps> = ({
  depth,
  hasSubtasks,
  isCollapsed,
  accentColor,
  onToggle
}) => {
  if (!hasSubtasks) return null;
  const markerLeft = getMarkerLeftPx(depth);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      title={isCollapsed ? "展开子任务" : "折叠子任务"}
      aria-label={isCollapsed ? "展开子任务" : "折叠子任务"}
      style={{
        left: `${markerLeft - 20}px`,
        ...(isCollapsed
          ? {
              color: accentColor,
              backgroundColor: hexToRgba(accentColor, 0.12),
              opacity: 1
            }
          : undefined)
      }}
      className="absolute top-[2px] w-[20px] h-[22px] z-30 rounded-[5px] inline-flex items-center justify-center opacity-60 hover:opacity-100 hover:bg-current/12 cursor-pointer select-none transition-all duration-150"
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
        className={`pointer-events-none transition-transform duration-150 ${
          isCollapsed ? "-rotate-90" : "rotate-0"
        }`}
      >
        <path
          d="M2.75 4.25L6 7.75L9.25 4.25"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
};
