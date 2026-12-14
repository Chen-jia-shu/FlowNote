import React, { useEffect, useRef, useState } from "react";
import { formatHistoryTime } from "../undoHistory";
import { hexToRgba } from "../utils";

export interface UndoRedoHistoryItem {
  id: string;
  actionLabel: string;
  timestamp: number;
}

interface UndoRedoToolbarProps {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string | null;
  redoLabel?: string | null;
  historyItems?: UndoRedoHistoryItem[];
  onUndo: () => void;
  onRedo: () => void;
  onUndoToEntry?: (entryId: string) => void;
  accentColor: string;
  bgIsLight: boolean;
  /** Compact mode omits the history dropdown chevron (used inside local section toolbars) */
  compact?: boolean;
  className?: string;
}

export const UndoRedoToolbar: React.FC<UndoRedoToolbarProps> = ({
  canUndo,
  canRedo,
  undoLabel,
  redoLabel,
  historyItems = [],
  onUndo,
  onRedo,
  onUndoToEntry,
  accentColor,
  bgIsLight,
  compact = false,
  className = ""
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [menuOpen]);

  return (
    <div
      ref={wrapRef}
      className={`relative inline-flex items-center gap-0.5 select-none ${className}`}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="inline-flex items-center rounded-md overflow-hidden">
        <button
          type="button"
          disabled={!canUndo}
          onClick={onUndo}
          title={canUndo ? `撤回：${undoLabel || "上一步"} (Ctrl+Z)` : "暂无可撤回的操作"}
          className={`px-1.5 py-0.5 rounded-l-md text-[0.75rem] leading-none transition-colors ${
            canUndo
              ? "opacity-85 hover:opacity-100 hover:bg-current/12 cursor-pointer"
              : "opacity-25 cursor-not-allowed"
          }`}
        >
          ↶
        </button>
        {!compact && onUndoToEntry && (
          <button
            type="button"
            disabled={!canUndo || historyItems.length === 0}
            onClick={() => setMenuOpen((v) => !v)}
            title="展开最近撤回历史列表"
            className={`px-0.5 py-0.5 rounded-r-md text-[0.5625rem] leading-none transition-colors ${
              canUndo && historyItems.length > 0
                ? "opacity-65 hover:opacity-100 hover:bg-current/12 cursor-pointer"
                : "opacity-20 cursor-not-allowed"
            }`}
          >
            ▾
          </button>
        )}
      </div>

      <button
        type="button"
        disabled={!canRedo}
        onClick={onRedo}
        title={canRedo ? `反撤回：${redoLabel || "重做"} (Ctrl+Y)` : "暂无可反撤回的操作"}
        className={`px-1.5 py-0.5 rounded-md text-[0.75rem] leading-none transition-colors ${
          canRedo
            ? "opacity-85 hover:opacity-100 hover:bg-current/12 cursor-pointer"
            : "opacity-25 cursor-not-allowed"
        }`}
      >
        ↷
      </button>

      {menuOpen && !compact && historyItems.length > 0 && (
        <div
          className="absolute left-0 top-full mt-1 z-[110] w-56 max-h-64 overflow-y-auto fine-scroll rounded-xl border shadow-xl p-1 font-ui text-[0.6875rem]"
          style={{
            backgroundColor: bgIsLight ? "rgba(255,253,248,0.98)" : "rgba(24,28,36,0.98)",
            borderColor: hexToRgba(accentColor, 0.35),
            color: bgIsLight ? "#222" : "#eee"
          }}
        >
          <div className="px-2 py-1 text-[0.59375rem] opacity-55 border-b border-current/10 mb-0.5">
            点击某一步回退至该操作前（共 {historyItems.length} 步）
          </div>
          {historyItems.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onUndoToEntry?.(item.id);
                setMenuOpen(false);
              }}
              className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md hover:bg-current/10 text-left cursor-pointer"
            >
              <span className="truncate">
                <span className="opacity-45 mr-1 tabular-nums">{idx + 1}.</span>
                {item.actionLabel}
              </span>
              <span className="text-[0.59375rem] opacity-50 tabular-nums shrink-0">
                {formatHistoryTime(item.timestamp)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
