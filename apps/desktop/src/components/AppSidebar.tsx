import React, { useState } from "react";
import type { ProjectBarSize, ProjectTask, SidebarWidthMode, TopicQueueLayout } from "../types";
import type { TopicActivityMap } from "../topicActivity";
import type { CuratedThemeTokens } from "../themes";
import { computeProjectStats, computeTopicAggregateStats, isTopicProject } from "../projectUtils";
import { shortMD } from "../utils";
import { getQueueDisplayName, moveCategoryTask, resolveEffectiveTopicQueues } from "../topicQueueUtils";

interface AppSidebarProps {
  tokens: CuratedThemeTokens;
  activePageTab: string;
  todayYMD: string;
  sortedProjects: ProjectTask[];
  navSize?: ProjectBarSize;
  sidebarWidth?: SidebarWidthMode;
  availableUpdateVersion?: string | null;
  onOpenUpdateModal?: () => void;
  onSelectTab: (tab: string) => void;
  onCreateTopic: () => void;
  onCreateTask: (topicId?: string) => void;
  onOpenImportMd: () => void;
  onOpenWeeklyReport?: () => void;
  onOpenAppearance: () => void;
  onContextMenuProject: (e: React.MouseEvent, proj: ProjectTask) => void;
  onCloseDrawer?: () => void;
  /** Per-topic swimlane queue layouts so expanded topics list children in queue order */
  topicQueueLayouts?: Record<string, TopicQueueLayout>;
  categoryActivity?: TopicActivityMap;
  sidebarTaskSortMode?: "manual" | "recent";
  recentTaskUsedAt?: Record<string, number>;
  onReorderTopicTask?: (topicId: string, nextLayout: TopicQueueLayout) => void;
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  tokens,
  activePageTab,
  todayYMD,
  sortedProjects,
  navSize = "sm",
  sidebarWidth = "normal",
  availableUpdateVersion,
  onOpenUpdateModal,
  onSelectTab,
  onCreateTopic,
  onCreateTask,
  onOpenImportMd,
  onOpenWeeklyReport,
  onOpenAppearance,
  onContextMenuProject,
  onCloseDrawer,
  topicQueueLayouts,
  categoryActivity,
  sidebarTaskSortMode = "manual",
  recentTaskUsedAt,
  onReorderTopicTask
}) => {
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [dragTask, setDragTask] = useState<{ topicId: string; taskId: string } | null>(null);
  const [dragOverTaskId, setDragOverTaskId] = useState<string | null>(null);
  const [collapsedTopics, setCollapsedTopics] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem("flownote:sidebar-collapsed-topics");
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [archivedOpen, setArchivedOpen] = useState(false);

  const updateCollapsedTopics = (
    updater: (prev: Record<string, boolean>) => Record<string, boolean>
  ) => {
    setCollapsedTopics((prev) => {
      const next = updater(prev);
      try {
        localStorage.setItem("flownote:sidebar-collapsed-topics", JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const activeProjects = sortedProjects.filter((p) => !p.archived);
  const archivedProjects = sortedProjects.filter((p) => p.archived);
  const activeTopicIds = new Set(activeProjects.filter((p) => isTopicProject(p)).map((p) => p.id));

  const topLevelItems = activeProjects.filter(
    (p) => isTopicProject(p) || !p.topicId || !activeTopicIds.has(p.topicId)
  );

  const collapsibleTopicIds = topLevelItems
    .filter(
      (p) =>
        isTopicProject(p) &&
        activeProjects.some((c) => !isTopicProject(c) && c.topicId === p.id)
    )
    .map((p) => p.id);
  const allTopicsCollapsed =
    collapsibleTopicIds.length > 0 &&
    collapsibleTopicIds.every((id) => Boolean(collapsedTopics[id]));

  const toggleAllTopics = () => {
    if (allTopicsCollapsed) {
      updateCollapsedTopics(() => ({}));
    } else {
      updateCollapsedTopics(() => {
        const next: Record<string, boolean> = {};
        for (const id of collapsibleTopicIds) next[id] = true;
        return next;
      });
    }
  };

  const selectAndClose = (tab: string) => {
    onSelectTab(tab);
    onCloseDrawer?.();
  };

  const navItemStyle = (active: boolean): React.CSSProperties => ({
    backgroundColor: active ? tokens.accentSoft : "transparent",
    color: active ? tokens.accent : tokens.text,
    fontWeight: active ? 600 : 400
  });

  const widthClass =
    sidebarWidth === "compact"
      ? "w-[11.5rem]"
      : sidebarWidth === "wide"
        ? "w-[15.5rem]"
        : "w-[13.375rem]";
  const coreTextClass =
    navSize === "lg" ? "text-[0.875rem]" : navSize === "md" ? "text-[0.8125rem]" : "text-[0.78125rem]";
  const itemPadClass =
    navSize === "lg" ? "px-2.5 py-2" : navSize === "md" ? "px-2.5 py-1.5" : "px-2.5 py-1.5";
  const topicTextClass =
    navSize === "lg" ? "text-[0.84375rem]" : navSize === "md" ? "text-[0.78125rem]" : "text-[0.75rem]";

  return (
    <aside
      className={`${widthClass} shrink-0 flex flex-col justify-between px-2 py-2 select-none font-ui h-full overflow-hidden`}
      style={{ color: tokens.text }}
    >
      <div className="flex-1 min-h-0 flex flex-col gap-3.5 overflow-y-auto fine-scroll pr-0.5">
        {/* Core Views */}
        <div className={`space-y-0.5 ${coreTextClass}`}>
          <button
            type="button"
            onClick={() => selectAndClose("weekly")}
            className={`w-full flex items-center justify-between ${itemPadClass} rounded-lg cursor-pointer transition-colors hover:bg-current/5`}
            style={navItemStyle(activePageTab === "weekly")}
          >
            <span className="flex items-center gap-2">
              <span className="opacity-80">◎</span>
              <span>Time Flow</span>
            </span>
            <span className="text-[0.65625rem] tabular-nums opacity-70">今天</span>
          </button>

          <button
            type="button"
            onClick={() => selectAndClose("daily-notes")}
            className={`w-full flex items-center justify-between ${itemPadClass} rounded-lg cursor-pointer transition-colors hover:bg-current/5`}
            style={navItemStyle(activePageTab === "daily-notes")}
          >
            <span className="flex items-center gap-2">
              <span className="opacity-80">✎</span>
              <span>每日笔记</span>
            </span>
            <span className="text-[0.65625rem] tabular-nums opacity-60">{shortMD(todayYMD)}</span>
          </button>

          <button
            type="button"
            onClick={() => selectAndClose("timeline")}
            className={`w-full flex items-center justify-between ${itemPadClass} rounded-lg cursor-pointer transition-colors hover:bg-current/5`}
            style={navItemStyle(activePageTab === "timeline")}
          >
            <span className="flex items-center gap-2">
              <span className="opacity-80">▤</span>
              <span>时间线总览</span>
            </span>
          </button>

          {onOpenWeeklyReport && (
            <button
              type="button"
              onClick={() => {
                onOpenWeeklyReport();
                onCloseDrawer?.();
              }}
              className={`w-full flex items-center justify-between ${itemPadClass} rounded-lg cursor-pointer transition-colors hover:bg-current/5`}
              style={navItemStyle(false)}
              title="一键生成周期周报（支持本地智能整理与 AI 智能整理）"
            >
              <span className="flex items-center gap-2">
                <span className="opacity-80">✦</span>
                <span>周期周报</span>
              </span>
              <span className="text-[0.625rem] opacity-60">整理</span>
            </button>
          )}
        </div>

        {/* Topics & Long-Term Tasks */}
        <div className="pt-2.5 space-y-1.5" style={{ borderTop: `1px solid ${tokens.border}` }}>
          <div className="relative flex items-center justify-between px-2 gap-1">
            <span className="text-[0.6875rem] font-medium truncate" style={{ color: tokens.muted }}>
              课题
            </span>
            <div className="flex items-center gap-0.5 shrink-0">
              {collapsibleTopicIds.length > 0 && (
                <button
                  type="button"
                  onClick={toggleAllTopics}
                  title={allTopicsCollapsed ? "一键展开全部课题" : "一键折叠全部课题"}
                  className="px-1.5 h-5 rounded-md inline-flex items-center gap-0.5 text-[0.625rem] leading-none cursor-pointer hover:bg-current/10 transition-colors"
                  style={{ color: tokens.muted }}
                >
                  <span>{allTopicsCollapsed ? "▾" : "▸"}</span>
                  <span>{allTopicsCollapsed ? "展开" : "折叠"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setNewMenuOpen((v) => !v);
                }}
                title="新建或导入"
                className="w-5 h-5 rounded-md inline-flex items-center justify-center text-sm leading-none cursor-pointer hover:bg-current/10 transition-colors"
                style={{ color: tokens.muted }}
              >
                +
              </button>
            </div>
            {newMenuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-6 z-40 w-32 rounded-xl p-1 text-xs shadow-xl"
                style={{
                  backgroundColor: tokens.cardBg,
                  border: `1px solid ${tokens.border}`,
                  color: tokens.text
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setNewMenuOpen(false);
                    onCreateTopic();
                    onCloseDrawer?.();
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-current/8 cursor-pointer"
                >
                  新建课题
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewMenuOpen(false);
                    onCreateTask();
                    onCloseDrawer?.();
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-current/8 cursor-pointer"
                >
                  新建长任务
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewMenuOpen(false);
                    onOpenImportMd();
                    onCloseDrawer?.();
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-current/8 cursor-pointer"
                >
                  导入 MD
                </button>
              </div>
            )}
          </div>

          <div className={`space-y-0.5 ${topicTextClass}`}>
            {topLevelItems.map((proj) => {
              const isTopic = isTopicProject(proj);
              const children = isTopic
                ? activeProjects.filter((c) => !isTopicProject(c) && c.topicId === proj.id)
                : [];
              const stats = isTopic
                ? computeTopicAggregateStats(proj, children)
                : computeProjectStats(proj.lines);
              const active = activePageTab === proj.id;
              const stripeColor = isTopic ? proj.color || tokens.accent : tokens.muted;
              const isCollapsed = Boolean(collapsedTopics[proj.id]);

              return (
                <div key={proj.id} className="space-y-0.5">
                  <div
                    onContextMenu={(e) => onContextMenuProject(e, proj)}
                    className="group flex items-center gap-1 px-2 py-1.5 rounded-lg cursor-pointer transition-colors hover:bg-current/5"
                    style={navItemStyle(active)}
                    onClick={() => selectAndClose(proj.id)}
                  >
                    {isTopic && children.length > 0 ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateCollapsedTopics((prev) => ({ ...prev, [proj.id]: !prev[proj.id] }));
                        }}
                        className="w-4 h-4 -ml-0.5 rounded inline-flex items-center justify-center text-[0.625rem] opacity-70 hover:opacity-100 hover:bg-current/10 shrink-0 cursor-pointer"
                      >
                        {isCollapsed ? "▸" : "▾"}
                      </button>
                    ) : (
                      <span
                        className="w-1 h-3.5 rounded-full shrink-0"
                        style={{ backgroundColor: isTopic ? stripeColor : "transparent" }}
                      />
                    )}
                    {isTopic && children.length > 0 && (
                      <span
                        className="w-1 h-3.5 rounded-full shrink-0"
                        style={{ backgroundColor: stripeColor }}
                      />
                    )}
                    <span className="truncate flex-1">{proj.title || "未命名"}</span>
                    {stats.totalTodos > 0 && (
                      <span className="text-[0.625rem] tabular-nums opacity-65 shrink-0">
                        {stats.doneCount}/{stats.totalTodos}
                      </span>
                    )}
                  </div>

                  {isTopic && !isCollapsed && children.length > 0 && (() => {
                    const layout = topicQueueLayouts?.[proj.id];
                    const lanes = resolveEffectiveTopicQueues(children, layout, stripeColor, categoryActivity);
                    const multi = lanes.length > 1;
                    const cardColors = layout?.cardColors || {};
                    return (
                      <div className="pl-4 space-y-0.5">
                        {lanes.map((lane) => {
                          if (multi && lane.tasks.length === 0) return null;
                          return (
                            <div key={lane.id} className="space-y-0.5">
                              {multi && (
                                <div
                                  className="flex items-center gap-1 px-2 pt-1 text-[0.59375rem] font-semibold tracking-wide opacity-70"
                                  style={{ color: tokens.muted }}
                                >
                                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: lane.color }} />
                                  <span className="truncate">{getQueueDisplayName(lane).name}</span>
                                </div>
                              )}
                              {(() => {
                                const displayTasks =
                                  sidebarTaskSortMode === "recent" && recentTaskUsedAt
                                    ? [...lane.tasks].sort(
                                        (a, b) => (recentTaskUsedAt[b.id] || 0) - (recentTaskUsedAt[a.id] || 0)
                                      )
                                    : lane.tasks;
                                return displayTasks.map((child) => {
                                  const cStats = computeProjectStats(child.lines);
                                  const cActive = activePageTab === child.id;
                                  const dot = cardColors[child.id] || (multi ? lane.color : null);
                                  const isDropTarget =
                                    dragTask?.topicId === proj.id &&
                                    dragTask.taskId !== child.id &&
                                    dragOverTaskId === child.id;
                                  return (
                                    <div
                                      key={child.id}
                                      draggable={Boolean(onReorderTopicTask)}
                                      onDragStart={(e) => {
                                        if (!onReorderTopicTask) return;
                                        e.stopPropagation();
                                        setDragTask({ topicId: proj.id, taskId: child.id });
                                        try {
                                          e.dataTransfer.effectAllowed = "move";
                                          e.dataTransfer.setData("text/plain", child.id);
                                        } catch {
                                          // ignore
                                        }
                                      }}
                                      onDragOver={(e) => {
                                        if (!dragTask || dragTask.topicId !== proj.id || dragTask.taskId === child.id) return;
                                        e.preventDefault();
                                        e.dataTransfer.dropEffect = "move";
                                        if (dragOverTaskId !== child.id) setDragOverTaskId(child.id);
                                      }}
                                      onDragLeave={() => {
                                        if (dragOverTaskId === child.id) setDragOverTaskId(null);
                                      }}
                                      onDrop={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        if (dragTask && dragTask.topicId === proj.id && dragTask.taskId !== child.id && onReorderTopicTask) {
                                          const nextLayout = moveCategoryTask(
                                            lanes,
                                            layout,
                                            dragTask.taskId,
                                            lane.id,
                                            child.id,
                                            false
                                          );
                                          if (nextLayout) onReorderTopicTask(proj.id, nextLayout);
                                        }
                                        setDragTask(null);
                                        setDragOverTaskId(null);
                                      }}
                                      onDragEnd={() => {
                                        setDragTask(null);
                                        setDragOverTaskId(null);
                                      }}
                                      onContextMenu={(e) => onContextMenuProject(e, child)}
                                      onClick={() => selectAndClose(child.id)}
                                      title={onReorderTopicTask ? "点击打开 · 按住拖动可调整排序或跨分类移动" : undefined}
                                      className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-md cursor-pointer text-[0.71875rem] transition-colors hover:bg-current/5 ${
                                        dragTask?.taskId === child.id ? "opacity-45" : ""
                                      }`}
                                      style={{
                                        ...(cActive ? navItemStyle(true) : { color: tokens.muted }),
                                        ...(isDropTarget ? { boxShadow: `inset 0 2px 0 0 ${tokens.accent}` } : {})
                                      }}
                                    >
                                      <span className="flex items-center gap-1.5 min-w-0">
                                        {dot && (
                                          <span className="w-[3px] h-3 rounded-full shrink-0" style={{ backgroundColor: dot, opacity: 0.85 }} />
                                        )}
                                        <span className="truncate">{child.title || "未命名"}</span>
                                      </span>
                                      {cStats.totalTodos > 0 && (
                                        <span className="text-[0.625rem] tabular-nums opacity-70 shrink-0">
                                          {cStats.percent}%
                                        </span>
                                      )}
                                    </div>
                                  );
                                });
                              })()}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              );
            })}

            {archivedProjects.length > 0 && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setArchivedOpen((v) => !v)}
                  className="w-full flex items-center justify-between px-2 py-1 text-[0.6875rem] cursor-pointer hover:opacity-100 opacity-65"
                  style={{ color: tokens.muted }}
                >
                  <span>{archivedOpen ? "▾" : "▸"} 已归档</span>
                  <span className="tabular-nums">{archivedProjects.length}</span>
                </button>
                {archivedOpen && (
                  <div className="pl-2 space-y-0.5 mt-0.5">
                    {archivedProjects.map((p) => (
                      <div
                        key={p.id}
                        onContextMenu={(e) => onContextMenuProject(e, p)}
                        onClick={() => selectAndClose(p.id)}
                        className="px-2 py-1 rounded-md text-[0.6875rem] truncate cursor-pointer hover:bg-current/5 opacity-65"
                        style={activePageTab === p.id ? navItemStyle(true) : { color: tokens.muted }}
                      >
                        {p.title}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer: MCP Status + Appearance */}
      <div
        className="pt-2.5 mt-2 flex items-center justify-between px-1.5 text-[0.6875rem] shrink-0"
        style={{ borderTop: `1px solid ${tokens.border}`, color: tokens.muted }}
      >
        {availableUpdateVersion && onOpenUpdateModal ? (
          <button
            type="button"
            onClick={() => {
              onOpenUpdateModal();
              onCloseDrawer?.();
            }}
            className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md cursor-pointer text-[0.65625rem] font-medium"
            style={{ backgroundColor: tokens.accentSoft, color: tokens.accent }}
            title={`发现新版本 v${availableUpdateVersion}，点击查看更新`}
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: tokens.accent }} />
            <span>v{availableUpdateVersion}</span>
          </button>
        ) : (
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span>已保存</span>
          </span>
        )}
        <button
          type="button"
          data-settings-trigger="true"
          onClick={() => {
            onOpenAppearance();
            onCloseDrawer?.();
          }}
          className="px-2 py-0.5 rounded-md cursor-pointer transition-colors hover:bg-current/8 text-[0.6875rem]"
          style={{
            border: `1px solid ${tokens.border}`,
            color: tokens.text
          }}
        >
          设置
        </button>
      </div>
    </aside>
  );
};
