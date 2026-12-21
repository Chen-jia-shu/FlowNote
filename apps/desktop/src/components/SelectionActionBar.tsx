import React, { useEffect, useMemo, useState } from "react";
import type { ProjectTask } from "../types";
import { computeProjectStats, isTopicProject, resolveTopicColor } from "../projectUtils";
import { formatMoveBadgeLabel } from "../dateParser";
import { hexToRgba, parseYMD, WEEKDAYS_SHORT } from "../utils";

export interface SelectionActionBarProps {
  /** Total number of selected lines */
  selectedCount: number;
  /** If expanding selected lines to include their full subtrees yields more lines, pass that total count */
  expandedSubtreeCount?: number;
  onExpandSubtrees?: () => void;
  /** Optional suggested target date (YYYY-MM-DD) detected from the selected item(s), even if badge was dismissed */
  suggestedDate?: string | null;
  /** True if at least one selected line currently has moveDismissed=true and a detected date */
  hasDismissedSuggestedDate?: boolean;
  onRestoreMoveBadge?: () => void;
  /** Current week dates (YYYY-MM-DD[]) for quick date picking */
  weekDates: string[];
  todayYMD: string;
  /** If all selected lines belong to a single date, disable/mark that date as current */
  singleSourceYmd?: string | null;
  /** Available long-term task pages to merge/copy into */
  projects: ProjectTask[];
  /** Current project ID when rendered inside a ProjectView (excluded from target list) */
  excludeProjectId?: string;
  /** Whether to keep items in their original location (copy) vs remove them (move) */
  keepOriginal: boolean;
  onToggleKeepOriginal: (next: boolean) => void;
  /** Incrementing signal to immediately pop open the target Long-Term Task menu */
  openProjectMenuSignal?: number;
  /** Actions */
  onSendToDate?: (targetYmd: string, keepOriginal: boolean) => void;
  onSendToProject?: (projectId: string | "__new__", keepOriginal: boolean) => void;
  onCopyMarkdown?: () => void;
  onDeleteSelected?: () => void;
  onClear: () => void;
  accentColor: string;
  bgIsLight: boolean;
}

