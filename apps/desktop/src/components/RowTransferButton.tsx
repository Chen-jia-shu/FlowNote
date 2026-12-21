import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ProjectTask } from "../types";
import { computeProjectStats, isTopicProject, resolveTopicColor } from "../projectUtils";
import { hexToRgba } from "../utils";

export interface RowTransferButtonProps {
  /** Number of descendant lines directly underneath this row */
  descendantCount: number;
  /** All projects (topics + tasks) available in workspace */
  allProjects: ProjectTask[];
  /** Current project ID (excluded from target list) */
  currentProjectId: string;
  accentColor: string;
  bgIsLight: boolean;
  /** Execute transfer to target project (or "__new__") */
  onExecuteTransfer: (
    targetProjectId: string | "__new__",
    keepOriginal: boolean,
    includeSubtree: boolean
  ) => void;
}

/**
 * Per-row "转移" hover action placed next to "复制" in long-term task outlines.
 * Hovering reveals an upward popover offering:
 *  - Toggle whether to include descendant sub-items (when present)
 *  - "转移到其他长任务（保留原位置 · 复制）"
 *  - "转移到其他长任务（不保留原位置 · 移动）"
 * Hovering or clicking either mode reveals the topic-grouped target Long-Term Task picker.
 */
export const RowTransferButton: React.FC<RowTransferButtonProps> = ({
  descendantCount,
  allProjects,
  currentProjectId,
  accentColor,
  bgIsLight,
  onExecuteTransfer
}) => {
  const btnRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [anchorRect, setAnchorRect] = useState<{ left: number; top: number; bottom: number; width: number } | null>(null);
  const [selectedMode, setSelectedMode] = useState<null | "copy" | "move">(null);
  const [includeSubtree, setIncludeSubtree] = useState<boolean>(descendantCount > 0);
  const [query, setQuery] = useState("");

  useEffect(() => {
    setIncludeSubtree(descendantCount > 0);
  }, [descendantCount]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const cancelClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
      setSelectedMode(null);
      setQuery("");
    }, 180);
  };

  const openFromButton = () => {
    cancelClose();
    const el = btnRef.current;
    if (el) {
      const r = el.getBoundingClientRect();
      setAnchorRect({ left: r.left, top: r.top, bottom: r.bottom, width: r.width });
    }
    setOpen(true);
  };

  const topicsById = useMemo(() => {
    const map = new Map<string, ProjectTask>();
    for (const p of allProjects) {
      if (isTopicProject(p)) map.set(p.id, p);
    }
    return map;
  }, [allProjects]);

  const rawTargets = useMemo(
    () => allProjects.filter((p) => !p.archived && !isTopicProject(p) && p.id !== currentProjectId),
    [allProjects, currentProjectId]
  );

  const groupedTargets = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = rawTargets.filter((p) => {
      if (!q) return true;
      const topicTitle = p.topicId ? topicsById.get(p.topicId)?.title || "" : "";
      return (p.title || "").toLowerCase().includes(q) || topicTitle.toLowerCase().includes(q);
    });
    const groups: Array<{ topicId: string; topicTitle: string; color?: string; tasks: ProjectTask[] }> = [];
    const byKey = new Map<string, { topicId: string; topicTitle: string; color?: string; tasks: ProjectTask[] }>();
    for (const p of filtered) {
      const topic = p.topicId ? topicsById.get(p.topicId) : undefined;
      const key = topic ? topic.id : "__standalone__";
      let g = byKey.get(key);
      if (!g) {
        g = {
          topicId: key,
          topicTitle: topic ? topic.title || "未命名课题" : "独立长任务",
          color: topic ? resolveTopicColor(topic, accentColor) : undefined,
          tasks: []
        };
        byKey.set(key, g);
        groups.push(g);
      }
      g.tasks.push(p);
    }
    return groups;
  }, [rawTargets, topicsById, query, accentColor]);

  const effectiveCount = includeSubtree && descendantCount > 0 ? 1 + descendantCount : 1;

  // Compute safe fixed coordinates placing the popover ABOVE the button (flipping down only if clipped at top)
  const popoverStyle = useMemo<React.CSSProperties>(() => {
    if (!anchorRect) return { display: "none" };
    const popW = selectedMode ? 286 : 254;
    const estH = selectedMode ? 330 : descendantCount > 0 ? 136 : 104;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
    const vh = typeof window !== "undefined" ? window.innerHeight : 768;
    const centeredLeft = anchorRect.left + anchorRect.width / 2 - popW / 2;
    const left = Math.max(10, Math.min(vw - popW - 10, centeredLeft));
    const placeAbove = anchorRect.top >= estH + 16 || anchorRect.top > vh - anchorRect.bottom;
    if (placeAbove) {
      return {
        position: "fixed",
        left: `${left}px`,
        bottom: `${Math.max(10, vh - anchorRect.top + 6)}px`,
        width: `${popW}px`,
        zIndex: 9998
      };
    }
    return {
      position: "fixed",
      left: `${left}px`,
      top: `${Math.min(vh - 140, anchorRect.bottom + 6)}px`,
      width: `${popW}px`,
      zIndex: 9998
    };
  }, [anchorRect, selectedMode, descendantCount]);

  const surfaceBg = bgIsLight ? "rgba(253, 251, 246, 0.985)" : "rgba(26, 30, 38, 0.985)";
  const borderCol = bgIsLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.14)";
  const textCol = bgIsLight ? "#222428" : "#eceff4";

  const triggerTarget = (targetId: string | "__new__") => {
    if (!selectedMode) return;
    const keepOrig = selectedMode === "copy";
    onExecuteTransfer(targetId, keepOrig, includeSubtree && descendantCount > 0);
    setOpen(false);
    setSelectedMode(null);
    setQuery("");
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onMouseEnter={openFromButton}
        onMouseLeave={scheduleClose}
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            setOpen(false);
            setSelectedMode(null);
          } else {
            openFromButton();
          }
        }}
        title="悬停或点击：复制或转移本项（可选含子项目）到其他长任务"
        className="text-[0.625rem] leading-none px-1.5 py-0.5 rounded border cursor-pointer transition-colors"
        style={
          open
            ? {
                borderColor: hexToRgba(accentColor, 0.6),
                backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.14 : 0.24),
                color: bgIsLight ? accentColor : "#fff",
                fontWeight: 600
              }
            : {
                borderColor: "color-mix(in srgb, currentColor 20%, transparent)",
                opacity: 0.78
              }
        }
      >
        转移
      </button>

      {open &&
        anchorRect &&
        createPortal(
          <div
            data-row-transfer-popover="true"
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
            onMouseDown={(e) => {
              if ((e.target as HTMLElement).tagName !== "INPUT") {
                e.preventDefault();
              }
              e.stopPropagation();
            }}
            onClick={(e) => e.stopPropagation()}
            style={{
              ...popoverStyle,
              backgroundColor: surfaceBg,
              color: textCol,
              border: `1px solid ${hexToRgba(accentColor, 0.36)}`,
              boxShadow: bgIsLight
                ? "0 12px 32px rgba(15,23,42,0.16)"
                : "0 14px 36px rgba(0,0,0,0.55)"
            }}
            className="rounded-xl p-2 font-ui select-none space-y-1.5"
          >
            {/* Subtree scope toggle */}
            {descendantCount > 0 && (
              <label
                className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg border text-[0.65625rem] cursor-pointer transition-colors"
                style={{
                  borderColor: includeSubtree ? hexToRgba(accentColor, 0.45) : borderCol,
                  backgroundColor: includeSubtree
                    ? hexToRgba(accentColor, bgIsLight ? 0.09 : 0.18)
                    : "transparent"
                }}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={includeSubtree}
                    onChange={(e) => setIncludeSubtree(e.target.checked)}
                    className="accent-current cursor-pointer shrink-0"
                    style={{ accentColor }}
                  />
                  <span className="truncate font-medium">
                    连带下方 {descendantCount} 个子项目一起转移
                  </span>
                </span>
                <span className="text-[0.6rem] opacity-65 tabular-nums shrink-0">
                  共 {effectiveCount} 项
                </span>
              </label>
            )}

            {/* Two primary modes: Copy (keep original) vs Move (remove original) */}
            <div className="space-y-1">
              <button
                type="button"
                onMouseEnter={() => setSelectedMode("copy")}
                onClick={() => setSelectedMode("copy")}
                className="w-full text-left px-2.5 py-1.5 rounded-lg border text-[0.6875rem] flex items-center justify-between gap-2 cursor-pointer transition-colors"
                style={
                  selectedMode === "copy"
                    ? {
                        borderColor: hexToRgba(accentColor, 0.6),
                        backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.14 : 0.24),
                        fontWeight: 600
                      }
                    : { borderColor: borderCol }
                }
              >
                <span className="truncate">📋 转移到其他长任务（保留原位置）</span>
                <span className="text-[0.6rem] opacity-65 shrink-0">复制 ▸</span>
              </button>

              <button
                type="button"
                onMouseEnter={() => setSelectedMode("move")}
                onClick={() => setSelectedMode("move")}
                className="w-full text-left px-2.5 py-1.5 rounded-lg border text-[0.6875rem] flex items-center justify-between gap-2 cursor-pointer transition-colors"
                style={
                  selectedMode === "move"
                    ? {
                        borderColor: hexToRgba(accentColor, 0.6),
                        backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.14 : 0.24),
                        fontWeight: 600
                      }
                    : { borderColor: borderCol }
                }
              >
                <span className="truncate">↗ 转移到其他长任务（不保留原位置）</span>
                <span className="text-[0.6rem] opacity-65 shrink-0">移动 ▸</span>
              </button>
            </div>

            {/* Target Long-Term Task Picker (expands once a mode is hovered/selected) */}
            {selectedMode && (
              <div className="pt-1.5 border-t space-y-1.5" style={{ borderColor: borderCol }}>
                <div className="flex items-center justify-between px-1 text-[0.625rem] opacity-70">
                  <span>
                    {selectedMode === "copy" ? "选择复制目标（保留原位置）" : "选择转移目标（移出原位置）"}
                    {effectiveCount > 1 ? ` · 共 ${effectiveCount} 项` : " · 仅本项"}
                  </span>
                </div>

                {rawTargets.length > 4 && (
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜索课题或目标长任务…"
                    className="w-full px-2 py-1 rounded-lg border bg-transparent text-[0.6875rem] outline-none"
                    style={{ borderColor: borderCol }}
                  />
                )}

                <div className="max-h-44 overflow-y-auto fine-scroll space-y-1">
                  <button
                    type="button"
                    onClick={() => triggerTarget("__new__")}
                    className="w-full text-left px-2 py-1.5 rounded-lg text-[0.6875rem] font-medium flex items-center justify-between cursor-pointer border border-dashed transition-colors"
                    style={{
                      borderColor: hexToRgba(accentColor, 0.45),
                      backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.08 : 0.15)
                    }}
                  >
                    <span>＋ 独立为新的「长任务页」</span>
                    <span className="text-[0.6rem] opacity-70">
                      {selectedMode === "copy" ? "复制" : "移动"}
                    </span>
                  </button>

                  {groupedTargets.map((grp) => (
                    <div key={grp.topicId} className="space-y-0.5">
                      {groupedTargets.length > 1 && (
                        <div className="flex items-center gap-1.5 px-1.5 pt-1 text-[0.5875rem] font-semibold opacity-60">
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: grp.color || accentColor }}
                          />
                          <span className="truncate">{grp.topicTitle}</span>
                        </div>
                      )}
                      {grp.tasks.map((proj) => {
                        const stats = computeProjectStats(proj.lines);
                        return (
                          <button
                            key={proj.id}
                            type="button"
                            onClick={() => triggerTarget(proj.id)}
                            className="w-full text-left px-2 py-1 rounded-lg text-[0.6875rem] flex items-center justify-between gap-2 hover:bg-current/10 cursor-pointer transition-colors"
                          >
                            <span className="truncate font-medium">
                              → {proj.title || "未命名长任务"}
                            </span>
                            <span className="text-[0.6rem] opacity-55 tabular-nums shrink-0">
                              {stats.totalTodos > 0 ? `${stats.doneCount}/${stats.totalTodos}` : "空"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ))}

                  {groupedTargets.length === 0 && query.trim() && (
                    <div className="text-center text-[0.65625rem] opacity-55 py-2">
                      未找到匹配的长任务
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
