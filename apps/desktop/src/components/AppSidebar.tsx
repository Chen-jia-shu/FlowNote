import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ProjectBarSize, ProjectTask, SidebarWidthMode, TopicQueueLayout } from "../types";
import type { TopicActivityMap } from "../topicActivity";
import type { CuratedThemeTokens } from "../themes";
import { computeProjectStats, computeTopicAggregateStats, isTopicProject } from "../projectUtils";
import { shortMD } from "../utils";
import { getQueueDisplayName, moveCategoryTask, resolveEffectiveTopicQueues } from "../topicQueueUtils";
import { resolveSidebarWidthPx } from "../sidebarWidthUtils";

import { orderedSidebarTasks, pinRank, type PinRanks, type PinAction } from "../sidebarTaskOrder";
import { PinIcon } from "./Icons";

interface AppSidebarProps {
  pinnedRanks?: PinRanks;
  onPinChange?: (id: string, action: PinAction) => void;
  onOrderHint?: (hint:string)=>void;
  tokens: CuratedThemeTokens;
  activePageTab: string;
  todayYMD: string;
  sortedProjects: ProjectTask[];
  navSize?: ProjectBarSize;
  sidebarWidth?: SidebarWidthMode;
  sidebarWidthPx?: number;
  hierarchyMode?: "tree"|"split";
  onHierarchyMode?: (mode:"tree"|"split")=>void;
  statusText?: string;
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
  onReorderTopProject?: (sourceId: string, targetId: string, position: "before" | "after") => void;
}

interface SidebarPointerDrag {
  kind: "child" | "top";
  topicId?: string;
  taskId: string;
  title: string;
  color: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
}

