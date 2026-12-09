import type { ProjectTask, TopicActivityRule, TopicQueueLayout, TopicQueueSpec } from "./types";

import { ACTIVITY_RULES, getTopicActivity, type TopicActivityMap } from "./topicActivity";

export const TOPIC_QUEUE_PALETTE = [
  "#3f8f63",
  "#3d6fb6",
  "#c0602f",
  "#8a5cc2",
  "#c2416b",
  "#2f9a9a",
  "#b8901f",
  "#5f6b7a"
];

export const DEFAULT_TOPIC_LANE_HEIGHT = 236;
export const MIN_TOPIC_LANE_HEIGHT = 120;
export const MAX_TOPIC_LANE_HEIGHT = 520;
export const DEFAULT_QUEUE_ID = "q_default";

export function topicQueueUid(): string {
  return `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function clampLaneHeight(h: number | undefined): number {
  const v = typeof h === "number" && Number.isFinite(h) ? h : DEFAULT_TOPIC_LANE_HEIGHT;
  return Math.max(MIN_TOPIC_LANE_HEIGHT, Math.min(MAX_TOPIC_LANE_HEIGHT, Math.round(v)));
}

export function nextQueueColor(current: string): string {
  const idx = TOPIC_QUEUE_PALETTE.findIndex((c) => c.toLowerCase() === (current || "").toLowerCase());
  return TOPIC_QUEUE_PALETTE[(idx + 1) % TOPIC_QUEUE_PALETTE.length];
}

const STOP_WORDS = new Set([
  "the", "a", "an", "of", "and", "or", "for", "to", "in", "on", "with", "by", "at", "from"
]);

function extractBracketTag(title: string): string | null {
  const m = title.match(/^\s*[[【(（「]([^\]】)）」]{1,12})[\]】)）」]/);
  return m ? m[1].trim() : null;
}

function longestCommonPrefix(a: string, b: string): string {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  return a.slice(0, i);
}

/** Tokenize a title into CJK bigram-ish stems and latin words (domain-agnostic) */
function titleTokens(title: string): string[] {
  const clean = title.replace(/[[【(（「][^\]】)）」]*[\]】)）」]/g, " ").trim();
  const tokens: string[] = [];
  const latin = clean.match(/[A-Za-z][A-Za-z0-9+\-]{1,}/g) || [];
  for (const w of latin) {
    const lw = w.toLowerCase();
    if (!STOP_WORDS.has(lw)) tokens.push(w);
  }
  const cjkRuns = clean.match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const run of cjkRuns) {
    for (let len = Math.min(4, run.length); len >= 2; len -= 1) {
      for (let i = 0; i + len <= run.length; i += 1) tokens.push(run.slice(i, i + len));
    }
  }
  return tokens;
}

/**
 * Infer a concise, general-purpose queue name from the tasks inside it.
 * Strategy: shared bracket tag → shared common prefix → most frequent shared stem → first title(s).
 */
export function inferAutoQueueName(tasks: ProjectTask[]): string {
  const titles = tasks.map((t) => (t.title || "").trim()).filter(Boolean);
  if (titles.length === 0) return "未命名分类";
  if (titles.length === 1) {
    const tag = extractBracketTag(titles[0]);
    if (tag) return tag;
    return titles[0].length > 10 ? `${titles[0].slice(0, 10)}…` : titles[0];
  }

  // 1) bracket tags
  const tagCount = new Map<string, number>();
  for (const t of titles) {
    const tag = extractBracketTag(t);
    if (tag) tagCount.set(tag, (tagCount.get(tag) || 0) + 1);
  }
  const topTag = [...tagCount.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topTag && topTag[1] >= Math.ceil(titles.length / 2)) return topTag[0];

  // 2) shared prefix
  let prefix = titles[0];
  for (const t of titles.slice(1)) prefix = longestCommonPrefix(prefix, t);
  prefix = prefix.replace(/[\s\-_·:：、，,.]+$/, "").trim();
  if (prefix.length >= 2) return prefix.length > 10 ? `${prefix.slice(0, 10)}…` : prefix;

  // 3) frequent stems (count each stem once per title)
  const stemCount = new Map<string, number>();
  for (const t of titles) {
    const uniq = new Set(titleTokens(t));
    for (const s of uniq) stemCount.set(s, (stemCount.get(s) || 0) + 1);
  }
  const shared = [...stemCount.entries()]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
  if (shared.length > 0) {
    const first = shared[0][0];
    const second = shared.find(
      ([s, c]) => s !== first && !first.includes(s) && !s.includes(first) && c >= Math.max(2, shared[0][1] - 1)
    );
    const name = second ? `${first}·${second[0]}` : first;
    return name.length > 12 ? `${name.slice(0, 12)}…` : name;
  }

  // 4) fallback: join short heads of the first two titles
  const heads = titles.slice(0, 2).map((t) => (t.length > 5 ? t.slice(0, 5) : t));
  return `${heads.join(" / ")}${titles.length > 2 ? " 等" : ""}`;
}

export interface EffectiveTopicQueue extends TopicQueueSpec {
  tasks: ProjectTask[];
}

export const MIN_LANE_WIDTH = 172;
export const COMFORT_LANE_WIDTH = 260;
export const MAX_LANE_WIDTH = 560;
export const LANE_GAP = 12;

export function clampLaneWidth(width: number): number {
  return Math.max(MIN_LANE_WIDTH, Math.min(MAX_LANE_WIDTH, Math.round(Number.isFinite(width) ? width : COMFORT_LANE_WIDTH)));
}

const rules: TopicActivityRule[] = ["sustained", "recent", "quiet"];
export function newActivityCategories(): TopicQueueSpec[] {
  return rules.map(rule => ({
    id: `activity_${rule}`, activityRule: rule, name: "", color: ACTIVITY_RULES[rule].color, taskIds: []
  }));
}

/** Never silently replace an existing nonempty/renamed/customized legacy board. */
function pristineLegacy(layout?: TopicQueueLayout) {
  const q = layout?.queues?.[0];
  return !layout?.queues?.length || (!layout.categoryVersion && layout.queues.length === 1 && q?.id === DEFAULT_QUEUE_ID && !q.name?.trim() && !q.taskIds?.length);
}

export function getManualAssignments(layout?: TopicQueueLayout): Record<string, string> {
  if (layout?.categoryVersion === 1) return { ...layout.manualAssignments };
  const assignments: Record<string, string> = {};
  if (layout && !pristineLegacy(layout)) {
    for (const q of layout.queues) for (const id of q.taskIds || []) if (!assignments[id]) assignments[id] = q.id;
  }
  return assignments;
}

export function automaticCategoryId(queues: TopicQueueSpec[], rule?: TopicActivityRule): string {
  return (queues.find(q => q.activityRule === rule && rule !== undefined) || queues[0]).id;
}

export function resolveEffectiveTopicQueues(
  childTasks: ProjectTask[], layout: TopicQueueLayout | undefined, defaultColor: string, activity?: TopicActivityMap
): EffectiveTopicQueue[] {
  const definitions = pristineLegacy(layout) ? newActivityCategories() : layout!.queues;
  const categories: EffectiveTopicQueue[] = definitions.map(q => ({ ...q, color: q.color || defaultColor, tasks: [] }));
  const manual = getManualAssignments(layout);
  const byCategory = new Map(categories.map(q => [q.id, q]));
  const activityMap = activity ?? getTopicActivity(childTasks);
  const seen = new Set<string>();
  for (const t of childTasks) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    const group = byCategory.get(manual[t.id]) ?? byCategory.get(automaticCategoryId(categories, activityMap.get(t.id)?.rule))!;
    group.tasks.push(t);
  }
  for (const q of categories) {
    const order = new Map((q.taskIds || []).map((id, i) => [id, i]));
    q.tasks.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
    q.taskIds = q.tasks.map(t => t.id);
  }
  return categories;
}

export function getQueueDisplayName(q: EffectiveTopicQueue): { name: string; isAuto: boolean } {
  const custom = (q.name || "").trim();
  if (custom) return { name: custom, isAuto: false };
  return { name: q.activityRule ? ACTIVITY_RULES[q.activityRule].name : inferAutoQueueName(q.tasks), isAuto: true };
}

export function getOrderedTopicChildren(
  childTasks: ProjectTask[], layout: TopicQueueLayout | undefined, activity?: TopicActivityMap
): ProjectTask[] {
  return resolveEffectiveTopicQueues(childTasks, layout, TOPIC_QUEUE_PALETTE[0], activity).flatMap(q => q.tasks);
}

export function toPersistedLayout(queues: EffectiveTopicQueue[], base?: TopicQueueLayout, pins = getManualAssignments(base)): TopicQueueLayout {
  const validCategoryIds = new Set(queues.map(q => q.id));
  const allLive = new Set(queues.flatMap(q => q.tasks.map(t => t.id)));
  return {
    ...base,
    categoryVersion: 1,
    manualAssignments: Object.fromEntries(Object.entries(pins).filter(([, qid]) => validCategoryIds.has(qid))),
    queues: queues.map(({ tasks, ...q }) => {
      // Keep order hints for archived children. They are not rendered, but unarchiving does not lose their place.
      const hidden = base?.queues?.find(old => old.id === q.id)?.taskIds?.filter(id => !allLive.has(id)) ?? [];
      return { ...q, taskIds: [...new Set([...tasks.map(t => t.id), ...hidden])] };
    })
  };
}

export function moveCategoryTask(
  groups: EffectiveTopicQueue[], base: TopicQueueLayout | undefined, taskId: string, targetId: string, beforeId: string | null,
  forcePin = false
): TopicQueueLayout | null {
  const source = groups.find(q => q.tasks.some(t => t.id === taskId));
  const target = groups.find(q => q.id === targetId);
  if (!source || !target || taskId === beforeId) return null;
  const moving = source.tasks.find(t => t.id === taskId)!;
  const next = groups.map(q => ({ ...q, tasks: q.tasks.filter(t => t.id !== taskId) }));
  const list = next.find(q => q.id === targetId)!.tasks;
  const at = beforeId ? list.findIndex(t => t.id === beforeId) : -1;
  list.splice(at < 0 ? list.length : at, 0, moving);
  const pins = getManualAssignments(base);
  // Reordering an automatic card within its own category doesn't opt it out of future reclassification.
  if (source.id !== targetId || forcePin) pins[taskId] = targetId;
  return toPersistedLayout(next, base, pins);
}

export function pinNewCategoryTask(
  childTasks: ProjectTask[], base: TopicQueueLayout | undefined, color: string, taskId: string, targetId: string, activity?: TopicActivityMap
): TopicQueueLayout | undefined {
  const groups = resolveEffectiveTopicQueues(childTasks, base, color, activity);
  if (!groups.some(q => q.id === targetId)) return undefined;
  const next = toPersistedLayout(groups, base, { ...getManualAssignments(base), [taskId]: targetId });
  return { ...next, queues: next.queues.map(q => q.id === targetId ? { ...q, taskIds: [...q.taskIds.filter(id => id !== taskId), taskId] } : q) };
}

/** Fixed requested widths, flexible surplus: the same board naturally fits or scrolls as the window changes. */
export function requestedWidths(groups: TopicQueueSpec[], available: number, mode: "fit" | "scroll"): number[] {
  const room = Math.max(0, available - Math.max(0, groups.length - 1) * LANE_GAP);
  const fixed = groups.filter(q => q.width !== undefined);
  const remaining = groups.length - fixed.length;
  const remainingRoom = room - fixed.reduce((sum, q) => sum + clampLaneWidth(q.width!), 0);
  const auto = mode === "scroll" ? COMFORT_LANE_WIDTH : clampLaneWidth(Math.floor(remainingRoom / (remaining || 1)));
  return groups.map(q => q.width === undefined ? auto : clampLaneWidth(q.width));
}

/**
 * In fit mode, if custom column widths sum to less than the available viewport (e.g. resized on a
 * narrow window then maximized to fullscreen), scale each lane proportionally so the user's relative
 * width ratio is preserved while filling the full width cleanly without right-side dead space.
 */
export function fitScaledWidths(groups: TopicQueueSpec[], available: number, mode: "fit" | "scroll"): number[] {
  const base = requestedWidths(groups, available, mode);
  if (mode !== "fit" || groups.length === 0 || available <= 0) return base;
  const room = Math.max(0, available - Math.max(0, groups.length - 1) * LANE_GAP);
  const sum = base.reduce((a, b) => a + b, 0);
  if (sum <= 0 || sum >= room) return base;
  const scaled = base.map((w) => Math.max(MIN_LANE_WIDTH, Math.floor((w / sum) * room)));
  const diff = room - scaled.reduce((a, b) => a + b, 0);
  if (diff > 0) scaled[scaled.length - 1] += diff;
  return scaled;
}
