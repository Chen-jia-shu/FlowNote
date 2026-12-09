import React, { useEffect, useMemo, useState } from "react";
import { MAX_INDENT, type AppSettings, type NoteLine, type ProjectTask } from "../types";
import { computeOrderedLineNumbers, formatOrderedMarker } from "../numberStyles";
import { computeProjectStats, resolveTopicColor } from "../projectUtils";
import { getQueueDisplayName, resolveEffectiveTopicQueues } from "../topicQueueUtils";
import type { TopicActivityMap } from "../topicActivity";
import { hexToRgba, stripHtml } from "../utils";

interface TopicHoverDrawerProps {
  topic: ProjectTask;
  childTasks: ProjectTask[];
  categoryActivity?: TopicActivityMap;
  activePageTab: string;
  anchorLeftPx: number;
  settings: AppSettings;
  bgIsLight: boolean;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onSelectTopicOverview: (topicId: string) => void;
  onSelectTask: (taskId: string, lineId?: string) => void;
  onCreateTaskInTopic: (topicId: string) => void;
  onTaskContextMenu: (e: React.MouseEvent, taskId: string) => void;
}

interface OutlineTreeNode {
  line: NoteLine;
  text: string;
  depth: number;
  orderedMarker?: string;
  children: OutlineTreeNode[];
}

function buildLineTree(task: ProjectTask): OutlineTreeNode[] {
  const orderedMap = computeOrderedLineNumbers(task.lines);
  const rootNumStyle = task.rootNumberStyle ?? "arabic";
  const roots: OutlineTreeNode[] = [];
  const stack: OutlineTreeNode[] = [];

  for (const line of task.lines) {
    if (line.type === "image") continue;
    const text = stripHtml(line.html).trim();
    if (!text) continue;
    const depth = Math.max(0, Math.min(MAX_INDENT, line.indent ?? 0));
    const node: OutlineTreeNode = {
      line,
      text,
      depth,
      orderedMarker:
        line.type === "numbered" || (line.type === "todo" && Boolean(line.numberStyle))
          ? formatOrderedMarker(orderedMap.get(line.id) ?? 1, line.numberStyle || rootNumStyle)
          : undefined,
      children: []
    };
    while (stack.length > 0 && stack[stack.length - 1].depth >= depth) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].children.push(node);
    }
    stack.push(node);
  }
  return roots;
}

function collectExpandableNodeKeys(taskId: string, nodes: OutlineTreeNode[], out: string[]): void {
  for (const n of nodes) {
    if (n.children.length > 0) {
      out.push(`${taskId}:${n.line.id}`);
      collectExpandableNodeKeys(taskId, n.children, out);
    }
  }
}

function nodeMatchesQuery(node: OutlineTreeNode, q: string): boolean {
  if (!q) return true;
  if (node.text.toLowerCase().includes(q)) return true;
  return node.children.some((c) => nodeMatchesQuery(c, q));
}