interface SidebarDropTarget {
  kind: "child" | "lane" | "top";
  targetId: string;
  laneId?: string;
  position: "before" | "after";
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  tokens,
  activePageTab,
  todayYMD,
  sortedProjects,
  navSize = "sm",
  sidebarWidth = "normal",
  sidebarWidthPx,
  hierarchyMode="tree",
  onHierarchyMode,
  statusText = "已保存",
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
  onReorderTopicTask,
  onReorderTopProject,
  pinnedRanks, onPinChange, onOrderHint
}) => {
  const paneRef=useRef<HTMLElement>(null);
  const previousPositions=useRef<{id:string; tops:Map<string,number>; focus:"open"|"pin"|null}|null>(null);
  const rememberOrder=(id:string)=>{
    if(!paneRef.current)return;
    const rows=paneRef.current.querySelectorAll<HTMLElement>("[data-sb-child-id]");
    const active=document.activeElement as HTMLElement|null;
    const focused=active?.closest<HTMLElement>("[data-sb-child-id]")?.dataset.sbChildId===id;
    previousPositions.current={id,tops:new Map(Array.from(rows,row=>[row.dataset.sbChildId!,row.getBoundingClientRect().top])),
      focus:focused?(active?.hasAttribute("data-sb-pin")?"pin":"open"):null};
  };
  useLayoutEffect(()=>{
    const previous=previousPositions.current, pane=paneRef.current;
    if(!previous||!pane)return;
    previousPositions.current=null;
    const rows=pane.querySelectorAll<HTMLElement>("[data-sb-child-id]");
    const reduce=window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    for(const el of Array.from(rows)){
      const id=el.dataset.sbChildId!, top=previous.tops.get(id);
      if(top!==undefined && !reduce && typeof el.animate==="function"){
        const dy=top-el.getBoundingClientRect().top;
        if(Math.abs(dy)>1)el.animate([{transform:`translateY(${dy}px)`},{transform:"translateY(0)"}],
          {duration:180,easing:"cubic-bezier(.2,.8,.2,1)"});
      }
      if(id===previous.id && previous.focus){
        const wanted=el.querySelector<HTMLButtonElement>(previous.focus==="pin"?"[data-sb-pin]":"[data-sb-open]");
        if(wanted&&wanted!==document.activeElement)wanted.focus({preventScroll:true});
        el.scrollIntoView?.({block:"nearest",inline:"nearest"});
      }
    }
  },[activePageTab,recentTaskUsedAt,pinnedRanks]);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [pointerDrag, setPointerDrag] = useState<SidebarPointerDrag | null>(null);
  const [dropTarget, setDropTarget] = useState<SidebarDropTarget | null>(null);
  const justDraggedAtRef = useRef(0);
  const latestDataRef = useRef({
    sortedProjects,
    topicQueueLayouts,
    categoryActivity,
    sidebarTaskSortMode,
    recentTaskUsedAt,
    onReorderTopicTask,
    pinnedRanks, onOrderHint,
    onReorderTopProject,
    accent: tokens.accent
  });
  latestDataRef.current = {
    sortedProjects,
    topicQueueLayouts,
    categoryActivity,
    sidebarTaskSortMode,
    recentTaskUsedAt,
    onReorderTopicTask,
    pinnedRanks, onOrderHint,
    onReorderTopProject,
    accent: tokens.accent
  };
  const [collapsedTopics, setCollapsedTopics] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem("flownote:sidebar-collapsed-topics");
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [foldedLanes,setFoldedLanes]=useState<Record<string,boolean>>(()=>{
    try {return JSON.parse(localStorage.getItem("flownote:sidebar-folded-lanes")||"{}")||{};}catch{return {};}
  });
  const toggleLane=(key:string)=>setFoldedLanes(prev=>{const next={...prev,[key]:!prev[key]};try{localStorage.setItem("flownote:sidebar-folded-lanes",JSON.stringify(next));}catch{}return next;});
  const [splitTopic,setSplitTopic]=useState<string|null>(null);

  useEffect(() => {
    if (!pointerDrag) return;
    let currentDrag = pointerDrag;
    let currentDrop: SidebarDropTarget | null = null;
    let blocked=false;

    const hitTest = (cx: number, cy: number): SidebarDropTarget | null => {
      const els = document.elementsFromPoint(cx, cy);
      if (currentDrag.kind === "child") {
        for (const el of els) {
          if (!(el instanceof HTMLElement)) continue;
          const childEl = el.closest<HTMLElement>("[data-sb-child-id]");
          if (childEl) {
            const tId = childEl.dataset.sbChildTopic || "";
            const cId = childEl.dataset.sbChildId || "";
            const lId = childEl.dataset.sbChildLane || "";
            if (tId === currentDrag.topicId && cId && cId !== currentDrag.taskId) {
              if(pinRank(latestDataRef.current.pinnedRanks,cId))return null;
              const r = childEl.getBoundingClientRect();
              const pos: "before" | "after" = cy < r.top + r.height / 2 ? "before" : "after";
              return { kind: "child", targetId: cId, laneId: lId, position: pos };
            }
          }
          const laneEl = el.closest<HTMLElement>("[data-sb-lane-id]");
          if (laneEl) {
            const tId = laneEl.dataset.sbLaneTopic || "";
            const lId = laneEl.dataset.sbLaneId || "";
            if (tId === currentDrag.topicId && lId) {
              return { kind: "lane", targetId: lId, laneId: lId, position: "after" };
            }
          }
        }
        return null;
      }
      // Top-level topic / standalone long-term task
      for (const el of els) {
        if (!(el instanceof HTMLElement)) continue;
        const topEl = el.closest<HTMLElement>("[data-sb-top-id]");
        if (topEl) {
          const pId = topEl.dataset.sbTopId || "";
          if (pId && pId !== currentDrag.taskId) {
            const r = topEl.getBoundingClientRect();
            const pos: "before" | "after" = cy < r.top + r.height / 2 ? "before" : "after";
            return { kind: "top", targetId: pId, position: pos };
          }
        }
      }
      return null;
    };

    const onMove = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - currentDrag.startX, ev.clientY - currentDrag.startY);
      if (!currentDrag.active && dist < 5) return;
      const data=latestDataRef.current;
      if(currentDrag.kind==="child" && (data.sidebarTaskSortMode==="recent" || pinRank(data.pinnedRanks,currentDrag.taskId))){
        if(!blocked)data.onOrderHint?.(pinRank(data.pinnedRanks,currentDrag.taskId)?"置顶顺序可在右键菜单调整":"拖动排序请先切换为「手动固定」");
        blocked=true;
        return;
      }
      currentDrag = { ...currentDrag, x: ev.clientX, y: ev.clientY, active: true };
      setPointerDrag(currentDrag);
      currentDrop = hitTest(ev.clientX, ev.clientY);
      setDropTarget(currentDrop);
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if(blocked)justDraggedAtRef.current=Date.now();
      if (currentDrag.active && ev.type!=="pointercancel") {
        justDraggedAtRef.current = Date.now();
        const data = latestDataRef.current;
        if (currentDrag.kind === "child" && currentDrag.topicId && currentDrop && data.onReorderTopicTask && data.sidebarTaskSortMode!=="recent" && !pinRank(data.pinnedRanks,currentDrag.taskId)) {
          const activeList = data.sortedProjects.filter((p) => !p.archived);
          const topic = activeList.find((p) => p.id === currentDrag.topicId);
          if (topic) {
            const children = activeList.filter((c) => !isTopicProject(c) && c.topicId === topic.id);
            const baseLayout = data.topicQueueLayouts?.[topic.id];
            const lanes = resolveEffectiveTopicQueues(
              children,
              baseLayout,
              topic.color || data.accent,
              data.categoryActivity
            );
            const targetLaneId = currentDrop.laneId || "";
            const targetLane = lanes.find((l) => l.id === targetLaneId);
            if (targetLane) {
              let beforeId: string | null = null;
              if (currentDrop.kind === "child") {
                const remaining = targetLane.tasks.filter(t => t.id !== currentDrag.taskId && !pinRank(data.pinnedRanks,t.id));
                const idx = remaining.findIndex((t) => t.id === currentDrop!.targetId);
                if (idx >= 0) {
                  beforeId =
                    currentDrop.position === "before"
                      ? remaining[idx].id
                      : remaining[idx + 1]?.id ?? null;
                }
              }
              const nextLayout = moveCategoryTask(
                lanes,
                baseLayout,
                currentDrag.taskId,
                targetLaneId,
                beforeId,
                false
              );
              if (nextLayout) {
                data.onReorderTopicTask(topic.id, nextLayout);
              }
            }
          }
        } else if (currentDrag.kind === "top" && currentDrop?.kind === "top" && data.onReorderTopProject) {
          data.onReorderTopProject(currentDrag.taskId, currentDrop.targetId, currentDrop.position);
        }
      }
      setPointerDrag(null);
      setDropTarget(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [Boolean(pointerDrag)]);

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
  const activeEntry=activeProjects.find(p=>p.id===activePageTab);
  const selectedTopicId=activeEntry?(isTopicProject(activeEntry)?activeEntry.id:activeEntry.topicId):splitTopic;
  const splitProject=activeProjects.find(p=>p.id===selectedTopicId&&isTopicProject(p))||activeProjects.find(p=>isTopicProject(p));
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
    if (Date.now() - justDraggedAtRef.current < 260) return;
    onSelectTab(tab);
    onCloseDrawer?.();
  };

  useEffect(()=>{
    // Navigating from search or the Time Flow reveals the correct hierarchy without reordering.
    if(!activeEntry||isTopicProject(activeEntry)||!activeEntry.topicId)return;
    const topic=activeProjects.find(p=>p.id===activeEntry.topicId);
    if(!topic)return;
    setCollapsedTopics(prev=>prev[topic.id]?{...prev,[topic.id]:false}:prev);
    const children=activeProjects.filter(p=>!isTopicProject(p)&&p.topicId===topic.id);
    const lanes=resolveEffectiveTopicQueues(children,topicQueueLayouts?.[topic.id],topic.color||tokens.accent,categoryActivity);
    const lane=lanes.find(l=>l.tasks.some(t=>t.id===activeEntry.id));
    if(lane)setFoldedLanes(prev=>prev[topic.id+":"+lane.id]?{...prev,[topic.id+":"+lane.id]:false}:prev);
    setSplitTopic(topic.id);
  },[activePageTab]);
  const navItemStyle = (active: boolean): React.CSSProperties => ({
    backgroundColor: active ? tokens.accentSoft : "transparent",
    color: active ? tokens.accent : tokens.text,
    fontWeight: active ? 600 : 400
  });

  const resolvedWidthPx = resolveSidebarWidthPx(sidebarWidth, sidebarWidthPx);
  const coreTextClass =
    navSize === "lg" ? "text-[0.875rem]" : navSize === "md" ? "text-[0.8125rem]" : "text-[0.78125rem]";
  const itemPadClass =
    navSize === "lg" ? "px-2.5 py-2" : navSize === "md" ? "px-2.5 py-1.5" : "px-2.5 py-1.5";
  const topicTextClass =
    navSize === "lg" ? "text-[0.84375rem]" : navSize === "md" ? "text-[0.78125rem]" : "text-[0.75rem]";

  const renderChildren=(proj:ProjectTask,children:ProjectTask[],stripeColor:string)=>{
                    const layout = topicQueueLayouts?.[proj.id];
                    const lanes = resolveEffectiveTopicQueues(children, layout, stripeColor, categoryActivity);
                    const multi = lanes.length > 1;
                    const cardColors = layout?.cardColors || {};
                    return (
                      <div className="fn-sidebar-branches" style={{borderColor:tokens.border}}>
                        {lanes.map((lane) => {
                          if (multi && lane.tasks.length === 0) return null;
                          const laneKey=proj.id+":"+lane.id;
                          const laneCollapsed=Boolean(foldedLanes[laneKey]);
                          const isLaneHover =
                            pointerDrag?.active &&
                            dropTarget?.kind === "lane" &&
                            dropTarget.targetId === lane.id;
                          return (
                            <div key={lane.id} className="space-y-0.5">
                              {multi && (
                                <button type="button"
                                  aria-expanded={!laneCollapsed}
                                  aria-label={(laneCollapsed?"展开":"折叠")+getQueueDisplayName(lane).name}
                                  onClick={()=>toggleLane(laneKey)}
                                  data-sb-lane-id={lane.id}
                                  data-sb-lane-topic={proj.id}
                                  className="fn-sidebar-lane"
                                  style={{
                                    color: tokens.muted,
                                    ...(isLaneHover ? { backgroundColor: tokens.accentSoft, color: tokens.accent } : {})
                                  }}
                                >
                                  <span aria-hidden="true">{laneCollapsed?"▸":"▾"}</span><span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: lane.color }} />
                                  <span className="min-w-0 flex-1 text-left">{getQueueDisplayName(lane).name}</span><span className="fn-nav-count">{lane.tasks.length}</span>
                                </button>
                              )}
                              {(!multi||!laneCollapsed) && (() => {
                                const displayTasks=orderedSidebarTasks(lane.tasks,sidebarTaskSortMode,recentTaskUsedAt,pinnedRanks);
                                return displayTasks.map((child,index) => {
                                  const pinned=Boolean(pinRank(pinnedRanks,child.id));
                                  const divider=!pinned && index>0 && Boolean(pinRank(pinnedRanks,displayTasks[index-1].id));
                                  const cStats = computeProjectStats(child.lines);
                                  const cActive = activePageTab === child.id;
                                  const dot = cardColors[child.id] || (multi ? lane.color : null);
                                  const isDraggingChild =
                                    pointerDrag?.active &&
                                    pointerDrag.kind === "child" &&
                                    pointerDrag.taskId === child.id;
                                  const childDropPos =
                                    pointerDrag?.active &&
                                    dropTarget?.kind === "child" &&
                                    dropTarget.targetId === child.id
                                      ? dropTarget.position
                                      : null;
                                  return (
                                    <div
                                      key={child.id}
                                      data-sb-child-id={child.id} data-pinned={pinned} data-pin-divider={divider}
                                      data-sb-child-topic={proj.id}
                                      data-sb-child-lane={lane.id}
                                      onPointerDown={(e) => {
                                        if (e.button !== 0 || !onReorderTopicTask || (e.target as HTMLElement)?.closest("[data-sb-pin]")) return;
                                        e.stopPropagation();
                                        setPointerDrag({
                                          kind: "child",
                                          topicId: proj.id,
                                          taskId: child.id,
                                          title: child.title || "未命名",
                                          color: dot || stripeColor,
                                          startX: e.clientX,
                                          startY: e.clientY,
                                          x: e.clientX,
                                          y: e.clientY,
                                          active: false
                                        });
                                      }}
                                      onContextMenu={(e) => onContextMenuProject(e, child)}
                                      onClick={()=>{rememberOrder(child.id);selectAndClose(child.id);}}
                                      title={child.title||"未命名"}
                                      className={`fn-sidebar-child flex items-start justify-between gap-1.5 rounded-md cursor-pointer transition-colors hover:bg-current/5 ${
                                        isDraggingChild ? "opacity-40" : ""
                                      }`}
                                      style={{
                                        ...(cActive ? navItemStyle(true) : { color: tokens.muted }),
                                        ...(childDropPos === "before"
                                          ? { boxShadow: `inset 0 2px 0 0 ${tokens.accent}` }
                                          : childDropPos === "after"
                                            ? { boxShadow: `inset 0 -2px 0 0 ${tokens.accent}` }
                                            : {})
                                      }}
                                    >
                                      <button type="button" data-sb-open="" aria-current={cActive?"page":undefined}
                                        className="min-w-0 flex-1 text-left flex items-start justify-between gap-1 cursor-pointer">
                                        <span className="flex items-center gap-1.5 min-w-0">
                                          {dot && <span className="w-[3px] h-3 rounded-full shrink-0" style={{backgroundColor:dot,opacity:.85}}/>}
                                          <span className={"fn-nav-reading-text fn-sidebar-task-title "+(cActive?"fn-sidebar-title-active":"")}>{child.title||"未命名"}</span>
                                        </span>
                                        {cStats.totalTodos>0 && <span className="text-[0.625rem] tabular-nums opacity-70 shrink-0">{cStats.percent}%</span>}
                                      </button>
                                      {onPinChange && <button type="button" data-sb-pin="" aria-pressed={pinned}
                                        title={pinned?"取消置顶":"固定在本组顶部"} aria-label={(pinned?"取消置顶：":"固定在本组顶部：")+child.title}
                                        className="fn-sb-pin" style={{color:pinned?tokens.accent:tokens.muted}}
                                        onClick={(e)=>{e.stopPropagation();rememberOrder(child.id);onPinChange(child.id,pinned?"unpin":"pin");}}>
                                        <PinIcon size={12}/>
                                      </button>}
                                    </div>
                                  );
                                });
                              })()}
                            </div>
                          );
                        })}
                      </div>
                    );
                  };
  return (
    <aside
      ref={paneRef} data-fn-sidebar="true" data-hierarchy-mode={hierarchyMode} data-reading-region="nav"
      className="fn-sidebar-pane shrink-0 flex flex-col justify-between px-2 py-2 select-none font-ui h-full overflow-hidden"
      style={{ color: tokens.text, width: hierarchyMode==="split"?`calc(var(--fn-sidebar-w, ${resolvedWidthPx}px) + 9rem)`:`var(--fn-sidebar-w, ${resolvedWidthPx}px)` }}
    >
      <div className={hierarchyMode==="split"?"fn-sidebar-split flex-1 min-h-0":"flex-1 min-h-0 flex flex-col"}>
      <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto fine-scroll pr-0.5">
        {/* Core Views */}
        <div className={`space-y-0.5 ${coreTextClass}`}>
          <button
            type="button"
            onClick={() => selectAndClose("weekly")}
            className={`w-full flex items-center justify-between ${itemPadClass} rounded-lg cursor-pointer transition-colors hover:bg-current/5`}
            style={navItemStyle(activePageTab === "weekly")}
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className="opacity-80">◎</span>
              <span className="fn-nav-reading-text truncate">Time Flow</span>
            </span>
            <span className="text-[0.65625rem] tabular-nums opacity-70">今天</span>
          </button>

          <button
            type="button"
            onClick={() => selectAndClose("daily-notes")}
            className={`w-full flex items-center justify-between ${itemPadClass} rounded-lg cursor-pointer transition-colors hover:bg-current/5`}
            style={navItemStyle(activePageTab === "daily-notes")}
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className="opacity-80">✎</span>
              <span className="fn-nav-reading-text truncate">每日笔记</span>
            </span>
            <span className="text-[0.65625rem] tabular-nums opacity-60">{shortMD(todayYMD)}</span>
          </button>

          <button
            type="button"
            onClick={() => selectAndClose("timeline")}
            className={`w-full flex items-center justify-between ${itemPadClass} rounded-lg cursor-pointer transition-colors hover:bg-current/5`}
            style={navItemStyle(activePageTab === "timeline")}
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className="opacity-80">▤</span>
              <span className="fn-nav-reading-text truncate">时间线总览</span>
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
              <span className="flex items-center gap-2 min-w-0">
                <span className="opacity-80">✦</span>
                <span className="fn-nav-reading-text truncate">周期周报</span>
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
              {onHierarchyMode&&<button type="button" onClick={()=>onHierarchyMode(hierarchyMode==="split"?"tree":"split")} title={hierarchyMode==="split"?"一体树":"双层导航"} aria-label={hierarchyMode==="split"?"切换一体树":"切换双层导航"} className="px-1 text-[0.66rem] rounded hover:bg-current/10">{hierarchyMode==="split"?"▥":"▤"}</button>}
              {hierarchyMode!=="split"&&collapsibleTopicIds.length > 0 && (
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

              const isTopDragging =
                pointerDrag?.active && pointerDrag.kind === "top" && pointerDrag.taskId === proj.id;
              const topDropPos =
                pointerDrag?.active && dropTarget?.kind === "top" && dropTarget.targetId === proj.id
                  ? dropTarget.position
                  : null;

              return (
                <div key={proj.id} className="space-y-0.5">
                  <div
                    data-sb-top-id={proj.id}
                    onPointerDown={(e) => {
                      if (e.button !== 0 || !onReorderTopProject) return;
                      if ((e.target as HTMLElement | null)?.closest("button")) return;
                      setPointerDrag({
                        kind: "top",
                        taskId: proj.id,
                        title: proj.title || "未命名",
                        color: stripeColor,
                        startX: e.clientX,
                        startY: e.clientY,
                        x: e.clientX,
                        y: e.clientY,
                        active: false
                      });
                    }}
                    onContextMenu={(e) => onContextMenuProject(e, proj)}
                    role="button" tabIndex={0} aria-current={active?"page":undefined}
                    onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==="Enter"||e.key===" ")){e.preventDefault();setSplitTopic(proj.id);selectAndClose(proj.id);}}}
                    className={`fn-sidebar-topic group flex items-center gap-1 px-2 py-2 rounded-lg cursor-pointer transition-colors hover:bg-current/5 ${
                      isTopDragging ? "opacity-40" : ""
                    }`}
                    style={{
                      ...navItemStyle(active||(hierarchyMode==="split"&&splitProject?.id===proj.id)),
                      ...(topDropPos === "before"
                        ? { boxShadow: `inset 0 2px 0 0 ${tokens.accent}` }
                        : topDropPos === "after"
                          ? { boxShadow: `inset 0 -2px 0 0 ${tokens.accent}` }
                          : {})
                    }}
                    onClick={() => {setSplitTopic(proj.id);selectAndClose(proj.id);}}
                    title={proj.title||"未命名"}
                  >
                    {hierarchyMode!=="split"&&isTopic && children.length > 0 ? (
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        aria-label={(isCollapsed?"展开":"折叠")+proj.title}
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
                    <span className="fn-nav-reading-text fn-sidebar-topic-title min-w-0 flex-1">{proj.title || "未命名"}</span>
                    {stats.totalTodos > 0 && (
                      <span className="text-[0.625rem] tabular-nums opacity-65 shrink-0">
                        {stats.doneCount}/{stats.totalTodos}
                      </span>
                    )}
                  </div>

                  {hierarchyMode!=="split"&&isTopic&&!isCollapsed&&children.length>0&&renderChildren(proj,children,stripeColor)}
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
                        <span className="fn-nav-reading-text truncate block">{p.title}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {hierarchyMode==="split"&&splitProject&&<div className="fn-sidebar-detail fine-scroll" style={{borderColor:tokens.border}}>
        <div className="fn-sidebar-detail-title"><b>{splitProject.title}</b><span style={{color:tokens.muted}}>长任务</span></div>
        {renderChildren(splitProject,activeProjects.filter(c=>!isTopicProject(c)&&c.topicId===splitProject.id),splitProject.color||tokens.accent)}
      </div>}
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
          <span
            className="flex items-center gap-1.5 min-w-0 truncate"
            title={statusText}
            data-fn-sync-status="sidebar"
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{
                backgroundColor: statusText.includes("冲突")
                  ? "#d64545"
                  : statusText.includes("保存中")
                    ? "#d98218"
                    : "#22a559"
              }}
            />
            <span className="truncate">{statusText}</span>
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
      {pointerDrag?.active &&
        createPortal(
          <div
            className="fixed z-[140] pointer-events-none px-2.5 py-1 rounded-lg border shadow-xl text-[0.71875rem] font-ui font-medium flex items-center gap-1.5 max-w-[14rem]"
            style={{
              left: `${pointerDrag.x + 12}px`,
              top: `${pointerDrag.y - 14}px`,
              backgroundColor: tokens.shellBg,
              borderColor: tokens.accent,
              color: tokens.text
            }}
          >
            <span className="w-1.5 h-3 rounded-full shrink-0" style={{ backgroundColor: pointerDrag.color }} />
            <span className="truncate">{pointerDrag.title}</span>
          </div>,
          document.body
        )}
    </aside>
  );
};
