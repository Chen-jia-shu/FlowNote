import React, { useEffect, useRef, useState } from "react";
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
  hasLineMemo
} from "../lineMemoUtils";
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
  onToggle,
  peekAlign = "left"
}) => {
  const [hovered, setHovered] = useState(false);
  const hasMemo = hasLineMemo(line);
  const preview = hasMemo ? getLineMemoPreviewText(line, contentStyle) : "";
  const count = countLineMemoEntries(line, contentStyle);

  if (!hasMemo) {
    return (
      <button
        type="button"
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
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          setHovered(false);
          onToggle();
        }}
        title="点击展开/收起本条随记"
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

      {hovered && !isOpen && preview && (
        <div
          className={`pointer-events-none absolute ${
            peekAlign === "right" ? "right-0" : "left-0"
          } top-full mt-1.5 z-40 w-[17.5rem] max-w-[78vw] rounded-xl border p-2.5 shadow-xl text-[0.71875rem] leading-relaxed`}
          style={{
            backgroundColor: bgIsLight ? "#fffdf8" : "#22262e",
            borderColor: hexToRgba(accentColor, 0.35),
            color: bgIsLight ? "#2b2926" : "#e6e3dc"
          }}
        >
          <div
            className="text-[0.625rem] font-medium mb-1 opacity-75"
            style={{ color: bgIsLight ? accentColor : undefined }}
          >
            ✎ 随记速览（点击展开 · 右上角可 ⤢ 专注编辑）
          </div>
          <div className="line-clamp-4 break-words whitespace-pre-wrap">{preview}</div>
        </div>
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
  onUpdateMemo,
  onOpenFocus,
  onClose
}) => {
  const [draftLog, setDraftLog] = useState("");
  const [flipUp, setFlipUp] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const logInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (variant !== "popover") {
      setFlipUp(false);
      return;
    }
    window.requestAnimationFrame(() => {
      const rect = cardRef.current?.getBoundingClientRect();
      if (rect && rect.bottom > window.innerHeight - 16 && rect.top > 220) {
        setFlipUp(true);
      }
    });
  }, [variant, line.id]);

  useEffect(() => {
    window.requestAnimationFrame(() => {
      if (contentStyle === "freeform") {
        textareaRef.current?.focus();
      } else {
        logInputRef.current?.focus();
      }
    });
  }, [contentStyle, line.id]);

  // Close popover on outside click or Escape
  useEffect(() => {
    if (variant !== "popover") return;
    const onDown = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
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
  }, [variant, onClose]);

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
      className="rounded-xl border p-2.5 space-y-1.5 font-ui"
      style={{
        backgroundColor: surfaceBg,
        borderColor: hexToRgba(accentColor, variant === "popover" ? 0.36 : 0.25),
        borderLeftWidth: "3px",
        borderLeftColor: accentColor,
        color: bgIsLight ? "#2b2926" : "#e6e3dc"
      }}
    >
      <div className="flex items-center justify-between gap-2 text-[0.6875rem] select-none">
        <span className="font-medium inline-flex items-center gap-1" style={{ color: bgIsLight ? accentColor : undefined }}>
          <span>✎</span>
          <span>{contentStyle === "timeline" ? `随记（${logs.length} 条）` : "随记"}</span>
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
            onClick={onClose}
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
            onChange={(e) => handleFreeChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                onClose();
              }
            }}
            rows={3}
            placeholder="随手记一两句进展、备注或小结… 点右上角「⤢ 专注」开启完整笔记模式"
            className="w-full bg-transparent resize-y outline-none text-[0.75rem] leading-relaxed placeholder:opacity-45 fine-scroll"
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
            <span>支持 Markdown · 点「⤢ 专注」可分屏/公式/贴图</span>
            {line.memoUpdatedAt && (
              <span title={`隐藏时间戳：创建 ${line.memoCreatedAt || line.memoUpdatedAt} · 更新 ${line.memoUpdatedAt}`}>
                隐藏时间戳已记录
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
          <div className="space-y-1 max-h-40 overflow-y-auto fine-scroll">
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
              onChange={(e) => setDraftLog(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddLog();
                } else if (e.key === "Escape") {
                  e.stopPropagation();
                  onClose();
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

  if (variant === "popover") {
    return (
      <div
        className={`absolute ${popoverAlign === "left" ? "left-0" : "right-1"} ${
          flipUp ? "bottom-full mb-1" : "top-full mt-1"
        } z-40 w-[21.25rem] max-w-[88vw] rounded-xl shadow-2xl`}
      >
        {innerCard}
      </div>
    );
  }

  return <div className="mt-1.5 mb-1 pr-1">{innerCard}</div>;
};

interface LineMemoFocusModalProps {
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
  onUpdateMemo: (patch: LineMemoPatch) => void;
  onClose: () => void;
}

export const LineMemoFocusModal: React.FC<LineMemoFocusModalProps> = ({
  line,
  ownerLabel,
  breadcrumbs = [],
  contentStyle,
  initialLogId,
  flowNoteDir,
  accentColor,
  bgIsLight,
  firstLineIndent = false,
  onToggleFirstLineIndent,
  onUpdateMemo,
  onClose
}) => {
  const [timelineFocusMode, setTimelineFocusMode] = useState<"tab" | "merged">("tab");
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
      className="fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-6"
      style={{ backgroundColor: "rgba(15, 20, 24, 0.48)", backdropFilter: "blur(5px)" }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] rounded-2xl border shadow-2xl overflow-hidden flex flex-col font-ui"
        style={{
          backgroundColor: bgIsLight ? "#faf8f3" : "#1c1f26",
          color: bgIsLight ? "#2b2926" : "#e6e3dc",
          borderColor: hexToRgba(accentColor, 0.35)
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header with outline breadcrumb */}
        <div
          className="px-4 py-3 border-b flex items-start justify-between gap-3 shrink-0"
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
            <div className="text-[0.9375rem] font-semibold leading-snug break-words">{lineTitle}</div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-lg border border-current/20 text-xs font-medium hover:bg-current/10 cursor-pointer shrink-0"
          >
            完成 (Esc)
          </button>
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
            disableCollapse={true}
            hideFocusToggle={true}
            titleLabel="随记正文"
            placeholder="像任务笔记一样自由记录要点、对比表格、代码块、LaTeX 公式或 Ctrl+V 粘贴图片…"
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
          <span>图片自动存入 .flownote/assets · 汇入任务笔记无缝保留</span>
        </div>
      </div>
    </div>
  );

  return createPortal(modalNode, document.body);
};
