import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ProjectFootprintsMap, ProjectTask, TopicQueueLayout } from "../types";
import { computeProjectStats } from "../projectUtils";
import { ACTIVITY_RULES, getTopicActivity, type TopicActivityMap } from "../topicActivity";
import {
  DEFAULT_TOPIC_LANE_HEIGHT, MIN_TOPIC_LANE_HEIGHT, MAX_TOPIC_LANE_HEIGHT, LANE_GAP, MIN_LANE_WIDTH, MAX_LANE_WIDTH,
  TOPIC_QUEUE_PALETTE, clampLaneHeight, clampLaneWidth, getManualAssignments, getQueueDisplayName, moveCategoryTask,
  newActivityCategories, nextQueueColor, requestedWidths, resolveEffectiveTopicQueues, toPersistedLayout,
  topicQueueUid, type EffectiveTopicQueue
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
  topic: ProjectTask; childTasks: ProjectTask[]; unassignedTasks: ProjectTask[]; layout?: TopicQueueLayout;
  footprints?: ProjectFootprintsMap; todayYMD?: string; activity?: TopicActivityMap;
  bgIsLight: boolean; bgColor: string; textColor?: string | null; stripeAccent: string; progressGreen: string; runningAmber: string;
  onUpdateLayout?: (next: TopicQueueLayout) => void;
  onOpenProject?: (projectId: string) => void;
  onAssignTaskToTopic?: (taskId: string, topicId: string | null) => void;
  onCreateTaskInTopic?: (topicId: string, queueId?: string) => void;
}

type Menu = { kind: "move" | "manage" | "delete" | "attach" | "rules"; id?: string; anchor: HTMLElement };
type Sizing = { id: string; origin: number; initial: number; value: number };
const TOPIC_HEIGHT = "__height";
const filters: { id: StatusFilter; label: string; title: string }[] = [
  { id: "all", label: "全部", title: "显示所有进度" }, { id: "doing", label: "推进中", title: "含正在推进的待办项" },
  { id: "todo", label: "待启动", title: "无已完成或推进中的待办项" }, { id: "high", label: "高进度", title: "待办完成比例至少 60%" }
];
const getName = (q: EffectiveTopicQueue) => getQueueDisplayName(q).name;
const desc = (q: EffectiveTopicQueue) => q.activityRule ? ACTIVITY_RULES[q.activityRule].description : "手动整理，不按活跃度调整。";
const summary = { sustained: "跨周持续推进", recent: "近一周有推进", quiet: "近期未见推进" } as const;
const inkFor = (light: boolean, override?: string | null) => override || (light ? "#26342e" : "#e8eee9");

