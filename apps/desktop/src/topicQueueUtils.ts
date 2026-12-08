import type { ProjectTask, TopicQueueLayout, TopicQueueSpec } from "./types";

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
  if (titles.length === 0) return "空队列";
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

/**
 * Merge the saved layout with the actual child tasks of the topic:
 * - drops task IDs that no longer belong to the topic
 * - appends newly-attached tasks to the first queue
 * - creates one auto-named default queue when nothing is saved yet
 */
export function resolveEffectiveTopicQueues(
  childTasks: ProjectTask[],
  layout: TopicQueueLayout | undefined,
  defaultColor: string
): EffectiveTopicQueue[] {
  const byId = new Map(childTasks.map((t) => [t.id, t] as const));
  const saved = layout?.queues && layout.queues.length > 0
    ? layout.queues
    : [{ id: DEFAULT_QUEUE_ID, name: "", color: defaultColor, taskIds: [] as string[] }];

  const seen = new Set<string>();
  const result: EffectiveTopicQueue[] = saved.map((q) => {
    const tasks: ProjectTask[] = [];
    for (const id of q.taskIds || []) {
      const t = byId.get(id);
      if (t && !seen.has(id)) {
        seen.add(id);
        tasks.push(t);
      }
    }
    return { ...q, taskIds: tasks.map((t) => t.id), tasks };
  });

  const leftovers = childTasks.filter((t) => !seen.has(t.id));
  if (leftovers.length > 0) {
    result[0].tasks = [...result[0].tasks, ...leftovers];
    result[0].taskIds = result[0].tasks.map((t) => t.id);
  }
  return result;
}

export function getQueueDisplayName(q: EffectiveTopicQueue): { name: string; isAuto: boolean } {
  const custom = (q.name || "").trim();
  if (custom) return { name: custom, isAuto: false };
  return { name: inferAutoQueueName(q.tasks), isAuto: true };
}

/** Child tasks flattened in queue order (lane by lane) — used by sidebar & topic summaries */
export function getOrderedTopicChildren(
  childTasks: ProjectTask[],
  layout: TopicQueueLayout | undefined
): ProjectTask[] {
  if (!layout?.queues?.length) return childTasks;
  return resolveEffectiveTopicQueues(childTasks, layout, TOPIC_QUEUE_PALETTE[0]).flatMap((q) => q.tasks);
}

/** Convert effective queues back to a persistable layout */
export function toPersistedLayout(
  queues: EffectiveTopicQueue[],
  base: TopicQueueLayout | undefined
): TopicQueueLayout {
  return {
    ...(base || {}),
    queues: queues.map((q) => ({ id: q.id, name: q.name, color: q.color, taskIds: q.tasks.map((t) => t.id) }))
  };
}
