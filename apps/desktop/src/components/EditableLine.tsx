import React, { useEffect, useRef } from "react";
import type { NoteLine, NumberStyle } from "../types";
import {
  captureVerticalGoalX,
  getCollapsedRangeClientRect,
  resetVerticalGoalX
} from "../caretUtils";

interface EditableLineProps {
  ymd: string;
  line: NoteLine;
  placeholder?: string;
  onFocusLine: (ymd: string, lineId: string) => void;
  onCommitHtml: (ymd: string, lineId: string, html: string) => void;
  onConvertPrefix: (
    ymd: string,
    lineId: string,
    newType: "todo" | "bullet" | "numbered",
    cleanedHtml: string,
    numberStyle?: NumberStyle
  ) => void;
  onIndentChange: (ymd: string, lineId: string, delta: 1 | -1) => void;
  onSplitEnter: (ymd: string, lineId: string, beforeHtml: string, afterHtml: string) => void;
  onBackspaceEmptyOrStart: (ymd: string, lineId: string, isEmpty: boolean, remainingHtml: string) => void;
  onNavigateArrow: (ymd: string, lineId: string, dir: "up" | "down", preferredX?: number | null) => void;
  onPasteImage: (ymd: string, file: File) => void;
  onMoveBlock?: (ymd: string, lineId: string, dir: "up" | "down") => void;
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function isCaretAtStart(el: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  const preRange = document.createRange();
  preRange.selectNodeContents(el);
  preRange.setEnd(range.startContainer, range.startOffset);
  return preRange.toString().length === 0;
}

function splitAtCaret(el: HTMLElement): { beforeHtml: string; afterHtml: string } {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) {
    return { beforeHtml: el.innerHTML, afterHtml: "" };
  }
  const range = sel.getRangeAt(0);

  const beforeRange = document.createRange();
  beforeRange.selectNodeContents(el);
  beforeRange.setEnd(range.startContainer, range.startOffset);
  const beforeFrag = beforeRange.cloneContents();
  const beforeDiv = document.createElement("div");
  beforeDiv.appendChild(beforeFrag);

  const afterRange = document.createRange();
  afterRange.selectNodeContents(el);
  afterRange.setStart(range.endContainer, range.endOffset);
  const afterFrag = afterRange.cloneContents();
  const afterDiv = document.createElement("div");
  afterDiv.appendChild(afterFrag);

  return { beforeHtml: beforeDiv.innerHTML, afterHtml: afterDiv.innerHTML };
}

function getNormalizedPlainText(el: HTMLElement): string {
  return (el.textContent || "").replace(/\u200B/g, "");
}

/**
 * Uncontrolled-while-focused contentEditable line:
 * - Never overwrites innerHTML on normal React re-renders (eliminates caret reset & Backspace glitches).
 * - Respects CJK IME compositionstart / compositionend so Microsoft Pinyin / Sogou / Rime work natively.
 * - Syncs DOM from props ONLY on initial mount or when line.syncVersion explicitly changes (e.g. Codex reload).
 */