export const TopicHoverDrawer: React.FC<TopicHoverDrawerProps> = ({
  topic,
  childTasks,
  categoryActivity,
  activePageTab,
  anchorLeftPx,
  settings,
  bgIsLight,
  onMouseEnter,
  onMouseLeave,
  onSelectTopicOverview,
  onSelectTask,
  onCreateTaskInTopic,
  onTaskContextMenu
}) => {
  const [query, setQuery] = useState("");
  // Default strictly collapsed: only shows Level-1 direct Long-Term Tasks when opened!
  const [expandedTasks, setExpandedTasks] = useState<Record<string, boolean>>({});
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});
  const [allExpanded, setAllExpanded] = useState(false);

  // Reset collapse state cleanly whenever hovering a different Topic
  useEffect(() => {
    setQuery("");
    setExpandedTasks({});
    setExpandedNodes({});
    setAllExpanded(false);
  }, [topic.id]);

  const stripeColor = resolveTopicColor(topic, settings.headerColor);
  const surfaceBg = bgIsLight ? "rgba(252,251,247,0.97)" : "rgba(23,26,30,0.97)";
  const surfaceText = bgIsLight ? "#1f2328" : "#f0f2f5";
  const borderColor = bgIsLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.14)";
  const subtleBg = bgIsLight ? "rgba(0,0,0,0.04)" : "rgba(255,255,255,0.06)";
  const guideColor = hexToRgba(stripeColor, bgIsLight ? 0.36 : 0.44);
  const runningAmber = bgIsLight ? "#b86e0c" : "#f0ad4e";
  const doneGreen = bgIsLight ? "#2d7d53" : "#5cc982";

  const taskTrees = useMemo(() => {
    const map = new Map<string, OutlineTreeNode[]>();
    for (const task of childTasks) {
      map.set(task.id, buildLineTree(task));
    }
    return map;
  }, [childTasks]);

  const handleToggleAll = () => {
    if (!allExpanded) {
      const nextTasks: Record<string, boolean> = {};
      const nextNodes: Record<string, boolean> = {};
      for (const task of childTasks) {
        const roots = taskTrees.get(task.id) || [];
        if (roots.length > 0) {
          nextTasks[task.id] = true;
          const keys: string[] = [];
          collectExpandableNodeKeys(task.id, roots, keys);
          keys.forEach((k) => {
            nextNodes[k] = true;
          });
        }
      }
      setExpandedTasks(nextTasks);
      setExpandedNodes(nextNodes);
      setAllExpanded(true);
    } else {
      setExpandedTasks({});
      setExpandedNodes({});
      setAllExpanded(false);
    }
  };

  const q = query.trim().toLowerCase();

  const filteredTasks = useMemo(() => {
    if (!q) return childTasks;
    return childTasks.filter((task) => {
      if ((task.title || "").toLowerCase().includes(q)) return true;
      const roots = taskTrees.get(task.id) || [];
      return roots.some((n) => nodeMatchesQuery(n, q));
    });
  }, [childTasks, taskTrees, q]);

  const renderOutlineBranch = (
    taskId: string,
    nodes: OutlineTreeNode[],
    ancestorContinues: boolean[]
  ): React.ReactNode => {
    const visible = q ? nodes.filter((n) => nodeMatchesQuery(n, q)) : nodes;
    return visible.map((node, idx) => {
      const isLast = idx === visible.length - 1;
      const hasKids = node.children.length > 0;
      const nodeKey = `${taskId}:${node.line.id}`;
      const isOpen = q ? true : Boolean(expandedNodes[nodeKey]);
      const isDone = node.line.type === "todo" && node.line.done;
      const isDoing = node.line.type === "todo" && !node.line.done && node.line.doing;

      return (
        <React.Fragment key={node.line.id}>
          <div className="flex items-stretch min-h-[24px] rounded-md hover:bg-current/[0.06] transition-colors">
            {ancestorContinues.map((cont, d) => (
              <span key={d} className="w-4 shrink-0 self-stretch relative inline-block">
                {cont && (
                  <span
                    className="absolute left-[7px] top-0 bottom-0 w-px"
                    style={{ backgroundColor: guideColor }}
                  />
                )}
              </span>
            ))}
            <span className="w-4 shrink-0 self-stretch relative inline-block">
              <span
                className={`absolute left-[7px] top-0 ${isLast ? "h-[52%]" : "bottom-0"} w-px`}
                style={{ backgroundColor: guideColor }}
              />
              <span
                className="absolute left-[7px] top-[50%] w-2.5 h-px"
                style={{ backgroundColor: guideColor }}
              />
            </span>
            <div className="flex-1 min-w-0 flex items-center gap-1 pr-1.5 py-0.5">
              {hasKids ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedNodes((prev) => ({ ...prev, [nodeKey]: !prev[nodeKey] }));
                  }}
                  title={isOpen ? "收起下一级" : "展开下一级"}
                  className="w-4 h-4 shrink-0 flex items-center justify-center rounded hover:bg-current/12 opacity-65 hover:opacity-100 cursor-pointer text-[0.625rem]"
                >
                  {isOpen ? "▾" : "▸"}
                </button>
              ) : (
                <span className="w-1 shrink-0" />
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectTask(taskId, node.line.id);
                }}
                title={`${node.text}\n（点击跳转到该长任务并定位此行）`}
                className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
              >
                {node.orderedMarker ? (
                  <span
                    className="font-semibold tabular-nums shrink-0 text-[0.6875rem]"
                    style={{ color: stripeColor }}
                  >
                    {node.orderedMarker}
                  </span>
                ) : node.line.type === "todo" ? (
                  <span
                    className="shrink-0 text-[0.6875rem] leading-none"
                    style={{
                      color: isDone ? doneGreen : isDoing ? runningAmber : undefined,
                      opacity: !isDone && !isDoing ? 0.55 : 1
                    }}
                  >
                    {isDone ? "☑" : isDoing ? "◐" : "☐"}
                  </span>
                ) : (
                  <span className="opacity-45 shrink-0">•</span>
                )}
                <span
                  className={`truncate text-[0.71875rem] ${
                    isDone ? "opacity-60" : node.orderedMarker ? "font-medium" : "opacity-88"
                  }`}
                >
                  {node.text}
                </span>
              </button>
            </div>
          </div>
          {hasKids && isOpen && renderOutlineBranch(taskId, node.children, [...ancestorContinues, !isLast])}
        </React.Fragment>
      );
    });
  };

  const hasAnyExpandable = childTasks.some((t) => (taskTrees.get(t.id) || []).length > 0);

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{
        left: `${Math.max(8, anchorLeftPx)}px`,
        backgroundColor: surfaceBg,
        color: surfaceText,
        borderColor
      }}
      className="absolute top-full z-[70] w-[22.25rem] max-w-[calc(100vw-16px)] rounded-b-xl rounded-tr-xl border shadow-2xl backdrop-blur-md p-2 font-ui text-[0.75rem] select-none"
    >
      {/* Drawer Header */}
      <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-current/10">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-[3px] h-4 rounded-full shrink-0"
            style={{ backgroundColor: stripeColor }}
          />
          <span className="font-semibold truncate">{topic.title || "未命名课题"}</span>
          <span className="text-[0.65625rem] opacity-55 shrink-0">({childTasks.length} 个长任务)</span>
        </div>
        <button
          type="button"
          onClick={() => onSelectTopicOverview(topic.id)}
          className="px-2 py-0.5 rounded-md border border-current/15 text-[0.6875rem] opacity-85 hover:opacity-100 hover:bg-current/10 cursor-pointer shrink-0"
        >
          ◈ 课题总览
        </button>
      </div>

      {/* Filter + One-Click Expand All / Collapse All Toggle */}
      <div className="flex items-center gap-1.5 mb-1.5">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="筛选长任务或内部待办…"
          style={{ backgroundColor: subtleBg, borderColor }}
          className="flex-1 min-w-0 px-2 py-1 rounded-md border text-[0.71875rem] outline-none focus:border-current/40"
        />
        {hasAnyExpandable && (
          <button
            type="button"
            onClick={handleToggleAll}
            title={allExpanded ? "再次点击收回所有展开的长任务树" : "点击展开所有长任务及其 10 级待办大纲"}
            className="px-2 py-1 rounded-md border border-current/15 text-[0.6875rem] cursor-pointer shrink-0 transition-colors hover:bg-current/10"
            style={
              allExpanded
                ? {
                    borderColor: hexToRgba(stripeColor, 0.55),
                    backgroundColor: hexToRgba(stripeColor, bgIsLight ? 0.12 : 0.2),
                    fontWeight: 600
                  }
                : undefined
            }
          >
            {allExpanded ? "全收起" : "全展开"}
          </button>
        )}
      </div>

      {/* Category-Grouped First-Layer Long-Term Tasks Tree */}
      <div className="max-h-[20rem] overflow-y-auto fine-scroll pr-0.5 space-y-1">
        {filteredTasks.length === 0 ? (
          <div className="py-4 text-center text-[0.71875rem] opacity-55">
            {childTasks.length === 0 ? "该课题下暂无长任务，可点击下方新建或右键已有长任务归入" : "未找到匹配内容"}
          </div>
        ) : (
          (() => {
            const layout = settings.topicQueueLayouts?.[topic.id];
            const cardColors = layout?.cardColors || {};
            const filteredIds = new Set(filteredTasks.map((t) => t.id));
            const lanes = resolveEffectiveTopicQueues(childTasks, layout, stripeColor, categoryActivity)
              .map((lane) => ({
                ...lane,
                visible: lane.tasks.filter((t) => filteredIds.has(t.id))
              }))
              .filter((lane) => lane.visible.length > 0);
            const showGroupHeaders = lanes.length > 1;

            return lanes.map((lane) => (
              <div key={lane.id} className="space-y-0.5">
                {showGroupHeaders && (
                  <div className="flex items-center gap-1.5 px-1.5 pt-1 pb-0.5 text-[0.65625rem] font-semibold opacity-70">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: lane.color }}
                    />
                    <span className="truncate">{getQueueDisplayName(lane).name}</span>
                    <span className="opacity-65 tabular-nums">{lane.visible.length}</span>
                  </div>
                )}
                {lane.visible.map((task, tIdx) => {
                  const stats = computeProjectStats(task.lines);
                  const roots = taskTrees.get(task.id) || [];
                  const hasOutline = roots.length > 0;
                  const isExpanded = q
                    ? roots.some((n) => nodeMatchesQuery(n, q))
                    : Boolean(expandedTasks[task.id]);
                  const isCurrent = activePageTab === task.id;
                  const isLastTask = tIdx === lane.visible.length - 1;
                  const itemAccent = cardColors[task.id] || lane.color || stripeColor;

                  return (
                    <div key={task.id}>
                      <div
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onTaskContextMenu(e, task.id);
                        }}
                        className={`flex items-stretch min-h-[1.75rem] rounded-md transition-colors ${
                          isCurrent ? "font-semibold" : "hover:bg-current/[0.06]"
                        }`}
                        style={
                          isCurrent
                            ? { backgroundColor: hexToRgba(itemAccent, bgIsLight ? 0.13 : 0.22) }
                            : undefined
                        }
                      >
                        {/* Root branch guide connecting Category/Topic -> Task */}
                        <span className="w-4 shrink-0 self-stretch relative inline-block">
                          <span
                            className={`absolute left-[7px] top-0 ${isLastTask && !isExpanded ? "h-[52%]" : "bottom-0"} w-px`}
                            style={{ backgroundColor: hexToRgba(itemAccent, bgIsLight ? 0.36 : 0.44) }}
                          />
                          <span
                            className="absolute left-[7px] top-[50%] w-2.5 h-px"
                            style={{ backgroundColor: hexToRgba(itemAccent, bgIsLight ? 0.36 : 0.44) }}
                          />
                        </span>

                        <div className="flex-1 min-w-0 flex items-center gap-1 pr-1.5 py-0.5">
                          {hasOutline ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedTasks((prev) => {
                                  const next = { ...prev, [task.id]: !prev[task.id] };
                                  const anyOpen = Object.values(next).some(Boolean);
                                  if (!anyOpen) setAllExpanded(false);
                                  return next;
                                });
                              }}
                              title={isExpanded ? "收起此长任务的待办大纲" : "展开查看此长任务的待办大纲"}
                              className="w-4 h-4 shrink-0 flex items-center justify-center rounded hover:bg-current/15 opacity-70 hover:opacity-100 cursor-pointer text-[0.65625rem]"
                            >
                              {isExpanded ? "▾" : "▸"}
                            </button>
                          ) : (
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0 ml-1 mr-1"
                              style={{ backgroundColor: itemAccent, opacity: 0.65 }}
                            />
                          )}

                          <button
                            type="button"
                            onClick={() => onSelectTask(task.id)}
                            title={`${task.title}（已完成 ${stats.doneCount}/${stats.totalTodos} · 点击进入长任务详情 · 右键更多操作）`}
                            className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer"
                          >
                            <span className="truncate">{task.title || "未命名长任务"}</span>
                            <span className="inline-flex items-center gap-1.5 shrink-0">
                              {stats.doingCount > 0 && (
                                <span
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: runningAmber }}
                                  title={`${stats.doingCount} 项推进中`}
                                />
                              )}
                              {stats.totalTodos > 0 && (
                                <>
                                  <span
                                    className="w-10 h-1 rounded-full overflow-hidden inline-block"
                                    style={{ backgroundColor: subtleBg }}
                                  >
                                    <span
                                      className="block h-full rounded-full transition-all"
                                      style={{
                                        width: `${stats.percent}%`,
                                        backgroundColor: stats.percent === 100 ? doneGreen : itemAccent
                                      }}
                                    />
                                  </span>
                                  <span className="tabular-nums text-[0.65625rem] opacity-65 w-7 text-right">
                                    {stats.percent}%
                                  </span>
                                </>
                              )}
                            </span>
                          </button>
                        </div>
                      </div>

                      {hasOutline && isExpanded && (
                        <div className="pl-1">
                          {renderOutlineBranch(task.id, roots, [!isLastTask])}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ));
          })()
        )}
      </div>

      {/* Footer Quick Action */}
      <div className="mt-1.5 pt-1.5 border-t border-current/10 flex items-center justify-between text-[0.6875rem]">
        <button
          type="button"
          onClick={() => onCreateTaskInTopic(topic.id)}
          className="px-2 py-0.5 rounded-md hover:bg-current/10 opacity-75 hover:opacity-100 cursor-pointer"
        >
          + 在本课题下新建长任务
        </button>
        <span className="text-[0.625rem] opacity-45">右键长任务可移出/改归属</span>
      </div>
    </div>
  );
};
