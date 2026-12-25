import { RichParagraph, richEligible } from "./RichParagraph";
import { readNotePaste } from "../noteClipboard";
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { renderResearchMarkdown } from "../markdownRender";
import {
  type MarkdownBlock,
  backspaceAtBlockStart,
  deleteAtBlockEnd,
  formatImageMarkdown,
  insertBlockAfterLine,
  moveMarkdownBlock,
  replaceMarkdownLineRange,
  splitBlockAtCaret,
  splitMarkdownIntoBlocks
} from "../markdownBlocks";
import {
  openAssetFile,
  readTextAsset,
  resolveAssetUrl,
  revealAssetFile
} from "../storage";
import { copyTextToClipboard, hexToRgba } from "../utils";
import { findActiveBlockForLine } from "../splitSyncUtils";

export interface HoveredLineRange {
  startLine: number;
  endLine: number;
}

interface LiveMarkdownPreviewProps {
  value: string;
  onChange: (nextMd: string) => void;
  flowNoteDir?: string;
  accentColor: string;
  bgIsLight: boolean;
  firstLineIndent?: boolean;
  isSplitMode?: boolean;
  /** 0-indexed active cursor line in the left Markdown source editor (Split mode highlight sync) */
  activeSourceLine?: number | null;
  placeholder?: string;
  onHoverLineRange?: (range: HoveredLineRange | null) => void;
  onJumpToSourceLine?: (startLine: number, endLine: number) => void;
  onSaveSnippet?: (text: string) => void;
  onPreviewScroll?: (e: React.UIEvent<HTMLDivElement>) => void;
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
  className?: string;
  style?: React.CSSProperties;
}

const QUICK_SLASH_ITEMS = [
  { id: "h1", label: "一级标题", icon: "H1", text: "# 标题" },
  { id: "h2", label: "二级标题", icon: "H2", text: "## 小节标题" },
  { id: "h3", label: "三级标题", icon: "H3", text: "### 要点" },
  { id: "callout", label: "提示框", icon: "📌", text: "> [!NOTE] 要点\n> " },
  { id: "code", label: "代码块", icon: "</>", text: "```python\n\n```" },
  { id: "math", label: "公式块", icon: "∑", text: "$$\n\n$$" },
  { id: "table", label: "数据表格", icon: "⊞", text: "| 参数 | 数值 | 说明 |\n| --- | --- | --- |\n|  |  |  |" },
  { id: "todo", label: "清单项", icon: "☐", text: "- [ ] " },
  { id: "hr", label: "分割线", icon: "—", text: "---" }
];

interface ResizableImageBlockProps {
  block: MarkdownBlock;
  flowNoteDir?: string;
  accentColor: string;
  bgIsLight: boolean;
  onUpdateRaw: (nextRaw: string) => void;
  onOpenLightbox: (src: string, alt: string) => void;
  onEnterRawEdit: () => void;
}

