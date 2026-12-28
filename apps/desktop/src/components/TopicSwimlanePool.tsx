import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ProjectFootprintsMap, ProjectTask, TopicQueueLayout } from "../types";
import { computeProjectStats } from "../projectUtils";
import { ACTIVITY_RULES, getTopicActivity, type TopicActivityMap } from "../topicActivity";
import {
  DEFAULT_TOPIC_LANE_HEIGHT,
  MIN_TOPIC_LANE_HEIGHT,
  MAX_TOPIC_LANE_HEIGHT,
  LANE_GAP,
  MIN_LANE_WIDTH,
  MAX_LANE_WIDTH,
  TOPIC_QUEUE_PALETTE,
  clampLaneHeight,
  clampLaneWidth,
  getManualAssignments,
  getQueueDisplayName,
  moveCategoryTask,
  newActivityCategories,
  nextQueueColor,
  fitScaledWidths,
  resolveEffectiveTopicQueues,
  toPersistedLayout,
  topicQueueUid,
  type EffectiveTopicQueue
} from "../topicQueueUtils";
import { useCategoryDrag } from "./useCategoryDrag";
import { CategoryPopover } from "./CategoryPopover";
import "./TopicCategories.css";

type StatusFilter = "all" | "doing" | "todo" | "high";

interface CircularProgressRingProps {
  size: number;
  stroke: number;
  donePct: number;
  doingPct: number;
  color: string;
  doingColor: string;
  trackColor: string;
  showText?: boolean;
  textColor?: string;
}

export const CircularProgressRing: React.FC<CircularProgressRingProps> = ({
  size,
  stroke,
  donePct,
  doingPct,
  color,
  doingColor,
  trackColor,
  showText = true,
  textColor
}) => {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const done = Math.max(0, Math.min(100, donePct));
  const doing = Math.max(0, Math.min(100 - done, doingPct));
  const doneLen = (done / 100) * c;
  const doingLen = (doing / 100) * c;
  return (
    <span className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={trackColor} strokeWidth={stroke} />
        {doingLen > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={doingColor}
            strokeWidth={stroke}
            strokeDasharray={`${doingLen} ${c - doingLen}`}
            strokeDashoffset={-doneLen}
            opacity={0.85}
          />
        )}
        {doneLen > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap={done >= 100 ? "butt" : "round"}
            strokeDasharray={`${doneLen} ${c - doneLen}`}
          />
        )}
      </svg>
      {showText && (
        <span
          className="absolute inset-0 flex items-center justify-center tabular-nums font-semibold leading-none"
          style={{
            fontSize: Math.max(9, Math.round(size * 0.29)),
            letterSpacing: "-0.02em",
            color: textColor
          }}
        >
          {Math.round(done)}
          <span style={{ fontSize: "0.72em", opacity: 0.72 }}>%</span>
        </span>
      )}
    </span>
  );
};

interface TopicSwimlanePoolProps {
  topic: ProjectTask;
  childTasks: ProjectTask[];
  unassignedTasks: ProjectTask[];
  layout?: TopicQueueLayout;
  footprints?: ProjectFootprintsMap;
  todayYMD?: string;
  activity?: TopicActivityMap;
  bgIsLight: boolean;
  bgColor: string;
  textColor?: string | null;
  stripeAccent: string;
  progressGreen: string;
  runningAmber: string;
  uiScale?: number;
  stageExpanded?: boolean;
  onUpdateLayout?: (next: TopicQueueLayout) => void;
  onOpenProject?: (projectId: string) => void;
  onDetachChildTask?: (projectId: string) => void;
  onAssignTaskToTopic?: (taskId: string, topicId: string | null) => void;
  onCreateTaskInTopic?: (topicId: string, queueId?: string) => void;
}

type Menu = { kind: "move" | "manage" | "delete" | "attach" | "rules" | "organize"; id?: string; anchor: HTMLElement };
type Sizing = { id: string; origin: number; initial: number; value: number };

const TOPIC_HEIGHT = "__height";

const FILTERS: { id: StatusFilter; label: string; title: string }[] = [
  { id: "all", label: "全部", title: "显示所有进度" },
  { id: "doing", label: "推进中", title: "含正在推进的待办项" },
  { id: "todo", label: "待启动", title: "无已完成或推进中的待办项" },
  { id: "high", label: "高进度", title: "待办完成比例至少 60%" }
];

const ruleDesc = (q: EffectiveTopicQueue) =>
  q.activityRule ? ACTIVITY_RULES[q.activityRule].description : "自定义分类（清空名称可按内容自动命名）";

function parseUtcDay(ymd?: string | null): number | null {
  if (!ymd) return null;
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000;
}

function formatRelativeDay(lastDay: string | null | undefined, todayYMD?: string): string | null {
  if (!lastDay) return null;
  const target = parseUtcDay(lastDay);
  if (target === null) return null;
  const todayStr =
    todayYMD ||
    (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    })();
  const today = parseUtcDay(todayStr);
  if (today === null) return lastDay.slice(5).replace("-", ".");
  const diff = Math.round(today - target);
  if (diff <= 0) return "今天";
  if (diff === 1) return "昨天";
  if (diff <= 60) return `${diff}天前`;
  return lastDay.slice(5).replace("-", ".");
}

