import React, { useEffect, useRef } from "react";

interface SmoothCaretControllerProps {
  enabled: boolean;
  accentColor?: string;
}

const MIRROR_STYLE_PROPS = [
  "direction",
  "boxSizing",
  "overflowX",
  "overflowY",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "borderStyle",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "fontStyle",
  "fontVariant",
  "fontWeight",
  "fontStretch",
  "fontSize",
  "lineHeight",
  "fontFamily",
  "textAlign",
  "textTransform",
  "textIndent",
  "textDecoration",
  "letterSpacing",
  "wordSpacing",
  "tabSize"
] as const;

interface CaretBox {
  x: number;
  y: number;
  height: number;
  color: string;
}

function getEditableElement(el: Element | null): HTMLElement | null {
  if (!el || !(el instanceof HTMLElement)) return null;
  if (el.dataset.noSmoothCaret === "true") return null;
  // Textareas mix wrapped ASCII URLs and CJK fonts where mirror-div estimation drifts in narrow windows;
  // keep the razor-sharp native browser caret on textareas and apply pixel-exact gliding caret on contentEditable outlines.
  if (el.tagName === "TEXTAREA") return null;
  if (el.isContentEditable) return el;
  return null;
}

function measureContentEditableCaret(el: HTMLElement): CaretBox | null {
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer)) return null;

  const cs = window.getComputedStyle(el);
  const fontSize = parseFloat(cs.fontSize) || 15;
  const fallbackHeight = Math.round(fontSize * 1.24);
  const color = cs.color || "currentColor";

  let rect: DOMRect | null = null;
  const rects = range.getClientRects();
  if (rects.length > 0 && rects[0].height > 0) {
    rect = rects[0];
  } else {
    const bRect = range.getBoundingClientRect();
    if (bRect.height > 0 && (bRect.left !== 0 || bRect.top !== 0)) {
      rect = bRect;
    } else if (
      range.startContainer.nodeType === Node.TEXT_NODE &&
      range.startOffset > 0
    ) {
      try {
        const probe = document.createRange();
        probe.setStart(range.startContainer, range.startOffset - 1);
        probe.setEnd(range.startContainer, range.startOffset);
        const pRects = probe.getClientRects();
        if (pRects.length > 0 && pRects[pRects.length - 1].height > 0) {
          const last = pRects[pRects.length - 1];
          rect = new DOMRect(last.right, last.top, 0, last.height);
        }
      } catch {
        // ignore
      }
    }
  }

  const elRect = el.getBoundingClientRect();
  if (!rect) {
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padT = parseFloat(cs.paddingTop) || 0;
    const lineH = parseFloat(cs.lineHeight);
    const h = Number.isFinite(lineH) ? Math.min(lineH, fontSize * 1.35) : fallbackHeight;
    const topOffset = Number.isFinite(lineH) ? Math.max(0, (lineH - h) / 2) : 0;
    return {
      x: elRect.left + padL,
      y: elRect.top + padT + topOffset,
      height: Math.max(12, h),
      color
    };
  }

  // Clamp check: hide if scrolled outside visible viewport
  if (rect.bottom < 0 || rect.top > window.innerHeight || rect.left < -4 || rect.left > window.innerWidth + 4) {
    return null;
  }

  const h = Math.max(12, Math.min(rect.height, fontSize * 1.45));
  const yCenterAdjust = (rect.height - h) / 2;
  return {
    x: rect.left,
    y: rect.top + yCenterAdjust,
    height: h,
    color
  };
}

function measureTextareaCaret(ta: HTMLTextAreaElement, mirror: HTMLDivElement): CaretBox | null {
  if (ta.selectionStart !== ta.selectionEnd) return null;
  const pos = ta.selectionStart ?? 0;
  const cs = window.getComputedStyle(ta);
  const taRect = ta.getBoundingClientRect();

  for (const prop of MIRROR_STYLE_PROPS) {
    (mirror.style as any)[prop] = (cs as any)[prop];
  }
  // ta.clientWidth equals content + padding (excluding borders & scrollbar), so zero mirror borders
  mirror.style.boxSizing = "border-box";
  mirror.style.borderWidth = "0px";
  mirror.style.width = `${ta.clientWidth}px`;
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.wordWrap = "break-word";
  mirror.style.overflowWrap = "break-word";
  mirror.style.wordBreak = cs.wordBreak;
  mirror.style.lineBreak = (cs as any).lineBreak || "auto";
  mirror.style.fontKerning = cs.fontKerning;

  const before = ta.value.slice(0, pos);
  const after = ta.value.slice(pos, pos + 32);
  mirror.textContent = "";
  mirror.appendChild(document.createTextNode(before));
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  mirror.appendChild(marker);
  if (after) {
    // Include trailing chars so CJK punctuation line-breaking (kinsoku) matches the real textarea
    mirror.appendChild(document.createTextNode(after));
  }

  const fontSize = parseFloat(cs.fontSize) || 15;
  const lineHeight = parseFloat(cs.lineHeight) || fontSize * 1.5;
  const h = Math.max(12, Math.min(lineHeight, fontSize * 1.25));
  const borderL = parseFloat(cs.borderLeftWidth) || 0;
  const borderT = parseFloat(cs.borderTopWidth) || 0;

  const x = taRect.left + borderL + marker.offsetLeft - ta.scrollLeft;
  const markerH = marker.offsetHeight || lineHeight;
  const y = taRect.top + borderT + marker.offsetTop - ta.scrollTop + Math.max(0, (markerH - h) / 2);

  // Hide if caret is scrolled outside the textarea viewport
  if (
    y + h < taRect.top + 2 ||
    y > taRect.bottom - 2 ||
    x < taRect.left + 1 ||
    x > taRect.right - 1
  ) {
    return null;
  }

  return {
    x,
    y,
    height: h,
    color: cs.color || "currentColor"
  };
}