export const SelectionActionBar: React.FC<SelectionActionBarProps> = ({
  selectedCount,
  expandedSubtreeCount,
  onExpandSubtrees,
  suggestedDate,
  hasDismissedSuggestedDate,
  onRestoreMoveBadge,
  weekDates,
  todayYMD,
  singleSourceYmd,
  projects,
  excludeProjectId,
  keepOriginal,
  onToggleKeepOriginal,
  openProjectMenuSignal,
  onSendToDate,
  onSendToProject,
  onCopyMarkdown,
  onDeleteSelected,
  onClear,
  accentColor,
  bgIsLight
}) => {
  const [openMenu, setOpenMenu] = useState<"project" | "date" | null>(null);
  const [projectQuery, setProjectQuery] = useState("");
  const [customDate, setCustomDate] = useState<string>(suggestedDate || todayYMD);

  useEffect(() => {
    setCustomDate(suggestedDate || todayYMD);
  }, [suggestedDate, todayYMD]);

  useEffect(() => {
    if (selectedCount === 0) {
      setOpenMenu(null);
      setProjectQuery("");
    }
  }, [selectedCount]);

  useEffect(() => {
    if (openProjectMenuSignal && selectedCount > 0) {
      setOpenMenu("project");
    }
  }, [openProjectMenuSignal, selectedCount]);

  const topicsById = useMemo(() => {
    const map = new Map<string, ProjectTask>();
    for (const p of projects) {
      if (isTopicProject(p)) map.set(p.id, p);
    }
    return map;
  }, [projects]);

  const targetProjects = useMemo(() => {
    const q = projectQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (p.archived || p.id === excludeProjectId || isTopicProject(p)) return false;
      if (!q) return true;
      const topicTitle = p.topicId ? topicsById.get(p.topicId)?.title || "" : "";
      return (
        (p.title || "").toLowerCase().includes(q) ||
        topicTitle.toLowerCase().includes(q)
      );
    });
  }, [projects, excludeProjectId, projectQuery, topicsById]);

  const groupedTargets = useMemo(() => {
    const groups: Array<{ topicId: string; topicTitle: string; color?: string; tasks: ProjectTask[] }> = [];
    const byKey = new Map<string, { topicId: string; topicTitle: string; color?: string; tasks: ProjectTask[] }>();
    for (const p of targetProjects) {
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
  }, [targetProjects, topicsById, accentColor]);

  if (selectedCount <= 0) return null;

  const verb = keepOriginal ? "复制" : "移";
  const showExpand =
    Boolean(onExpandSubtrees) &&
    typeof expandedSubtreeCount === "number" &&
    expandedSubtreeCount > selectedCount;

  const surfaceBg = bgIsLight ? "rgba(252, 250, 245, 0.97)" : "rgba(26, 29, 34, 0.97)";
  const surfaceBorder = bgIsLight ? "rgba(0,0,0,0.14)" : "rgba(255,255,255,0.16)";
  const popoverBg = bgIsLight ? "#fdfcf8" : "#1f2329";

  return (
    <div
      data-selection-bar="true"
      data-inline-color-control="true"
      onMouseDown={(e) => {
        const tag = (e.target as HTMLElement).tagName;
        if (tag !== "INPUT") {
          e.preventDefault();
        }
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
      className="relative z-30 mx-2.5 mb-1.5 rounded-xl px-2.5 py-1.5 font-ui select-none shrink-0"
      style={{
        backgroundColor: surfaceBg,
        border: `1px solid ${hexToRgba(accentColor, 0.42)}`,
        boxShadow: bgIsLight
          ? "0 6px 20px rgba(0,0,0,0.13)"
          : "0 8px 24px rgba(0,0,0,0.45)"
      }}
    >
      {/* Upward Popover: Target Long-Term Task Picker */}
      {openMenu === "project" && onSendToProject && (
        <div
          className="absolute bottom-full left-0 right-0 mb-1.5 rounded-xl p-2 space-y-1.5"
          style={{
            backgroundColor: popoverBg,
            border: `1px solid ${surfaceBorder}`,
            boxShadow: bgIsLight
              ? "0 8px 24px rgba(0,0,0,0.16)"
              : "0 10px 28px rgba(0,0,0,0.5)"
          }}
        >
          <div className="flex items-center justify-between gap-2 text-[0.65625rem] px-1">
            <span className="opacity-80 font-medium">
              已选 {selectedCount} 条 → 目标长任务
            </span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer px-1"
            >
              ✕
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 text-[0.65625rem]">
            <button
              type="button"
              onClick={() => onToggleKeepOriginal(false)}
              className="px-2 py-1 rounded-lg border cursor-pointer transition-colors text-center"
              style={
                !keepOriginal
                  ? {
                      borderColor: hexToRgba(accentColor, 0.6),
                      backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.16 : 0.28),
                      color: bgIsLight ? accentColor : "#fff",
                      fontWeight: 600
                    }
                  : { borderColor: surfaceBorder, opacity: 0.72 }
              }
            >
              ↗ 转移（不保留原位置）
            </button>
            <button
              type="button"
              onClick={() => onToggleKeepOriginal(true)}
              className="px-2 py-1 rounded-lg border cursor-pointer transition-colors text-center"
              style={
                keepOriginal
                  ? {
                      borderColor: hexToRgba(accentColor, 0.6),
                      backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.16 : 0.28),
                      color: bgIsLight ? accentColor : "#fff",
                      fontWeight: 600
                    }
                  : { borderColor: surfaceBorder, opacity: 0.72 }
              }
            >
              📋 复制（保留原位置）
            </button>
          </div>

          {projects.filter((p) => !p.archived && !isTopicProject(p) && p.id !== excludeProjectId).length > 4 && (
            <input
              type="text"
              value={projectQuery}
              onChange={(e) => setProjectQuery(e.target.value)}
              placeholder="搜索课题或目标长任务…"
              className="w-full px-2 py-1 rounded-lg border border-current/15 bg-transparent text-[0.6875rem] outline-none"
            />
          )}

          <div className="max-h-48 overflow-y-auto fine-scroll space-y-1.5">
            <button
              type="button"
              onClick={() => {
                onSendToProject("__new__", keepOriginal);
                setOpenMenu(null);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-[0.71875rem] font-medium flex items-center justify-between cursor-pointer border border-dashed transition-colors"
              style={{
                borderColor: hexToRgba(accentColor, 0.45),
                backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.1 : 0.16)
              }}
            >
              <span>＋ 独立为新的「长任务页」</span>
              <span className="text-[0.625rem] opacity-70">{keepOriginal ? "保留原处" : "移出原处"}</span>
            </button>

            {groupedTargets.map((grp) => (
              <div key={grp.topicId} className="space-y-0.5">
                {groupedTargets.length > 1 && (
                  <div className="flex items-center gap-1.5 px-2 pt-1 text-[0.6rem] font-semibold opacity-60">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: grp.color || accentColor }}
                    />
                    <span className="truncate">{grp.topicTitle}</span>
                  </div>
                )}
                {grp.tasks.map((proj) => {
                  const pStats = computeProjectStats(proj.lines);
                  return (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => {
                        onSendToProject(proj.id, keepOriginal);
                        setOpenMenu(null);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-[0.71875rem] flex items-center justify-between gap-2 hover:bg-current/8 cursor-pointer transition-colors"
                    >
                      <span className="truncate font-medium">→ 并入「{proj.title || "未命名长任务"}」</span>
                      <span className="text-[0.625rem] opacity-60 tabular-nums shrink-0">
                        {pStats.totalTodos > 0 ? `${pStats.doneCount}/${pStats.totalTodos}` : "空"}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
            {groupedTargets.length === 0 && projectQuery.trim() && (
              <div className="text-center text-[0.6875rem] opacity-55 py-2">未找到匹配的长任务</div>
            )}
          </div>
        </div>
      )}

      {/* Upward Popover: Target Date Picker */}
      {openMenu === "date" && onSendToDate && (
        <div
          className="absolute bottom-full left-0 right-0 mb-1.5 rounded-xl p-2 space-y-2"
          style={{
            backgroundColor: popoverBg,
            border: `1px solid ${surfaceBorder}`,
            boxShadow: bgIsLight
              ? "0 8px 24px rgba(0,0,0,0.16)"
              : "0 10px 28px rgba(0,0,0,0.5)"
          }}
        >
          <div className="flex items-center justify-between text-[0.65625rem] opacity-65 px-0.5">
            <span>
              将已选 {selectedCount} 条{keepOriginal ? "复制并保留原处" : "转移"}至指定日期
            </span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer px-1"
            >
              ✕
            </button>
          </div>

          {suggestedDate && suggestedDate !== singleSourceYmd && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onSendToDate(suggestedDate, keepOriginal);
                  setOpenMenu(null);
                }}
                className="flex-1 text-left px-2.5 py-1.5 rounded-lg text-[0.71875rem] font-medium flex items-center justify-between cursor-pointer border transition-colors"
                style={{
                  borderColor: hexToRgba(accentColor, 0.45),
                  backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.13 : 0.2)
                }}
              >
                <span>↪ {verb}至建议日期：{formatMoveBadgeLabel(suggestedDate)}</span>
                <span className="text-[0.625rem] opacity-70 tabular-nums">{suggestedDate.slice(5)}</span>
              </button>
              {hasDismissedSuggestedDate && onRestoreMoveBadge && (
                <button
                  type="button"
                  onClick={() => {
                    onRestoreMoveBadge();
                    setOpenMenu(null);
                  }}
                  title="重新在行下显示「↪ 移至」小标签"
                  className="px-2 py-1.5 rounded-lg text-[0.65625rem] border border-current/15 opacity-75 hover:opacity-100 hover:bg-current/8 cursor-pointer shrink-0"
                >
                  恢复标签
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-4 gap-1">
            {weekDates.map((d) => {
              const wd = WEEKDAYS_SHORT[parseYMD(d).getDay()];
              const isCur = d === singleSourceYmd && !keepOriginal;
              const isToday = d === todayYMD;
              return (
                <button
                  key={d}
                  type="button"
                  disabled={isCur}
                  onClick={() => {
                    onSendToDate(d, keepOriginal);
                    setOpenMenu(null);
                  }}
                  className={`px-1.5 py-1 rounded-md text-[0.65625rem] tabular-nums border transition-colors ${
                    isCur
                      ? "opacity-35 cursor-not-allowed border-current/10"
                      : "cursor-pointer border-current/12 hover:bg-current/10"
                  }`}
                  style={
                    isToday && !isCur
                      ? {
                          borderColor: hexToRgba(accentColor, 0.45),
                          backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.1 : 0.15)
                        }
                      : undefined
                  }
                >
                  {d.slice(5).replace("-", ".")} {isToday ? "今" : wd.replace("周", "")}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 pt-1 border-t border-current/10">
            <span className="text-[0.65625rem] opacity-65 shrink-0">任意日期：</span>
            <input
              type="date"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              className="flex-1 min-w-0 text-[0.6875rem] px-1.5 py-0.5 rounded border border-current/20 bg-transparent outline-none"
            />
            <button
              type="button"
              onClick={() => {
                if (customDate) {
                  onSendToDate(customDate, keepOriginal);
                  setOpenMenu(null);
                }
              }}
              className="px-2.5 py-0.5 rounded-md text-[0.6875rem] font-medium cursor-pointer shrink-0"
              style={{
                backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.2 : 0.3),
                border: `1px solid ${hexToRgba(accentColor, 0.45)}`
              }}
            >
              确定
            </button>
          </div>
        </div>
      )}

      {/* Main Compact 2-Row / Wrapping Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="text-[0.6875rem] font-semibold px-1.5 py-0.5 rounded-md tabular-nums shrink-0"
            style={{
              backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.16 : 0.25)
            }}
          >
            已选 {selectedCount} 条
          </span>

          {showExpand && (
            <button
              type="button"
              onClick={onExpandSubtrees}
              title="将已选父项下面的所有子项一并纳入选中范围"
              className="text-[0.65625rem] px-1.5 py-0.5 rounded-md border border-current/18 opacity-80 hover:opacity-100 hover:bg-current/8 cursor-pointer shrink-0"
            >
              +含子项({expandedSubtreeCount})
            </button>
          )}

          {(onSendToDate || onSendToProject) && (
            <button
              type="button"
              onClick={() => onToggleKeepOriginal(!keepOriginal)}
              title={
                keepOriginal
                  ? "当前：复制过去并保留原区域内容（点击切换为移出原区域）"
                  : "当前：转移并移除原区域内容（点击切换为保留原区域）"
              }
              className="inline-flex items-center gap-1 text-[0.65625rem] px-1.5 py-0.5 rounded-md border cursor-pointer transition-colors shrink-0"
              style={
                keepOriginal
                  ? {
                      borderColor: hexToRgba(accentColor, 0.5),
                      backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.14 : 0.22)
                    }
                  : {
                      borderColor: surfaceBorder,
                      opacity: 0.72
                    }
              }
            >
              <span>{keepOriginal ? "☑" : "☐"}</span>
              <span>保留原处</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onSendToProject && (
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === "project" ? null : "project"))}
              className="px-2 py-0.5 rounded-md text-[0.6875rem] font-medium border cursor-pointer transition-colors"
              style={{
                borderColor: hexToRgba(accentColor, openMenu === "project" ? 0.65 : 0.35),
                backgroundColor: hexToRgba(
                  accentColor,
                  openMenu === "project" ? (bgIsLight ? 0.22 : 0.32) : bgIsLight ? 0.1 : 0.16
                )
              }}
            >
              ↗ 长任务 ▾
            </button>
          )}

          {onSendToDate && (
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === "date" ? null : "date"))}
              className="px-2 py-0.5 rounded-md text-[0.6875rem] font-medium border cursor-pointer transition-colors"
              style={{
                borderColor: hexToRgba(accentColor, openMenu === "date" ? 0.65 : 0.35),
                backgroundColor: hexToRgba(
                  accentColor,
                  openMenu === "date" ? (bgIsLight ? 0.22 : 0.32) : bgIsLight ? 0.1 : 0.16
                )
              }}
            >
              ↪ {suggestedDate && suggestedDate !== singleSourceYmd ? formatMoveBadgeLabel(suggestedDate).split(" ")[0] : "日期"} ▾
            </button>
          )}

          {onCopyMarkdown && (
            <button
              type="button"
              onClick={onCopyMarkdown}
              title="将已选条目复制为缩进 Markdown"
              className="px-1.5 py-0.5 rounded-md text-[0.65625rem] border border-current/15 opacity-75 hover:opacity-100 hover:bg-current/8 cursor-pointer"
            >
              复制
            </button>
          )}

          {onDeleteSelected && (
            <button
              type="button"
              onClick={onDeleteSelected}
              title={`删除已选 ${selectedCount} 条`}
              className="px-1.5 py-0.5 rounded-md text-[0.65625rem] font-medium border border-red-500/35 text-red-500 hover:bg-red-500/12 cursor-pointer transition-colors"
            >
              删除
            </button>
          )}

          <button
            type="button"
            onClick={onClear}
            title="取消选中 (Esc)"
            className="w-5 h-5 rounded-md inline-flex items-center justify-center text-[0.6875rem] opacity-60 hover:opacity-100 hover:bg-current/10 cursor-pointer"
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
};