export const TopicSwimlanePool: React.FC<TopicSwimlanePoolProps> = ({
  topic,
  childTasks,
  unassignedTasks,
  layout,
  footprints,
  todayYMD,
  activity: givenActivity,
  bgIsLight,
  bgColor,
  textColor,
  stripeAccent,
  progressGreen,
  runningAmber,
  uiScale = 1,
  stageExpanded = false,
  onUpdateLayout,
  onOpenProject,
  onDetachChildTask,
  onCreateTaskInTopic,
  onAssignTaskToTopic
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [menu, setMenu] = useState<Menu | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(TOPIC_QUEUE_PALETTE[3]);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [notice, setNotice] = useState("");
  const [available, setAvailable] = useState(0);
  const [boardWidth, setBoardWidth] = useState(0);
  const [live, setLive] = useState<Sizing | null>(null);
  const sizing = useRef<Sizing | null>(null);
  const boardRootRef = useRef<HTMLElement>(null);

  const editable = Boolean(onUpdateLayout);
  const activity = useMemo(
    () => givenActivity ?? getTopicActivity(childTasks, footprints, todayYMD),
    [childTasks, footprints, todayYMD, givenActivity]
  );
  const queues = useMemo(
    () => resolveEffectiveTopicQueues(childTasks, layout, stripeAccent, activity),
    [childTasks, layout, stripeAccent, activity]
  );
  const stats = useMemo(
    () => new Map(childTasks.map((t) => [t.id, computeProjectStats(t.lines)])),
    [childTasks]
  );
  const pins = useMemo(() => getManualAssignments(layout), [layout]);

  const mode = layout?.horizontalMode || "fit";
  const hasCustomLaneHeight = typeof layout?.laneHeight === "number" && Number.isFinite(layout.laneHeight);
  const rowHeight = live?.id === TOPIC_HEIGHT ? live.value : clampLaneHeight(layout?.laneHeight);
  const isCompactToolbar = boardWidth > 0 && boardWidth < 560;
  const laneBodyStyle: React.CSSProperties =
    live?.id === TOPIC_HEIGHT
      ? { height: live.value }
      : hasCustomLaneHeight
        ? { height: rowHeight }
        : isCompactToolbar
          ? { maxHeight: "none" }
          : stageExpanded
            ? { minHeight: 150, maxHeight: "clamp(320px, calc(100vh - 280px), 580px)" }
            : { height: rowHeight };
  const widthGroups =
    live && live.id !== TOPIC_HEIGHT
      ? queues.map((q) => (q.id === live.id ? { ...q, width: live.value } : q))
      : queues;
  const widths = fitScaledWidths(widthGroups, available, mode);
  const overflow =
    available > 0 && widths.reduce((a, b) => a + b, (widths.length - 1) * LANE_GAP) > available + 1;
  const customWidths = widthGroups.some((q) => q.width !== undefined);
  const missingRules = newActivityCategories().filter(
    (spec) => !queues.some((q) => q.activityRule === spec.activityRule)
  );

  const announce = (msg: string) => setNotice(msg);
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(""), 2400);
    return () => window.clearTimeout(id);
  }, [notice]);

  const save = (q = queues, patch: Partial<TopicQueueLayout> = {}, assignments = pins) =>
    onUpdateLayout?.({ ...toPersistedLayout(q, layout, assignments), ...patch });

  const move = (id: string, dest: string, before: string | null, pin = false) => {
    const next = moveCategoryTask(queues, layout, id, dest, before, pin);
    if (!next || !onUpdateLayout) return;
    onUpdateLayout(next);
    const q = queues.find((g) => g.id === dest);
    if (q) announce(`已放入「${getQueueDisplayName(q).name}」`);
  };

  const drag = useCategoryDrag((id, t) => move(id, t.categoryId, t.beforeId));

  const requestBoardFocus = (attr: "taskGrip" | "categoryOptions", id: string) => {
    requestAnimationFrame(() =>
      Array.from(
        drag.viewport.current?.querySelectorAll<HTMLElement>(
          attr === "taskGrip" ? "[data-task-grip]" : "[data-category-options]"
        ) || []
      )
        .find((el) => el.dataset[attr] === id)
        ?.focus({ preventScroll: true })
    );
  };

  useLayoutEffect(() => {
    const rootEl = boardRootRef.current;
    if (!rootEl) return;
    const measureRoot = () => setBoardWidth(Math.max(0, rootEl.clientWidth));
    measureRoot();
    const obs = new ResizeObserver(measureRoot);
    obs.observe(rootEl);
    return () => obs.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = drag.viewport.current;
    if (!el || collapsed) return;
    const measure = () => setAvailable(Math.max(0, el.clientWidth - 6));
    measure();
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [collapsed, drag.viewport]);

  const openMenu = (kind: Menu["kind"], anchor: HTMLElement, id?: string) =>
    setMenu((old) => (old?.kind === kind && old.id === id ? null : { kind, anchor, id }));
  const closeMenu = () => setMenu(null);

  const chooseMode = (m: "fit" | "scroll") => {
    save(
      queues.map((q) => ({ ...q, width: undefined })),
      { horizontalMode: m }
    );
    if (m === "fit") drag.viewport.current?.scrollTo({ left: 0 });
  };

  const resetAllWidths = () => {
    save(queues.map((q) => ({ ...q, width: undefined })));
    announce("已复位所有列宽");
  };

  const setSize = (id: string, n?: number) => {
    if (id === TOPIC_HEIGHT) {
      save(queues, { laneHeight: clampLaneHeight(n) });
    } else {
      save(
        queues.map((q) =>
          q.id === id ? { ...q, width: n !== undefined ? clampLaneWidth(n) : undefined } : q
        )
      );
    }
  };

  const resizeKeys = (e: React.KeyboardEvent, id: string, value: number) => {
    const vertical = id === TOPIC_HEIGHT;
    if (e.key === "Home") {
      e.preventDefault();
      setSize(id);
    }
    if (
      e.key === (vertical ? "ArrowUp" : "ArrowLeft") ||
      e.key === (vertical ? "ArrowDown" : "ArrowRight")
    ) {
      e.preventDefault();
      setSize(id, value + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -16 : 16));
    }
  };

  const startSize = (e: React.PointerEvent<HTMLButtonElement>, id: string, value: number) => {
    if (!editable || e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    e.stopPropagation();
    const v = { id, origin: id === TOPIC_HEIGHT ? e.clientY : e.clientX, initial: value, value };
    e.currentTarget.setPointerCapture(e.pointerId);
    sizing.current = v;
    setLive(v);
  };

  const onSizeMove = (e: React.PointerEvent) => {
    const s = sizing.current;
    if (!s || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const n = s.initial + (s.id === TOPIC_HEIGHT ? e.clientY : e.clientX) - s.origin;
    const next = {
      ...s,
      value: s.id === TOPIC_HEIGHT ? clampLaneHeight(n) : clampLaneWidth(n)
    };
    sizing.current = next;
    setLive(next);
  };

  const endSize = (e: React.PointerEvent, commit: boolean) => {
    const s = sizing.current;
    if (!s) return;
    sizing.current = null;
    setLive(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (commit && s.value !== s.initial) setSize(s.id, s.value);
  };

  const cycleCardColor = (id: string, inherited: string) => {
    const colors = { ...layout?.cardColors };
    const cycle = TOPIC_QUEUE_PALETTE.filter((c) => c.toLowerCase() !== inherited.toLowerCase());
    const idx = cycle.findIndex((c) => c.toLowerCase() === (colors[id] || "").toLowerCase());
    if (idx + 1 >= cycle.length) delete colors[id];
    else colors[id] = cycle[idx + 1];
    save(queues, { cardColors: colors });
  };

  const sortByProgress = () => {
    const rank = (t: ProjectTask) => {
      const s = stats.get(t.id)!;
      return s.totalTodos > 0 && s.totalTodos === s.doneCount ? 2 : s.doingCount ? 0 : 1;
    };
    save(
      queues.map((q) => ({
        ...q,
        tasks: [...q.tasks].sort(
          (a, b) => rank(a) - rank(b) || stats.get(b.id)!.percent - stats.get(a.id)!.percent
        )
      }))
    );
    announce("已将各分类内推进中任务置顶");
  };

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const isFiltering = filter !== "all" || normalizedSearch.length > 0;

  const passes = (t: ProjectTask) => {
    if (normalizedSearch && !(t.title || "").toLowerCase().includes(normalizedSearch)) {
      return false;
    }
    const s = stats.get(t.id)!;
    if (filter === "all") return true;
    if (filter === "doing") return s.doingCount > 0;
    if (filter === "todo") return !s.doingCount && !s.doneCount;
    return s.percent >= 60;
  };

  const createCategory = () => {
    const trimmed = newName.trim();
    save([
      ...queues,
      { id: topicQueueUid(), name: trimmed, color: newColor, taskIds: [], tasks: [] }
    ]);
    setCreating(false);
    setNewName("");
    setNewColor(TOPIC_QUEUE_PALETTE[(queues.length + 2) % TOPIC_QUEUE_PALETTE.length]);
    announce(trimmed ? `已创建分类「${trimmed}」` : "已创建自动命名分类");
  };

  const commitRename = (q: EffectiveTopicQueue) => {
    const nextName = renameDraft.trim();
    if (nextName !== (q.name || "")) {
      save(queues.map((x) => (x.id === q.id ? { ...x, name: nextName } : x)));
    }
    setRenamingId(null);
  };

  const reorderGroup = (q: EffectiveTopicQueue, by: number) => {
    const ix = queues.indexOf(q);
    const dest = ix + by;
    if (ix < 0 || dest < 0 || dest >= queues.length) return;
    const next = [...queues];
    [next[ix], next[dest]] = [next[dest], next[ix]];
    save(next);
    closeMenu();
    requestBoardFocus("categoryOptions", q.id);
  };

  const removeCategory = (q: EffectiveTopicQueue) => {
    const destination = queues.find((k) => k.id !== q.id);
    if (!destination) return;
    const nextPins = { ...pins };
    for (const id of Object.keys(nextPins)) {
      if (nextPins[id] === q.id) nextPins[id] = destination.id;
    }
    for (const t of q.tasks) nextPins[t.id] = destination.id;
    save(
      queues
        .filter((k) => k.id !== q.id)
        .map((k) => (k.id === destination.id ? { ...k, tasks: [...k.tasks, ...q.tasks] } : k)),
      {},
      nextPins
    );
    closeMenu();
    announce(`已删除分类，任务已保留在「${getQueueDisplayName(destination).name}」`);
    requestBoardFocus("categoryOptions", destination.id);
  };

  const menuGroup = queues.find((q) => q.id === menu?.id);
  const taskGroup =
    menu?.kind === "move" ? queues.find((q) => q.tasks.some((t) => t.id === menu.id)) : undefined;
  const menuTask = taskGroup?.tasks.find((t) => t.id === menu?.id);

  const track = bgIsLight ? "rgba(25, 32, 42, 0.11)" : "rgba(235, 242, 250, 0.15)";
  const popBg = bgIsLight ? "rgba(253, 252, 250, 0.96)" : "rgba(26, 30, 41, 0.97)";
  const ink = textColor || (bgIsLight ? "#1f242c" : "#edf1f7");

  const boardVars = {
    "--tf-board-ink": textColor || undefined,
    "--tf-board-accent": stripeAccent,
    "--tf-lane-bg": bgIsLight ? "rgba(255, 255, 255, 0.44)" : "rgba(12, 16, 24, 0.30)",
    "--tf-card-bg": bgIsLight ? "rgba(255, 255, 255, 0.80)" : "rgba(30, 35, 48, 0.68)",
    "--tf-card-hover": bgIsLight ? "rgba(255, 255, 255, 0.96)" : "rgba(40, 46, 62, 0.88)",
    "--tf-pop-bg": popBg
  } as React.CSSProperties;

  const liveReadout = live
    ? `${live.id === TOPIC_HEIGHT ? "↕ 泳道高度" : "↔ 列宽"} ${live.value}px（双击复位）`
    : notice || null;

  return (
    <section
      ref={boardRootRef}
      className="tf-category-board font-ui"
      data-topic-board=""
      data-compact-toolbar={isCompactToolbar ? "true" : undefined}
      aria-label="课题长任务分类"
      style={boardVars}
      onClickCapture={(e) => {
        if (e.detail > 0 && performance.now() < drag.suppressClickUntil.current) {
          e.stopPropagation();
          e.preventDefault();
        }
      }}
    >
      {/* Single Compact Toolbar Row */}
      <div className={`tf-toolbar${isCompactToolbar ? " is-compact" : ""}`}>
        <div className="tf-toolbar-left">
          {!isCompactToolbar && (
            <button
              type="button"
              className="tf-board-title"
              onClick={() => setCollapsed((v) => !v)}
              aria-expanded={!collapsed}
            >
              <span aria-hidden="true">{collapsed ? "▸" : "▾"}</span>
              <span>长任务分类</span>
              <small>
                {queues.length}类 · {childTasks.length}个
              </small>
            </button>
          )}

          {!collapsed && (
            <>
              {!isCompactToolbar && (
                <button
                  type="button"
                  className="tf-info-btn"
                  onClick={(e) => openMenu("rules", e.currentTarget)}
                  title="查看活跃度自动分类依据"
                  aria-label="分类依据"
                >
                  ⓘ
                </button>
              )}

              {childTasks.length > 0 && (
                <div className="tf-seg-group" role="group" aria-label="按进度筛选">
                  {FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className="tf-seg-btn"
                      title={f.title}
                      aria-pressed={f.id === filter}
                      onClick={() => setFilter(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}

              {!isCompactToolbar && childTasks.length > 0 && (
                searchOpen || searchQuery ? (
                  <div className="tf-search-box">
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="shrink-0 opacity-60"
                      aria-hidden="true"
                    >
                      <circle cx="11" cy="11" r="7" />
                      <path d="m20 20-3.5-3.5" />
                    </svg>
                    <input
                      autoFocus
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          setSearchQuery("");
                          setSearchOpen(false);
                        }
                      }}
                      placeholder="筛选当前课题长任务…"
                      aria-label="筛选当前课题长任务"
                    />
                    <button
                      type="button"
                      className="tf-search-clear"
                      title="清空并收起搜索"
                      aria-label="清空并收起搜索"
                      onClick={() => {
                        setSearchQuery("");
                        setSearchOpen(false);
                      }}
                    >
                      ×
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="tf-info-btn"
                    title="按关键字筛选当前课题长任务"
                    aria-label="搜索课题长任务"
                    onClick={() => setSearchOpen(true)}
                  >
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <circle cx="11" cy="11" r="7" />
                      <path d="m20 20-3.5-3.5" />
                    </svg>
                  </button>
                )
              )}
            </>
          )}
        </div>

        {!collapsed && (
          <div className="tf-toolbar-right">
            {isCompactToolbar ? (
              <>
                {childTasks.length > 0 && (
                  <button
                    type="button"
                    className="tf-info-btn"
                    title="按关键字筛选当前课题长任务"
                    aria-label="搜索课题长任务"
                    aria-pressed={searchOpen || Boolean(searchQuery)}
                    onClick={() => setSearchOpen((v) => !v)}
                  >
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <circle cx="11" cy="11" r="7" />
                      <path d="m20 20-3.5-3.5" />
                    </svg>
                  </button>
                )}
                {(editable || (unassignedTasks.length > 0 && onAssignTaskToTopic)) && (
                  <button
                    type="button"
                    data-topic-organize-btn="true"
                    className={`tf-mini-btn${menu?.kind === "organize" ? " is-accent" : ""}`}
                    aria-haspopup="dialog"
                    aria-expanded={menu?.kind === "organize"}
                    onClick={(e) => openMenu("organize", e.currentTarget)}
                    title="布局切换、置顶排序、新建分类、归入任务与分类依据"
                  >
                    整理 ▾
                  </button>
                )}
                {onCreateTaskInTopic && (
                  <button
                    type="button"
                    className="tf-mini-btn is-dashed"
                    onClick={() => onCreateTaskInTopic(topic.id)}
                    title="在此课题新建长任务"
                    aria-label="新建长任务"
                  >
                    +
                  </button>
                )}
              </>
            ) : (
              <>
                {editable && (
                  <>
                    <div className="tf-seg-group" role="group" aria-label="横向布局">
                      <button
                        type="button"
                        className="tf-seg-btn"
                        title="所有分类按窗口宽度自适应全展"
                        aria-pressed={!customWidths && mode === "fit"}
                        onClick={() => chooseMode("fit")}
                      >
                        ⊞ 全展
                      </button>
                      <button
                        type="button"
                        className="tf-seg-btn"
                        title="保持舒适列宽，空间不足时横向滚动"
                        aria-pressed={!customWidths && mode === "scroll"}
                        onClick={() => chooseMode("scroll")}
                      >
                        ⇄ 滚动
                      </button>
                    </div>

                    {customWidths && (
                      <button
                        type="button"
                        className="tf-mini-btn is-accent"
                        onClick={resetAllWidths}
                        title="复位所有手动调整的列宽"
                      >
                        ↺ 复位列宽
                      </button>
                    )}

                    {childTasks.length > 1 && (
                      <button
                        type="button"
                        className="tf-mini-btn"
                        onClick={sortByProgress}
                        title="各分类内：推进中置顶 → 待启动 → 已完成，同组按进度降序"
                      >
                        ⇅ 置顶
                      </button>
                    )}

                    <button
                      type="button"
                      className="tf-mini-btn"
                      onClick={() => setCreating((v) => !v)}
                    >
                      + 分类
                    </button>
                  </>
                )}

                {unassignedTasks.length > 0 && onAssignTaskToTopic && (
                  <button
                    type="button"
                    className="tf-mini-btn"
                    onClick={(e) => openMenu("attach", e.currentTarget)}
                    title="选择尚未归入课题的长任务归入本课题"
                  >
                    归入 ▾
                  </button>
                )}

                {onCreateTaskInTopic && (
                  <button
                    type="button"
                    className="tf-mini-btn is-dashed"
                    onClick={() => onCreateTaskInTopic(topic.id)}
                  >
                    + 长任务
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Compact-mode expandable keyword search row (only takes space when actively opened) */}
      {!collapsed && isCompactToolbar && (searchOpen || searchQuery) && (
        <div className="mb-2">
          <div className="tf-search-box" style={{ width: "100%" }}>
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0 opacity-60"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              autoFocus
              type="text"
              style={{ width: "100%", flex: 1 }}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setSearchQuery("");
                  setSearchOpen(false);
                }
              }}
              placeholder="筛选当前课题长任务…"
              aria-label="筛选当前课题长任务"
            />
            <button
              type="button"
              className="tf-search-clear"
              title="清空并收起搜索"
              aria-label="清空并收起搜索"
              onClick={() => {
                setSearchQuery("");
                setSearchOpen(false);
              }}
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* Inline New Category Creator */}
      {!collapsed && creating && (
        <form
          className="tf-category-editor"
          onSubmit={(e) => {
            e.preventDefault();
            createCategory();
          }}
        >
          <input
            autoFocus
            maxLength={60}
            aria-label="分类名称"
            placeholder="分类名称（留空 = 按内容自动命名）"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setCreating(false);
            }}
          />
          <div role="group" aria-label="分类颜色" className="tf-color-options">
            {TOPIC_QUEUE_PALETTE.map((c, i) => (
              <button
                key={c}
                type="button"
                aria-label={`分类色 ${i + 1}`}
                aria-pressed={newColor === c}
                onClick={() => setNewColor(c)}
                style={{ color: c }}
              >
                <i style={{ backgroundColor: c }} />
              </button>
            ))}
          </div>
          <button
            type="submit"
            className="tf-primary-btn"
            style={{ backgroundColor: newColor }}
          >
            创建
          </button>
          <button
            type="button"
            className="tf-mini-btn"
            onClick={() => setCreating(false)}
          >
            取消
          </button>
        </form>
      )}

      {/* Parallel Swimlanes */}
      {!collapsed && (
        <>
          <div
            ref={drag.viewport}
            data-category-scroll=""
            data-layout={overflow ? "scroll" : "fit"}
            data-compact-stack={isCompactToolbar ? "true" : undefined}
            className="tf-category-scroll"
            aria-label="分类看板"
          >
            <div className="tf-category-track" style={{ gap: LANE_GAP }}>
              {queues.map((q, index) => {
                const { name, isAuto } = getQueueDisplayName(q);
                const visibleTasks = q.tasks.filter(passes);
                const isTarget = drag.target?.categoryId === q.id;
                const isLaneMenuOpen =
                  (menu?.kind === "manage" || menu?.kind === "delete") && menu.id === q.id;

                let doneSum = 0;
                let totalSum = 0;
                let doingSum = 0;
                for (const t of q.tasks) {
                  const st = stats.get(t.id);
                  if (!st) continue;
                  doneSum += st.doneCount;
                  totalSum += st.totalTodos;
                  doingSum += st.doingCount;
                }
                const lanePct = totalSum > 0 ? (doneSum / totalSum) * 100 : 0;
                const laneDoingPct = totalSum > 0 ? (doingSum / totalSum) * 100 : 0;
                const tip = ruleDesc(q);

                const fluidFit = !customWidths && mode === "fit" && !overflow;
                const laneStyle = {
                  "--tf-lane-accent": q.color,
                  flex: fluidFit ? "1 1 0%" : undefined,
                  minWidth: fluidFit ? MIN_LANE_WIDTH : undefined,
                  flexBasis: fluidFit ? undefined : widths[index]
                } as React.CSSProperties;

                const hasActivityLane = queues.some((lane) => Boolean(lane.activityRule));

                return (
                  <section
                    key={q.id}
                    data-category-lane={q.id}
                    data-drop-target={isTarget || undefined}
                    className={`tf-category-lane${isLaneMenuOpen ? " is-menu-open" : ""}`}
                    style={laneStyle}
                    aria-label={name}
                  >
                    {/* Compact 38px 1-line Lane Header */}
                    <div className="tf-lane-header">
                      <button
                        type="button"
                        disabled={!editable}
                        className="tf-lane-dot-btn"
                        title="点击切换分类颜色"
                        aria-label={`切换「${name}」颜色`}
                        onClick={() =>
                          save(
                            queues.map((x) =>
                              x.id === q.id ? { ...x, color: nextQueueColor(x.color) } : x
                            )
                          )
                        }
                      />

                      {renamingId === q.id ? (
                        <input
                          autoFocus
                          maxLength={60}
                          className="tf-lane-rename-input"
                          value={renameDraft}
                          placeholder="留空 = 自动命名"
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => commitRename(q)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commitRename(q);
                            if (e.key === "Escape") setRenamingId(null);
                          }}
                        />
                      ) : (
                        <button
                          type="button"
                          disabled={!editable}
                          className="tf-lane-name-btn"
                          title={editable ? `点击重命名 · ${tip}` : tip}
                          onClick={() => {
                            setRenamingId(q.id);
                            setRenameDraft(q.name || "");
                          }}
                        >
                          {name}
                        </button>
                      )}

                      {isAuto && renamingId !== q.id && (
                        <span className="tf-auto-pill" title={tip}>
                          自动
                        </span>
                      )}

                      <span className="tf-count">
                        {!isFiltering
                          ? q.tasks.length
                          : `${visibleTasks.length}/${q.tasks.length}`}
                      </span>

                      <span
                        className="tf-lane-ring"
                        title={`本分类汇总完成率 ${Math.round(lanePct)}%`}
                      >
                        <CircularProgressRing
                          size={Math.round(22 * uiScale)}
                          stroke={Number((2.4 * Math.min(1.2, Math.max(0.9, uiScale))).toFixed(1))}
                          donePct={lanePct}
                          doingPct={laneDoingPct}
                          color={lanePct >= 100 ? progressGreen : q.color}
                          doingColor={runningAmber}
                          trackColor={track}
                          showText={false}
                        />
                      </span>

                      {editable && (
                        <span className="tf-lane-actions">
                          {onCreateTaskInTopic && (
                            <button
                              type="button"
                              className="tf-icon-btn"
                              title="在此分类新建长任务"
                              aria-label={`在「${name}」新建长任务`}
                              onClick={() => onCreateTaskInTopic(topic.id, q.id)}
                            >
                              +
                            </button>
                          )}
                          <button
                            type="button"
                            className="tf-icon-btn"
                            data-category-options={q.id}
                            aria-label={`管理分类：${name}`}
                            aria-haspopup="dialog"
                            title="重命名、配色、调序及删除"
                            onClick={(e) => openMenu("manage", e.currentTarget, q.id)}
                          >
                            ···
                          </button>
                        </span>
                      )}
                    </div>

                    {/* Hover-scroll Lane Body */}
                    <div
                      data-category-body=""
                      className="tf-category-body"
                      style={laneBodyStyle}
                    >
                      {visibleTasks.length === 0 ? (
                        <div className="tf-board-empty">
                          {q.tasks.length ? "无符合此进度的任务" : "拖入长任务到此分类"}
                        </div>
                      ) : (
                        <div className="tf-lane-cards">
                          {visibleTasks.map((t) => {
                            const s = stats.get(t.id)!;
                            const a = activity.get(t.id);
                            const title = t.title || "未命名长任务";
                            const cardColor = layout?.cardColors?.[t.id] || q.color;
                            const isDone = s.totalTodos > 0 && s.doneCount === s.totalTodos;
                            const relDay = formatRelativeDay(a?.lastDay, todayYMD);
                            const isCardMenuOpen = menu?.kind === "move" && menu.id === t.id;

                            return (
                              <div
                                key={t.id}
                                data-task-card={t.id}
                                data-dragging={drag.dragging?.id === t.id || undefined}
                                data-insert-before={
                                  (isTarget && drag.target?.beforeId === t.id) || undefined
                                }
                                className={`tf-task-card${isCardMenuOpen ? " is-menu-open" : ""}`}
                                style={{ "--tf-card-accent": cardColor } as React.CSSProperties}
                                onPointerDown={(e) => {
                                  if (editable && !(e.target as Element).closest("[data-card-action]")) {
                                    drag.start(e, t.id, title, false);
                                  }
                                }}
                              >
                                <span
                                  aria-hidden="true"
                                  className="tf-card-stripe"
                                  style={{ opacity: s.percent > 0 || s.doingCount > 0 ? 0.95 : 0.42 }}
                                />

                                <button
                                  type="button"
                                  className="tf-card-content"
                                  disabled={!onOpenProject}
                                  onClick={() => onOpenProject?.(t.id)}
                                  title={`${title}\n点击进入详情 · 拖拽可跨类/排序`}
                                >
                                  <strong>{title}</strong>
                                  <span
                                    className="tf-card-stats"
                                    title={`已完成 ${s.doneCount} / ${s.totalTodos} 个待办${a?.lastDay ? ` · 最近推进 ${a.lastDay}` : ""}`}
                                  >
                                    <span className="tabular-nums">
                                      {s.doneCount}/{s.totalTodos}
                                    </span>
                                    {s.doingCount > 0 ? (
                                      <span style={{ color: runningAmber, fontWeight: 600 }}>
                                        ● {s.doingCount}
                                      </span>
                                    ) : isDone ? (
                                      <span style={{ color: progressGreen, fontWeight: 600 }}>✓</span>
                                    ) : null}
                                    {hasActivityLane && pins[t.id] && (
                                      <span
                                        className="tf-manual-badge"
                                        title="已手动固定在此分类，可在 ··· 菜单恢复自动"
                                      >
                                        手动
                                      </span>
                                    )}
                                    {relDay && <span className="tf-last-day">{relDay}</span>}
                                  </span>
                                </button>

                                <span
                                  title={`完成比例 ${s.percent}%${a?.lastDay ? ` · 最近推进 ${a.lastDay}` : ""}`}
                                >
                                  <CircularProgressRing
                                    size={Math.round(36 * uiScale)}
                                    stroke={Number((3 * Math.min(1.2, Math.max(0.9, uiScale))).toFixed(1))}
                                    donePct={s.percent}
                                    doingPct={s.totalTodos ? (s.doingCount / s.totalTodos) * 100 : 0}
                                    color={isDone ? progressGreen : cardColor}
                                    doingColor={runningAmber}
                                    trackColor={track}
                                  />
                                </span>

                                {/* Floating hover/focus quick actions (steals 0px from title!) */}
                                {editable && (
                                  <div className="tf-card-hover-actions" data-card-action="">
                                    <button
                                      type="button"
                                      className="tf-card-dot-btn"
                                      aria-label={`更换任务颜色：${title}`}
                                      title="单卡换色（循环后恢复分类色）"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        cycleCardColor(t.id, q.color);
                                      }}
                                    >
                                      <span style={{ background: cardColor }} />
                                    </button>
                                    <button
                                      type="button"
                                      className="tf-icon-btn"
                                      data-task-grip={t.id}
                                      aria-label={`移动或管理任务：${title}`}
                                      aria-haspopup="dialog"
                                      title="按住拖动 · 点击移动分类 / 恢复自动 / 移出课题"
                                      onPointerDown={(e) => drag.start(e, t.id, title, true)}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openMenu("move", e.currentTarget, t.id);
                                      }}
                                    >
                                      ···
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div
                        className="tf-end-mark"
                        data-insert-end={(isTarget && drag.target?.beforeId === null) || undefined}
                      />
                      <div style={{ height: 6 }} />
                    </div>

                    {/* Invisible-until-hover Vertical Column Width Splitter */}
                    {editable && (
                      <button
                        type="button"
                        role="separator"
                        aria-orientation="vertical"
                        aria-label={`调整「${name}」宽度`}
                        aria-valuenow={widths[index]}
                        aria-valuemin={MIN_LANE_WIDTH}
                        aria-valuemax={MAX_LANE_WIDTH}
                        data-category-resize={q.id}
                        className="tf-side-handle"
                        title="左右拖动调节列宽 · 方向键微调 · 双击复位"
                        onPointerDown={(e) => startSize(e, q.id, widths[index])}
                        onPointerMove={onSizeMove}
                        onPointerUp={(e) => endSize(e, true)}
                        onPointerCancel={(e) => endSize(e, false)}
                        onLostPointerCapture={(e) => endSize(e, false)}
                        onKeyDown={(e) => resizeKeys(e, q.id, widths[index])}
                        onDoubleClick={() => setSize(q.id)}
                      >
                        <i />
                      </button>
                    )}
                  </section>
                );
              })}
            </div>
          </div>

          {/* Slim Stepless Bottom Height Handle + Transient Readout Pill */}
          {editable && !isCompactToolbar && (
            <button
              type="button"
              role="separator"
              aria-label="调整分类高度"
              aria-orientation="horizontal"
              aria-valuemin={MIN_TOPIC_LANE_HEIGHT}
              aria-valuemax={MAX_TOPIC_LANE_HEIGHT}
              aria-valuenow={rowHeight}
              className={`tf-bottom-handle${live?.id === TOPIC_HEIGHT ? " is-active" : ""}`}
              title="按住上下拖动无极调节泳道高度 · 双击复位"
              onPointerDown={(e) => {
                const bodyEl = drag.viewport.current?.querySelector<HTMLElement>("[data-category-body]");
                const actualH = bodyEl ? clampLaneHeight(bodyEl.clientHeight) : rowHeight;
                startSize(e, TOPIC_HEIGHT, hasCustomLaneHeight ? rowHeight : actualH);
              }}
              onPointerMove={onSizeMove}
              onPointerUp={(e) => endSize(e, true)}
              onPointerCancel={(e) => endSize(e, false)}
              onLostPointerCapture={(e) => endSize(e, false)}
              onDoubleClick={() => save(queues, { laneHeight: undefined })}
              onKeyDown={(e) => resizeKeys(e, TOPIC_HEIGHT, rowHeight)}
            >
              <i />
              {liveReadout && (
                <span className="tf-live-pill" role="status" aria-live="polite">
                  {liveReadout}
                </span>
              )}
            </button>
          )}
        </>
      )}

      {/* Drag Ghost */}
      {drag.dragging &&
        createPortal(
          <div
            ref={drag.ghost}
            className="tf-drag-ghost font-ui"
            style={{ background: popBg, color: ink, borderLeftColor: stripeAccent }}
            aria-hidden="true"
          >
            {drag.dragging.title}
          </div>,
          document.body
        )}

      {/* Contextual Popover Menus */}
      {menu && (
        <CategoryPopover
          key={menu.kind + (menu.id || "")}
          anchor={menu.anchor}
          bg={popBg}
          ink={ink}
          onClose={closeMenu}
          label={
            menu.kind === "move"
              ? "移动到分类"
              : menu.kind === "manage"
                ? "管理分类"
                : menu.kind === "delete"
                  ? "删除这个分类？"
                  : menu.kind === "attach"
                    ? "归入本课题"
                    : menu.kind === "organize"
                      ? `整理看板 · ${queues.length}类 ${childTasks.length}项`
                      : "活跃度自动分类依据"
          }
        >
          {menu.kind === "organize" && (
            <>
              {editable && (
                <>
                  <div className="tf-menu-pair">
                    <button
                      type="button"
                      onClick={() => {
                        chooseMode("fit");
                        closeMenu();
                      }}
                    >
                      {!customWidths && mode === "fit" ? "✓ " : ""}⊞ 全展
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        chooseMode("scroll");
                        closeMenu();
                      }}
                    >
                      {!customWidths && mode === "scroll" ? "✓ " : ""}⇄ 滚动
                    </button>
                  </div>
                  {customWidths && (
                    <button
                      type="button"
                      className="tf-menu-action"
                      onClick={() => {
                        resetAllWidths();
                        closeMenu();
                      }}
                    >
                      ↺ 复位所有列宽
                    </button>
                  )}
                  {childTasks.length > 1 && (
                    <button
                      type="button"
                      className="tf-menu-action tf-menu-break"
                      onClick={() => {
                        sortByProgress();
                        closeMenu();
                      }}
                    >
                      ⇅ 各分类内推进中置顶
                    </button>
                  )}
                  <button
                    type="button"
                    className="tf-menu-action"
                    onClick={() => {
                      setCreating(true);
                      closeMenu();
                    }}
                  >
                    + 新建自定义分类
                  </button>
                </>
              )}
              {unassignedTasks.length > 0 && onAssignTaskToTopic && (
                <button
                  type="button"
                  className="tf-menu-action tf-menu-break"
                  onClick={() => setMenu({ ...menu, kind: "attach" })}
                >
                  归入未分配长任务 <small>{unassignedTasks.length}</small>
                </button>
              )}
              <button
                type="button"
                className="tf-menu-action tf-menu-break"
                onClick={() => setMenu({ ...menu, kind: "rules" })}
              >
                ⓘ 查看活跃度自动分类依据
              </button>
            </>
          )}

          {menu.kind === "rules" && (
            <>
              {newActivityCategories().map((q) => (
                <p className="tf-rule" key={q.id}>
                  <i style={{ backgroundColor: q.color }} />
                  <span>
                    <strong>{ACTIVITY_RULES[q.activityRule!].name}</strong>
                    {ACTIVITY_RULES[q.activityRule!].description}
                  </span>
                </p>
              ))}
              <p className="tf-pop-note">
                按本地自然日统计推进手记、待办状态时间戳、后续新增条目、随记与每日足迹（同一天只计一次）。跨分类拖拽会自动固定该任务，可在卡片 ··· 菜单恢复自动。
              </p>
              {editable && missingRules.length > 0 && (
                <button
                  type="button"
                  className="tf-menu-action tf-menu-break"
                  onClick={() => {
                    const ids = new Set(queues.map((q) => q.id));
                    save([
                      ...queues,
                      ...missingRules.map((q) => ({
                        ...q,
                        id: ids.has(q.id) ? topicQueueUid() : q.id,
                        tasks: []
                      }))
                    ]);
                    closeMenu();
                    announce("已补充活跃度分类，保留原有分类与手动归属");
                  }}
                >
                  + 补充活跃度分类（{missingRules.length}）
                </button>
              )}
            </>
          )}

          {menu.kind === "attach" && (
            <>
              <p className="tf-pop-note">选择尚未归入课题的长任务，归入后按当前分类规则排列。</p>
              {unassignedTasks.map((t) => (
                <button
                  type="button"
                  className="tf-menu-action"
                  key={t.id}
                  onClick={() => {
                    onAssignTaskToTopic?.(t.id, topic.id);
                    closeMenu();
                  }}
                >
                  {t.title || "未命名长任务"}
                </button>
              ))}
            </>
          )}

          {menu.kind === "move" && menuTask && taskGroup && (
            <>
              <p className="tf-pop-note">
                {menuTask.title || "未命名长任务"} · 当前：{getQueueDisplayName(taskGroup).name}
              </p>
              {queues.map((q) => (
                <button
                  type="button"
                  key={q.id}
                  className="tf-menu-action"
                  disabled={taskGroup.id === q.id}
                  onClick={() => {
                    move(menuTask.id, q.id, null, true);
                    closeMenu();
                    requestBoardFocus("taskGrip", menuTask.id);
                  }}
                >
                  <i style={{ backgroundColor: q.color }} />
                  <span className="truncate">{getQueueDisplayName(q).name}</span>
                  {taskGroup.id === q.id && <small>当前</small>}
                </button>
              ))}
              {queues.some((lane) => Boolean(lane.activityRule)) && pins[menuTask.id] && (
                <button
                  type="button"
                  className="tf-menu-action tf-menu-break"
                  onClick={() => {
                    const nextPins = { ...pins };
                    delete nextPins[menuTask.id];
                    save(queues, {}, nextPins);
                    closeMenu();
                    announce("已恢复按活跃度自动分类");
                    requestBoardFocus("taskGrip", menuTask.id);
                  }}
                >
                  ↺ 恢复自动分类
                </button>
              )}
              {onDetachChildTask && (
                <button
                  type="button"
                  className="tf-menu-action tf-menu-break"
                  onClick={() => {
                    onDetachChildTask(menuTask.id);
                    closeMenu();
                    announce("已在独立窗口中打开该长任务");
                  }}
                >
                  ↗ 弹出为独立窗口
                </button>
              )}
              {onAssignTaskToTopic && (
                <button
                  type="button"
                  className="tf-menu-action tf-menu-break is-danger"
                  onClick={() => {
                    onAssignTaskToTopic(menuTask.id, null);
                    closeMenu();
                    announce("已从本课题移出（恢复为独立长任务）");
                  }}
                >
                  ⇠ 从本课题移出（变为独立任务）
                </button>
              )}
            </>
          )}

          {menu.kind === "manage" && menuGroup && (
            <>
              <p className="tf-pop-note">
                {getQueueDisplayName(menuGroup).name} · {ruleDesc(menuGroup)}
              </p>
              <button
                type="button"
                className="tf-menu-action"
                onClick={() => {
                  setRenamingId(menuGroup.id);
                  setRenameDraft(menuGroup.name || "");
                  closeMenu();
                }}
              >
                ✎ 重命名分类（清空恢复自动）
              </button>
              <div className="tf-pop-swatches" role="group" aria-label="选择分类颜色">
                {TOPIC_QUEUE_PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    title={`设为颜色 ${c}`}
                    onClick={() => {
                      save(queues.map((q) => (q.id === menuGroup.id ? { ...q, color: c } : q)));
                      closeMenu();
                    }}
                    style={{
                      backgroundColor: c,
                      boxShadow:
                        menuGroup.color.toLowerCase() === c.toLowerCase()
                          ? `0 0 0 2px ${bgColor}, 0 0 0 3.5px ${c}`
                          : undefined
                    }}
                  />
                ))}
              </div>
              {onCreateTaskInTopic && (
                <button
                  type="button"
                  className="tf-menu-action"
                  onClick={() => {
                    onCreateTaskInTopic(topic.id, menuGroup.id);
                    closeMenu();
                  }}
                >
                  + 在此分类新建长任务
                </button>
              )}
              <div className="tf-menu-pair">
                <button
                  type="button"
                  disabled={queues[0].id === menuGroup.id}
                  onClick={() => reorderGroup(menuGroup, -1)}
                >
                  ← 左移
                </button>
                <button
                  type="button"
                  disabled={queues.at(-1)?.id === menuGroup.id}
                  onClick={() => reorderGroup(menuGroup, 1)}
                >
                  右移 →
                </button>
              </div>
              {queues.length > 1 && (
                <button
                  type="button"
                  className="tf-menu-action tf-menu-break is-danger"
                  onClick={() => setMenu({ ...menu, kind: "delete" })}
                >
                  × 删除此分类（保留任务）
                </button>
              )}
            </>
          )}

          {menu.kind === "delete" && menuGroup && (
            <>
              <p className="tf-pop-note">
                仅删除「{getQueueDisplayName(menuGroup).name}」分类，保留所有长任务。其中的{" "}
                {menuGroup.tasks.length} 个长任务将安全移入「
                {getQueueDisplayName(queues.find((q) => q.id !== menuGroup.id)!).name}
                」，不会移出课题。
              </p>
              <button type="button" className="tf-menu-action" onClick={closeMenu}>
                取消
              </button>
              <button
                type="button"
                className="tf-menu-action is-danger"
                onClick={() => removeCategory(menuGroup)}
              >
                确认删除分类
              </button>
            </>
          )}
        </CategoryPopover>
      )}
    </section>
  );
};
