import type { MarkdownBlock } from "./markdownBlocks";

export interface SplitAnchorPoint {
  editorY: number;
  previewY: number;
}

/**
 * Return the 0-indexed line number for a character offset inside `text`.
 */
export function getLineIndexAtOffset(text: string, offset: number): number {
  if (!text || offset <= 0) return 0;
  const clamped = Math.min(text.length, offset);
  let line = 0;
  for (let i = 0; i < clamped; i++) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/**
 * Find the Markdown block whose `[startLine, endLine]` covers `sourceLine`.
 * Returns `null` when `sourceLine` is null or falls on an empty gap between blocks.
 */
export function findActiveBlockForLine(
  blocks: readonly MarkdownBlock[],
  sourceLine: number | null
): MarkdownBlock | null {
  if (sourceLine === null || !Number.isFinite(sourceLine) || blocks.length === 0) return null;
  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    if (sourceLine >= blk.startLine && sourceLine <= blk.endLine) {
      return blk;
    }
    if (blk.startLine > sourceLine) break;
  }
  return null;
}

/**
 * Ensure anchor points are monotonically sorted and span `[0, total]` cleanly
 * for jitter-free piecewise-linear scroll & caret alignment.
 */
export function normalizeSplitAnchors(
  rawAnchors: readonly SplitAnchorPoint[],
  editorTotalH: number,
  previewTotalH: number
): SplitAnchorPoint[] {
  const edMax = Math.max(1, editorTotalH);
  const pvMax = Math.max(1, previewTotalH);
  const sorted = [...rawAnchors]
    .filter(
      (a) =>
        Number.isFinite(a.editorY) &&
        Number.isFinite(a.previewY) &&
        a.editorY >= 0 &&
        a.previewY >= 0
    )
    .sort((a, b) => a.editorY - b.editorY || a.previewY - b.previewY);

  const out: SplitAnchorPoint[] = [{ editorY: 0, previewY: 0 }];
  for (const pt of sorted) {
    const eY = Math.min(edMax, Math.max(0, pt.editorY));
    const pY = Math.min(pvMax, Math.max(0, pt.previewY));
    const prev = out[out.length - 1];
    if (eY <= prev.editorY + 0.5 || pY < prev.previewY) continue;
    out.push({ editorY: eY, previewY: pY });
  }
  const last = out[out.length - 1];
  if (last.editorY < edMax - 0.5 || last.previewY < pvMax - 0.5) {
    out.push({ editorY: edMax, previewY: Math.max(last.previewY, pvMax) });
  }
  return out;
}

/**
 * Piecewise-linear interpolation between paired editor <-> preview anchor points.
 */
export function interpolateSplitY(
  anchors: readonly SplitAnchorPoint[],
  queryY: number,
  from: "editor" | "preview"
): number {
  if (anchors.length === 0) return Math.max(0, queryY);
  const fromKey = from === "editor" ? "editorY" : "previewY";
  const toKey = from === "editor" ? "previewY" : "editorY";

  if (queryY <= anchors[0][fromKey]) return anchors[0][toKey];
  const last = anchors[anchors.length - 1];
  if (queryY >= last[fromKey]) return last[toKey];

  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (queryY >= a[fromKey] && queryY <= b[fromKey]) {
      const span = b[fromKey] - a[fromKey];
      if (span <= 1e-6) return a[toKey];
      const t = (queryY - a[fromKey]) / span;
      return a[toKey] + t * (b[toKey] - a[toKey]);
    }
  }
  return last[toKey];
}

/**
 * Compute target scrollTop for the opposite pane so the focal line stays at the
 * exact same viewport Y across both panes, while smoothly anchoring top=0 and bottom=max.
 */
export function computeAlignedScrollTop(params: {
  anchors: readonly SplitAnchorPoint[];
  sourceScrollTop: number;
  sourceClientHeight: number;
  sourceScrollHeight: number;
  targetClientHeight: number;
  targetScrollHeight: number;
  from: "editor" | "preview";
}): number {
  const {
    anchors,
    sourceScrollTop,
    sourceClientHeight,
    sourceScrollHeight,
    targetClientHeight,
    targetScrollHeight,
    from
  } = params;
  const maxSrc = Math.max(0, sourceScrollHeight - sourceClientHeight);
  const maxDst = Math.max(0, targetScrollHeight - targetClientHeight);
  if (maxDst <= 0) return 0;
  if (maxSrc <= 0) return 0;

  const frac = Math.max(0, Math.min(1, sourceScrollTop / maxSrc));
  // Focal scanline travels smoothly from 0 (flush top) -> mid-viewport -> clientHeight (flush bottom)
  // so whatever the user is reading stays horizontally level across both panes!
  const focalY = frac * sourceClientHeight;
  const sourceFocalY = sourceScrollTop + focalY;
  const targetFocalY = interpolateSplitY(anchors, sourceFocalY, from);
  const targetFocalOffset = frac * targetClientHeight;
  return Math.max(0, Math.min(maxDst, targetFocalY - targetFocalOffset));
}

/**
 * Compute preview scrollTop so that `previewTargetY` lines up at the exact same
 * horizontal screen height as the left editor cursor (`caretViewportY`).
 */
export function computeCaretAlignedPreviewScrollTop(params: {
  caretViewportY: number;
  previewTargetY: number;
  previewClientHeight: number;
  previewScrollHeight: number;
}): number {
  const { caretViewportY, previewTargetY, previewClientHeight, previewScrollHeight } = params;
  const maxDst = Math.max(0, previewScrollHeight - previewClientHeight);
  if (maxDst <= 0) return 0;
  const safeViewportY = Math.max(
    8,
    Math.min(Math.max(8, previewClientHeight - 36), caretViewportY)
  );
  return Math.max(0, Math.min(maxDst, previewTargetY - safeViewportY));
}
