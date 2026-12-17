/**
 * Accurate caret measurement & placement utilities for `contentEditable` outline lines.
 *
 * Key invariants:
 * 1. Never leave a collapsed Selection on an Element boundary `(div, childNodes.length)` when text
 *    nodes exist inside the line. Chromium/WebView2 returns an empty `getClientRects()` for
 *    element-node collapsed ranges, which previously caused `SmoothCaret` to fall back to
 *    `elRect.left` (visually showing the caret at the start of the line while the real DOM caret
 *    sat at the very end, making Right Arrow appear stuck).
 * 2. Preserve horizontal visual column (`preferredX`) across vertical ArrowUp/ArrowDown jumps
 *    between adjacent outline lines, including wrapped multi-line items and surrogate-pair emoji.
 */

export interface CharVisualBox {
  node: Node;
  startOffset: number;
  endOffset: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface CaretPlacementOptions {
  position?: "start" | "end";
  preferredX?: number | null;
  edge?: "top" | "bottom";
  /** Run immediately when target element already exists in the DOM (e.g. ArrowUp/ArrowDown). */
  immediate?: boolean;
}

function findEdgeTextNode(root: Node, side: "first" | "last"): Text | null {
  if (root.nodeType === Node.TEXT_NODE) {
    return (root as Text).data.length > 0 ? (root as Text) : null;
  }
  const children = root.childNodes;
  if (side === "first") {
    for (let i = 0; i < children.length; i++) {
      const found = findEdgeTextNode(children[i], "first");
      if (found) return found;
    }
  } else {
    for (let i = children.length - 1; i >= 0; i--) {
      const found = findEdgeTextNode(children[i], "last");
      if (found) return found;
    }
  }
  return null;
}

function probeTextCharRect(textNode: Text, start: number, end: number, side: "left" | "right"): DOMRect | null {
  try {
    const probe = document.createRange();
    probe.setStart(textNode, Math.max(0, Math.min(start, textNode.data.length)));
    probe.setEnd(textNode, Math.max(0, Math.min(end, textNode.data.length)));
    const rects = probe.getClientRects();
    if (rects.length > 0) {
      const target = side === "right" ? rects[rects.length - 1] : rects[0];
      if (target.height > 0) {
        return new DOMRect(side === "right" ? target.right : target.left, target.top, 0, target.height);
      }
    }
  } catch {
    // ignore DOM range errors
  }
  return null;
}

/**
 * Measure the exact viewport DOMRect of a collapsed Range inside a contentEditable element,
 * cleanly handling both Text-node boundaries and Element-node boundaries `(el, offset)`.
 */
export function getCollapsedRangeClientRect(el: HTMLElement, range: Range): DOMRect | null {
  if (!el.contains(range.startContainer)) return null;

  const rects = range.getClientRects();
  if (rects.length > 0 && rects[0].height > 0) {
    return rects[0];
  }

  const bRect = range.getBoundingClientRect();
  if (bRect.height > 0 && (bRect.left !== 0 || bRect.top !== 0)) {
    return bRect;
  }

  const container = range.startContainer;
  const offset = range.startOffset;

  if (container.nodeType === Node.TEXT_NODE) {
    const textNode = container as Text;
    if (offset > 0) {
      const r = probeTextCharRect(textNode, offset - 1, offset, "right");
      if (r) return r;
    }
    if (offset < textNode.data.length) {
      const r = probeTextCharRect(textNode, offset, offset + 1, "left");
      if (r) return r;
    }
    return null;
  }

  if (container.nodeType === Node.ELEMENT_NODE) {
    const elem = container as Element;
    // Check preceding child nodes first (handles `(el, el.childNodes.length)` end-of-line ranges!)
    for (let i = Math.min(offset - 1, elem.childNodes.length - 1); i >= 0; i--) {
      const child = elem.childNodes[i];
      const lastText = findEdgeTextNode(child, "last");
      if (lastText && lastText.data.length > 0) {
        const r = probeTextCharRect(lastText, lastText.data.length - 1, lastText.data.length, "right");
        if (r) return r;
      }
      if (child.nodeType === Node.ELEMENT_NODE) {
        const cr = (child as Element).getBoundingClientRect();
        if (cr.height > 0 && (cr.left !== 0 || cr.top !== 0)) {
          return new DOMRect(cr.right, cr.top, 0, cr.height);
        }
      }
    }
    // Check following child nodes (handles `(el, 0)` start-of-line ranges)
    for (let i = Math.max(0, offset); i < elem.childNodes.length; i++) {
      const child = elem.childNodes[i];
      const firstText = findEdgeTextNode(child, "first");
      if (firstText && firstText.data.length > 0) {
        const r = probeTextCharRect(firstText, 0, 1, "left");
        if (r) return r;
      }
      if (child.nodeType === Node.ELEMENT_NODE) {
        const cr = (child as Element).getBoundingClientRect();
        if (cr.height > 0 && (cr.left !== 0 || cr.top !== 0)) {
          return new DOMRect(cr.left, cr.top, 0, cr.height);
        }
      }
    }
  }

  return null;
}

/**
 * Return the current collapsed caret's viewport X coordinate inside `el`, or `null` if unavailable.
 */
export function getCurrentCaretX(el: HTMLElement): number | null {
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer)) return null;
  const rect = getCollapsedRangeClientRect(el, range);
  if (rect) return rect.left;
  const elRect = el.getBoundingClientRect();
  const cs = window.getComputedStyle(el);
  return elRect.left + (parseFloat(cs.paddingLeft) || 0);
}

/**
 * Pure algorithm: given per-character visual boxes inside an editable line, pick the
 * `(node, offset)` boundary on the target visual row (`top` or `bottom`) closest to `targetX`.
 */