const ResizableImageBlock: React.FC<ResizableImageBlockProps> = ({
  block,
  flowNoteDir,
  accentColor,
  bgIsLight,
  onUpdateRaw,
  onOpenLightbox,
  onEnterRawEdit
}) => {
  const meta = block.imageMeta!;
  const resolved = resolveAssetUrl(meta.href, flowNoteDir);
  const imgRef = useRef<HTMLImageElement>(null);
  const [dragWidthPx, setDragWidthPx] = useState<number | null>(null);
  const [hovered, setHovered] = useState(false);

  const effectiveWidth = dragWidthPx !== null ? `${dragWidthPx}px` : meta.width || undefined;
  const align = meta.align || "left";

  const commitMeta = (patch: Partial<NonNullable<MarkdownBlock["imageMeta"]>>) => {
    onUpdateRaw(formatImageMarkdown({ ...meta, ...patch }));
  };

  const startResizeDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const imgEl = imgRef.current;
    if (!imgEl) return;
    const startX = e.clientX;
    const startW = imgEl.getBoundingClientRect().width;
    let latestW = Math.round(startW);

    const onMove = (ev: PointerEvent) => {
      const nextW = Math.max(80, Math.min(1400, Math.round(startW + (ev.clientX - startX))));
      latestW = nextW;
      setDragWidthPx(nextW);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDragWidthPx(null);
      commitMeta({ width: `${latestW}px` });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <div
      className="my-2 relative"
      style={{
        display: "flex",
        justifyContent:
          align === "center" ? "center" : align === "right" ? "flex-end" : "flex-start"
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="relative inline-block max-w-full group/img">
        <img
          ref={imgRef}
          src={resolved}
          alt={meta.alt}
          onDoubleClick={() => onOpenLightbox(resolved, meta.alt)}
          className="fn-md-img block rounded-lg select-none"
          style={{
            width: effectiveWidth,
            maxWidth: "100%",
            maxHeight: "none",
            height: "auto",
            objectFit: "contain",
            margin: 0
          }}
          draggable={false}
        />

        {/* Drag width handle on right edge */}
        <div
          onPointerDown={startResizeDrag}
          title="按住左右拖动等比例缩放图片大小"
          className="absolute top-1/2 -translate-y-1/2 -right-1.5 w-3 h-12 rounded-full cursor-ew-resize flex items-center justify-center transition-opacity"
          style={{
            opacity: hovered || dragWidthPx !== null ? 0.92 : 0,
            backgroundColor: accentColor,
            boxShadow: "0 2px 8px rgba(0,0,0,0.28)"
          }}
        >
          <span className="w-0.5 h-5 rounded-full bg-white/90" />
        </div>

        {/* Floating compact image control bar */}
        {(hovered || dragWidthPx !== null) && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute top-1.5 left-1.5 z-20 flex items-center flex-nowrap whitespace-nowrap gap-0.5 px-1.5 py-0.5 rounded-lg border shadow-lg text-[0.625rem] font-ui backdrop-blur-md"
            style={{
              backgroundColor: bgIsLight ? "rgba(255,253,248,0.94)" : "rgba(22,25,31,0.92)",
              borderColor: hexToRgba(accentColor, 0.35),
              color: bgIsLight ? "#222" : "#eee"
            }}
          >
            {dragWidthPx !== null ? (
              <span className="px-1 font-mono tabular-nums font-semibold whitespace-nowrap">{dragWidthPx}px</span>
            ) : (
              <>
                {(["25%", "50%", "75%", "100%"] as const).map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => commitMeta({ width: pct === "100%" ? undefined : pct })}
                    className="px-1 py-0.5 rounded hover:bg-current/12 cursor-pointer whitespace-nowrap shrink-0"
                    style={
                      (meta.width || "100%") === pct
                        ? { backgroundColor: hexToRgba(accentColor, 0.2), fontWeight: 600 }
                        : undefined
                    }
                  >
                    {pct}
                  </button>
                ))}
                <span className="opacity-25 mx-0.5 shrink-0">|</span>
                <button
                  type="button"
                  onClick={() => commitMeta({ align: align === "center" ? "left" : "center" })}
                  className="px-1 py-0.5 rounded hover:bg-current/12 cursor-pointer whitespace-nowrap shrink-0"
                  title="切换左对齐 / 居中"
                >
                  {align === "center" ? "左对齐" : "居中"}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLightbox(resolved, meta.alt)}
                  className="px-1 py-0.5 rounded hover:bg-current/12 cursor-pointer whitespace-nowrap shrink-0"
                  title="灯箱放大查看"
                >
                  🔍
                </button>
                <button
                  type="button"
                  onClick={onEnterRawEdit}
                  className="px-1 py-0.5 rounded hover:bg-current/12 cursor-pointer whitespace-nowrap shrink-0"
                  title="编辑图片 Markdown 语法"
                >
                  源码
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

interface BlockRowProps {
  block: MarkdownBlock;
  isEditing: boolean;
  isSourceActive?: boolean;
  caretRequest: { offset: number | "start" | "end"; seq: number } | null;
  isSplitMode: boolean;
  totalBlocks: number;
  flowNoteDir?: string;
  accentColor: string;
  bgIsLight: boolean;
  onStartEdit: (blockIndex: number, caret?: number | "start" | "end") => void;
  onCommitEdit: (block: MarkdownBlock, nextRaw: string) => void;
  onCancelEdit: () => void;
  onBackspaceAtStart: (block: MarkdownBlock, currentDraft: string) => void;
  onDeleteAtEnd: (block: MarkdownBlock, currentDraft: string) => void;
  onSplitAtCaret: (block: MarkdownBlock, currentDraft: string, caretPos: number) => void;
  onFocusAdjacentBlock: (targetIndex: number, caret: "start" | "end") => void;
  onInsertBelow: (block: MarkdownBlock, template?: string) => void;
  onDeleteBlock: (block: MarkdownBlock) => void;
  onMoveBlock: (blockIndex: number, dir: "up" | "down") => void;
  onHoverChange: (block: MarkdownBlock | null) => void;
  onJumpToSource?: (startLine: number, endLine: number) => void;
  onOpenLightbox: (src: string, alt: string) => void;
  onPreviewAttachment: (relPath: string) => void;
  onSaveSnippet?: (text: string) => void;
}

const PreviewBlockRow: React.FC<BlockRowProps> = memo(
  ({
    block,
    isEditing,
    isSourceActive = false,
    caretRequest,
    isSplitMode,
    totalBlocks,
    flowNoteDir,
    accentColor,
    bgIsLight,
    onStartEdit,
    onCommitEdit,
    onCancelEdit,
    onBackspaceAtStart,
    onDeleteAtEnd,
    onSplitAtCaret,
    onFocusAdjacentBlock,
    onInsertBelow,
    onDeleteBlock,
    onMoveBlock,
    onHoverChange,
    onJumpToSource,
    onOpenLightbox,
    onPreviewAttachment,
    onSaveSnippet
  }) => {
    const initialDraft = block.raw === " " ? "" : block.raw;
    const [draft, setDraft] = useState(initialDraft);
    const [typingRich, setTypingRich] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const [slashOpen, setSlashOpen] = useState(false);
    const [selRange, setSelRange] = useState<{ start: number; end: number } | null>(null);
    const taRef = useRef<HTMLTextAreaElement>(null);
    const wasEditingRef = useRef(false);
    const lastCommittedRef = useRef<string | null>(null);
    const lastCaretSeqRef = useRef<number>(-1);
    const blurTimerRef = useRef<number | null>(null);

    const resolveCaretPos = (text: string, req: { offset: number | "start" | "end"; seq: number } | null) => {
      if (!req || req.offset === "end") return text.length;
      if (req.offset === "start") return 0;
      return Math.max(0, Math.min(text.length, req.offset));
    };

    useEffect(() => {
      return () => {
        if (blurTimerRef.current !== null) {
          window.clearTimeout(blurTimerRef.current);
        }
      };
    }, []);

    useEffect(() => {
      const normalizedRaw = block.raw === " " ? "" : block.raw;
      if (isEditing && !wasEditingRef.current) {
        // Just entered edit mode: hydrate draft and focus at requested caret offset
        if (blurTimerRef.current !== null) {
          window.clearTimeout(blurTimerRef.current);
          blurTimerRef.current = null;
        }
        wasEditingRef.current = true;
        lastCommittedRef.current = block.raw;
        setDraft(normalizedRaw);
        setSlashOpen(false);
        setSelRange(null);
        if (caretRequest) lastCaretSeqRef.current = caretRequest.seq;
        const targetPos = resolveCaretPos(normalizedRaw, caretRequest);
        window.requestAnimationFrame(() => {
          const ta = taRef.current;
          if (ta) {
            ta.focus();
            ta.style.height = "auto";
            ta.style.height = `${Math.max(32, ta.scrollHeight)}px`;
            ta.setSelectionRange(targetPos, targetPos);
          }
        });
      } else if (!isEditing && wasEditingRef.current) {
        if (blurTimerRef.current !== null) {
          window.clearTimeout(blurTimerRef.current);
          blurTimerRef.current = null;
        }
        wasEditingRef.current = false;
        lastCommittedRef.current = null;
      } else if (isEditing) {
        const rawChangedExternally = lastCommittedRef.current !== block.raw;
        const newCaretRequested = Boolean(caretRequest && caretRequest.seq !== lastCaretSeqRef.current);
        if (rawChangedExternally) {
          lastCommittedRef.current = block.raw;
          setDraft(normalizedRaw);
        }
        if (newCaretRequested && caretRequest) {
          lastCaretSeqRef.current = caretRequest.seq;
        }
        if (rawChangedExternally || newCaretRequested) {
          const targetPos = newCaretRequested ? resolveCaretPos(normalizedRaw, caretRequest) : null;
          window.requestAnimationFrame(() => {
            const ta = taRef.current;
            if (ta) {
              ta.style.height = "auto";
              ta.style.height = `${Math.max(32, ta.scrollHeight)}px`;
              if (targetPos !== null) {
                ta.focus();
                ta.setSelectionRange(targetPos, targetPos);
              }
            }
          });
        }
      }
    }, [isEditing, block.raw, caretRequest]);

    const renderedHtml = useMemo(() => {
      if (block.kind === "image" && block.imageMeta) return "";
      return renderResearchMarkdown(block.raw, flowNoteDir);
    }, [block.raw, block.kind, block.imageMeta, flowNoteDir]);

    const liveMathPreviewHtml = useMemo(() => {
      if (!isEditing || block.kind !== "math") return "";
      return renderResearchMarkdown(draft, flowNoteDir);
    }, [isEditing, block.kind, draft, flowNoteDir]);

    const autoSizeTa = () => {
      const ta = taRef.current;
      if (!ta) return;
      ta.style.height = "auto";
      ta.style.height = `${Math.max(32, ta.scrollHeight)}px`;
    };

    const wrapSelection = (before: string, after: string) => {
      const ta = taRef.current;
      if (!ta) return;
      const start = ta.selectionStart ?? 0;
      const end = ta.selectionEnd ?? 0;
      const sel = draft.slice(start, end) || "内容";
      const next = draft.slice(0, start) + before + sel + after + draft.slice(end);
      lastCommittedRef.current = next;
      setDraft(next);
      onCommitEdit(block, next);
      window.requestAnimationFrame(() => {
        ta.focus();
        ta.setSelectionRange(start + before.length, start + before.length + sel.length);
        setSelRange(null);
      });
    };

    const handlePreviewClick = async (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement;

      // 1. Copy code button
      const copyBtn = target.closest<HTMLButtonElement>("[data-copy-code]");
      if (copyBtn) {
        e.stopPropagation();
        const encoded = copyBtn.getAttribute("data-copy-code");
        if (encoded) {
          try {
            await copyTextToClipboard(decodeURIComponent(encoded));
            const orig = copyBtn.textContent;
            copyBtn.textContent = "已复制 ✓";
            window.setTimeout(() => {
              copyBtn.textContent = orig || "复制";
            }, 1300);
          } catch {
            // ignore
          }
        }
        return;
      }

      // 2. Fold/unfold long code block
      const foldBtn = target.closest<HTMLButtonElement>("[data-toggle-code-fold]");
      if (foldBtn) {
        e.stopPropagation();
        const wrap = foldBtn.closest(".fn-code-wrap");
        const pre = wrap?.querySelector("pre") as HTMLElement | null;
        if (pre) {
          const folded = pre.style.maxHeight === "180px";
          if (folded) {
            pre.style.maxHeight = "";
            pre.style.overflow = "";
            foldBtn.textContent = foldBtn.textContent?.replace("展开", "折叠") || "折叠";
          } else {
            pre.style.maxHeight = "180px";
            pre.style.overflow = "hidden";
            foldBtn.textContent = foldBtn.textContent?.replace("折叠", "展开") || "展开";
          }
        }
        return;
      }

      // 3. File attachment card actions (preview / open / reveal)
      const attachBtn = target.closest<HTMLButtonElement>("[data-attach-action]");
      if (attachBtn) {
        e.stopPropagation();
        const action = attachBtn.getAttribute("data-attach-action");
        const relPath = attachBtn.getAttribute("data-attach-path") || "";
        if (!relPath) return;
        if (action === "preview") {
          onPreviewAttachment(relPath);
        } else if (action === "open") {
          openAssetFile(relPath).catch(() => {});
        } else if (action === "reveal") {
          revealAssetFile(relPath).catch(() => {});
        }
        return;
      }

      // 4. Interactive GFM task checkbox inside list block (1-click toggle without entering edit mode!)
      if (target instanceof HTMLInputElement && target.type === "checkbox") {
        e.stopPropagation();
        const container = e.currentTarget;
        const boxes = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
        const cbIdx = boxes.indexOf(target);
        if (cbIdx >= 0) {
          let seen = 0;
          const nextLines = block.raw.split("\n").map((ln) => {
            if (/^\s*[-*+]\s+\[([ xX])\]/.test(ln)) {
              if (seen === cbIdx) {
                seen += 1;
                return ln.replace(/^(\s*[-*+]\s+\[)([ xX])(\])/, (_m, p1, ch, p3) =>
                  `${p1}${ch.toLowerCase() === "x" ? " " : "x"}${p3}`
                );
              }
              seen += 1;
            }
            return ln;
          });
          onCommitEdit(block, nextLines.join("\n"));
        }
        return;
      }

      // 5. External link click -> let browser open link
      if (target.closest("a")) {
        e.stopPropagation();
        return;
      }

      // 6. Inline image click -> lightbox
      if (target instanceof HTMLImageElement && target.classList.contains("fn-md-img")) {
        e.stopPropagation();
        onOpenLightbox(target.src, target.alt || "笔记图片");
        return;
      }

      // 7. Alt+Click in Split mode -> jump cursor to exact line in left Editor
      if (e.altKey && onJumpToSource) {
        e.preventDefault();
        e.stopPropagation();
        onJumpToSource(block.startLine, block.endLine);
        return;
      }

      if (window.getSelection()?.isCollapsed === false) return;
      // 8. Normal click -> enter Notion-style live in-place edit near clicked character!
      let clickOffset: number | "end" = "end";
      try {
        const container = e.currentTarget;
        const docAny = document as Document & {
          caretRangeFromPoint?: (x: number, y: number) => Range | null;
        };
        const range = docAny.caretRangeFromPoint?.(e.clientX, e.clientY);
        if (range && container.contains(range.startContainer)) {
          const preRange = document.createRange();
          preRange.selectNodeContents(container);
          preRange.setEnd(range.startContainer, range.startOffset);
          const beforeLen = preRange.toString().length;
          if (beforeLen >= 0) {
            // Adjust for optional leading heading/quote/list prefix in raw Markdown
            const prefixLen = block.raw.match(/^(?:#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+)/)?.[0].length ?? 0;
            clickOffset = Math.min(block.raw.length, beforeLen + prefixLen);
          }
        }
      } catch {
        clickOffset = "end";
      }
      onStartEdit(block.index, clickOffset);
    };

    return (
      <div
        data-start-line={block.startLine}
        data-end-line={block.endLine}
        data-block-index={block.index}
        data-block-kind={block.kind}
        data-source-active={isSourceActive ? "true" : undefined}
        onMouseEnter={() => onHoverChange(block)}
        onMouseLeave={() => {
          onHoverChange(null);
          setMenuOpen(false);
        }}
        style={
          isSourceActive && !isEditing
            ? {
                backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.13 : 0.23),
                boxShadow: `inset 3px 0 0 ${hexToRgba(accentColor, 0.88)}`
              }
            : undefined
        }
        className={`fn-live-block group/blk pl-6 pr-2 py-0.5 ${isEditing ? "is-editing" : ""} ${
          isSourceActive && !isEditing ? "is-source-active" : ""
        }`}
      >
        {/* Notion-style left gutter: + insert & ⋮ block actions */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 top-1 flex items-center gap-0.5 opacity-0 group-hover/blk:opacity-80 hover:!opacity-100 transition-opacity select-none font-ui"
        >
          <button
            type="button"
            onClick={() => onInsertBelow(block, "")}
            title="在下方插入新段落"
            className="w-3.5 h-4 rounded flex items-center justify-center text-[0.6875rem] hover:bg-current/15 cursor-pointer leading-none"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            title="块操作（上移/下移/转换/定位源码/删除）"
            className="w-2.5 h-4 rounded flex items-center justify-center text-[0.65625rem] hover:bg-current/15 cursor-pointer leading-none"
          >
            ⋮
          </button>
        </div>

        {/* Block context menu */}
        {menuOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute left-5 top-6 z-40 w-36 rounded-lg border shadow-xl p-1 text-[0.65625rem] font-ui space-y-0.5"
            style={{
              backgroundColor: bgIsLight ? "#fffdf8" : "#22262e",
              borderColor: hexToRgba(accentColor, 0.35),
              color: bgIsLight ? "#222" : "#eee"
            }}
          >
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onStartEdit(block.index);
              }}
              className="w-full text-left px-2 py-1 rounded hover:bg-current/10 cursor-pointer"
            >
              ✎ 编辑此块
            </button>
            {isSplitMode && onJumpToSource && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onJumpToSource(block.startLine, block.endLine);
                }}
                className="w-full text-left px-2 py-1 rounded hover:bg-current/10 cursor-pointer"
              >
                ⌖ 定位左侧源码 (L{block.startLine + 1})
              </button>
            )}
            {block.index > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onMoveBlock(block.index, "up");
                }}
                className="w-full text-left px-2 py-1 rounded hover:bg-current/10 cursor-pointer"
              >
                ↑ 上移一块
              </button>
            )}
            {block.index < totalBlocks - 1 && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onMoveBlock(block.index, "down");
                }}
                className="w-full text-left px-2 py-1 rounded hover:bg-current/10 cursor-pointer"
              >
                ↓ 下移一块
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                copyTextToClipboard(block.raw);
              }}
              className="w-full text-left px-2 py-1 rounded hover:bg-current/10 cursor-pointer"
            >
              📋 复制本块 MD
            </button>
            {onSaveSnippet && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onSaveSnippet(block.raw);
                }}
                className="w-full text-left px-2 py-1 rounded hover:bg-current/10 cursor-pointer"
              >
                ★ 存入常用语
              </button>
            )}
            <div className="my-0.5 h-px bg-current opacity-12" />
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onDeleteBlock(block);
              }}
              className="w-full text-left px-2 py-1 rounded text-red-500 hover:bg-red-500/10 cursor-pointer"
            >
              删除此块
            </button>
          </div>
        )}

        {/* Split-mode subtle source line badge on hover or active left cursor */}
        {isSplitMode && !isEditing && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onJumpToSource?.(block.startLine, block.endLine);
            }}
            title="点击跳转到左侧编辑区对应源码行（或 Alt+点击）"
            style={
              isSourceActive
                ? {
                    backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.16 : 0.28),
                    color: bgIsLight ? accentColor : "#fff"
                  }
                : undefined
            }
            className={`${
              isSourceActive ? "opacity-85" : "opacity-0 group-hover/blk:opacity-65 bg-current/8"
            } hover:!opacity-100 absolute right-1 top-1 text-[0.5625rem] font-mono px-1 py-0.5 rounded cursor-pointer font-ui transition-opacity`}
          >
            L{block.startLine + 1}
            {block.endLine > block.startLine ? `–${block.endLine + 1}` : ""}
          </button>
        )}

        {isEditing ? (
          <div className="py-1 space-y-1.5 relative" onClick={(e) => e.stopPropagation()}>
            {/* Inline selection floating format toolbar */}
            {selRange && selRange.end > selRange.start && (
              <div
                onMouseDown={(e) => e.preventDefault()}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-lg border shadow-md text-[0.625rem] font-ui"
                style={{
                  backgroundColor: bgIsLight ? "#fffdf8" : "#22262e",
                  borderColor: hexToRgba(accentColor, 0.4)
                }}
              >
                <button
                  type="button"
                  onClick={() => wrapSelection("**", "**")}
                  className="px-1.5 py-0.5 rounded hover:bg-current/12 font-bold cursor-pointer"
                >
                  B
                </button>
                <button
                  type="button"
                  onClick={() => wrapSelection("*", "*")}
                  className="px-1.5 py-0.5 rounded hover:bg-current/12 italic cursor-pointer"
                >
                  I
                </button>
                <button
                  type="button"
                  onClick={() => wrapSelection("`", "`")}
                  className="px-1.5 py-0.5 rounded hover:bg-current/12 font-mono cursor-pointer"
                >
                  code
                </button>
                <button
                  type="button"
                  onClick={() => wrapSelection("$", "$")}
                  className="px-1.5 py-0.5 rounded hover:bg-current/12 cursor-pointer"
                >
                  $公式$
                </button>
                {["#cc4141","#19815e","#3375d0","#9857c2"].map(c =>
                  <button key={c} type="button" style={{ color:c, fontWeight:700, padding:"3px" }}
                    onClick={() => wrapSelection(`<span style="color:${c}">`, "</span>")}>A</button>)}
                <button type="button" onClick={() => wrapSelection("<mark>","</mark>")}>标注</button>
                {onSaveSnippet && (
                  <button
                    type="button"
                    onClick={() => {
                      onSaveSnippet(draft.slice(selRange.start, selRange.end));
                      setSelRange(null);
                    }}
                    className="px-1.5 py-0.5 rounded hover:bg-current/12 cursor-pointer"
                    title="保存选中内容到常用语剪贴板"
                  >
                    📋 存常用语
                  </button>
                )}
              </div>
            )}

            <textarea
              ref={taRef}
              value={draft}
              onPaste={e => {
                if (block.kind === "code") return;
                const ta = e.currentTarget;
                const text = readNotePaste(e.clipboardData, draft.slice(0, ta.selectionStart));
                if (text === null) return;
                e.preventDefault();
                const next = draft.slice(0, ta.selectionStart) + text + draft.slice(ta.selectionEnd);
                lastCommittedRef.current = next;
                setDraft(next);
                onCommitEdit(block, next);
                onCancelEdit();
              }}
              onChange={(e) => {
                const next = e.target.value;
                setDraft(next);
                if (next.trim().length > 0) {
                  lastCommittedRef.current = next;
                  onCommitEdit(block, next);
                }
                autoSizeTa();
                setSlashOpen(next.trim() === "/");
              }}
              onSelect={(e) => {
                const ta = e.currentTarget;
                if (ta.selectionEnd > ta.selectionStart) {
                  setSelRange({ start: ta.selectionStart, end: ta.selectionEnd });
                } else {
                  setSelRange(null);
                }
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                const ta = e.currentTarget;
                const selStart = ta.selectionStart ?? 0;
                const selEnd = ta.selectionEnd ?? 0;

                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  if (draft.trim().length === 0) {
                    onCommitEdit(block, "");
                  }
                  onCancelEdit();
                  return;
                }
                // Ctrl/Cmd+Enter finishes editing block
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  if (draft.trim().length === 0) {
                    onCommitEdit(block, "");
                  }
                  onCancelEdit();
                  return;
                }
                // Notion-style Backspace at start of block: strip prefix, delete empty block, or merge into previous block
                if (e.key === "Backspace" && selStart === 0 && selEnd === 0) {
                  e.preventDefault();
                  e.stopPropagation();
                  if (blurTimerRef.current !== null) {
                    window.clearTimeout(blurTimerRef.current);
                    blurTimerRef.current = null;
                  }
                  onBackspaceAtStart(block, draft);
                  return;
                }
                // Notion-style Delete at end of block: merge next block into current block
                if (e.key === "Delete" && selStart === draft.length && selEnd === draft.length) {
                  e.preventDefault();
                  e.stopPropagation();
                  if (blurTimerRef.current !== null) {
                    window.clearTimeout(blurTimerRef.current);
                    blurTimerRef.current = null;
                  }
                  onDeleteAtEnd(block, draft);
                  return;
                }
                // Notion-style Enter inside paragraph or heading: split into two blocks (Shift+Enter stays soft newline)
                if (
                  (block.kind === "paragraph" || block.kind === "heading") &&
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.ctrlKey &&
                  !e.metaKey
                ) {
                  e.preventDefault();
                  e.stopPropagation();
                  if (blurTimerRef.current !== null) {
                    window.clearTimeout(blurTimerRef.current);
                    blurTimerRef.current = null;
                  }
                  onSplitAtCaret(block, draft, selStart);
                  return;
                }
                // Seamless ArrowUp from first line to previous block end
                if (e.key === "ArrowUp" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && block.index > 0) {
                  const beforeCaret = draft.slice(0, selStart);
                  if (!beforeCaret.includes("\n")) {
                    e.preventDefault();
                    if (blurTimerRef.current !== null) {
                      window.clearTimeout(blurTimerRef.current);
                      blurTimerRef.current = null;
                    }
                    if (draft !== block.raw && draft.trim().length > 0) {
                      lastCommittedRef.current = draft;
                      onCommitEdit(block, draft);
                    }
                    onFocusAdjacentBlock(block.index - 1, "end");
                    return;
                  }
                }
                // Seamless ArrowDown from last line to next block start
                if (
                  e.key === "ArrowDown" &&
                  !e.shiftKey &&
                  !e.altKey &&
                  !e.ctrlKey &&
                  !e.metaKey &&
                  block.index < totalBlocks - 1
                ) {
                  const afterCaret = draft.slice(selEnd);
                  if (!afterCaret.includes("\n")) {
                    e.preventDefault();
                    if (blurTimerRef.current !== null) {
                      window.clearTimeout(blurTimerRef.current);
                      blurTimerRef.current = null;
                    }
                    if (draft !== block.raw && draft.trim().length > 0) {
                      lastCommittedRef.current = draft;
                      onCommitEdit(block, draft);
                    }
                    onFocusAdjacentBlock(block.index + 1, "start");
                    return;
                  }
                }
              }}
              onBlur={() => {
                // Short delay allows clicking floating toolbar / slash menu buttons or switching blocks cleanly
                if (blurTimerRef.current !== null) {
                  window.clearTimeout(blurTimerRef.current);
                }
                blurTimerRef.current = window.setTimeout(() => {
                  blurTimerRef.current = null;
                  const active = document.activeElement;
                  if (active === taRef.current) return;
                  // If focus moved directly to another block's textarea inside the same preview, don't cancel editing!
                  if (active instanceof HTMLTextAreaElement && active.closest(".fn-live-block")) {
                    return;
                  }
                  if (draft.trim().length === 0 && block.raw.trim().length > 0) {
                    onCommitEdit(block, "");
                  }
                  onCancelEdit();
                }, 140);
              }}
              rows={Math.max(1, draft.split("\n").length)}
              className={`w-full bg-transparent outline-none resize-none leading-relaxed ${
                block.kind === "code" || block.kind === "math" || block.kind === "table"
                  ? "font-mono-code text-[0.875em]"
                  : block.kind === "heading"
                    ? "font-bold text-[1.12em]"
                    : block.kind === "paragraph"
                      ? "fn-block-paragraph-ta"
                      : ""
              }`}
              placeholder="输入内容，键入 / 呼出块菜单，Esc 结束编辑…"
            />

            {/* Keep inline images visually rendered while editing text + offer 1-click split into standalone Notion image blocks */}
            {(() => {
              const imgMatches = Array.from(draft.matchAll(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g));
              if (imgMatches.length === 0) return null;
              const isMixedWithText = draft.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, "").trim().length > 0;
              return (
                <div
                  onMouseDown={(e) => e.preventDefault()}
                  className="flex flex-wrap items-center gap-2 pt-1 border-t border-current/10"
                >
                  {imgMatches.map((m, idx) => {
                    const alt = (m[1] || "image").split("|")[0] || "image";
                    const href = m[2] || "";
                    const resolved = resolveAssetUrl(href, flowNoteDir);
                    return (
                      <img
                        key={`${href}-${idx}`}
                        src={resolved}
                        alt={alt}
                        onClick={() => onOpenLightbox(resolved, alt)}
                        title="点击放大查看"
                        className="max-h-28 w-auto rounded-md border border-current/15 object-contain cursor-zoom-in"
                      />
                    );
                  })}
                  {isMixedWithText && (
                    <button
                      type="button"
                      onClick={() => {
                        const split = draft
                          .replace(/([^\n])\s*(!\[[^\]]*\]\([^)\s]+(?:\s+"[^"]*")?\))/g, "$1\n\n$2")
                          .replace(/(!\[[^\]]*\]\([^)\s]+(?:\s+"[^"]*")?\))\s*([^\n])/g, "$1\n\n$2");
                        lastCommittedRef.current = split;
                        setDraft(split);
                        onCommitEdit(block, split);
                        onCancelEdit();
                      }}
                      className="px-2 py-1 rounded-md border border-current/18 text-[0.625rem] font-ui hover:bg-current/10 cursor-pointer whitespace-nowrap"
                      title="把行内图片拆成独立图片块，之后编辑文字时图片不再退回源码"
                    >
                      🖼 拆为独立图片块
                    </button>
                  )}
                </div>
              );
            })()}

            {/* Inline / slash menu inside Live Preview block */}
            {slashOpen && (
              <div
                onMouseDown={(e) => e.preventDefault()}
                className="flex flex-wrap items-center gap-1 p-1.5 rounded-lg border shadow-md text-[0.65625rem] font-ui"
                style={{
                  backgroundColor: bgIsLight ? "#fffdf8" : "#22262e",
                  borderColor: hexToRgba(accentColor, 0.38)
                }}
              >
                {QUICK_SLASH_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      lastCommittedRef.current = item.text;
                      setDraft(item.text);
                      onCommitEdit(block, item.text);
                      setSlashOpen(false);
                      window.requestAnimationFrame(() => autoSizeTa());
                    }}
                    className="px-1.5 py-0.5 rounded border border-current/15 hover:bg-current/10 cursor-pointer"
                  >
                    <span className="opacity-70 mr-1">{item.icon}</span>
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            {/* Live KaTeX preview underneath math block while editing */}
            {block.kind === "math" && liveMathPreviewHtml && (
              <div
                className="px-2 py-1.5 rounded-lg border border-current/12 bg-current/[0.03]"
                dangerouslySetInnerHTML={{ __html: liveMathPreviewHtml }}
              />
            )}
          </div>
        ) : block.kind === "image" && block.imageMeta ? (
          <ResizableImageBlock
            block={block}
            flowNoteDir={flowNoteDir}
            accentColor={accentColor}
            bgIsLight={bgIsLight}
            onUpdateRaw={(nextRaw) => onCommitEdit(block, nextRaw)}
            onOpenLightbox={onOpenLightbox}
            onEnterRawEdit={() => onStartEdit(block.index)}
          />
        ) : richEligible(block) || (typingRich && block.kind === "paragraph") ? (
          <RichParagraph block={block} html={renderedHtml} light={bgIsLight}
            onTyping={setTypingRich} onRaw={handlePreviewClick} commit={onCommitEdit} split={onSplitAtCaret} onSnippet={onSaveSnippet} />
        ) : (
          <div
            onClick={handlePreviewClick}
            className="fn-block-body cursor-text min-h-[1.25rem]"
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
        )}
      </div>
    );
  },
  (prev, next) =>
    prev.block.raw === next.block.raw &&
    prev.block.index === next.block.index &&
    prev.block.startLine === next.block.startLine &&
    prev.block.endLine === next.block.endLine &&
    prev.isEditing === next.isEditing &&
    prev.isSourceActive === next.isSourceActive &&
    prev.caretRequest === next.caretRequest &&
    prev.isSplitMode === next.isSplitMode &&
    prev.totalBlocks === next.totalBlocks &&
    prev.flowNoteDir === next.flowNoteDir &&
    prev.bgIsLight === next.bgIsLight &&
    prev.accentColor === next.accentColor
);