export const EditableLine: React.FC<EditableLineProps> = ({
  ymd,
  line,
  placeholder,
  onFocusLine,
  onCommitHtml,
  onConvertPrefix,
  onIndentChange,
  onSplitEnter,
  onBackspaceEmptyOrStart,
  onNavigateArrow,
  onPasteImage,
  onMoveBlock
}) => {
  const elRef = useRef<HTMLDivElement>(null);
  const isComposingRef = useRef(false);
  const lastSyncVersionRef = useRef<number | undefined>(undefined);

  // Sync DOM only on mount or explicit external syncVersion bump
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const ver = line.syncVersion ?? 0;
    if (lastSyncVersionRef.current === undefined || lastSyncVersionRef.current !== ver) {
      if (el.innerHTML !== line.html) {
        el.innerHTML = line.html;
      }
      lastSyncVersionRef.current = ver;
    }
  }, [line.id, line.html, line.syncVersion]);

  const flushInput = (el: HTMLDivElement) => {
    const plain = getNormalizedPlainText(el);

    // Markdown shortcut conversion (only outside IME composition!)
    if ((plain.startsWith("[] ") || plain.startsWith("[ ] ")) && line.type !== "todo") {
      const cleaned = escapeHtml(plain.replace(/^\[\s?\]\s/, ""));
      onConvertPrefix(ymd, line.id, "todo", cleaned);
      return;
    }
    if ((plain.startsWith("- ") || plain.startsWith("* ")) && line.type === "plain") {
      const cleaned = escapeHtml(plain.slice(2));
      onConvertPrefix(ymd, line.id, "bullet", cleaned);
      return;
    }
    if (line.type !== "numbered") {
      const ORDERED_SHORTCUTS: Array<[RegExp, NumberStyle]> = [
        [/^[1-9]\d?[.．]\s/, "arabic"],
        [/^[一二三四五六七八九十]+、\s?/, "chinese"],
        [/^[（(][1-9]\d?[)）]\s/, "paren"],
        [/^(?:I|II|III|IV|V|VI|VII|VIII|IX|X)[.．]\s/, "roman"],
        [/^[a-z][.．]\s/, "alpha"]
      ];
      for (const [re, style] of ORDERED_SHORTCUTS) {
        const m = plain.match(re);
        // Only fire right after the prefix is typed (≤1 trailing char), so existing text such as
        // "a. 测试结构" is never silently converted on blur.
        const restLen = m ? plain.length - m[0].length : 99;
        if (m && restLen <= 1 && (style !== "chinese" || restLen === 1 || /\s$/.test(m[0]))) {
          onConvertPrefix(ymd, line.id, "numbered", escapeHtml(plain.slice(m[0].length)), style);
          return;
        }
      }
    }

    // Normalize empty trailing <br> left by browser after deleting all chars
    const html = plain.length === 0 ? "" : el.innerHTML;
    if (plain.length === 0 && el.innerHTML !== "") {
      el.innerHTML = "";
    }
    onCommitHtml(ymd, line.id, html);
  };

  return (
    <div
      ref={elRef}
      contentEditable
      suppressContentEditableWarning
      data-ymd={ymd}
      data-line-id={line.id}
      data-placeholder={placeholder || ((line.indent ?? 0) > 0 ? "写一条子待办…" : "随手记点什么…")}
      onPointerDown={() => resetVerticalGoalX()}
      onFocus={() => onFocusLine(ymd, line.id)}
      onCompositionStart={() => {
        isComposingRef.current = true;
      }}
      onCompositionEnd={(e) => {
        isComposingRef.current = false;
        resetVerticalGoalX();
        flushInput(e.currentTarget);
      }}
      onInput={(e) => {
        if (isComposingRef.current || (e.nativeEvent as InputEvent).isComposing) {
          return;
        }
        resetVerticalGoalX();
        flushInput(e.currentTarget);
      }}
      onBlur={(e) => {
        isComposingRef.current = false;
        flushInput(e.currentTarget);
      }}
      onKeyDown={(e) => {
        // NEVER hijack Enter, Tab, or Backspace while Chinese IME composition window is open!
        if (isComposingRef.current || e.nativeEvent.isComposing || e.keyCode === 229) {
          return;
        }
        if (
          e.key !== "ArrowUp" &&
          e.key !== "ArrowDown" &&
          e.key !== "Shift" &&
          e.key !== "Control" &&
          e.key !== "Alt" &&
          e.key !== "Meta"
        ) {
          resetVerticalGoalX();
        }
        const el = e.currentTarget;

        if (e.key === "Tab") {
          e.preventDefault();
          onIndentChange(ymd, line.id, e.shiftKey ? -1 : 1);
          return;
        }

        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          const plain = getNormalizedPlainText(el);
          // Empty indented subtask + Enter smoothly steps out 1 level (classic outliner feel)
          if ((line.indent ?? 0) > 0 && plain.length === 0) {
            onIndentChange(ymd, line.id, -1);
            return;
          }
          const { beforeHtml, afterHtml } = splitAtCaret(el);
          onSplitEnter(ymd, line.id, beforeHtml, afterHtml);
          return;
        }

        if (e.key === "Backspace") {
          const sel = window.getSelection();
          if (sel && !sel.isCollapsed) {
            // Let browser natively delete highlighted selection!
            return;
          }
          const plain = getNormalizedPlainText(el);
          if (plain.length === 0) {
            e.preventDefault();
            onBackspaceEmptyOrStart(ymd, line.id, true, "");
            return;
          }
          if (isCaretAtStart(el)) {
            e.preventDefault();
            onBackspaceEmptyOrStart(ymd, line.id, false, el.innerHTML);
            return;
          }
          return;
        }

        if (e.altKey && e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          if (onMoveBlock) {
            e.preventDefault();
            onMoveBlock(ymd, line.id, e.key === "ArrowUp" ? "up" : "down");
            return;
          }
        }

        if (!e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          const isEdgeVisualLine = (edge: "first" | "last"): boolean => {
            const sel = window.getSelection();
            if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return false;
            if ((el.textContent || "").trim().length === 0) return true;
            const elRect = el.getBoundingClientRect();
            const cs = window.getComputedStyle(el);
            const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 14) * 1.5;
            // Single-line item: jump immediately on first ArrowUp / ArrowDown!
            if (elRect.height <= lh * 1.45) return true;
            const range = sel.getRangeAt(0);
            const caretRect = getCollapsedRangeClientRect(el, range);
            if (caretRect) {
              return edge === "first"
                ? caretRect.top - elRect.top < lh * 0.65
                : elRect.bottom - caretRect.bottom < lh * 0.65;
            }
            if (edge === "first") return isCaretAtStart(el);
            const postRange = document.createRange();
            postRange.selectNodeContents(el);
            postRange.setStart(range.endContainer, range.endOffset);
            return postRange.toString().length === 0;
          };

          if (e.key === "ArrowUp" && isEdgeVisualLine("first")) {
            e.preventDefault();
            const goalX = captureVerticalGoalX(el);
            onNavigateArrow(ymd, line.id, "up", goalX);
            return;
          }
          if (e.key === "ArrowDown" && isEdgeVisualLine("last")) {
            e.preventDefault();
            const goalX = captureVerticalGoalX(el);
            onNavigateArrow(ymd, line.id, "down", goalX);
            return;
          }
        }
      }}
      onPaste={(e) => {
        const items = e.clipboardData?.items;
        if (items) {
          for (const item of Array.from(items)) {
            if (item.type.startsWith("image/")) {
              e.preventDefault();
              const f = item.getAsFile();
              if (f) onPasteImage(ymd, f);
              return;
            }
          }
        }
        // Paste plain text cleanly without bringing messy external HTML styles
        const text = e.clipboardData?.getData("text/plain");
        if (text !== undefined) {
          e.preventDefault();
          document.execCommand("insertText", false, text);
        }
      }}
      className={`line-editor ${line.done ? "line-done" : ""}`}
    />
  );
};