export function pickClosestBoundaryOnVisualLine(
  boxes: CharVisualBox[],
  targetX: number,
  edge: "top" | "bottom"
): { node: Node; offset: number } | null {
  if (boxes.length === 0) return null;

  let refY = edge === "top" ? Infinity : -Infinity;
  let sampleH = 16;
  for (const b of boxes) {
    const h = Math.max(1, b.bottom - b.top);
    if (edge === "top" ? b.top < refY : b.bottom > refY) {
      refY = edge === "top" ? b.top : b.bottom;
      sampleH = h;
    }
  }
  const lineTol = Math.max(6, sampleH * 0.55);
  const rowBoxes = boxes.filter((b) =>
    edge === "top" ? Math.abs(b.top - refY) <= lineTol : Math.abs(b.bottom - refY) <= lineTol
  );
  const candidates = rowBoxes.length > 0 ? rowBoxes : boxes;

  let bestNode = candidates[0].node;
  let bestOffset = candidates[0].startOffset;
  let bestDist = Infinity;

  for (const b of candidates) {
    const dLeft = Math.abs(b.left - targetX);
    if (dLeft < bestDist) {
      bestDist = dLeft;
      bestNode = b.node;
      bestOffset = b.startOffset;
    }
    const dRight = Math.abs(b.right - targetX);
    if (dRight < bestDist) {
      bestDist = dRight;
      bestNode = b.node;
      bestOffset = b.endOffset;
    }
  }

  return { node: bestNode, offset: bestOffset };
}

function collectTextNodes(el: HTMLElement): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let cur = walker.nextNode();
  while (cur) {
    const t = cur as Text;
    if (t.data.length > 0) nodes.push(t);
    cur = walker.nextNode();
  }
  return nodes;
}

function findClosestCaretPositionByX(
  el: HTMLElement,
  targetX: number,
  edge: "top" | "bottom"
): { node: Node; offset: number } {
  const textNodes = collectTextNodes(el);
  if (textNodes.length === 0) {
    return { node: el, offset: 0 };
  }

  const totalChars = textNodes.reduce((acc, n) => acc + n.data.length, 0);
  if (totalChars > 800 && typeof document.caretRangeFromPoint === "function") {
    const elRect = el.getBoundingClientRect();
    const cs = window.getComputedStyle(el);
    const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 14) * 1.4;
    const clampedX = Math.max(elRect.left + 2, Math.min(elRect.right - 2, targetX));
    const probeY =
      edge === "top"
        ? Math.min(elRect.bottom - 2, elRect.top + lh * 0.45)
        : Math.max(elRect.top + 2, elRect.bottom - lh * 0.45);
    const hit = document.caretRangeFromPoint(clampedX, probeY);
    if (hit && el.contains(hit.startContainer) && hit.startContainer.nodeType === Node.TEXT_NODE) {
      return { node: hit.startContainer, offset: hit.startOffset };
    }
  }

  const boxes: CharVisualBox[] = [];
  const probe = document.createRange();
  for (const textNode of textNodes) {
    const str = textNode.data;
    let i = 0;
    while (i < str.length) {
      const code = str.codePointAt(i) ?? 0;
      const step = code > 0xffff ? 2 : 1;
      const nextI = Math.min(str.length, i + step);
      const ch = str.slice(i, nextI);
      if (ch !== "\u200B" && ch !== "\r" && ch !== "\n") {
        probe.setStart(textNode, i);
        probe.setEnd(textNode, nextI);
        const rects = probe.getClientRects();
        if (rects.length > 0) {
          const r = rects[0];
          if (r.height > 0) {
            boxes.push({
              node: textNode,
              startOffset: i,
              endOffset: nextI,
              left: r.left,
              right: r.right,
              top: r.top,
              bottom: r.bottom
            });
          }
        }
      }
      i = nextI;
    }
  }

  const best = pickClosestBoundaryOnVisualLine(boxes, targetX, edge);
  if (best) return best;

  const fallbackNode = edge === "top" ? textNodes[0] : textNodes[textNodes.length - 1];
  return {
    node: fallbackNode,
    offset: edge === "top" ? 0 : fallbackNode.data.length
  };
}

/**
 * Focus `el` and place the caret cleanly inside a Text node whenever text exists.
 * Supports start/end placement as well as horizontal column preservation (`preferredX`).
 */
export function placeCaretInEditable(el: HTMLElement, options: CaretPlacementOptions = {}): void {
  const { position = "end", preferredX = null, edge = "top" } = options;
  el.scrollIntoView({ block: "nearest" });
  el.focus();

  let target: { node: Node; offset: number };
  if (typeof preferredX === "number" && Number.isFinite(preferredX)) {
    target = findClosestCaretPositionByX(el, preferredX, edge);
  } else {
    const edgeText = findEdgeTextNode(el, position === "start" ? "first" : "last");
    if (edgeText) {
      target = {
        node: edgeText,
        offset: position === "start" ? 0 : edgeText.data.length
      };
    } else {
      target = { node: el, offset: 0 };
    }
  }

  const range = document.createRange();
  range.setStart(target.node, target.offset);
  range.collapse(true);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

// Persistent horizontal goal X across consecutive ArrowUp / ArrowDown jumps
let verticalGoalX: number | null = null;
let verticalGoalAt = 0;

export function captureVerticalGoalX(el: HTMLElement): number | null {
  const now = Date.now();
  if (verticalGoalX !== null && now - verticalGoalAt <= 1500) {
    verticalGoalAt = now;
    return verticalGoalX;
  }
  const measured = getCurrentCaretX(el);
  verticalGoalX = measured;
  verticalGoalAt = now;
  return measured;
}

export function resetVerticalGoalX(): void {
  verticalGoalX = null;
  verticalGoalAt = 0;
}
