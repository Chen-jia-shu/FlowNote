import React, { useMemo, useState } from "react";
import type { AppSettings, NoteLine, ProjectTask } from "../types";
import type { DayProjectFootprintGroup } from "../projectFootprints";
import { isTopicProject, resolveTopicColor } from "../projectUtils";
import { DoneStamp } from "./DoneStamp";
import {
  OutlineFoldChevron,
  OutlineRowTreeGuides,
  computeOutlineTree,
  getMarkerLeftPx,
  resolveTreeThreadColor
} from "./OutlineTreeGuides";
import { TriStateCheckbox } from "./TriStateCheckbox";

interface DailyProjectFootprintCardProps {
  ymd: string;
  isToday: boolean;
  groups: DayProjectFootprintGroup[];
  allProjects?: Record<string, ProjectTask>;
  settings: AppSettings;
  bgIsLight: boolean;
  headerIsLight: boolean;
  cardCollapsed: boolean;
  /** Compact-by-default mode (v2.8.0): project groups stay collapsed until explicitly expanded in this map */
  expandedProjectMap?: Record<string, boolean>;
  /** Legacy fallback map when expandedProjectMap is not supplied */
  collapsedProjectMap?: Record<string, boolean>;
  onToggleCardCollapse: () => void;
  onToggleProjectGroupCollapse: (projectId: string) => void;
  onSetProjectGroupsCollapsed?: (projectIds: string[], collapsed: boolean) => void;
  onCycleProjectLine: (projectId: string, lineId: string) => void;
  onJumpToProject: (projectId: string, lineId?: string, focusNotes?: boolean) => void;
}

