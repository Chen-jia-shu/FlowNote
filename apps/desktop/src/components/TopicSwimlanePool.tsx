import React, { useEffect, useMemo, useRef, useState } from "react";
import type { ProjectTask, TopicQueueHorizontalMode, TopicQueueLayout } from "../types";
import { computeProjectStats } from "../projectUtils";
import {
  DEFAULT_TOPIC_LANE_HEIGHT,
  MAX_TOPIC_LANE_HEIGHT,
  MIN_TOPIC_LANE_HEIGHT,
  TOPIC_QUEUE_PALETTE,
  clampLaneHeight,
  getQueueDisplayName,
  nextQueueColor,
  resolveEffectiveTopicQueues,
  toPersistedLayout,
  topicQueueUid,
  type EffectiveTopicQueue
} from "../topicQueueUtils";
import { PlusIcon } from "./Icons";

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
          className="absolute inset-0 flex items-center justify-center font-mono tabular-nums font-semibold leading-none"
          style={{ fontSize: Math.max(7, Math.round(size * 0.28)), color: textColor }}
        >
          {Math.round(done)}
          <span style={{ fontSize: "0.7em", opacity: 0.7 }}>%</span>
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
  bgIsLight: boolean;
  bgColor: string;
  textColor?: string | null;
  stripeAccent: string;
  progressGreen: string;
  runningAmber: string;
  onUpdateLayout?: (next: TopicQueueLayout) => void;
  onOpenProject?: (projectId: string) => void;
  onAssignTaskToTopic?: (taskId: string, topicId: string | null) => void;
  onCreateTaskInTopic?: (topicId: string, queueId?: string) => void;
}

const DRAG_MIME = "application/x-flownote-topic-task";

