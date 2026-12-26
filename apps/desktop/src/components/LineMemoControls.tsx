import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { NoteSearchJump } from "../searchNavigation";
import { createPortal } from "react-dom";
import type {
  LineMemoLogEntry,
  MemoCollapsedStyle,
  MemoContentStyle,
  NoteLine
} from "../types";
import { copyTextToClipboard, hexToRgba, stripHtml, uid } from "../utils";
import { nowProjectStamp } from "../projectUtils";
import {
  countLineMemoEntries,
  formatShortMemoStamp,
  getLineMemoFullMarkdown,
  getLineMemoPreviewText,
  hasLineMemo,
  shouldAllowMemoPopoverAutoClose,
  shouldAutoFocusMemoOnOpen
} from "../lineMemoUtils";
import { renderResearchMarkdown } from "../markdownRender";
import { ProjectNotesEditor } from "./ProjectNotesEditor";

export interface LineMemoPatch {
  memo?: string;
  memoCreatedAt?: string;
  memoUpdatedAt?: string;
  memoLogs?: LineMemoLogEntry[];
}

interface LineMemoBadgeProps {
  line: NoteLine;
  contentStyle: MemoContentStyle;
  isOpen: boolean;
  accentColor: string;
  bgIsLight: boolean;
  flowNoteDir?: string;
  onToggle: () => void;
  /** Keep hover-peek aligned cleanly inside narrow cards */
  peekAlign?: "left" | "right";
}

export const LineMemoBadge: React.FC<LineMemoBadgeProps> = ({
  line,
  contentStyle,
  isOpen,
  accentColor,
  bgIsLight,
  flowNoteDir,
  onToggle,
  peekAlign = "left"
}) => {
  const [hovered, setHovered] = useState(false);
  const [peekPos, setPeekPos] = useState<{ left: number; top: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const openTimerRef = useRef<number | null>(null);
  const leaveTimerRef = useRef<number | null>(null);
  const hasMemo = hasLineMemo(line);
  const preview = hasMemo ? getLineMemoPreviewText(line, contentStyle) : "";
  const fullMarkdown = hasMemo ? getLineMemoFullMarkdown(line) : "";
  const renderedPeekHtml = useMemo(() => {
    if (!hovered || isOpen || !fullMarkdown) return "";
    // Truncate extremely long markdown for fast hover peek
    const snippet = fullMarkdown.length > 1200 ? `${fullMarkdown.slice(0, 1200)}\n\n…` : fullMarkdown;
    return renderResearchMarkdown(snippet, flowNoteDir);
  }, [hovered, isOpen, fullMarkdown, flowNoteDir]);
  const count = countLineMemoEntries(line, contentStyle);

  const clearHoverTimers = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearHoverTimers();
  }, []);

  useEffect(() => {
    if (isOpen) {
      clearHoverTimers();
      setHovered(false);
    }
  }, [isOpen]);

  const handleBadgeEnter = () => {
    if (isOpen) return;
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    if (hovered) return;
    if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current);
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      setHovered(true);
    }, 90);
  };

  const handleBadgeLeave = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (leaveTimerRef.current !== null) window.clearTimeout(leaveTimerRef.current);
    // Grace window allows moving pointer smoothly down into the peek card to auto-expand it
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null;
      setHovered(false);
    }, 220);
  };

  const handlePeekCardEnter = () => {
    clearHoverTimers();
    setHovered(false);
    if (!isOpen) {
      onToggle();
    }
  };

  useLayoutEffect(() => {
    if (!hovered || isOpen || !btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const peekW = Math.min(320, window.innerWidth - 20);
    const estH = 220;
    const rawLeft = peekAlign === "right" ? rect.right - peekW : rect.left;
    const left = Math.max(10, Math.min(window.innerWidth - peekW - 10, rawLeft));
    const showAbove = rect.bottom + 8 + estH > window.innerHeight - 10 && rect.top > estH + 16;
    const top = showAbove ? Math.max(10, rect.top - estH - 6) : Math.min(window.innerHeight - 80, rect.bottom + 6);
    setPeekPos({ left, top });
  }, [hovered, isOpen, peekAlign]);

  if (!hasMemo) {
    return (
      <button
        ref={btnRef}
        type="button"
        data-memo-anchor-id={line.id}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        title="为本条待办添加「随记」（阶段小结、备注、公式或图片）"
        className="opacity-0 group-hover/line:opacity-75 hover:!opacity-100 inline-flex items-center gap-0.5 text-[0.625rem] leading-none px-1.5 py-0.5 rounded border border-current/20 hover:bg-current/10 font-ui select-none cursor-pointer transition-opacity"
      >
        +随记
      </button>
    );
  }

  const label = contentStyle === "timeline" && count > 0 ? `随记 ${count}` : "随记";

  return (
    <span
      className="relative inline-flex items-center font-ui select-none"
      onMouseEnter={handleBadgeEnter}
      onMouseLeave={handleBadgeLeave}
    >
      <button
        ref={btnRef}
        type="button"
        data-memo-anchor-id={line.id}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          clearHoverTimers();
          setHovered(false);
          onToggle();
        }}
        title="悬停速览，移入卡片自动展开（也可点击切换）"
        className="inline-flex items-center gap-1 text-[0.65625rem] leading-none px-1.5 py-0.5 rounded-md border cursor-pointer transition-colors"
        style={{
          borderColor: hexToRgba(accentColor, isOpen ? 0.58 : 0.36),
          backgroundColor: hexToRgba(accentColor, isOpen ? (bgIsLight ? 0.2 : 0.28) : bgIsLight ? 0.1 : 0.16),
          fontWeight: isOpen ? 600 : 500
        }}
      >
        <span>✎</span>
        <span>{label}</span>
      </button>

      {hovered && !isOpen && (renderedPeekHtml || preview) && peekPos &&
        createPortal(
          <div
            data-memo-peek-card="true"
            onMouseEnter={handlePeekCardEnter}
            onMouseLeave={handleBadgeLeave}
            onClick={(e) => {
              e.stopPropagation();
              handlePeekCardEnter();
            }}
            className="fixed z-[86] w-[20rem] max-w-[calc(100vw-20px)] max-h-[15rem] overflow-hidden rounded-xl border p-2.5 shadow-2xl text-[0.71875rem] leading-relaxed font-ui cursor-pointer"
            style={{
              left: `${peekPos.left}px`,
              top: `${peekPos.top}px`,
              backgroundColor: bgIsLight ? "#fffdf8" : "#22262e",
              borderColor: hexToRgba(accentColor, 0.38),
              color: bgIsLight ? "#2b2926" : "#e6e3dc"
            }}
          >
            <div
              className="text-[0.625rem] font-medium mb-1 opacity-75 flex items-center justify-between"
              style={{ color: bgIsLight ? accentColor : undefined }}
            >
              <span>✎ 随记速览</span>
              <span className="opacity-65">移入自动展开 · 可自由拖动</span>
            </div>
            {renderedPeekHtml ? (
              <div
                className="research-md text-[0.71875rem] leading-relaxed max-h-[11.5rem] overflow-hidden break-words [&_p]:my-0.5 [&_h1]:text-xs [&_h2]:text-xs [&_h3]:text-[0.71875rem] [&_img]:max-h-28 [&_img]:w-auto [&_img]:rounded-md [&_img]:object-contain [&_img]:my-1 [&_pre]:text-[0.625rem] [&_pre]:p-1.5 [&_pre]:my-1 [&_ul]:my-0.5 [&_ol]:my-0.5"
                dangerouslySetInnerHTML={{ __html: renderedPeekHtml }}
              />
            ) : (
              <div className="line-clamp-5 break-words whitespace-pre-wrap">{preview}</div>
            )}
          </div>,
          document.body
        )}
    </span>
  );
};