export const DailyProjectFootprintCard: React.FC<DailyProjectFootprintCardProps> = ({
  ymd,
  isToday,
  groups,
  allProjects = {},
  settings,
  bgIsLight,
  headerIsLight,
  cardCollapsed,
  expandedProjectMap,
  collapsedProjectMap = {},
  onToggleCardCollapse,
  onToggleProjectGroupCollapse,
  onSetProjectGroupsCollapsed,
  onCycleProjectLine,
  onJumpToProject
}) => {
  const [collapsedTreeNodes, setCollapsedTreeNodes] = useState<Record<string, boolean>>({});
  const [collapsedTopics, setCollapsedTopics] = useState<Record<string, boolean>>({});
  const [hoveredTreeRow, setHoveredTreeRow] = useState<{
    projectId: string;
    rowId: string;
  } | null>(null);
  const [hoveredTreeSpine, setHoveredTreeSpine] = useState<{
    projectId: string;
    ownerId: string;
  } | null>(null);

  const isCompactDefault = expandedProjectMap !== undefined;
  const isProjectFolded = (projectId: string) => {
    const k = `${ymd}:${projectId}`;
    return isCompactDefault ? !Boolean(expandedProjectMap[k]) : Boolean(collapsedProjectMap[k]);
  };

  const topicBuckets = useMemo(() => {
    const buckets: Array<{
      key: string;
      topic: ProjectTask | null;
      items: DayProjectFootprintGroup[];
    }> = [];
    const byTopicId = new Map<string, { key: string; topic: ProjectTask | null; items: DayProjectFootprintGroup[] }>();

    for (const g of groups) {
      const proj = allProjects[g.projectId];
      const parentTopic =
        proj && proj.kind !== "topic" && proj.topicId && isTopicProject(allProjects[proj.topicId])
          ? allProjects[proj.topicId]
          : proj && isTopicProject(proj)
            ? proj
            : null;
      if (parentTopic) {
        let bucket = byTopicId.get(parentTopic.id);
        if (!bucket) {
          bucket = { key: `topic:${parentTopic.id}`, topic: parentTopic, items: [] };
          byTopicId.set(parentTopic.id, bucket);
          buckets.push(bucket);
        }
        bucket.items.push(g);
      } else {
        buckets.push({ key: `solo:${g.projectId}`, topic: null, items: [g] });
      }
    }
    return buckets;
  }, [groups, allProjects]);

  if (groups.length === 0) return null;

  const accentText = resolveTreeThreadColor(settings.headerColor, bgIsLight);
  const treeStyle = settings.treeGuideStyle ?? "rounded";
  const amberText = bgIsLight ? "#b4690e" : "#f2b45a";
  const amberBg = bgIsLight ? "rgba(180, 105, 14, 0.11)" : "rgba(242, 180, 90, 0.15)";

  let totalDone = 0;
  let totalDoing = 0;
  let totalAdded = 0;
  let totalLogs = 0;
  let totalNotes = 0;
  for (const g of groups) {
    totalDone += g.doneCountToday;
    totalDoing += g.doingCountToday;
    totalAdded += g.addedCountToday;
    totalLogs += g.logsToday.length;
    if (g.noteUpdate) totalNotes += 1;
  }

  const statSegments: string[] = [`${groups.length} 项`];
  if (totalDone > 0) statSegments.push(`完成 ${totalDone}`);
  if (totalDoing > 0) statSegments.push(`推进中 ${totalDoing}`);
  if (totalAdded > 0) statSegments.push(`新增 ${totalAdded}`);
  if (totalLogs > 0) statSegments.push(`手记 ${totalLogs}`);
  if (totalNotes > 0 && totalDone === 0 && totalDoing === 0) {
    statSegments.push(`笔记更新 ${totalNotes}`);
  }

  const toggleNodeFold = (projectId: string, rowId: string) => {
    const key = `${ymd}:${projectId}:${rowId}`;
    setCollapsedTreeNodes((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderProjectGroupCard = (g: DayProjectFootprintGroup) => {
            const isGroupFolded = isProjectFolded(g.projectId);

            const groupMiniStats: string[] = [];
            if (g.doneCountToday > 0) groupMiniStats.push(`完 ${g.doneCountToday}`);
            if (g.doingCountToday > 0) groupMiniStats.push(`推进 ${g.doingCountToday}`);
            if (g.addedCountToday > 0) groupMiniStats.push(`新 ${g.addedCountToday}`);
            if (g.logsToday.length > 0) groupMiniStats.push(`手记 ${g.logsToday.length}`);
            if (g.noteUpdate && groupMiniStats.length === 0) groupMiniStats.push("笔记更新");

            // Concise 1-line summary hint when collapsed so users know at a glance what moved
            const leadSnippet = (() => {
              const firstChanged = g.treeRows.find((r) => !r.isContextParent && r.footprint);
              if (firstChanged) return firstChanged.text;
              if (g.logsToday.length > 0) return `手记：${g.logsToday[0].text}`;
              if (g.noteUpdate?.heading) return `笔记：${g.noteUpdate.heading}`;
              if (g.noteUpdate) return "任务笔记已更新";
              return "";
            })();

            const treeLines: NoteLine[] = g.treeRows.map((r) => r.treeNodeLine);
            const activeRowId =
              hoveredTreeRow?.projectId === g.projectId ? hoveredTreeRow.rowId : null;
            const activeSpineOwnerId =
              hoveredTreeSpine?.projectId === g.projectId ? hoveredTreeSpine.ownerId : null;

            const tree = computeOutlineTree(
              treeLines,
              (ln) => Boolean(collapsedTreeNodes[`${ymd}:${g.projectId}:${ln.id}`]),
              activeRowId,
              activeSpineOwnerId
            );

            const hasBodyRows =
              g.treeRows.length > 0 || g.logsToday.length > 0 || Boolean(g.noteUpdate);

            return (
              <div
                key={g.projectId}
                className={`rounded-lg border px-2 transition-colors ${isGroupFolded ? "py-1" : "py-1.5"}`}
                style={{
                  backgroundColor: bgIsLight
                    ? "rgba(255, 255, 255, 0.54)"
                    : "rgba(0, 0, 0, 0.22)",
                  borderColor: bgIsLight
                    ? "rgba(0, 0, 0, 0.075)"
                    : "rgba(255, 255, 255, 0.08)"
                }}
              >
                {/* Project Group Title Bar */}
                <div className="flex items-center justify-between gap-2 text-xs font-ui select-none">
                  <button
                    type="button"
                    onClick={() => onToggleProjectGroupCollapse(g.projectId)}
                    title={isGroupFolded ? "点击展开该长任务当日详细推进" : "收起为简明摘要"}
                    className="fn-footprint-title flex flex-wrap items-center gap-1.5 min-w-0 flex-1 cursor-pointer hover:opacity-90 text-left"
                  >
                    <span className="w-3 text-center opacity-60 text-[0.65625rem] shrink-0">
                      {isGroupFolded ? "▸" : "▾"}
                    </span>
                    <span className="font-semibold truncate min-w-0 max-w-[44%]">{g.projectTitle}</span>
                    <span className="text-[0.625rem] px-1.5 py-0.2 rounded bg-current/10 opacity-75 tabular-nums shrink-0">
                      {g.percent}%
                    </span>
                    {g.archived && (
                      <span className="text-[0.59375rem] px-1 rounded border border-current/20 opacity-55 shrink-0">
                        已归档
                      </span>
                    )}
                    {isGroupFolded && groupMiniStats.length > 0 && (
                      <span
                        className="text-[0.625rem] px-1.5 py-[0.5px] rounded-full tabular-nums shrink-0 font-medium"
                        style={{
                          backgroundColor: bgIsLight ? "rgba(0,0,0,0.05)" : "rgba(255,255,255,0.07)",
                          color: accentText
                        }}
                      >
                        {groupMiniStats.join(" · ")}
                      </span>
                    )}
                    {isGroupFolded && leadSnippet && (
                      <span className="text-[0.65625rem] opacity-55 truncate min-w-0 hidden sm:inline">
                        · {leadSnippet}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onJumpToProject(g.projectId)}
                    title={`切换到长任务「${g.projectTitle}」`}
                    className="text-[0.65625rem] opacity-55 hover:opacity-100 cursor-pointer shrink-0"
                  >
                    跳转 ↗
                  </button>
                </div>

                {/* Deduplicated Nested Tree Rows + Logs + Note Update */}
                {!isGroupFolded && hasBodyRows && (
                  <div
                    className="pt-1"
                    onMouseLeave={() => {
                      setHoveredTreeRow((cur) =>
                        cur?.projectId === g.projectId ? null : cur
                      );
                      setHoveredTreeSpine((cur) =>
                        cur?.projectId === g.projectId ? null : cur
                      );
                    }}
                  >
                    {g.treeRows.map((row, idx) => {
                      if (tree.hiddenIndices.has(idx)) return null;
                      const info = tree.rowInfoById.get(row.rowId);
                      const depth = info?.depth ?? row.indent;
                      const markerLeft = getMarkerLeftPx(depth);
                      const childStats = tree.parentStats.get(row.rowId);
                      const fp = row.footprint;

                      const isPureNumbered = Boolean(row.liveLine?.type === "numbered");
                      const isNumberedTodo = Boolean(
                        row.liveLine?.type === "todo" && row.orderedMarker
                      );
                      const isNumbered = isPureNumbered;
                      const canLiveCycle = Boolean(
                        !isPureNumbered && row.liveLine && row.liveLine.type === "todo" && row.lineId
                      );
                      const liveState = row.liveLine
                        ? row.liveLine.done
                          ? "done"
                          : row.liveLine.doing
                            ? "doing"
                            : "todo"
                        : null;
                      const laterProgressedToDone =
                        !isToday &&
                        fp !== undefined &&
                        fp.recordedState !== "done" &&
                        liveState === "done";
                      const laterProgressedToDoing =
                        !isToday &&
                        fp !== undefined &&
                        fp.recordedState === "todo" &&
                        liveState === "doing";

                      const displayBoxLine: NoteLine | null = isPureNumbered
                        ? null
                        : canLiveCycle
                          ? isToday || !fp
                            ? row.liveLine!
                            : {
                                ...row.liveLine!,
                                done: fp.recordedState === "done",
                                doing: fp.recordedState === "doing"
                              }
                          : !row.isContextParent && fp
                            ? row.treeNodeLine
                            : null;

                      return (
                        <div
                          key={row.rowId}
                          onMouseEnter={() =>
                            setHoveredTreeRow({ projectId: g.projectId, rowId: row.rowId })
                          }
                          className={`relative flex items-start justify-between gap-2 pr-1 py-[2px] rounded-md hover:bg-current/[0.045] transition-colors ${
                            info?.inHoveredSpineSubtree ? "bg-current/[0.03]" : ""
                          }`}
                          style={{ paddingLeft: `${markerLeft}px` }}
                        >
                          <OutlineRowTreeGuides
                            info={info}
                            styleMode={treeStyle}
                            threadColor={accentText}
                            bgIsLight={bgIsLight}
                            hoveredSpineOwnerId={activeSpineOwnerId}
                            onHoverSpineOwner={(ownerId) =>
                              setHoveredTreeSpine(
                                ownerId ? { projectId: g.projectId, ownerId } : null
                              )
                            }
                            onToggleCollapseById={(ownerId) =>
                              toggleNodeFold(g.projectId, ownerId)
                            }
                          />

                          <OutlineFoldChevron
                            depth={depth}
                            hasSubtasks={Boolean(info?.hasSubtasks)}
                            isCollapsed={Boolean(info?.isCollapsed)}
                            accentColor={accentText}
                            onToggle={() => toggleNodeFold(g.projectId, row.rowId)}
                          />

                          <div className="flex items-start gap-1.5 min-w-0 flex-1">
                            <span
                              className={`${
                                isPureNumbered
                                  ? "min-w-[18px] px-0.5"
                                  : isNumberedTodo
                                    ? "inline-flex items-center gap-1 shrink-0"
                                    : "w-[15px]"
                              } h-[1.52em] shrink-0 inline-flex items-center justify-center`}
                            >
                              {isPureNumbered ? (
                                <span
                                  className="text-[0.95em] font-semibold tabular-nums leading-none select-none"
                                  style={{ color: accentText }}
                                >
                                  {row.orderedMarker || "1."}
                                </span>
                              ) : displayBoxLine ? (
                                <>
                                  {isNumberedTodo && row.orderedMarker && (
                                    <span
                                      className="text-[0.92em] font-semibold tabular-nums leading-none select-none"
                                      style={{ color: accentText }}
                                    >
                                      {row.orderedMarker}
                                    </span>
                                  )}
                                  <TriStateCheckbox
                                    line={displayBoxLine}
                                    isChild={depth > 0}
                                    accentColor={settings.headerColor}
                                    accentIsLight={headerIsLight}
                                    bgIsLight={bgIsLight}
                                    onCycle={() => {
                                      if (canLiveCycle && row.lineId) {
                                        onCycleProjectLine(g.projectId, row.lineId);
                                      }
                                    }}
                                  />
                                </>
                              ) : (
                                <span className="w-[4.5px] h-[4.5px] rounded-full bg-current opacity-55" />
                              )}
                            </span>

                            <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <button
                                type="button"
                                onClick={() => onJumpToProject(g.projectId, row.lineId)}
                                title={
                                  fp?.currentLeafText
                                    ? `当时记录：「${row.text}」 · 当前已改为：「${fp.currentLeafText}」（点击定位原行）`
                                    : `点击定位到「${g.projectTitle}」中的原任务行`
                                }
                                className={`fn-outline-reading-text text-left min-w-0 text-[0.93em] leading-[1.52] cursor-pointer hover:underline decoration-current/30 underline-offset-2 break-words ${
                                  isNumbered ? "font-semibold" : info?.hasSubtasks && depth === 0 ? "font-medium" : ""
                                }`}
                              >
                                {row.text}
                              </button>

                              {info?.hasSubtasks && info.isCollapsed && childStats && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleNodeFold(g.projectId, row.rowId);
                                  }}
                                  className="text-[0.625rem] px-1.5 py-[0.5px] rounded-full border border-current/20 opacity-75 hover:opacity-100 cursor-pointer font-ui tabular-nums"
                                >
                                  ▸ {childStats.total} 子项
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Right Status / Seal Badge (only for nodes with net change on `ymd`) */}
                          {!row.isContextParent && fp && (
                            <div className="shrink-0 flex items-center gap-1 pt-[1px] font-ui select-none">
                              {fp.recordedState === "done" ? (
                                <span
                                  className="inline-flex items-center gap-1"
                                  title={
                                    fp.isFallbackTs
                                      ? `该任务缺少明确的完成时间，当前时间来自任务行更新时间（${fp.fullStamp}）`
                                      : undefined
                                  }
                                >
                                  <DoneStamp
                                    styleType={settings.doneStampStyle}
                                    colorKey={settings.doneStampColor}
                                    bgIsLight={bgIsLight}
                                    doneAt={fp.fullStamp}
                                    dayYmd={ymd}
                                    layout="merged"
                                    animate={false}
                                  />
                                  {fp.isFallbackTs && (
                                    <span className="text-[0.59375rem] px-1 py-[0.5px] rounded border border-current/20 opacity-65">
                                      更新推算
                                    </span>
                                  )}
                                </span>
                              ) : fp.recordedState === "doing" ? (
                                <span
                                  title={
                                    fp.isFallbackTs
                                      ? `缺少明确的开始推进时间，当前显示的是任务行${
                                          fp.tsSource === "updated" ? "更新时间" : "创建时间"
                                        }（${fp.fullStamp}），并非作业实际启动时间`
                                      : `推进记录时间：${fp.fullStamp}`
                                  }
                                  className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded text-[0.625rem] font-medium tabular-nums"
                                  style={{ color: amberText, backgroundColor: amberBg }}
                                >
                                  <span>
                                    ◐ 推进中
                                    {fp.timeHHMM
                                      ? fp.isFallbackTs
                                        ? ` ${fp.timeHHMM} ${fp.tsSource === "updated" ? "更新" : "创建"}`
                                        : ` ${fp.timeHHMM}`
                                      : ""}
                                  </span>
                                  {laterProgressedToDone && (
                                    <span className="opacity-75">· 现已完</span>
                                  )}
                                </span>
                              ) : (
                                <span
                                  title={
                                    fp.isReentered && fp.originalCreatedAt
                                      ? `原创建于 ${fp.originalCreatedAt}，当日重新纳入`
                                      : `记录时间：${fp.fullStamp}`
                                  }
                                  className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded text-[0.625rem] border border-current/15 opacity-70 tabular-nums"
                                >
                                  <span>
                                    {fp.isReentered ? "↺ 重纳" : "＋ 新增"}
                                    {fp.timeHHMM ? ` ${fp.timeHHMM}` : ""}
                                  </span>
                                  {laterProgressedToDone ? (
                                    <span className="opacity-80">· 现已完</span>
                                  ) : laterProgressedToDoing ? (
                                    <span className="opacity-80">· 现推进中</span>
                                  ) : null}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Progress Journal Entries & Project Notes Update Footer */}
                    {(g.logsToday.length > 0 || g.noteUpdate) && (
                      <div
                        className={`space-y-0.5 ${
                          g.treeRows.length > 0
                            ? "mt-1 pt-1 border-t border-dashed border-current/10"
                            : ""
                        }`}
                      >
                        {g.logsToday.map((lg) => (
                          <div
                            key={lg.id}
                            onClick={() => onJumpToProject(g.projectId)}
                            title="点击进入长任务查看完整进展手记"
                            className="flex items-start justify-between gap-2 pl-[15px] pr-1 py-[2px] rounded-md hover:bg-current/[0.045] cursor-pointer text-[0.88em]"
                          >
                            <div className="min-w-0 flex-1 break-words">
                              <span className="font-ui text-[0.65625rem] opacity-70 mr-1 tabular-nums">
                                📝 手记{lg.timeHHMM ? ` ${lg.timeHHMM}` : ""}：
                              </span>
                              <span>{lg.text}</span>
                            </div>
                          </div>
                        ))}

                        {g.noteUpdate && (
                          <div
                            onClick={() => onJumpToProject(g.projectId, undefined, true)}
                            title="点击直达该长任务的「任务笔记」区域"
                            className="flex items-center justify-between gap-2 pl-[15px] pr-1 py-[2px] rounded-md hover:bg-current/[0.045] cursor-pointer text-[0.6875rem] font-ui opacity-90 hover:opacity-100"
                          >
                            <span className="truncate">
                              📄 任务笔记已更新
                              {g.noteUpdate.heading ? `：${g.noteUpdate.heading}` : ""}
                            </span>
                            <span className="text-[0.625rem] opacity-65 shrink-0 tabular-nums">
                              {g.noteUpdate.timeHHMM ? `${g.noteUpdate.timeHHMM} · ` : ""}看笔记 ↗
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
  };

  const collapsibleTopicKeys = topicBuckets
    .filter((b) => Boolean(b.topic && !(b.items.length === 1 && b.items[0].projectId === b.topic.id)))
    .map((b) => `${ymd}:${b.key}`);
  const allTopicsCollapsed =
    collapsibleTopicKeys.length > 0 &&
    collapsibleTopicKeys.every((k) => Boolean(collapsedTopics[k]));

  const allProjectIds = groups.map((g) => g.projectId);
  const allProjectsCollapsed =
    allProjectIds.length > 0 &&
    allProjectIds.every((pid) => isProjectFolded(pid));

  const setProjectsCollapsed = (projectIds: string[], collapsed: boolean) => {
    if (onSetProjectGroupsCollapsed) {
      onSetProjectGroupsCollapsed(projectIds, collapsed);
      return;
    }
    for (const pid of projectIds) {
      const isCur = isProjectFolded(pid);
      if (isCur !== collapsed) onToggleProjectGroupCollapse(pid);
    }
  };

  return (
    <div className="space-y-2 py-0.5">
      {/* Top Module Header (clean flat section header without heavy colored outer box) */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] font-ui select-none">
        <button
          type="button"
          onClick={onToggleCardCollapse}
          title={cardCollapsed ? "展开长任务推进明细" : "收起长任务推进明细"}
          className="flex items-center gap-1.5 min-w-0 cursor-pointer hover:opacity-85 text-left"
        >
          <span className="opacity-65 text-[0.65625rem]">{cardCollapsed ? "▸" : "▾"}</span>
          <span className="font-semibold shrink-0" style={{ color: accentText }}>
            ◈ {isToday ? "长任务今日推进" : "长任务当日推进"}
          </span>
          <span className="opacity-60 tabular-nums truncate">
            {statSegments.join(" · ")}
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          {!cardCollapsed && collapsibleTopicKeys.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const nextVal = !allTopicsCollapsed;
                setCollapsedTopics((prev) => {
                  const next = { ...prev };
                  for (const k of collapsibleTopicKeys) {
                    if (nextVal) next[k] = true;
                    else delete next[k];
                  }
                  return next;
                });
              }}
              title={allTopicsCollapsed ? "一键展开当天所有课题分组" : "一键折叠当天所有课题分组"}
              className="text-[0.625rem] px-1.5 py-0.5 rounded-md opacity-65 hover:opacity-100 hover:bg-current/8 cursor-pointer transition-opacity"
            >
              {allTopicsCollapsed ? "▾ 展开课题" : "▸ 折叠课题"}
            </button>
          )}
          {!cardCollapsed && allProjectIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const nextVal = !allProjectsCollapsed;
                if (!nextVal && collapsibleTopicKeys.length > 0) {
                  setCollapsedTopics((prev) => {
                    const next = { ...prev };
                    for (const k of collapsibleTopicKeys) delete next[k];
                    return next;
                  });
                }
                setProjectsCollapsed(allProjectIds, nextVal);
              }}
              title={
                allProjectsCollapsed
                  ? "一键展开当天所有课题内的长任务明细"
                  : "一键折叠当天所有课题内的长任务明细"
              }
              className="text-[0.625rem] px-1.5 py-0.5 rounded-md opacity-65 hover:opacity-100 hover:bg-current/8 cursor-pointer transition-opacity"
            >
              {allProjectsCollapsed ? "▾ 展开全部明细" : "▸ 折叠全部明细"}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleCardCollapse}
            className="text-[0.625rem] opacity-50 hover:opacity-90 cursor-pointer shrink-0"
          >
            {cardCollapsed ? "展开" : "收起"}
          </button>
        </div>
      </div>

      {/* Topic-Grouped & Standalone Project Cards (single clean card layer) */}
      {!cardCollapsed && (
        <div className="space-y-2">
          {topicBuckets.map((bucket) => {
            if (!bucket.topic) {
              return renderProjectGroupCard(bucket.items[0]);
            }
            const tp = bucket.topic;
            const stripeColor = resolveTopicColor(tp, settings.headerColor);
            const isOnlySelf = bucket.items.length === 1 && bucket.items[0].projectId === tp.id;
            if (isOnlySelf) {
              return (
                <div key={bucket.key} className="relative pl-2.5">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-0 top-1 bottom-1 w-[2.5px] rounded-full"
                    style={{ backgroundColor: stripeColor }}
                  />
                  {renderProjectGroupCard(bucket.items[0])}
                </div>
              );
            }
            const topicFoldKey = `${ymd}:${bucket.key}`;
            const isTopicFolded = Boolean(collapsedTopics[topicFoldKey]);
            const bucketProjectIds = bucket.items.map((g) => g.projectId);
            const bucketTasksAllFolded = bucketProjectIds.every((pid) => isProjectFolded(pid));

            let tpDone = 0;
            let tpDoing = 0;
            let tpAdded = 0;
            for (const g of bucket.items) {
              tpDone += g.doneCountToday;
              tpDoing += g.doingCountToday;
              tpAdded += g.addedCountToday;
            }
            const tpMiniStats: string[] = [];
            if (tpDone > 0) tpMiniStats.push(`完 ${tpDone}`);
            if (tpDoing > 0) tpMiniStats.push(`ing ${tpDoing}`);
            if (tpAdded > 0) tpMiniStats.push(`新 ${tpAdded}`);

            return (
              <div
                key={bucket.key}
                className="relative pl-3 py-0.5 space-y-1.5"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 top-1 bottom-1 w-[2.5px] rounded-full"
                  style={{ backgroundColor: stripeColor }}
                />
                <div className="pl-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 font-ui text-[0.6875rem] select-none">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedTopics((prev) => ({
                        ...prev,
                        [topicFoldKey]: !prev[topicFoldKey]
                      }))
                    }
                    title={isTopicFolded ? `展开课题「${tp.title}」` : `折叠课题「${tp.title}」`}
                    className="inline-flex items-center gap-1.5 min-w-0 max-w-full overflow-hidden font-semibold hover:opacity-85 cursor-pointer text-left"
                  >
                    <span className="w-3 text-center opacity-60 text-[0.65625rem] shrink-0">
                      {isTopicFolded ? "▸" : "▾"}
                    </span>
                    <span className="truncate">{tp.title || "未命名课题"}</span>
                    <span className="text-[0.625rem] font-normal opacity-60 shrink-0 whitespace-nowrap">
                      · 推进 {bucket.items.length} 个长任务
                    </span>
                    {isTopicFolded && tpMiniStats.length > 0 && (
                      <span className="text-[0.625rem] font-normal opacity-55 tabular-nums shrink-0">
                        ({tpMiniStats.join(" · ")})
                      </span>
                    )}
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isTopicFolded && (
                      <button
                        type="button"
                        onClick={() => setProjectsCollapsed(bucketProjectIds, !bucketTasksAllFolded)}
                        title={
                          bucketTasksAllFolded
                            ? `一键展开「${tp.title}」内全部 ${bucket.items.length} 个长任务`
                            : `一键折叠「${tp.title}」内全部 ${bucket.items.length} 个长任务`
                        }
                        className="text-[0.625rem] px-1.5 py-0.5 rounded border border-current/15 opacity-70 hover:opacity-100 hover:bg-current/10 cursor-pointer transition-opacity"
                      >
                        {bucketTasksAllFolded ? "▾ 展开长任务" : "▸ 折叠长任务"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onJumpToProject(tp.id)}
                      title={`点击进入「${tp.title}」课题总览页`}
                      className="text-[0.625rem] opacity-55 hover:opacity-100 cursor-pointer shrink-0"
                    >
                      课题总览 ↗
                    </button>
                  </div>
                </div>
                {!isTopicFolded && (
                  <div className="pl-1 space-y-1.5">
                    {bucket.items.map((g) => renderProjectGroupCard(g))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};