export const TopicSwimlanePool: React.FC<TopicSwimlanePoolProps> = ({
  topic,
  childTasks,
  unassignedTasks,
  layout,
  bgIsLight,
  bgColor,
  textColor,
  stripeAccent,
  progressGreen,
  runningAmber,
  onUpdateLayout,
  onOpenProject,
  onAssignTaskToTopic,
  onCreateTaskInTopic
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [creatingQueue, setCreatingQueue] = useState(false);
  const [newQueueName, setNewQueueName] = useState("");
  const [newQueueColor, setNewQueueColor] = useState(TOPIC_QUEUE_PALETTE[1]);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ queueId: string; beforeId: string | null } | null>(null);
  const [liveHeight, setLiveHeight] = useState<number | null>(null);
  const resizeRef = useRef<{ startY: number; startH: number } | null>(null);
  const liveHeightRef = useRef<number | null>(null);
  liveHeightRef.current = liveHeight;

  const queues = useMemo(
    () => resolveEffectiveTopicQueues(childTasks, layout, stripeAccent),
    [childTasks, layout, stripeAccent]
  );
  const statsById = useMemo(() => {
    const m: Record<string, ReturnType<typeof computeProjectStats>> = {};
    for (const t of childTasks) m[t.id] = computeProjectStats(t.lines);
    return m;
  }, [childTasks]);

  const savedHeight = clampLaneHeight(layout?.laneHeight);
  const laneHeight = liveHeight ?? savedHeight;
  const horizontalMode: TopicQueueHorizontalMode = layout?.horizontalMode || "fit";
  const cardColors = layout?.cardColors || {};
  const editable = Boolean(onUpdateLayout);

  const commit = (nextQueues: EffectiveTopicQueue[], patch?: Partial<TopicQueueLayout>) => {
    if (!onUpdateLayout) return;
    onUpdateLayout({ ...toPersistedLayout(nextQueues, layout), ...(patch || {}) });
  };
  const patchLayout = (patch: Partial<TopicQueueLayout>) => {
    if (!onUpdateLayout) return;
    onUpdateLayout({ ...toPersistedLayout(queues, layout), ...patch });
  };

  const cloneQueues = () => queues.map((q) => ({ ...q, tasks: [...q.tasks] }));

  const moveTask = (taskId: string, toQueueId: string, beforeId: string | null) => {
    const next = cloneQueues();
    let moving: ProjectTask | undefined;
    for (const q of next) {
      const i = q.tasks.findIndex((t) => t.id === taskId);
      if (i >= 0) {
        moving = q.tasks[i];
        q.tasks.splice(i, 1);
      }
    }
    if (!moving) return;
    const target = next.find((q) => q.id === toQueueId) || next[0];
    const at = beforeId ? target.tasks.findIndex((t) => t.id === beforeId) : -1;
    if (at >= 0) target.tasks.splice(at, 0, moving);
    else target.tasks.push(moving);
    commit(next);
  };

  // ── stepless lane height drag ──
  useEffect(() => {
    if (liveHeight === null) return;
    const onMove = (e: PointerEvent) => {
      const st = resizeRef.current;
      if (!st) return;
      const h = Math.max(MIN_TOPIC_LANE_HEIGHT, Math.min(MAX_TOPIC_LANE_HEIGHT, st.startH + (e.clientY - st.startY)));
      setLiveHeight(Math.round(h));
    };
    const onUp = () => {
      resizeRef.current = null;
      const h = liveHeightRef.current;
      if (h !== null) patchLayout({ laneHeight: h });
      setLiveHeight(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveHeight !== null]);

  const passesFilter = (t: ProjectTask) => {
    const s = statsById[t.id];
    if (!s || filter === "all") return true;
    if (filter === "doing") return s.doingCount > 0;
    if (filter === "todo") return s.doneCount === 0 && s.doingCount === 0;
    return s.percent >= 60;
  };

  const sortDoingFirst = () => {
    const rank = (t: ProjectTask) => {
      const s = statsById[t.id];
      if (!s) return [3, 0];
      if (s.totalTodos > 0 && s.doneCount === s.totalTodos) return [2, -s.percent];
      if (s.doingCount > 0) return [0, -s.percent];
      return [1, -s.percent];
    };
    const next = cloneQueues().map((q) => ({
      ...q,
      tasks: [...q.tasks].sort((a, b) => {
        const ra = rank(a);
        const rb = rank(b);
        return ra[0] - rb[0] || ra[1] - rb[1];
      })
    }));
    commit(next);
  };

  const createQueue = () => {
    const next = cloneQueues();
    next.push({
      id: topicQueueUid(),
      name: newQueueName.trim(),
      color: newQueueColor,
      taskIds: [],
      tasks: []
    });
    commit(next);
    setCreatingQueue(false);
    setNewQueueName("");
    setNewQueueColor(TOPIC_QUEUE_PALETTE[(next.length + 1) % TOPIC_QUEUE_PALETTE.length]);
  };

  const deleteQueue = (qid: string) => {
    if (queues.length <= 1) return;
    const next = cloneQueues();
    const idx = next.findIndex((q) => q.id === qid);
    if (idx < 0) return;
    const [removed] = next.splice(idx, 1);
    const heir = next[Math.max(0, idx - 1)];
    heir.tasks.push(...removed.tasks);
    commit(next);
  };

  const shiftQueue = (qid: string, dir: -1 | 1) => {
    const next = cloneQueues();
    const i = next.findIndex((q) => q.id === qid);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    commit(next);
  };

  const cycleCardColor = (taskId: string, laneColor: string) => {
    const cur = cardColors[taskId];
    const palette = TOPIC_QUEUE_PALETTE.filter((c) => c.toLowerCase() !== laneColor.toLowerCase());
    const nextColors = { ...cardColors };
    if (!cur) nextColors[taskId] = palette[0];
    else {
      const i = palette.findIndex((c) => c.toLowerCase() === cur.toLowerCase());
      if (i < 0 || i >= palette.length - 1) delete nextColors[taskId];
      else nextColors[taskId] = palette[i + 1];
    }
    patchLayout({ cardColors: nextColors });
  };

  const commitRename = (q: EffectiveTopicQueue) => {
    const next = cloneQueues().map((x) => (x.id === q.id ? { ...x, name: renameDraft.trim() } : x));
    commit(next);
    setRenamingId(null);
  };

  const trackColor = bgIsLight ? "rgba(0,0,0,0.09)" : "rgba(255,255,255,0.12)";
  const laneBg = bgIsLight ? "rgba(255,255,255,0.42)" : "rgba(0,0,0,0.16)";
  const cardBg = bgIsLight ? "rgba(255,255,255,0.78)" : "rgba(0,0,0,0.26)";
  const cardBorder = bgIsLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.09)";
  const pillBase =
    "px-1.5 py-[1px] rounded-md text-[10.5px] cursor-pointer transition-colors whitespace-nowrap";

  const filterPills: Array<{ id: StatusFilter; label: string }> = [
    { id: "all", label: "全部" },
    { id: "doing", label: "推进中" },
    { id: "todo", label: "待启动" },
    { id: "high", label: "高进度" }
  ];

  const renderLane = (q: EffectiveTopicQueue, qi: number) => {
    const { name, isAuto } = getQueueDisplayName(q);
    const visible = q.tasks.filter(passesFilter);
    let done = 0;
    let total = 0;
    let doing = 0;
    for (const t of q.tasks) {
      const s = statsById[t.id];
      if (!s) continue;
      done += s.doneCount;
      total += s.totalTodos;
      doing += s.doingCount;
    }
    const lanePct = total > 0 ? (done / total) * 100 : 0;
    const laneDoingPct = total > 0 ? (doing / total) * 100 : 0;
    const isDropLane = dragTaskId !== null && dropTarget?.queueId === q.id;

    return (
      <div
        key={q.id}
        className="lane-col group/lane relative flex flex-col rounded-lg border min-w-0"
        style={{
          backgroundColor: laneBg,
          borderColor: isDropLane ? q.color : cardBorder,
          boxShadow: isDropLane ? `0 0 0 1px ${q.color}55` : undefined,
          ...(horizontalMode === "scroll" ? { width: 210, flex: "0 0 210px" } : {})
        }}
      >
        <span
          aria-hidden="true"
          className="absolute left-0 right-0 top-0 h-[2.5px] rounded-t-lg"
          style={{ backgroundColor: q.color, opacity: 0.85 }}
        />
        {/* Lane header */}
        <div className="flex items-center gap-1 px-1.5 pt-2 pb-1 min-w-0">
          <button
            type="button"
            disabled={!editable}
            onClick={() => commit(cloneQueues().map((x) => (x.id === q.id ? { ...x, color: nextQueueColor(x.color) } : x)))}
            title="点击切换队列颜色"
            className="w-2.5 h-2.5 rounded-full shrink-0 cursor-pointer ring-1 ring-black/10"
            style={{ backgroundColor: q.color }}
          />
          {renamingId === q.id ? (
            <input
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={() => commitRename(q)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename(q);
                if (e.key === "Escape") setRenamingId(null);
              }}
              placeholder="留空 = 自动命名"
              className="flex-1 min-w-0 bg-transparent border-b border-current/30 outline-none text-[11.5px] font-semibold px-0.5"
            />
          ) : (
            <button
              type="button"
              disabled={!editable}
              onClick={() => {
                setRenamingId(q.id);
                setRenameDraft(q.name || "");
              }}
              title={isAuto ? `自动命名：${name}（点击自定义名称）` : `${name}（点击重命名，清空恢复自动命名）`}
              className="flex-1 min-w-0 text-left truncate text-[11.5px] font-semibold cursor-text"
            >
              {name}
            </button>
          )}
          {isAuto && renamingId !== q.id && (
            <span className="shrink-0 px-1 rounded text-[8.5px] leading-[14px] opacity-60 border border-current/20">自动</span>
          )}
          <span className="shrink-0 text-[10px] opacity-55 tabular-nums">{q.tasks.length}</span>
          <CircularProgressRing
            size={22}
            stroke={2.5}
            donePct={lanePct}
            doingPct={laneDoingPct}
            color={lanePct >= 100 ? progressGreen : q.color}
            doingColor={runningAmber}
            trackColor={trackColor}
            showText={false}
          />
        </div>
        {/* Lane hover tools */}
        {editable && (
          <div className="absolute right-1 top-[26px] z-10 hidden group-hover/lane:flex items-center gap-0.5 rounded-md px-0.5 text-[10.5px] shadow-sm"
            style={{ backgroundColor: bgColor, color: textColor || undefined }}
          >
            <button type="button" disabled={qi === 0} onClick={() => shiftQueue(q.id, -1)} title="左移队列" className="px-1 rounded hover:bg-current/10 disabled:opacity-25 cursor-pointer">‹</button>
            <button type="button" disabled={qi === queues.length - 1} onClick={() => shiftQueue(q.id, 1)} title="右移队列" className="px-1 rounded hover:bg-current/10 disabled:opacity-25 cursor-pointer">›</button>
            {onCreateTaskInTopic && (
              <button type="button" onClick={() => onCreateTaskInTopic(topic.id, q.id)} title="在此队列新建长任务" className="px-1 rounded hover:bg-current/10 cursor-pointer">+</button>
            )}
            {queues.length > 1 && (
              <button
                type="button"
                onClick={() => deleteQueue(q.id)}
                title="删除队列（队列内长任务会移入相邻队列，不会删除任务）"
                className="px-1 rounded hover:bg-current/10 cursor-pointer"
              >
                ×
              </button>
            )}
          </div>
        )}
        {/* Lane body */}
        <div
          className="lane-scroll relative px-1.5 pb-1.5 space-y-1.5"
          style={{
            height: laneHeight,
            maskImage: "linear-gradient(to bottom, black calc(100% - 14px), transparent)",
            WebkitMaskImage: "linear-gradient(to bottom, black calc(100% - 14px), transparent)"
          }}
          onDragOver={(e) => {
            if (!dragTaskId) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (e.target === e.currentTarget) setDropTarget({ queueId: q.id, beforeId: null });
          }}
          onDrop={(e) => {
            e.preventDefault();
            const id = e.dataTransfer.getData(DRAG_MIME) || dragTaskId;
            if (id && dropTarget) moveTask(id, dropTarget.queueId, dropTarget.beforeId);
            else if (id) moveTask(id, q.id, null);
            setDragTaskId(null);
            setDropTarget(null);
          }}
        >
          {visible.length === 0 && (
            <div className="mt-2 px-2 py-3 rounded-md border border-dashed border-current/20 text-[10.5px] opacity-55 text-center">
              {q.tasks.length === 0 ? "拖入长任务到此队列" : "无符合筛选的长任务"}
            </div>
          )}
          {visible.map((t) => {
            const s = statsById[t.id] || { totalTodos: 0, doneCount: 0, doingCount: 0, percent: 0 };
            const cardColor = cardColors[t.id] || q.color;
            const isDone = s.totalTodos > 0 && s.doneCount === s.totalTodos;
            const showBefore = dragTaskId && dropTarget?.queueId === q.id && dropTarget.beforeId === t.id && dragTaskId !== t.id;
            return (
              <React.Fragment key={t.id}>
                {showBefore && <div className="h-[2px] rounded-full" style={{ backgroundColor: q.color }} />}
                <div
                  draggable={editable}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG_MIME, t.id);
                    e.dataTransfer.effectAllowed = "move";
                    setDragTaskId(t.id);
                  }}
                  onDragEnd={() => {
                    setDragTaskId(null);
                    setDropTarget(null);
                  }}
                  onDragOver={(e) => {
                    if (!dragTaskId) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const after = e.clientY > rect.top + rect.height / 2;
                    const idx = visible.findIndex((x) => x.id === t.id);
                    const beforeId = after ? visible[idx + 1]?.id ?? null : t.id;
                    setDropTarget({ queueId: q.id, beforeId });
                  }}
                  onClick={() => onOpenProject?.(t.id)}
                  title={`${t.title || "未命名长任务"}\n点击进入详情 · 拖拽调整队列/顺序`}
                  className="group/tcard relative overflow-hidden rounded-md border pl-2.5 pr-1.5 py-1.5 cursor-pointer transition-all hover:shadow-sm flex items-center gap-1.5"
                  style={{
                    backgroundColor: cardBg,
                    borderColor: cardBorder,
                    opacity: dragTaskId === t.id ? 0.4 : 1
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-0 top-0 bottom-0 w-[3px]"
                    style={{ backgroundColor: cardColor, opacity: s.percent > 0 || s.doingCount > 0 ? 0.95 : 0.45 }}
                  />
                  <div className="flex-1 min-w-0 space-y-0.5">
                    <div className="text-[11.5px] font-medium leading-snug line-clamp-2 break-all">
                      {t.title || "未命名长任务"}
                    </div>
                    <div className="flex items-center gap-1.5 text-[9.5px] opacity-70 font-mono tabular-nums">
                      <span>
                        {s.doneCount}/{s.totalTodos}
                      </span>
                      {s.doingCount > 0 ? (
                        <span style={{ color: runningAmber }} className="font-semibold opacity-100">
                          ●{s.doingCount}
                        </span>
                      ) : isDone ? (
                        <span style={{ color: progressGreen }} className="font-semibold opacity-100">✓</span>
                      ) : null}
                      <span className="ml-auto hidden group-hover/tcard:inline-flex items-center gap-1 font-sans">
                        {editable && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              cycleCardColor(t.id, q.color);
                            }}
                            title={cardColors[t.id] ? "切换单卡颜色（循环后恢复继承队列色）" : "为此卡片单独标色"}
                            className="w-2.5 h-2.5 rounded-full ring-1 ring-current/25 cursor-pointer"
                            style={{ backgroundColor: cardColors[t.id] || "transparent" }}
                          />
                        )}
                        {onAssignTaskToTopic && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAssignTaskToTopic(t.id, null);
                            }}
                            title="从本课题移出（恢复为独立长任务）"
                            className="px-0.5 rounded hover:bg-current/10 cursor-pointer"
                          >
                            移出
                          </button>
                        )}
                      </span>
                    </div>
                  </div>
                  <CircularProgressRing
                    size={32}
                    stroke={3}
                    donePct={s.percent}
                    doingPct={s.totalTodos > 0 ? (s.doingCount / s.totalTodos) * 100 : 0}
                    color={isDone ? progressGreen : cardColor}
                    doingColor={runningAmber}
                    trackColor={trackColor}
                  />
                </div>
              </React.Fragment>
            );
          })}
          {dragTaskId && dropTarget?.queueId === q.id && dropTarget.beforeId === null && (
            <div className="h-[2px] rounded-full" style={{ backgroundColor: q.color }} />
          )}
          <div className="h-2" />
        </div>
      </div>
    );
  };

  return (
    <div className="pt-2 border-t border-current/10 space-y-2 pl-0.5 font-ui select-none">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="inline-flex items-center gap-1 font-medium opacity-75 hover:opacity-100 cursor-pointer"
          >
            <span>{collapsed ? "▸" : "▾"}</span>
            <span>
              长任务泳道（{queues.length} 队列 · {childTasks.length} 个）
            </span>
          </button>
          {!collapsed && childTasks.length > 0 && (
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-current/12">
              {filterPills.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  className={pillBase}
                  style={
                    filter === f.id
                      ? { backgroundColor: `${stripeAccent}22`, color: stripeAccent, fontWeight: 600 }
                      : { opacity: 0.7 }
                  }
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="relative flex flex-wrap items-center gap-1.5">
          {!collapsed && editable && (
            <>
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-current/12">
                {(["fit", "scroll"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => patchLayout({ horizontalMode: m })}
                    title={m === "fit" ? "所有队列按窗口宽度自适应全部展示" : "队列保持舒适宽度，可横向滚动"}
                    className={pillBase}
                    style={
                      horizontalMode === m
                        ? { backgroundColor: `${stripeAccent}22`, color: stripeAccent, fontWeight: 600 }
                        : { opacity: 0.7 }
                    }
                  >
                    {m === "fit" ? "⊞ 横向全展" : "⇄ 横向滚动"}
                  </button>
                ))}
              </div>
              {childTasks.length > 1 && (
                <button
                  type="button"
                  onClick={sortDoingFirst}
                  title="各队列内：推进中置顶 → 待启动 → 已完成，同组按进度降序"
                  className="px-2 py-0.5 rounded-md border border-current/15 text-[10.5px] opacity-80 hover:opacity-100 hover:bg-current/10 cursor-pointer"
                >
                  ⇅ 推进置顶
                </button>
              )}
              <button
                type="button"
                onClick={() => setCreatingQueue((v) => !v)}
                className="px-2 py-0.5 rounded-md border border-current/15 text-[10.5px] opacity-80 hover:opacity-100 hover:bg-current/10 cursor-pointer"
              >
                + 新建队列
              </button>
            </>
          )}
          {unassignedTasks.length > 0 && onAssignTaskToTopic && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setAttachMenuOpen((v) => !v)}
                className="px-2 py-0.5 rounded-md border border-current/15 text-[10.5px] opacity-80 hover:opacity-100 hover:bg-current/10 cursor-pointer"
              >
                + 归入已有长任务 ▾
              </button>
              {attachMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setAttachMenuOpen(false)} />
                  <div
                    className="absolute right-0 top-full mt-1 z-50 w-[230px] max-h-56 overflow-y-auto fine-scroll rounded-lg border border-current/15 shadow-xl p-1 text-[11.5px]"
                    style={{ backgroundColor: bgColor, color: textColor || undefined }}
                  >
                    <div className="px-2 py-1 text-[10px] opacity-55">选择未归类的独立长任务归入本课题</div>
                    {unassignedTasks.map((ut) => (
                      <button
                        key={ut.id}
                        type="button"
                        onClick={() => {
                          onAssignTaskToTopic(ut.id, topic.id);
                          setAttachMenuOpen(false);
                        }}
                        className="w-full text-left px-2 py-1 rounded hover:bg-current/10 truncate cursor-pointer"
                      >
                        {ut.title || "未命名长任务"}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          {onCreateTaskInTopic && (
            <button
              type="button"
              onClick={() => onCreateTaskInTopic(topic.id)}
              className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md border border-dashed border-current/25 text-[10.5px] opacity-80 hover:opacity-100 hover:bg-current/10 cursor-pointer"
            >
              <PlusIcon size={10} />
              <span>新建长任务</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline new-queue creator */}
      {!collapsed && creatingQueue && (
        <div className="flex flex-wrap items-center gap-2 px-2 py-1.5 rounded-lg border border-current/15 text-[11px]">
          <input
            autoFocus
            value={newQueueName}
            onChange={(e) => setNewQueueName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") createQueue();
              if (e.key === "Escape") setCreatingQueue(false);
            }}
            placeholder="队列名称（留空 = 按任务内容自动命名）"
            className="flex-1 min-w-[160px] bg-transparent border-b border-current/25 outline-none px-0.5 py-0.5"
          />
          <div className="flex items-center gap-1">
            {TOPIC_QUEUE_PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setNewQueueColor(c)}
                className="w-3.5 h-3.5 rounded-full cursor-pointer"
                style={{
                  backgroundColor: c,
                  boxShadow: newQueueColor === c ? `0 0 0 2px ${bgColor}, 0 0 0 3.5px ${c}` : undefined
                }}
              />
            ))}
          </div>
          <button type="button" onClick={createQueue} className="px-2 py-0.5 rounded-md text-white cursor-pointer" style={{ backgroundColor: newQueueColor }}>
            创建
          </button>
          <button type="button" onClick={() => setCreatingQueue(false)} className="px-1.5 py-0.5 rounded-md opacity-70 hover:opacity-100 hover:bg-current/10 cursor-pointer">
            取消
          </button>
        </div>
      )}

      {!collapsed &&
        (childTasks.length === 0 && queues.length <= 1 ? (
          <div className="px-3 py-3 rounded-lg border border-dashed border-current/20 text-[11.5px] opacity-65 text-center">
            该课题暂未收纳长任务 — 点击右上角「新建长任务」或「归入已有长任务」，也可右键顶栏任意长任务标签将其归入本课题。
          </div>
        ) : (
          <div>
            {horizontalMode === "fit" ? (
              <div
                className="grid gap-1.5"
                style={{ gridTemplateColumns: `repeat(${queues.length}, minmax(0, 1fr))` }}
              >
                {queues.map(renderLane)}
              </div>
            ) : (
              <div className="pool-scroll pb-1">
                <div className="flex gap-1.5 w-max">{queues.map(renderLane)}</div>
              </div>
            )}
            {/* Stepless bottom-edge height handle */}
            <div
              className={`pool-resize-handle relative flex items-center justify-center h-3 mt-0.5 ${liveHeight !== null ? "is-dragging" : ""}`}
              onPointerDown={(e) => {
                e.preventDefault();
                resizeRef.current = { startY: e.clientY, startH: laneHeight };
                setLiveHeight(laneHeight);
              }}
              onDoubleClick={() => patchLayout({ laneHeight: DEFAULT_TOPIC_LANE_HEIGHT })}
              title="按住上下拖拽无极调节泳道高度（双击复位）"
            >
              <span className="pool-resize-grip h-[3px] w-9 rounded-full" style={{ backgroundColor: stripeAccent }} />
              {liveHeight !== null && (
                <span
                  className="absolute right-0 -top-0.5 px-1.5 py-[1px] rounded text-[10px] tabular-nums font-mono"
                  style={{ backgroundColor: `${stripeAccent}22`, color: stripeAccent }}
                >
                  ↕ 拖拽调高 · {liveHeight}px（双击复位）
                </span>
              )}
            </div>
          </div>
        ))}
    </div>
  );
};