interface LineMemoSnippetProps {
  line: NoteLine;
  collapsedStyle: MemoCollapsedStyle;
  contentStyle: MemoContentStyle;
  isInlineOpen: boolean;
  accentColor: string;
  onOpen: () => void;
}

export const LineMemoSnippet: React.FC<LineMemoSnippetProps> = ({
  line,
  collapsedStyle,
  contentStyle,
  isInlineOpen,
  accentColor,
  onOpen
}) => {
  if (collapsedStyle !== "snippet" || isInlineOpen || !hasLineMemo(line)) return null;
  const preview = getLineMemoPreviewText(line, contentStyle);
  if (!preview) return null;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      title="点击展开完整随记"
      className="mt-0.5 max-w-full text-left flex items-center gap-1.5 text-[0.71875rem] font-ui opacity-60 hover:opacity-95 cursor-pointer transition-opacity truncate"
    >
      <span
        className="w-0.5 h-3 rounded-full shrink-0"
        style={{ backgroundColor: accentColor }}
      />
      <span className="truncate">{preview}</span>
    </button>
  );
};

interface LineMemoCardProps {
  line: NoteLine;
  contentStyle: MemoContentStyle;
  variant: "inline" | "popover";
  popoverAlign?: "left" | "right";
  accentColor: string;
  bgIsLight: boolean;
  autoCloseOnLeave?: boolean;
  autoCloseDelayMs?: number;
  onUpdateMemo: (patch: LineMemoPatch) => void;
  onOpenFocus: (logId?: string) => void;
  onClose: () => void;
}