export const TopicSwimlanePool: React.FC<TopicSwimlanePoolProps> = ({
  topic, childTasks, unassignedTasks, layout, footprints, todayYMD, activity: givenActivity,
  bgIsLight, bgColor, textColor, stripeAccent, progressGreen, runningAmber,
  onUpdateLayout, onOpenProject, onCreateTaskInTopic, onAssignTaskToTopic
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [menu, setMenu] = useState<Menu | null>(null);
  const [editor, setEditor] = useState<{ id?: string; name: string; color: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [available, setAvailable] = useState(0);
  const [live, setLive] = useState<Sizing | null>(null);
  const sizing = useRef<Sizing | null>(null);
  const ink = inkFor(bgIsLight, textColor);
  const editable = !!onUpdateLayout;
  const activity = useMemo(() => givenActivity ?? getTopicActivity(childTasks, footprints, todayYMD), [childTasks, footprints, todayYMD, givenActivity]);
  const queues = useMemo(() => resolveEffectiveTopicQueues(childTasks, layout, stripeAccent, activity), [childTasks, layout, stripeAccent, activity]);
  const stats = useMemo(() => new Map(childTasks.map(t => [t.id, computeProjectStats(t.lines)])), [childTasks]);
  const pins = useMemo(() => getManualAssignments(layout), [layout]);
  const track = bgIsLight ? "rgba(39,54,49,.12)" : "rgba(235,245,241,.19)";
  const mode = layout?.horizontalMode || "fit";
  const rowHeight = live?.id === TOPIC_HEIGHT ? live.value : clampLaneHeight(layout?.laneHeight);
  const widthGroups = live && live.id !== TOPIC_HEIGHT ? queues.map(q => q.id === live.id ? { ...q, width: live.value } : q) : queues;
  const widths = requestedWidths(widthGroups, available, mode);
  const overflow = available > 0 && widths.reduce((a, b) => a + b, (widths.length - 1) * LANE_GAP) > available + 1;
  const customWidths = widthGroups.some(q => q.width !== undefined);
  const missingRules = newActivityCategories().filter(spec => !queues.some(q => q.activityRule === spec.activityRule));
  const announce = (msg: string) => setNotice(msg);
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(""), 3600);
    return () => window.clearTimeout(id);
  }, [notice]);

  const save = (q = queues, patch: Partial<TopicQueueLayout> = {}, assignments = pins) =>
    onUpdateLayout?.({ ...toPersistedLayout(q, layout, assignments), ...patch });
  const move = (id: string, dest: string, before: string | null, pin = false) => {
    const next = moveCategoryTask(queues, layout, id, dest, before, pin);
    if (!next || !onUpdateLayout) return;
    onUpdateLayout(next);
    const q = queues.find(g => g.id === dest)!;
    announce(`已放入「${getName(q)}」`);
  };
  const drag = useCategoryDrag((id, t) => move(id, t.categoryId, t.beforeId));
  const requestBoardFocus = (attr: "taskGrip" | "categoryOptions", id: string) => {
    requestAnimationFrame(() => Array.from(drag.viewport.current?.querySelectorAll<HTMLElement>(attr === "taskGrip" ? "[data-task-grip]" : "[data-category-options]") || [])
      .find(el => el.dataset[attr] === id)?.focus({ preventScroll: true }));
  };
  useLayoutEffect(() => {
    const el = drag.viewport.current;
    if (!el || collapsed) return;
    const measure = () => setAvailable(Math.max(0, el.clientWidth - 12)); // 6px inner clearance at each outer edge
    measure();
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [collapsed, drag.viewport]);

  const open = (kind: Menu["kind"], anchor: HTMLElement, id?: string) => setMenu(old =>
    old?.kind === kind && old.id === id ? null : { kind, anchor, id });
  const close = () => setMenu(null);
  const chooseMode = (m: "fit" | "scroll") => {
    save(queues.map(q => ({ ...q, width: undefined })), { horizontalMode: m });
    if (m === "fit") drag.viewport.current?.scrollTo({ left: 0 });
  };
  const setSize = (id: string, n?: number) => {
    if (id === TOPIC_HEIGHT) save(queues, { laneHeight: clampLaneHeight(n) });
    else save(queues.map(q => q.id === id ? { ...q, width: n !== undefined ? clampLaneWidth(n) : undefined } : q));
  };
  const resizeKeys = (e: React.KeyboardEvent, id: string, value: number) => {
    const vertical = id === TOPIC_HEIGHT;
    if (e.key === "Home") { e.preventDefault(); setSize(id); }
    if (e.key === (vertical ? "ArrowUp" : "ArrowLeft") || e.key === (vertical ? "ArrowDown" : "ArrowRight")) {
      e.preventDefault(); setSize(id, value + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -16 : 16));
    }
  };
  const startSize = (e: React.PointerEvent<HTMLButtonElement>, id: string, value: number) => {
    if (!editable || e.button !== 0 || !e.isPrimary) return;
    e.preventDefault(); e.stopPropagation();
    const v = { id, origin: id === TOPIC_HEIGHT ? e.clientY : e.clientX, initial: value, value };
    e.currentTarget.setPointerCapture(e.pointerId); sizing.current = v; setLive(v);
  };
  const onSizeMove = (e: React.PointerEvent) => {
    const s = sizing.current;
    if (!s || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const n = s.initial + (s.id === TOPIC_HEIGHT ? e.clientY : e.clientX) - s.origin;
    const next = { ...s, value: s.id === TOPIC_HEIGHT ? clampLaneHeight(n) : clampLaneWidth(n) };
    sizing.current = next; setLive(next);
  };
  const endSize = (e: React.PointerEvent, commit: boolean) => {
    const s = sizing.current;
    if (!s) return;
    sizing.current = null; setLive(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (commit && s.value !== s.initial) setSize(s.id, s.value);
  };
  const cycleColor = (id: string, inherited: string) => {
    const colors = { ...layout?.cardColors };
    const cycle = TOPIC_QUEUE_PALETTE.filter(c => c.toLowerCase() !== inherited.toLowerCase());
    const index = cycle.indexOf(colors[id]);
    if (index + 1 >= cycle.length) delete colors[id]; else colors[id] = cycle[index + 1];
    save(queues, { cardColors: colors });
  };
  const sortByProgress = () => {
    const rank = (t: ProjectTask) => {
      const s = stats.get(t.id)!;
      return s.totalTodos > 0 && s.totalTodos === s.doneCount ? 2 : s.doingCount ? 0 : 1;
    };
    save(queues.map(q => ({ ...q, tasks: [...q.tasks].sort((a, b) => rank(a) - rank(b) || stats.get(b.id)!.percent - stats.get(a.id)!.percent) })));
    announce("已按进度调整各分类内部的顺序");
  };
  const passes = (t: ProjectTask) => {
    const s = stats.get(t.id)!;
    return filter === "all" || (filter === "doing" ? s.doingCount > 0 : filter === "todo" ? !s.doingCount && !s.doneCount : s.percent >= 60);
  };
  const saveEditor = () => {
    if (!editor) return;
    const name = editor.name.trim();
    if (editor.id) save(queues.map(q => q.id === editor.id ? { ...q, name, color: editor.color } : q));
    else save([...queues, { id: topicQueueUid(), name: name || "自定义分类", color: editor.color, taskIds: [], tasks: [] }]);
    setEditor(null);
  };
  const reorderGroup = (q: EffectiveTopicQueue, by: number) => {
    const ix = queues.indexOf(q), dest = ix + by;
    if (ix < 0 || dest < 0 || dest >= queues.length) return;
    const next = [...queues]; [next[ix], next[dest]] = [next[dest], next[ix]]; save(next);
    close(); requestBoardFocus("categoryOptions", q.id);
  };
  const remove = (q: EffectiveTopicQueue) => {
    const destination = queues.find(k => k.id !== q.id);
    if (!destination) return;
    const nextPins = { ...pins };
    // Preserve the location of manually placed tasks, including currently archived ones.
    for (const id of Object.keys(nextPins)) if (nextPins[id] === q.id) nextPins[id] = destination.id;
    for (const t of q.tasks) nextPins[t.id] = destination.id;
    save(queues.filter(k => k.id !== q.id).map(k => k.id === destination.id ? { ...k, tasks: [...k.tasks, ...q.tasks] } : k), {}, nextPins);
    close(); announce(`已删除分类，长任务保留在「${getName(destination)}」`); requestBoardFocus("categoryOptions", destination.id);
  };
  const menuGroup = queues.find(q => q.id === menu?.id);
  const taskGroup = menu?.kind === "move" ? queues.find(q => q.tasks.some(t => t.id === menu.id)) : undefined;
  const menuTask = taskGroup?.tasks.find(t => t.id === menu?.id);
  const numShown = childTasks.filter(passes).length;
  const variableStyle = { "--tf-board-ink": ink, "--tf-board-accent": stripeAccent, "--tf-card-bg": bgIsLight ? "rgba(255,255,255,.84)" : "rgba(24,29,35,.64)",
    "--tf-lane-bg": bgIsLight ? "rgba(245,248,245,.65)" : "rgba(15,20,24,.3)" } as React.CSSProperties;

  return <section className="tf-category-board font-ui" data-topic-board="" aria-label="课题长任务分类" style={variableStyle}
    onClickCapture={e => { if (e.detail > 0 && performance.now() < drag.suppressClickUntil.current) { e.stopPropagation(); e.preventDefault(); } }}>
    <div className="tf-board-header">
      <button type="button" className="tf-board-title" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed}>
        <span aria-hidden="true">{collapsed ? "▸" : "▾"}</span> 长任务分类 <small>{queues.length} 类 · {childTasks.length} 个</small>
      </button>
      {!collapsed && <button type="button" className="tf-text-button" onClick={e => open("rules", e.currentTarget)}>分类依据 <span aria-hidden="true">ⓘ</span></button>}
    </div>
    {!collapsed && <>
      <div className="tf-board-bar"><div className="tf-filters" role="group" aria-label="按进度筛选">
        <span className="tf-label">按进度</span>
        {filters.map(f => <button key={f.id} type="button" title={f.title} aria-pressed={f.id === filter} onClick={() => setFilter(f.id)}>{f.label}</button>)}
      </div>
      {editable && <div className="tf-board-actions">
        {childTasks.length > 1 && <button type="button" onClick={sortByProgress} title="在每个分类内按推进中、待启动、完成排序">⇅ 推进置顶</button>}
        <button type="button" onClick={() => setEditor({ name: "", color: TOPIC_QUEUE_PALETTE[(queues.length + 1) % TOPIC_QUEUE_PALETTE.length] })}>＋ 新建分类</button>
      </div>}</div>
      {editor && <form className="tf-category-editor" onSubmit={e => { e.preventDefault(); saveEditor(); }}>
        <label>{editor.id ? "编辑分类" : "新建分类"} <input autoFocus maxLength={60} aria-label="分类名称" placeholder="分类名称" value={editor.name} onChange={e => setEditor({ ...editor, name: e.target.value })} onKeyDown={e => { if (e.key === "Escape") setEditor(null); }} /></label>
        <div role="group" aria-label="分类颜色" className="tf-color-options">{TOPIC_QUEUE_PALETTE.map((c, i) => <button key={c} type="button" aria-label={`分类色 ${i + 1}`} aria-pressed={editor.color === c} onClick={() => setEditor({ ...editor, color: c })}><i style={{ backgroundColor: c }} /></button>)}</div>
        <button type="submit" className="tf-primary">{editor.id ? "保存" : "创建"}</button><button type="button" onClick={() => setEditor(null)}>取消</button>
      </form>}
      <div className="tf-board-context">
        <div className="tf-view-modes" role="group" aria-label="横向布局">
          {editable && <><button type="button" title="按可用宽度重置所有列；窄窗口保留可读宽度" aria-pressed={!customWidths && mode === "fit"} onClick={() => chooseMode("fit")}>⊞ 横向全展</button>
          <button type="button" title="用舒适列宽展开；空间不足时横向滚动" aria-pressed={!customWidths && mode === "scroll"} onClick={() => chooseMode("scroll")}>⇄ 横向滚动</button>{customWidths && <span className="tf-width-status">自调 · {overflow ? "可横向滚动" : "已全展"}</span>}</>}
        </div>
        <div className="tf-add-actions">
          {!!unassignedTasks.length && onAssignTaskToTopic && <button type="button" onClick={e => open("attach", e.currentTarget)}>归入已有长任务</button>}
          {onCreateTaskInTopic && <button type="button" onClick={() => onCreateTaskInTopic(topic.id)}>＋ 新建长任务</button>}
        </div>
      </div>
      <div ref={drag.viewport} data-category-scroll="" data-layout={overflow ? "scroll" : "fit"} className="tf-category-scroll" aria-label="分类看板">
        <div className="tf-category-track" style={{ gap: LANE_GAP }}>
          {queues.map((q, index) => {
            const name = getName(q);
            const tasks = q.tasks.filter(passes);
            const isTarget = drag.target?.categoryId === q.id;
            const pinned = q.tasks.filter(t => pins[t.id] === q.id).length;
            const laneProps = { "--tf-lane-accent": q.color, flexBasis: widths[index] } as React.CSSProperties;
            return <section key={q.id} data-category-lane={q.id} data-drop-target={isTarget || undefined} className="tf-category-lane" style={laneProps} aria-label={name}>
              <div className="tf-lane-header">
                <div className="tf-lane-title"><span className="tf-lane-dot" /><h4 title={name}>{name}</h4><span className="tf-count">{filter === "all" ? q.tasks.length : `${tasks.length}/${q.tasks.length}`}</span></div>
                {editable && <button type="button" className="tf-lane-more" data-category-options={q.id} aria-label={`管理分类：${name}`} aria-haspopup="dialog" onClick={e => open("manage", e.currentTarget, q.id)} title="重命名、颜色、顺序及更多">···</button>}
                <div className="tf-lane-meta" title={desc(q)}>{q.activityRule ? summary[q.activityRule] : "自定义分类"}{pinned > 0 && <span> · {pinned} 项手动</span>}</div>
              </div>
              <div data-category-body="" className="tf-category-body" style={{ height: rowHeight }}>
                {tasks.length === 0 && <div className="tf-board-empty">{q.tasks.length ? "无符合此进度的任务" : "拖入长任务到此分类"}</div>}
                {tasks.map(t => {
                  const s = stats.get(t.id)!, a = activity.get(t.id);
                  const title = t.title || "未命名长任务";
                  const cardColor = layout?.cardColors?.[t.id] || q.color;
                  return <div key={t.id} data-task-card={t.id} data-dragging={drag.dragging?.id === t.id || undefined}
                    data-insert-before={isTarget && drag.target?.beforeId === t.id || undefined}
                    className="tf-task-card" style={{ "--tf-card-accent": cardColor } as React.CSSProperties}
                    onPointerDown={e => { if (editable && !(e.target as Element).closest("[data-card-action]")) drag.start(e, t.id, title, false); }}>
                    {editable && <button type="button" className="tf-task-grip" data-card-action="" data-task-grip={t.id}
                      title="按住拖动；点击或按回车选择目标分类" aria-label={`移动任务：${title}`} aria-haspopup="dialog"
                      onPointerDown={e => drag.start(e, t.id, title, true)} onClick={e => open("move", e.currentTarget, t.id)}>
                      <svg width="12" height="18" viewBox="0 0 12 18" aria-hidden="true" fill="currentColor">{[3, 9, 15].map(y => <g key={y}><circle cx="3" cy={y} r="1.45"/><circle cx="9" cy={y} r="1.45"/></g>)}</svg>
                    </button>}
                    <button type="button" className="tf-card-content" disabled={!onOpenProject} onClick={() => onOpenProject?.(t.id)} title={title}>
                      <strong>{title}</strong>
                      <span className="tf-card-stats" title={`已完成 ${s.doneCount} / ${s.totalTodos} 个待办`}><span>{s.doneCount}/{s.totalTodos}</span>
                        {s.doingCount > 0 && <span style={{ color: runningAmber }}>● {s.doingCount}</span>}
                        {pins[t.id] && <span className="tf-manual">手动</span>}
                      </span>
                    </button>
                    <div className="tf-task-tail">
                      <span title={`完成比例 ${s.percent}%；${a?.lastDay ? "最近推进 " + a.lastDay : "尚无推进时间标记"}`}>
                        <CircularProgressRing size={32} stroke={3} donePct={s.percent} doingPct={s.totalTodos ? s.doingCount / s.totalTodos * 100 : 0} color={s.percent === 100 ? progressGreen : cardColor} doingColor={runningAmber} trackColor={track} />
                      </span>
                      {editable && <button type="button" data-card-action="" className="tf-card-color" aria-label={`更换任务颜色：${title}`} title="更换卡片颜色，循环后恢复分类色" onClick={() => cycleColor(t.id, q.color)}>
                        <span style={{ background: cardColor }} /><small>换色</small></button>}
                    </div>
                  </div>;
                })}
                <div className="tf-end-mark" data-insert-end={isTarget && drag.target?.beforeId === null || undefined}/>
              </div>
              {editable && <button type="button" role="separator" aria-orientation="vertical" aria-label={`调整「${name}」宽度`} aria-valuenow={widths[index]} aria-valuemin={MIN_LANE_WIDTH} aria-valuemax={MAX_LANE_WIDTH}
                data-category-resize={q.id} className="tf-side-handle" title="左右拖动调整列宽 · 方向键微调 · 双击复位"
                onPointerDown={e => startSize(e, q.id, widths[index])} onPointerMove={onSizeMove} onPointerUp={e => endSize(e, true)} onPointerCancel={e => endSize(e, false)} onLostPointerCapture={e => endSize(e, false)}
                onKeyDown={e => resizeKeys(e, q.id, widths[index])} onDoubleClick={() => setSize(q.id)}><i /></button>}
            </section>;
          })}
        </div>
      </div>
      {editable && <button type="button" role="separator" aria-label="调整分类高度" aria-orientation="horizontal" aria-valuemin={MIN_TOPIC_LANE_HEIGHT} aria-valuemax={MAX_TOPIC_LANE_HEIGHT} aria-valuenow={rowHeight} className="tf-bottom-handle" title="上下拖动调整高度 · 双击复位"
        onPointerDown={e => startSize(e, TOPIC_HEIGHT, rowHeight)} onPointerMove={onSizeMove} onPointerUp={e => endSize(e, true)} onPointerCancel={e => endSize(e, false)} onLostPointerCapture={e => endSize(e, false)} onDoubleClick={() => setSize(TOPIC_HEIGHT, DEFAULT_TOPIC_LANE_HEIGHT)} onKeyDown={e => resizeKeys(e, TOPIC_HEIGHT, rowHeight)}><i /></button>}
      <div className="tf-board-foot" role="status" aria-live="polite">{notice || (live ? (live.id === TOPIC_HEIGHT ? "分类高度" : "分类宽度") + " · " + live.value + " px" : filter !== "all" ? `按进度筛选 · 显示 ${numShown} / ${childTasks.length} 项` : editable ? "拖动卡片可跨分类；点击六点手柄也能移动。拖动分类侧边可调宽。" : "按进度筛选不影响分类。")}</div>
    </>}
    {drag.dragging && createPortal(<div ref={drag.ghost} className="tf-drag-ghost" style={{ background: bgColor, color: ink }} aria-hidden="true">⠿ {drag.dragging.title}</div>, document.body)}
    {menu && <CategoryPopover key={menu.kind + (menu.id || "")} anchor={menu.anchor} bg={bgColor} ink={ink} onClose={close}
      label={menu.kind === "move" ? "移动到分类" : menu.kind === "manage" ? "管理分类" : menu.kind === "delete" ? "删除这个分类？" : menu.kind === "attach" ? "归入本课题" : "按什么分类？"}>
      {menu.kind === "rules" && <>
        {newActivityCategories().map(q => <p className="tf-rule" key={q.id}><i style={{ backgroundColor: q.color }}/><span><strong>{ACTIVITY_RULES[q.activityRule!].name}</strong>{ACTIVITY_RULES[q.activityRule!].description}</span></p>)}
        <p className="tf-pop-note">按本地自然日统计。推进日志、待办状态时间标记、后续新增条目、随记和每日足迹计入；同一天只计一次。单纯创建任务、改名或归入课题不计入。旧版无年份手记仅在能确定年份时计入。</p>
        <p className="tf-pop-note">进度筛选不会更改分类。跨分类移动后保留你的选择；在卡片手柄菜单可恢复自动。自动目标分类不存在时，未指定的任务进入首个分类。</p>
        {editable && missingRules.length > 0 && <button type="button" className="tf-menu-action" onClick={() => {
          const ids = new Set(queues.map(q => q.id));
          save([...queues, ...missingRules.map(q => ({ ...q, id: ids.has(q.id) ? topicQueueUid() : q.id, tasks: [] }))]); close(); announce("已补充活跃度分类，保留原有分类和手动归属");
        }}>＋ 补充活跃度分类（{missingRules.length}）</button>}
      </>}
      {menu.kind === "attach" && <>
        <p className="tf-pop-note">选择尚未归入课题的长任务。归入后按当前的分类规则显示。</p>
        {unassignedTasks.map(t => <button type="button" className="tf-menu-action" key={t.id} onClick={() => { onAssignTaskToTopic?.(t.id, topic.id); close(); }}>{t.title || "未命名长任务"}</button>)}
      </>}
      {menu.kind === "move" && menuTask && taskGroup && <>
        <p className="tf-pop-note">{menuTask.title || "未命名长任务"} · 当前：{getName(taskGroup)}</p>
        {queues.map(q => <button type="button" key={q.id} className="tf-menu-action" disabled={taskGroup.id === q.id}
          onClick={() => { move(menuTask.id, q.id, null, true); close(); requestBoardFocus("taskGrip", menuTask.id); }}>
          <i style={{ backgroundColor: q.color }} />{getName(q)}{taskGroup.id === q.id && <small>当前</small>}
        </button>)}
        {pins[menuTask.id] && <button type="button" className="tf-menu-action tf-menu-break" onClick={() => {
          const a = { ...pins }; delete a[menuTask.id]; save(queues, {}, a); close(); announce("此任务已恢复自动分类"); requestBoardFocus("taskGrip", menuTask.id);
        }}>↺ 恢复自动分类</button>}
      </>}
      {menu.kind === "manage" && menuGroup && <>
        <p className="tf-pop-note">{getName(menuGroup)} · {desc(menuGroup)}{menuGroup.activityRule ? " 改名不改变此规则。" : ""}</p>
        <button type="button" className="tf-menu-action" onClick={() => { setEditor({ id: menuGroup.id, name: menuGroup.name || getName(menuGroup), color: menuGroup.color }); close(); }}>编辑名称和颜色</button>
        {onCreateTaskInTopic && <button type="button" className="tf-menu-action" onClick={() => { onCreateTaskInTopic(topic.id, menuGroup.id); close(); }}>＋ 在此分类新建长任务</button>}
        <div className="tf-menu-pair"><button type="button" disabled={queues[0].id === menuGroup.id} onClick={() => reorderGroup(menuGroup, -1)}>← 左移分类</button>
          <button type="button" disabled={queues.at(-1)?.id === menuGroup.id} onClick={() => reorderGroup(menuGroup, 1)}>右移分类 →</button></div>
        <button type="button" className="tf-menu-action" onClick={() => { save(queues.map(q => q.id === menuGroup.id ? { ...q, color: nextQueueColor(q.color) } : q)); close(); }}>更换分类颜色</button>
        {queues.length > 1 && <button type="button" className="tf-menu-action tf-menu-break" onClick={() => setMenu({ ...menu, kind: "delete" })}>删除此分类…</button>}
      </>}
      {menu.kind === "delete" && menuGroup && <>
        <p className="tf-pop-note">仅删除「{getName(menuGroup)}」分类，保留所有长任务。该分类中的 {menuGroup.tasks.length} 个长任务将归到「{getName(queues.find(q => q.id !== menuGroup.id)!)}」，不会移出课题。</p>
        <button type="button" className="tf-menu-action" onClick={close}>取消</button>
        <button type="button" className="tf-menu-action" onClick={() => remove(menuGroup)}>确认删除分类</button>
      </>}
    </CategoryPopover>}
  </section>;
};