export const LiveMarkdownPreview: React.FC<LiveMarkdownPreviewProps> = ({
  value,
  onChange,
  flowNoteDir,
  accentColor,
  bgIsLight,
  firstLineIndent = false,
  isSplitMode = false,
  activeSourceLine = null,
  placeholder,
  onHoverLineRange,
  onJumpToSourceLine,
  onSaveSnippet,
  onPreviewScroll,
  scrollContainerRef,
  className = "",
  style
}) => {
  const blocks = useMemo(() => splitMarkdownIntoBlocks(value), [value]);
  const activeBlockIndex = useMemo(
    () => (isSplitMode ? findActiveBlockForLine(blocks, activeSourceLine)?.index ?? null : null),
    [blocks, isSplitMode, activeSourceLine]
  );
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [caretRequest, setCaretRequest] = useState<{ offset: number | "start" | "end"; seq: number } | null>(null);
  const caretSeqRef = useRef(0);
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const [scriptModal, setScriptModal] = useState<{
    path: string;
    content: string;
    error?: string;
    loading: boolean;
  } | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;

  const focusBlock = useCallback((idx: number | null, caret: number | "start" | "end" = "end") => {
    setEditingIndex(idx);
    if (idx !== null) {
      caretSeqRef.current += 1;
      setCaretRequest({ offset: caret, seq: caretSeqRef.current });
    } else {
      setCaretRequest(null);
    }
  }, []);

  const handleCommitEdit = useCallback(
    (block: MarkdownBlock, nextRaw: string) => {
      const updated = replaceMarkdownLineRange(
        valueRef.current,
        block.startLine,
        block.endLine,
        nextRaw
      );
      onChange(updated);
    },
    [onChange]
  );

  const handleBackspaceAtStart = useCallback(
    (block: MarkdownBlock, currentDraft: string) => {
      const res = backspaceAtBlockStart(
        valueRef.current,
        blocksRef.current,
        block.index,
        currentDraft
      );
      if (res.changed) {
        onChange(res.markdown);
      }
      focusBlock(res.focusBlockIndex, res.caretOffset);
    },
    [onChange, focusBlock]
  );

  const handleDeleteAtEnd = useCallback(
    (block: MarkdownBlock, currentDraft: string) => {
      const res = deleteAtBlockEnd(
        valueRef.current,
        blocksRef.current,
        block.index,
        currentDraft
      );
      if (res.changed) {
        onChange(res.markdown);
      }
      focusBlock(res.focusBlockIndex, res.caretOffset);
    },
    [onChange, focusBlock]
  );

  const handleSplitAtCaret = useCallback(
    (block: MarkdownBlock, currentDraft: string, caretPos: number) => {
      const res = splitBlockAtCaret(
        valueRef.current,
        blocksRef.current,
        block.index,
        currentDraft,
        caretPos
      );
      if (res.changed) {
        onChange(res.markdown);
      }
      focusBlock(res.focusBlockIndex, res.caretOffset);
    },
    [onChange, focusBlock]
  );

  const handleFocusAdjacentBlock = useCallback(
    (targetIndex: number, caret: "start" | "end") => {
      if (targetIndex < 0 || targetIndex >= blocksRef.current.length) return;
      focusBlock(targetIndex, caret);
    },
    [focusBlock]
  );

  const handleInsertBelow = useCallback(
    (block: MarkdownBlock, template = "") => {
      const next = insertBlockAfterLine(valueRef.current, block.endLine, template || " ");
      onChange(next);
      focusBlock(block.index + 1, "start");
    },
    [onChange, focusBlock]
  );

  const handleDeleteBlock = useCallback(
    (block: MarkdownBlock) => {
      const next = replaceMarkdownLineRange(valueRef.current, block.startLine, block.endLine, null);
      focusBlock(null);
      onChange(next);
    },
    [onChange, focusBlock]
  );

  const handleMoveBlock = useCallback(
    (blockIdx: number, dir: "up" | "down") => {
      const next = moveMarkdownBlock(valueRef.current, blocks, blockIdx, dir);
      focusBlock(null);
      onChange(next);
    },
    [blocks, onChange, focusBlock]
  );

  const handleHoverChange = useCallback(
    (block: MarkdownBlock | null) => {
      if (!onHoverLineRange) return;
      onHoverLineRange(block ? { startLine: block.startLine, endLine: block.endLine } : null);
    },
    [onHoverLineRange]
  );

  const handleAppendEmptyParagraph = () => {
    const cur = valueRef.current;
    const next = cur.trim().length === 0 ? " " : `${cur.replace(/\s+$/, "")}\n\n `;
    onChange(next);
    focusBlock(blocks.length, "start");
  };

  const handlePreviewAttachment = useCallback(async (relPath: string) => {
    setScriptModal({ path: relPath, content: "", loading: true });
    try {
      const text = await readTextAsset(relPath);
      setScriptModal({ path: relPath, content: text, loading: false });
    } catch (err) {
      setScriptModal({ path: relPath, content: "", error: String(err), loading: false });
    }
  }, []);

  return (
    <>
      <div
        ref={scrollContainerRef}
        onScroll={onPreviewScroll}
        className={`relative fn-md-preview ${firstLineIndent ? "fn-first-line-indent" : ""} ${className}`}
        style={style}
      >
        {blocks.length === 0 ? (
          <div
            onClick={handleAppendEmptyParagraph}
            className="text-xs opacity-50 py-10 text-center font-ui cursor-text hover:opacity-75 transition-opacity"
          >
            {placeholder || "点击此处直接开始像 Notion 一样写作（支持 / 斜杠菜单、公式、代码块、贴图缩放与附件）…"}
          </div>
        ) : (
          <div className="space-y-0.5">
            {blocks.map((blk) => (
              <PreviewBlockRow
                key={blk.index}
                block={blk}
                isEditing={editingIndex === blk.index}
                isSourceActive={activeBlockIndex === blk.index}
                caretRequest={editingIndex === blk.index ? caretRequest : null}
                isSplitMode={isSplitMode}
                totalBlocks={blocks.length}
                flowNoteDir={flowNoteDir}
                accentColor={accentColor}
                bgIsLight={bgIsLight}
                onStartEdit={(idx, caret) => focusBlock(idx, caret ?? "end")}
                onCommitEdit={handleCommitEdit}
                onCancelEdit={() => focusBlock(null)}
                onBackspaceAtStart={handleBackspaceAtStart}
                onDeleteAtEnd={handleDeleteAtEnd}
                onSplitAtCaret={handleSplitAtCaret}
                onFocusAdjacentBlock={handleFocusAdjacentBlock}
                onInsertBelow={handleInsertBelow}
                onDeleteBlock={handleDeleteBlock}
                onMoveBlock={handleMoveBlock}
                onHoverChange={handleHoverChange}
                onJumpToSource={onJumpToSourceLine}
                onOpenLightbox={(src, alt) => setLightbox({ src, alt })}
                onPreviewAttachment={handlePreviewAttachment}
                onSaveSnippet={onSaveSnippet}
              />
            ))}
            {/* Bottom click-to-append area (Notion feel) */}
            <div
              onClick={handleAppendEmptyParagraph}
              title="点击下方空白继续追加新段落"
              className="h-16 cursor-text flex items-center pl-6 text-[0.6875rem] opacity-0 hover:opacity-45 transition-opacity font-ui select-none"
            >
              + 点击继续输入新段落…
            </div>
          </div>
        )}
      </div>

      {/* Image Lightbox Modal */}
      {lightbox && (
        <div
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-[130] flex items-center justify-center p-6 bg-black/75 backdrop-blur-sm cursor-zoom-out"
        >
          <img
            src={lightbox.src}
            alt={lightbox.alt}
            className="max-w-[92vw] max-h-[88vh] rounded-xl shadow-2xl object-contain"
          />
        </div>
      )}

      {/* Script / Text Attachment Quick Preview Modal */}
      {scriptModal && (
        <div
          onClick={() => setScriptModal(null)}
          className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[82vh] rounded-2xl border shadow-2xl overflow-hidden flex flex-col font-ui"
            style={{
              backgroundColor: bgIsLight ? "#faf8f3" : "#1c1f26",
              color: bgIsLight ? "#222" : "#eee",
              borderColor: hexToRgba(accentColor, 0.35)
            }}
          >
            <div className="px-4 py-2.5 border-b border-current/12 flex items-center justify-between gap-2 text-xs">
              <span className="font-mono-code font-semibold truncate">📎 {scriptModal.path}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                {scriptModal.content && (
                  <button
                    type="button"
                    onClick={() => copyTextToClipboard(scriptModal.content)}
                    className="px-2 py-0.5 rounded border border-current/20 hover:bg-current/10 cursor-pointer"
                  >
                    一键复制内容
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openAssetFile(scriptModal.path).catch(() => {})}
                  className="px-2 py-0.5 rounded border border-current/20 hover:bg-current/10 cursor-pointer"
                >
                  系统打开
                </button>
                <button
                  type="button"
                  onClick={() => revealAssetFile(scriptModal.path).catch(() => {})}
                  className="px-2 py-0.5 rounded border border-current/20 hover:bg-current/10 cursor-pointer"
                >
                  打开目录
                </button>
                <button
                  type="button"
                  onClick={() => setScriptModal(null)}
                  className="px-2 py-0.5 rounded border border-current/20 hover:bg-current/10 cursor-pointer"
                >
                  关闭
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto fine-scroll p-4">
              {scriptModal.loading ? (
                <div className="text-xs opacity-60 py-8 text-center">正在读取本地脚本内容…</div>
              ) : scriptModal.error ? (
                <div className="text-xs text-amber-600 py-6 text-center">{scriptModal.error}</div>
              ) : (
                <pre className="text-xs font-mono-code whitespace-pre-wrap break-all leading-relaxed">
                  {scriptModal.content}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