export const LineMemoCard: React.FC<LineMemoCardProps> = ({
  line,
  contentStyle,
  variant,
  popoverAlign = "right",
  accentColor,
  bgIsLight,
  autoCloseOnLeave = true,
  autoCloseDelayMs = 2500,
  onUpdateMemo,
  onOpenFocus,
  onClose
}) => {
  const [draftLog, setDraftLog] = useState("");
  const [popoverPos, setPopoverPos] = useState<{ left: number; top: number; origin: string } | null>(
    null
  );
  const [draggingPopover, setDraggingPopover] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [isEditingFocused, setIsEditingFocused] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const portalRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const logInputRef = useRef<HTMLInputElement>(null);
  const draggedManuallyRef = useRef(false);
  const leaveTimerRef = useRef<number | null>(null);
  const closeAnimTimerRef = useRef<number | null>(null);
  const isEditingFocusedRef = useRef<boolean>(false);
  const isComposingRef = useRef<boolean>(false);
  const isClosingRef = useRef<boolean>(false);
  const pointerInsideRef = useRef<boolean>(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [popoverSize, setPopoverSize] = useState<{ width: number; height: number }>(() => {
    try {
      const raw = localStorage.getItem("flownote_memo_popover_size_v1");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.width === "number" && typeof parsed.height === "number") {
          return {
            width: Math.max(280, Math.min(860, parsed.width)),
            height: Math.max(160, Math.min(680, parsed.height))
          };
        }
      }
    } catch {
      // ignore
    }
    return { width: 360, height: 220 };
  });

  const cancelLeaveTimer = () => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  const triggerClose = () => {
    cancelLeaveTimer();
    if (variant !== "popover") {
      onCloseRef.current();
      return;
    }
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    setIsClosing(true);
    closeAnimTimerRef.current = window.setTimeout(() => {
      closeAnimTimerRef.current = null;
      onCloseRef.current();
    }, 225);
  };

  useEffect(() => {
    return () => {
      cancelLeaveTimer();
      if (closeAnimTimerRef.current !== null) {
        window.clearTimeout(closeAnimTimerRef.current);
      }
    };
  }, []);

  const computeAnchorPosition = (widthPx: number, heightPx: number) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cardW = Math.min(widthPx, vw - 16);
    const estH = Math.min(heightPx, vh - 24);
    const anchor = document.querySelector<HTMLElement>(
      `[data-memo-anchor-id="${CSS.escape(line.id)}"]`
    );
    if (!anchor) {
      return {
        left: Math.max(8, Math.round((vw - cardW) / 2)),
        top: Math.max(48, Math.round((vh - estH) / 2)),
        origin: "50% 0%",
        outOfView: false
      };
    }
    const r = anchor.getBoundingClientRect();
    const outOfView = r.bottom < 36 || r.top > vh - 20;
    const preferredLeft =
      popoverAlign === "left"
        ? r.left
        : r.left + cardW <= vw - 12
          ? r.left
          : r.right - cardW;
    const left = Math.max(8, Math.min(vw - cardW - 8, preferredLeft));
    const fitsBelow = r.bottom + 8 + estH <= vh - 8;
    const top = fitsBelow
      ? r.bottom + 6
      : Math.max(8, Math.min(vh - estH - 8, r.top - estH - 6));
    const ox = Math.max(12, Math.min(cardW - 12, Math.round(r.left + r.width / 2 - left)));
    const origin = fitsBelow ? `${ox}px 0px` : `${ox}px 100%`;
    return { left, top, origin, outOfView };
  };

  // Anchor floating popover directly beside the clicked `✎ 随记` button (viewport-clamped)
  useLayoutEffect(() => {
    if (variant !== "popover") {
      setPopoverPos(null);
      draggedManuallyRef.current = false;
      return;
    }
    isClosingRef.current = false;
    setIsClosing(false);
    draggedManuallyRef.current = false;
    const pos = computeAnchorPosition(popoverSize.width, popoverSize.height);
    setPopoverPos({ left: pos.left, top: pos.top, origin: pos.origin });
  }, [variant, line.id, popoverAlign]);

  // Keep un-dragged popover glued to its anchor row when the user scrolls the background page
  useEffect(() => {
    if (variant !== "popover") return;
    let rafId: number | null = null;
    const onBgScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && portalRef.current && portalRef.current.contains(target)) {
        return;
      }
      if (draggedManuallyRef.current || isClosingRef.current) return;
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (draggedManuallyRef.current || isClosingRef.current) return;
        const pos = computeAnchorPosition(popoverSize.width, popoverSize.height);
        if (pos.outOfView) {
          if (!isEditingFocusedRef.current && !isComposingRef.current) {
            triggerClose();
          }
          return;
        }
        setPopoverPos((prev) =>
          prev && Math.abs(prev.left - pos.left) < 0.5 && Math.abs(prev.top - pos.top) < 0.5
            ? prev
            : { left: pos.left, top: pos.top, origin: pos.origin }
        );
      });
    };
    window.addEventListener("scroll", onBgScroll, true);
    return () => {
      window.removeEventListener("scroll", onBgScroll, true);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [variant, line.id, popoverAlign, popoverSize.width, popoverSize.height]);

  // Refine bottom clamp once actual popover height is painted (unless user already dragged it)
  useEffect(() => {
    if (variant !== "popover" || !popoverPos || draggedManuallyRef.current) return;
    const raf = window.requestAnimationFrame(() => {
      const el = cardRef.current;
      if (!el || draggedManuallyRef.current) return;
      const rect = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let nextLeft = popoverPos.left;
      let nextTop = popoverPos.top;
      if (rect.right > vw - 8) nextLeft = Math.max(8, vw - rect.width - 8);
      if (rect.bottom > vh - 8) nextTop = Math.max(8, vh - rect.height - 8);
      if (nextLeft !== popoverPos.left || nextTop !== popoverPos.top) {
        setPopoverPos({ left: nextLeft, top: nextTop, origin: popoverPos.origin });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [variant, popoverPos]);

  // Plan A: Only auto-focus when creating a brand-new empty memo (or inline mode);
  // existing popover memos open in browsing mode so quick peeking auto-collapses smoothly.
  useEffect(() => {
    const shouldFocus = shouldAutoFocusMemoOnOpen(variant, line);
    if (!shouldFocus) {
      isEditingFocusedRef.current = false;
      setIsEditingFocused(false);
      return;
    }
    window.requestAnimationFrame(() => {
      if (contentStyle === "freeform") {
        textareaRef.current?.focus();
      } else {
        logInputRef.current?.focus();
      }
    });
  }, [contentStyle, line.id, variant]);

  // Close popover on outside click or Escape (with Q-bouncy exit)
  useEffect(() => {
    if (variant !== "popover") return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (portalRef.current && portalRef.current.contains(target)) return;
      if (target?.closest(`[data-memo-anchor-id="${CSS.escape(line.id)}"]`)) return;
      triggerClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") triggerClose();
    };
    const timer = window.setTimeout(() => {
      document.addEventListener("mousedown", onDown);
      document.addEventListener("keydown", onKey);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [variant, line.id]);

  const isEditorActivelyFocused = (): boolean => {
    if (isEditingFocusedRef.current || isComposingRef.current) return true;
    const ae = document.activeElement;
    if (
      ae &&
      portalRef.current &&
      portalRef.current.contains(ae) &&
      (ae instanceof HTMLTextAreaElement || ae instanceof HTMLInputElement)
    ) {
      return true;
    }
    return false;
  };

  const scheduleAutoCloseOnLeave = () => {
    pointerInsideRef.current = false;
    const canClose = shouldAllowMemoPopoverAutoClose({
      variant,
      autoCloseOnLeave,
      draggingPopover,
      isClosing: isClosingRef.current,
      isEditingFocused: isEditorActivelyFocused(),
      isComposing: isComposingRef.current
    });
    if (!canClose) {
      cancelLeaveTimer();
      return;
    }
    cancelLeaveTimer();
    const delay = Math.max(600, Math.min(10000, autoCloseDelayMs));
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null;
      if (pointerInsideRef.current) return;
      const stillCanClose = shouldAllowMemoPopoverAutoClose({
        variant,
        autoCloseOnLeave,
        draggingPopover,
        isClosing: isClosingRef.current,
        isEditingFocused: isEditorActivelyFocused(),
        isComposing: isComposingRef.current
      });
      if (!stillCanClose) return;
      triggerClose();
    }, delay);
  };

  const handleEditableFocus = () => {
    isEditingFocusedRef.current = true;
    setIsEditingFocused(true);
    cancelLeaveTimer();
  };

  const handleEditableBlur = () => {
    isEditingFocusedRef.current = false;
    setIsEditingFocused(false);
    // If pointer already left the popover and user blurred the input, re-evaluate browsing auto-close
    if (!pointerInsideRef.current) {
      scheduleAutoCloseOnLeave();
    }
  };

  const handleStartPopoverDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (variant !== "popover" || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, textarea")) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const baseLeft = popoverPos?.left ?? 24;
    const baseTop = popoverPos?.top ?? 64;
    draggedManuallyRef.current = true;
    setDraggingPopover(true);

    const onMove = (ev: PointerEvent) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const w = cardRef.current?.offsetWidth || 340;
      const nextLeft = Math.max(8, Math.min(vw - Math.min(w, 120), baseLeft + (ev.clientX - startX)));
      const nextTop = Math.max(8, Math.min(vh - 48, baseTop + (ev.clientY - startY)));
      setPopoverPos((prev) => ({ left: nextLeft, top: nextTop, origin: prev?.origin || "50% 0%" }));
    };
    const onUp = () => {
      setDraggingPopover(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const logs = line.memoLogs || [];
  const freeText = line.memo || "";

  const handleFreeChange = (nextVal: string) => {
    const stamp = nowProjectStamp();
    if (nextVal.trim().length > 0) {
      onUpdateMemo({
        memo: nextVal,
        memoCreatedAt: line.memoCreatedAt || stamp,
        memoUpdatedAt: stamp
      });
    } else {
      onUpdateMemo({
        memo: "",
        memoCreatedAt: logs.length > 0 ? line.memoCreatedAt : undefined,
        memoUpdatedAt: logs.length > 0 ? stamp : undefined
      });
    }
  };

  const handleAddLog = () => {
    const txt = draftLog.trim();
    if (!txt) return;
    const stamp = nowProjectStamp();
    const nextLogs: LineMemoLogEntry[] = [...logs, { id: uid(), ts: stamp, text: txt }];
    onUpdateMemo({
      memoLogs: nextLogs,
      memoCreatedAt: line.memoCreatedAt || stamp,
      memoUpdatedAt: stamp
    });
    setDraftLog("");
    window.requestAnimationFrame(() => logInputRef.current?.focus());
  };

  const handleDeleteLog = (logId: string) => {
    const stamp = nowProjectStamp();
    const nextLogs = logs.filter((l) => l.id !== logId);
    onUpdateMemo({
      memoLogs: nextLogs.length > 0 ? nextLogs : undefined,
      memoCreatedAt: nextLogs.length > 0 || freeText.trim() ? line.memoCreatedAt : undefined,
      memoUpdatedAt: nextLogs.length > 0 || freeText.trim() ? stamp : undefined
    });
  };

  const surfaceBg =
    variant === "popover"
      ? bgIsLight
        ? "#fffdf8"
        : "#22262e"
      : bgIsLight
        ? hexToRgba(accentColor, 0.055)
        : "rgba(255,255,255,0.045)";

  const innerCard = (
    <div
      ref={cardRef}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className={`rounded-xl border p-2.5 space-y-1.5 font-ui ${
        variant === "popover" ? "w-full h-full flex flex-col overflow-hidden" : ""
      }`}
      style={{
        backgroundColor: surfaceBg,
        borderColor: hexToRgba(
          accentColor,
          variant === "popover" ? (isEditingFocused ? 0.62 : 0.36) : 0.25
        ),
        borderLeftWidth: "3px",
        borderLeftColor: accentColor,
        color: bgIsLight ? "#2b2926" : "#e6e3dc"
      }}
    >
      <div
        onPointerDown={variant === "popover" ? handleStartPopoverDrag : undefined}
        title={variant === "popover" ? "按住标题栏可自由拖动浮窗位置" : undefined}
        className={`flex items-center justify-between gap-2 text-[0.6875rem] select-none ${
          variant === "popover" ? (draggingPopover ? "cursor-grabbing" : "cursor-grab") : ""
        }`}
      >
        <span className="font-medium inline-flex items-center gap-1" style={{ color: bgIsLight ? accentColor : undefined }}>
          {variant === "popover" && <span className="opacity-45 text-[0.625rem]">⋮⋮</span>}
          <span>✎</span>
          <span>{contentStyle === "timeline" ? `随记（${logs.length} 条）` : "随记"}</span>
          {variant === "popover" && isEditingFocused && (
            <span
              className="text-[0.5875rem] px-1.5 py-[1px] rounded-full font-normal"
              style={{
                backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.14 : 0.24),
                color: bgIsLight ? accentColor : "#fff"
              }}
              title="当前处于编辑态，鼠标移出不会自动收起（点空白处、按 Esc 或点「收起」可关闭）"
            >
              编辑中
            </span>
          )}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenFocus();
            }}
            title="展开为完整笔记编辑窗口（支持分屏预览、斜杠命令、公式、代码块、表格与粘贴图片）"
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-current/10 cursor-pointer font-medium transition-colors"
            style={{ color: bgIsLight ? accentColor : undefined }}
          >
            <svg
              width="11"
              height="11"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="15 3 21 3 21 9" />
              <polyline points="9 21 3 21 3 15" />
              <line x1="21" y1="3" x2="14" y2="10" />
              <line x1="3" y1="21" x2="10" y2="14" />
            </svg>
            <span>专注</span>
          </button>

          {contentStyle === "freeform" && freeText.trim().length > 0 && (
            <button
              type="button"
              onClick={() => handleFreeChange("")}
              className="opacity-55 hover:opacity-100 cursor-pointer px-1 text-[0.65625rem]"
            >
              清空
            </button>
          )}
          <button
            type="button"
            onClick={triggerClose}
            className="opacity-70 hover:opacity-100 cursor-pointer px-1 text-[0.65625rem] font-medium"
          >
            收起
          </button>
        </div>
      </div>

      {contentStyle === "freeform" ? (
        <>
          <textarea
            ref={textareaRef}
            value={freeText}
            onFocus={handleEditableFocus}
            onBlur={handleEditableBlur}
            onCompositionStart={() => {
              isComposingRef.current = true;
              cancelLeaveTimer();
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
            }}
            onChange={(e) => {
              handleFreeChange(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                triggerClose();
              }
            }}
            rows={3}
            placeholder="随手记一两句进展、备注或小结… 点右上角「⤢ 专注」开启完整笔记模式"
            className={`w-full bg-transparent outline-none text-[0.75rem] leading-relaxed placeholder:opacity-45 fine-scroll overscroll-contain ${
              variant === "popover" ? "flex-1 min-h-0 resize-none overflow-y-auto" : "resize-y"
            }`}
          />
          {logs.length > 0 && (
            <div className="text-[0.65625rem] opacity-60 flex items-center justify-between pt-1 border-t border-current/10">
              <span>另含 {logs.length} 条历史时间戳随记</span>
              <button
                type="button"
                onClick={() => onOpenFocus()}
                className="underline cursor-pointer hover:opacity-100"
              >
                在专注模式查看
              </button>
            </div>
          )}
          <div className="flex items-center justify-between text-[0.625rem] opacity-45 select-none">
            <span>支持 Markdown · 点「⤢ 专注」可实时预览/公式/贴图</span>
            {line.memoUpdatedAt && (
              <span title={`隐藏时间戳：创建 ${line.memoCreatedAt || line.memoUpdatedAt} · 更新 ${line.memoUpdatedAt}`}>
                已记录时间戳
              </span>
            )}
          </div>
        </>
      ) : (
        <>
          {freeText.trim().length > 0 && (
            <div className="rounded-lg bg-current/5 px-2 py-1 text-[0.6875rem] opacity-80 flex items-start justify-between gap-2">
              <span className="line-clamp-2 whitespace-pre-wrap">{freeText.trim()}</span>
              <button
                type="button"
                onClick={() => onOpenFocus()}
                title="在专注编辑器中编辑此自由随记块"
                className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer text-[0.65625rem]"
              >
                ⤢
              </button>
            </div>
          )}
          <div className={`space-y-1 overflow-y-auto fine-scroll overscroll-contain ${variant === "popover" ? "flex-1 min-h-0" : "max-h-40"}`}>
            {logs.length === 0 ? (
              <div className="text-[0.6875rem] opacity-45 py-1">还没有随记，在下方输入内容按回车即可带时间戳追加…</div>
            ) : (
              logs.map((lg) => (
                <div key={lg.id} className="group/mlog flex items-start gap-1.5 text-[0.71875rem] leading-relaxed py-0.5">
                  <span
                    className="text-[0.625rem] font-mono tabular-nums px-1.5 py-0.5 rounded shrink-0 mt-0.5"
                    style={{ backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.13 : 0.22) }}
                  >
                    {formatShortMemoStamp(lg.ts)}
                  </span>
                  <span className="flex-1 min-w-0 break-words whitespace-pre-wrap">{lg.text}</span>
                  <button
                    type="button"
                    onClick={() => onOpenFocus(lg.id)}
                    title="在专注完整编辑器中展开编辑此条"
                    className="opacity-0 group-hover/mlog:opacity-75 hover:!opacity-100 text-[0.65625rem] cursor-pointer px-1"
                  >
                    ⤢
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteLog(lg.id)}
                    title="删除此条随记"
                    className="opacity-0 group-hover/mlog:opacity-65 hover:!opacity-100 text-[0.625rem] cursor-pointer px-0.5"
                  >
                    ✕
                  </button>
                </div>
              ))
            )}
          </div>
          <div className="flex items-center gap-1.5 pt-1.5 border-t border-current/10">
            <input
              ref={logInputRef}
              type="text"
              value={draftLog}
              onFocus={handleEditableFocus}
              onBlur={handleEditableBlur}
              onCompositionStart={() => {
                isComposingRef.current = true;
                cancelLeaveTimer();
              }}
              onCompositionEnd={() => {
                isComposingRef.current = false;
              }}
              onChange={(e) => {
                setDraftLog(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddLog();
                } else if (e.key === "Escape") {
                  e.stopPropagation();
                  triggerClose();
                }
              }}
              placeholder="记一句进展或备注，回车带时间戳追加…"
              className="flex-1 min-w-0 bg-transparent outline-none text-[0.71875rem] py-0.5 placeholder:opacity-45"
            />
            <button
              type="button"
              onClick={handleAddLog}
              className="px-2 py-0.5 rounded-md text-[0.65625rem] font-medium text-white cursor-pointer shrink-0"
              style={{ backgroundColor: accentColor }}
            >
              记一条
            </button>
          </div>
        </>
      )}
    </div>
  );

  const startPopoverResize = (
    dir: "e" | "s" | "se",
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (e.button !== 0 || !popoverPos) return;
    e.preventDefault();
    e.stopPropagation();
    draggedManuallyRef.current = true;
    const startX = e.clientX;
    const startY = e.clientY;
    const baseW = popoverSize.width;
    const baseH = popoverSize.height;
    const ratio = baseW / Math.max(1, baseH);
    let latestW = baseW;
    let latestH = baseH;
    const onMove = (ev: PointerEvent) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const maxW = Math.max(280, vw - popoverPos.left - 8);
      const maxH = Math.max(160, vh - popoverPos.top - 8);
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      let nextW = baseW;
      let nextH = baseH;
      if (dir === "e") {
        nextW = Math.max(280, Math.min(maxW, Math.round(baseW + dx)));
        if (ev.shiftKey) {
          nextH = Math.max(160, Math.min(maxH, Math.round(nextW / ratio)));
        }
      } else if (dir === "s") {
        nextH = Math.max(160, Math.min(maxH, Math.round(baseH + dy)));
        if (ev.shiftKey) {
          nextW = Math.max(280, Math.min(maxW, Math.round(nextH * ratio)));
        }
      } else {
        nextW = Math.max(280, Math.min(maxW, Math.round(baseW + dx)));
        if (ev.shiftKey) {
          nextH = Math.max(160, Math.min(maxH, Math.round(nextW / ratio)));
        } else {
          nextH = Math.max(160, Math.min(maxH, Math.round(baseH + dy)));
        }
      }
      latestW = nextW;
      latestH = nextH;
      setPopoverSize({ width: nextW, height: nextH });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      try {
        localStorage.setItem(
          "flownote_memo_popover_size_v1",
          JSON.stringify({ width: latestW, height: latestH })
        );
      } catch {
        // ignore
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handlePopoverWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const target = e.target as HTMLElement | null;
    const scroller =
      (target?.closest("textarea, .overscroll-contain") as HTMLElement | null) ||
      textareaRef.current;
    if (!scroller || scroller.scrollHeight <= scroller.clientHeight + 1) {
      e.preventDefault();
      return;
    }
    const atTop = scroller.scrollTop <= 0 && e.deltaY < 0;
    const atBottom =
      scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1 && e.deltaY > 0;
    if (atTop || atBottom) {
      e.preventDefault();
    }
  };

  if (variant === "popover") {
    if (!popoverPos) return null;
    return createPortal(
      <div
        ref={portalRef}
        onMouseEnter={() => {
          pointerInsideRef.current = true;
          cancelLeaveTimer();
        }}
        onMouseLeave={scheduleAutoCloseOnLeave}
        onWheel={handlePopoverWheel}
        className={`fixed z-[88] max-w-[calc(100vw-16px)] max-h-[calc(100vh-16px)] rounded-xl shadow-2xl overscroll-contain ${
          isClosing ? "fn-memo-pop-exit" : "fn-memo-pop-enter"
        }`}
        style={{
          left: `${popoverPos.left}px`,
          top: `${popoverPos.top}px`,
          width: `${popoverSize.width}px`,
          height: `${popoverSize.height}px`,
          transformOrigin: popoverPos.origin
        }}
      >
        <div className="w-full h-full relative flex flex-col">
          {innerCard}
          {/* Right edge width resize handle */}
          <div
            onPointerDown={(e) => startPopoverResize("e", e)}
            title="按住拖动拉宽（按住 Shift 等比例缩放）"
            className="absolute top-2 bottom-3 -right-1 w-2.5 cursor-ew-resize z-10"
          />
          {/* Bottom edge height resize handle */}
          <div
            onPointerDown={(e) => startPopoverResize("s", e)}
            title="按住拖动拉高（按住 Shift 等比例缩放）"
            className="absolute left-2 right-3 -bottom-1 h-2.5 cursor-ns-resize z-10"
          />
          {/* Bottom-right corner diagonal resize grip */}
          <div
            onPointerDown={(e) => startPopoverResize("se", e)}
            title="按住右下角自由放大（按住 Shift 等比例放缩）"
            className="absolute right-0.5 bottom-0.5 w-4 h-4 cursor-nwse-resize z-20 flex items-end justify-end p-0.5 opacity-45 hover:opacity-90"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4">
              <line x1="3" y1="9" x2="9" y2="3" />
              <line x1="6.5" y1="9" x2="9" y2="6.5" />
            </svg>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  return <div className="mt-1.5 mb-1 pr-1">{innerCard}</div>;
};

interface LineMemoFocusModalProps {
  searchJump?: NoteSearchJump;
  line: NoteLine;
  ownerLabel: string;
  breadcrumbs?: string[];
  contentStyle: MemoContentStyle;
  initialLogId?: string;
  flowNoteDir?: string;
  accentColor: string;
  bgIsLight: boolean;
  firstLineIndent?: boolean;
  onToggleFirstLineIndent?: () => void;
  splitRatio?: number;
  onSplitRatioChange?: (ratio: number) => void;
  onSaveSnippet?: (text: string) => void;
  timestampConfig?: import("../types").NotesTimestampConfig;
  onUpdateMemo: (patch: LineMemoPatch) => void;
  onClose: () => void;
}

export const LineMemoFocusModal: React.FC<LineMemoFocusModalProps> = ({
  line,
  ownerLabel,
  breadcrumbs = [],
  contentStyle,
  initialLogId, searchJump,
  flowNoteDir,
  accentColor,
  bgIsLight,
  firstLineIndent = false,
  onToggleFirstLineIndent,
  splitRatio,
  onSplitRatioChange,
  onSaveSnippet,
  timestampConfig,
  onUpdateMemo,
  onClose
}) => {
  const [timelineFocusMode, setTimelineFocusMode] = useState<"tab" | "merged">("tab");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [modalSize, setModalSize] = useState<{ w: number; h: number }>(() => {
    const vw = typeof window !== "undefined" ? window.innerWidth : 1000;
    const vh = typeof window !== "undefined" ? window.innerHeight : 740;
    return {
      w: Math.max(460, Math.min(920, vw - 36)),
      h: Math.max(380, Math.min(680, Math.round(vh * 0.86)))
    };
  });
  const logs = line.memoLogs || [];
  const [selectedLogId, setSelectedLogId] = useState<string | null>(
    initialLogId || (logs.length > 0 ? logs[logs.length - 1].id : null)
  );

  // Ensure a default log entry exists when opening focus modal in timeline tab mode
  useEffect(() => {
    if (contentStyle === "timeline" && timelineFocusMode === "tab") {
      if (logs.length > 0 && (!selectedLogId || !logs.some((l) => l.id === selectedLogId))) {
        setSelectedLogId(logs[logs.length - 1].id);
      }
    }
  }, [contentStyle, timelineFocusMode, logs, selectedLogId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const startResize = (
    e: React.PointerEvent,
    dir: { dx: -1 | 0 | 1; dy: -1 | 0 | 1 }
  ) => {
    if (isFullscreen || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const initW = modalSize.w;
    const initH = modalSize.h;
    const onMove = (ev: PointerEvent) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // Since modal is centered, dragging an edge expands symmetrically by 2*delta
      const nextW =
        dir.dx !== 0
          ? Math.max(420, Math.min(vw - 16, Math.round(initW + (ev.clientX - startX) * dir.dx * 2)))
          : initW;
      const nextH =
        dir.dy !== 0
          ? Math.max(340, Math.min(vh - 16, Math.round(initH + (ev.clientY - startY) * dir.dy * 2)))
          : initH;
      setModalSize({ w: nextW, h: nextH });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const lineTitle = stripHtml(line.html).trim() || "（未命名条目）";
  const isTimeline = contentStyle === "timeline";

  const activeLog = isTimeline && timelineFocusMode === "tab"
    ? logs.find((l) => l.id === selectedLogId) || logs[logs.length - 1] || null
    : null;

  const editorValue = !isTimeline
    ? line.memo || ""
    : timelineFocusMode === "tab"
      ? activeLog?.text || ""
      : logs.map((l) => `### ${l.ts}\n${l.text}`).join("\n\n");

  const handleEditorChange = (nextMd: string) => {
    const stamp = nowProjectStamp();
    if (!isTimeline) {
      if (nextMd.trim().length > 0) {
        onUpdateMemo({
          memo: nextMd,
          memoCreatedAt: line.memoCreatedAt || stamp,
          memoUpdatedAt: stamp
        });
      } else {
        onUpdateMemo({
          memo: "",
          memoCreatedAt: logs.length > 0 ? line.memoCreatedAt : undefined,
          memoUpdatedAt: logs.length > 0 ? stamp : undefined
        });
      }
      return;
    }

    if (timelineFocusMode === "tab") {
      if (!activeLog) {
        const newId = uid();
        setSelectedLogId(newId);
        onUpdateMemo({
          memoLogs: [{ id: newId, ts: stamp, text: nextMd }],
          memoCreatedAt: line.memoCreatedAt || stamp,
          memoUpdatedAt: stamp
        });
      } else {
        const nextLogs = logs.map((l) => (l.id === activeLog.id ? { ...l, text: nextMd } : l));
        onUpdateMemo({
          memoLogs: nextLogs,
          memoCreatedAt: line.memoCreatedAt || stamp,
          memoUpdatedAt: stamp
        });
      }
      return;
    }

    // Merged mode: split back by `### YYYY-MM-DD HH:mm` headings
    const blocks = nextMd
      .replace(/\r\n/g, "\n")
      .split(/^###\s+/m)
      .filter((b) => b.trim().length > 0);
    const parsedLogs: LineMemoLogEntry[] = blocks.map((block, idx) => {
      const nl = block.indexOf("\n");
      const first = (nl >= 0 ? block.slice(0, nl) : block).trim();
      const body = nl >= 0 ? block.slice(nl + 1).trim() : "";
      const isTs = /^\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?$/.test(first);
      return {
        id: logs[idx]?.id || uid(),
        ts: isTs ? first : logs[idx]?.ts || stamp,
        text: isTs ? body : block.trim()
      };
    });
    onUpdateMemo({
      memoLogs: parsedLogs.length > 0 ? parsedLogs : undefined,
      memoCreatedAt: parsedLogs.length > 0 ? line.memoCreatedAt || stamp : undefined,
      memoUpdatedAt: parsedLogs.length > 0 ? stamp : undefined
    });
  };

  const handleAddTimestampEntry = () => {
    const stamp = nowProjectStamp();
    const newId = uid();
    const nextLogs = [...logs, { id: newId, ts: stamp, text: "" }];
    onUpdateMemo({
      memoLogs: nextLogs,
      memoCreatedAt: line.memoCreatedAt || stamp,
      memoUpdatedAt: stamp
    });
    setSelectedLogId(newId);
  };

  const hiddenMetaText = !isTimeline
    ? line.memoUpdatedAt
      ? `隐藏时间戳：创建 ${line.memoCreatedAt || line.memoUpdatedAt} · 更新 ${line.memoUpdatedAt}`
      : "输入内容后将自动写入隐藏时间戳（供知识库与外部 AI 增量归纳）"
    : `共 ${logs.length} 条时间戳随记 · 自动写入本地 Markdown`;

  const modalNode = (
    <div
      className={`fixed inset-0 z-[90] flex items-center justify-center ${
        isFullscreen ? "p-1.5" : "p-2 sm:p-4"
      }`}
      style={{ backgroundColor: "rgba(15, 20, 24, 0.48)", backdropFilter: "blur(5px)" }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`relative border shadow-2xl overflow-hidden flex flex-col font-ui ${
          isFullscreen ? "w-full h-full rounded-xl" : "rounded-2xl max-w-[calc(100vw-16px)] max-h-[calc(100vh-16px)]"
        }`}
        style={{
          width: isFullscreen ? "100%" : `${modalSize.w}px`,
          height: isFullscreen ? "100%" : `${modalSize.h}px`,
          backgroundColor: bgIsLight ? "#faf8f3" : "#1c1f26",
          color: bgIsLight ? "#2b2926" : "#e6e3dc",
          borderColor: hexToRgba(accentColor, 0.35)
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Edge & Corner Resize Handles (when not fullscreen) */}
        {!isFullscreen && (
          <>
            <div onPointerDown={(e) => startResize(e, { dx: -1, dy: 0 })} className="absolute left-0 top-3 bottom-3 w-1.5 z-30 cursor-ew-resize" />
            <div onPointerDown={(e) => startResize(e, { dx: 1, dy: 0 })} className="absolute right-0 top-3 bottom-3 w-1.5 z-30 cursor-ew-resize" />
            <div onPointerDown={(e) => startResize(e, { dx: 0, dy: -1 })} className="absolute top-0 left-3 right-3 h-1.5 z-30 cursor-ns-resize" />
            <div onPointerDown={(e) => startResize(e, { dx: 0, dy: 1 })} className="absolute bottom-0 left-3 right-3 h-1.5 z-30 cursor-ns-resize" />
            <div onPointerDown={(e) => startResize(e, { dx: 1, dy: 1 })} className="absolute right-0 bottom-0 w-3.5 h-3.5 z-40 cursor-nwse-resize" title="拖动调节专注窗大小" />
            <div onPointerDown={(e) => startResize(e, { dx: -1, dy: 1 })} className="absolute left-0 bottom-0 w-3.5 h-3.5 z-40 cursor-nesw-resize" title="拖动调节专注窗大小" />
            <div onPointerDown={(e) => startResize(e, { dx: 1, dy: -1 })} className="absolute right-0 top-0 w-3.5 h-3.5 z-40 cursor-nesw-resize" />
            <div onPointerDown={(e) => startResize(e, { dx: -1, dy: -1 })} className="absolute left-0 top-0 w-3.5 h-3.5 z-40 cursor-nwse-resize" />
          </>
        )}

        {/* Header with outline breadcrumb */}
        <div
          onDoubleClick={() => setIsFullscreen((v) => !v)}
          title="双击标题栏切换全屏 / 还原"
          className="px-4 py-3 border-b flex items-start justify-between gap-3 shrink-0 select-none"
          style={{
            borderColor: bgIsLight ? "rgba(0,0,0,0.09)" : "rgba(255,255,255,0.10)",
            backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.08 : 0.14)
          }}
        >
          <div className="min-w-0 space-y-0.5">
            <div className="text-[0.6875rem] opacity-70 flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold" style={{ color: bgIsLight ? accentColor : undefined }}>
                ✎ 专注随记
              </span>
              <span>›</span>
              <span className="truncate max-w-[200px]">{ownerLabel}</span>
              {breadcrumbs.map((b, i) => (
                <React.Fragment key={i}>
                  <span>›</span>
                  <span className="truncate max-w-[160px]">{b}</span>
                </React.Fragment>
              ))}
            </div>
            <div className="text-[0.9375rem] font-semibold leading-snug break-words select-text">{lineTitle}</div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              title={isFullscreen ? "还原专注窗口大小" : "一键全屏写作（也可拖动边缘自由缩放）"}
              className="px-2.5 py-1 rounded-lg border border-current/20 text-xs font-medium hover:bg-current/10 cursor-pointer"
            >
              {isFullscreen ? "⤡ 还原" : "⤢ 全屏"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 rounded-lg border border-current/20 text-xs font-medium hover:bg-current/10 cursor-pointer"
            >
              完成 (Esc)
            </button>
          </div>
        </div>

        {/* Optional Timeline Strip when in timeline mode */}
        {isTimeline && (
          <div
            className="px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] shrink-0"
            style={{
              borderColor: bgIsLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.09)",
              backgroundColor: bgIsLight ? "rgba(0,0,0,0.02)" : "rgba(255,255,255,0.025)"
            }}
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              {timelineFocusMode === "tab" ? (
                <>
                  {logs.map((lg) => (
                    <button
                      key={lg.id}
                      type="button"
                      onClick={() => setSelectedLogId(lg.id)}
                      className="px-2 py-0.5 rounded-md border font-mono cursor-pointer transition-colors"
                      style={{
                        borderColor: lg.id === activeLog?.id ? accentColor : "rgba(128,128,128,0.28)",
                        backgroundColor:
                          lg.id === activeLog?.id
                            ? hexToRgba(accentColor, bgIsLight ? 0.16 : 0.25)
                            : "transparent"
                      }}
                    >
                      {formatShortMemoStamp(lg.ts)}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={handleAddTimestampEntry}
                    className="px-2 py-0.5 rounded-md border border-dashed border-current/30 hover:bg-current/10 cursor-pointer"
                  >
                    + 新时间点
                  </button>
                </>
              ) : (
                <span className="opacity-70">已按 ### 时间戳 拼合全部时间点，直接整篇编辑</span>
              )}
            </div>

            <div className="inline-flex rounded-md border border-current/15 overflow-hidden text-[0.65625rem]">
              <button
                type="button"
                onClick={() => setTimelineFocusMode("tab")}
                className="px-2 py-0.5 cursor-pointer"
                style={
                  timelineFocusMode === "tab"
                    ? { backgroundColor: accentColor, color: "#fff" }
                    : undefined
                }
              >
                逐条切选
              </button>
              <button
                type="button"
                onClick={() => setTimelineFocusMode("merged")}
                className="px-2 py-0.5 border-l border-current/15 cursor-pointer"
                style={
                  timelineFocusMode === "merged"
                    ? { backgroundColor: accentColor, color: "#fff" }
                    : undefined
                }
              >
                整块拼合
              </button>
            </div>
          </div>
        )}

        {/* Full ProjectNotesEditor Body (100% parity with Long-Term Task Notes!) */}
        <div className="p-4 flex-1 min-h-0 flex flex-col overflow-hidden">
          <ProjectNotesEditor
            projectId={`memo_${line.id}_${activeLog?.id || "free"}`}
            searchJump={timelineFocusMode==="tab" && (!isTimeline || activeLog?.id===initialLogId) ? searchJump : null}
            projectTitle={lineTitle}
            value={editorValue}
            onChange={handleEditorChange}
            flowNoteDir={flowNoteDir}
            accentColor={accentColor}
            bgIsLight={bgIsLight}
            focusMode={true}
            onToggleFocusMode={onClose}
            firstLineIndent={firstLineIndent}
            onToggleFirstLineIndent={onToggleFirstLineIndent}
            splitRatio={splitRatio}
            onSplitRatioChange={onSplitRatioChange}
            onSaveSnippet={onSaveSnippet}
            timestampConfig={timestampConfig}
            disableCollapse={true}
            hideFocusToggle={true}
            titleLabel="随记正文"
            placeholder="像任务笔记一样自由记录要点、对比表格、代码块、LaTeX 公式、附件脚本或 Ctrl+V 粘贴图片…"
            onExportProjectMd={() => {
              const md = getLineMemoFullMarkdown(line);
              if (md) copyTextToClipboard(md);
            }}
          />
        </div>

        {/* Footer showing hidden timestamps */}
        <div
          className="px-4 py-2 border-t flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] opacity-65 shrink-0"
          style={{ borderColor: bgIsLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.08)" }}
        >
          <span>{hiddenMetaText}</span>
          <span>可拖动边缘缩放窗口 · 附件与图片自动存入 .flownote/assets</span>
        </div>
      </div>
    </div>
  );

  return createPortal(modalNode, document.body);
};