/**
 * Global Microsoft-Word-style Smooth Gliding Caret controller.
 * Works seamlessly across both `contentEditable` outlines and `<textarea>` note editors
 * with zero per-keystroke React re-renders and automatic native fallback during CJK IME composition.
 */
export const SmoothCaretController: React.FC<SmoothCaretControllerProps> = ({
  enabled,
  accentColor
}) => {
  const caretRef = useRef<HTMLDivElement>(null);
  const mirrorRef = useRef<HTMLDivElement | null>(null);
  const lastTargetRef = useRef<HTMLElement | null>(null);
  const isComposingRef = useRef<boolean>(false);
  const rafRef = useRef<number | null>(null);
  const blinkTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (accentColor) {
      document.documentElement.style.setProperty("--fn-caret-accent", accentColor);
    }
    const caretEl = caretRef.current;
    if (!enabled || !caretEl) {
      document.documentElement.removeAttribute("data-fn-smooth-caret");
      if (caretEl) caretEl.style.opacity = "0";
      return;
    }

    const mirror = document.createElement("div");
    mirror.setAttribute("aria-hidden", "true");
    mirror.style.position = "fixed";
    mirror.style.top = "-99999px";
    mirror.style.left = "-99999px";
    mirror.style.visibility = "hidden";
    mirror.style.pointerEvents = "none";
    mirror.style.zIndex = "-1";
    document.body.appendChild(mirror);
    mirrorRef.current = mirror;

    const hideCaret = () => {
      caretEl.style.opacity = "0";
      caretEl.classList.remove("fn-smooth-caret-idle");
      if (lastTargetRef.current) {
        lastTargetRef.current.removeAttribute("data-fn-caret-hidden");
      }
      document.documentElement.removeAttribute("data-fn-smooth-caret");
    };

    const updateNow = (instant: boolean) => {
      if (isComposingRef.current) {
        hideCaret();
        return;
      }
      const active = getEditableElement(document.activeElement);
      if (!active) {
        lastTargetRef.current = null;
        hideCaret();
        return;
      }

      const box =
        active.tagName === "TEXTAREA"
          ? measureTextareaCaret(active as HTMLTextAreaElement, mirror)
          : measureContentEditableCaret(active);

      if (!box) {
        hideCaret();
        return;
      }

      const sameTarget = lastTargetRef.current === active;
      if (lastTargetRef.current && !sameTarget) {
        lastTargetRef.current.removeAttribute("data-fn-caret-hidden");
      }
      lastTargetRef.current = active;
      active.setAttribute("data-fn-caret-hidden", "1");
      document.documentElement.setAttribute("data-fn-smooth-caret", "active");

      const shouldSnap = instant || !sameTarget;
      caretEl.style.transition = shouldSnap
        ? "none"
        : "transform 82ms cubic-bezier(0.22, 1, 0.36, 1), height 82ms ease";
      caretEl.style.transform = `translate3d(${Math.round(box.x * 2) / 2}px, ${Math.round(box.y * 2) / 2}px, 0)`;
      caretEl.style.height = `${Math.round(box.height)}px`;
      caretEl.style.backgroundColor = accentColor || box.color;
      caretEl.style.opacity = "1";

      // Pause blink while actively moving, resume Word-like breathing blink after 420ms idle
      caretEl.classList.remove("fn-smooth-caret-idle");
      if (blinkTimerRef.current !== null) window.clearTimeout(blinkTimerRef.current);
      blinkTimerRef.current = window.setTimeout(() => {
        caretEl.classList.add("fn-smooth-caret-idle");
      }, 420);
    };

    const scheduleUpdate = (instant = false) => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        updateNow(instant);
      });
    };

    const onSelectionChange = () => scheduleUpdate(false);
    const onInput = () => scheduleUpdate(false);
    const onKeyDown = () => scheduleUpdate(false);
    const onKeyUp = () => scheduleUpdate(false);
    const onMouseUp = () => scheduleUpdate(true);
    const onFocusIn = () => scheduleUpdate(true);
    const onFocusOut = () => {
      window.setTimeout(() => {
        if (!getEditableElement(document.activeElement)) {
          lastTargetRef.current = null;
          hideCaret();
        }
      }, 0);
    };
    const onScroll = () => scheduleUpdate(true);
    const onResize = () => scheduleUpdate(true);
    const onCompositionStart = () => {
      isComposingRef.current = true;
      hideCaret();
    };
    const onCompositionEnd = () => {
      isComposingRef.current = false;
      scheduleUpdate(true);
    };

    document.addEventListener("selectionchange", onSelectionChange);
    document.addEventListener("input", onInput, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("keyup", onKeyUp, true);
    document.addEventListener("mouseup", onMouseUp, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("compositionstart", onCompositionStart, true);
    document.addEventListener("compositionend", onCompositionEnd, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("blur", hideCaret);

    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (blinkTimerRef.current !== null) window.clearTimeout(blinkTimerRef.current);
      hideCaret();
      if (mirror.parentNode) mirror.parentNode.removeChild(mirror);
      mirrorRef.current = null;
      document.removeEventListener("selectionchange", onSelectionChange);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("keyup", onKeyUp, true);
      document.removeEventListener("mouseup", onMouseUp, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("compositionstart", onCompositionStart, true);
      document.removeEventListener("compositionend", onCompositionEnd, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", hideCaret);
    };
  }, [enabled, accentColor]);

  if (!enabled) return null;

  return (
    <div
      ref={caretRef}
      aria-hidden="true"
      className="fn-smooth-caret"
      style={{ opacity: 0 }}
    />
  );
};
