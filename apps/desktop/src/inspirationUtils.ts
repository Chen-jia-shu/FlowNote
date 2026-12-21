import type { AppSettings, InspirationItem, ProjectTask } from "./types";
import { computeProjectStats, isTopicProject, nowProjectStamp } from "./projectUtils";
import { formatYMD, stripHtml } from "./utils";

export function inspirationUid(): string {
  return "insp_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6);
}

/** Parse "YYYY-MM-DD HH:mm" or "YYYY-MM-DDTHH:mm" into local epoch ms */
export function parseLocalStampMs(raw?: string): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace("T", " ");
  const m = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}))?$/);
  if (!m) return null;
  const dt = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    m[4] ? Number(m[4]) : 0,
    m[5] ? Number(m[5]) : 0,
    0,
    0
  );
  const ms = dt.getTime();
  return Number.isNaN(ms) ? null : ms;
}

/** Format a local Date into "YYYY-MM-DD HH:mm" */
export function formatLocalStamp(dt: Date): string {
  const ymd = formatYMD(dt);
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return `${ymd} ${hh}:${mm}`;
}

/** Compute quick preset reminder timestamps relative to `now` */
export function computeQuickRemindStamp(
  preset: "2h" | "tonight" | "tomorrow" | "3d" | "next_mon",
  now: Date = new Date()
): string {
  const d = new Date(now.getTime());
  if (preset === "2h") {
    d.setMinutes(d.getMinutes() + 120);
    return formatLocalStamp(d);
  }
  if (preset === "tonight") {
    d.setHours(20, 0, 0, 0);
    if (d.getTime() <= now.getTime() + 5 * 60 * 1000) {
      d.setDate(d.getDate() + 1);
    }
    return formatLocalStamp(d);
  }
  if (preset === "tomorrow") {
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    return formatLocalStamp(d);
  }
  if (preset === "3d") {
    d.setDate(d.getDate() + 3);
    d.setHours(9, 0, 0, 0);
    return formatLocalStamp(d);
  }
  // next Monday 09:00
  const dow = d.getDay();
  const daysUntilMon = dow === 0 ? 1 : 8 - dow;
  d.setDate(d.getDate() + daysUntilMon);
  d.setHours(9, 0, 0, 0);
  return formatLocalStamp(d);
}

/**
 * Determine whether the linked target project/line of an InspirationItem has already been completed
 * (or archived), in which case daily tracking automatically stops without nagging the user.
 */
export function isLinkedTargetCompleted(
  item: InspirationItem,
  projectsById: Record<string, ProjectTask>
): boolean {
  if (item.status !== "linked" || !item.targetProjectId) return false;
  const proj = projectsById[item.targetProjectId];
  if (!proj) return false;
  if (proj.archived) return true;

  if (item.targetLineId) {
    const line = proj.lines.find((l) => l.id === item.targetLineId);
    if (line) {
      return Boolean(line.done || line.taskStatus === "succeeded" || line.taskStatus === "canceled");
    }
  }

  if (!isTopicProject(proj)) {
    const st = computeProjectStats(proj.lines);
    if (st.totalTodos > 0 && st.doneCount >= st.totalTodos) {
      return true;
    }
  }
  return false;
}

export interface InspirationDigest {
  /** Items with `remindAt <= now` (snoozed or inbox with custom reminder) */
  dueItems: InspirationItem[];
  /** Unconfirmed inbox items not yet routed or snoozed into the future */
  inboxItems: InspirationItem[];
  /** Linked/promoted items still actively tracked (not dismissed, target not completed) */
  trackedLinkedItems: InspirationItem[];
  /** Total items requiring user attention in the digest modal */
  totalActiveCount: number;
}

export function computeInspirationDigest(
  items: InspirationItem[],
  projectsById: Record<string, ProjectTask>,
  now: Date = new Date()
): InspirationDigest {
  const nowMs = now.getTime();
  const dueItems: InspirationItem[] = [];
  const inboxItems: InspirationItem[] = [];
  const trackedLinkedItems: InspirationItem[] = [];

  for (const item of items) {
    if (!item || !item.content?.trim() || item.status === "done") continue;

    if (item.status === "linked") {
      if (!item.trackingDismissed && !isLinkedTargetCompleted(item, projectsById)) {
        trackedLinkedItems.push(item);
      }
      continue;
    }

    const remindMs = parseLocalStampMs(item.remindAt);
    if (remindMs !== null && remindMs <= nowMs) {
      dueItems.push(item);
      continue;
    }

    if (item.status === "inbox") {
      inboxItems.push(item);
    }
  }

  return {
    dueItems,
    inboxItems,
    trackedLinkedItems,
    totalActiveCount: dueItems.length + inboxItems.length + trackedLinkedItems.length
  };
}

/**
 * Decide whether the daily Inspiration Pool digest modal should pop up right now
 * based on user settings (`first_open` | `fixed_time` | `both` | `off`).
 */
export function evaluateDailyInspirationTrigger(
  settings: Pick<
    AppSettings,
    | "inspirationReminderMode"
    | "inspirationReminderTime"
    | "inspirationLastDailyDigestDate"
    | "inspirationLastFixedDigestDate"
  >,
  digest: InspirationDigest,
  now: Date = new Date()
): "first_open" | "fixed_time" | null {
  if (digest.totalActiveCount === 0) return null;
  const mode = settings.inspirationReminderMode || "first_open";
  if (mode === "off") return null;

  const today = formatYMD(now);

  if (
    (mode === "first_open" || mode === "both") &&
    settings.inspirationLastDailyDigestDate !== today
  ) {
    return "first_open";
  }

  if (
    (mode === "fixed_time" || mode === "both") &&
    settings.inspirationLastFixedDigestDate !== today
  ) {
    const rawTime = (settings.inspirationReminderTime || "09:30").trim();
    const tm = rawTime.match(/^(\d{1,2}):(\d{2})$/);
    const targetMin = tm ? Number(tm[1]) * 60 + Number(tm[2]) : 9 * 60 + 30;
    const nowMin = now.getHours() * 60 + now.getMinutes();
    if (nowMin >= targetMin) {
      return "fixed_time";
    }
  }

  return null;
}

/** Find newly due individual reminder items that have not yet popped a reminder for their current `remindAt` */
export function findNewlyDueInspirationItems(
  items: InspirationItem[],
  now: Date = new Date()
): InspirationItem[] {
  const nowMs = now.getTime();
  return items.filter((it) => {
    if (it.status === "done" || it.status === "linked" || !it.remindAt) return false;
    const rMs = parseLocalStampMs(it.remindAt);
    if (rMs === null || rMs > nowMs) return false;
    if (it.remindedAt && it.remindedAt === it.remindAt) return false;
    return true;
  });
}

export function createInspirationItem(content: string, remindAt?: string): InspirationItem {
  const stamp = nowProjectStamp();
  return {
    id: inspirationUid(),
    content: content.trim(),
    status: remindAt ? "snoozed" : "inbox",
    createdAt: stamp,
    updatedAt: stamp,
    ...(remindAt ? { remindAt } : {})
  };
}

export function formatShortInspirationTitle(content: string, maxLen = 28): string {
  const firstLine = (content || "").replace(/\r\n/g, "\n").split("\n")[0].trim();
  const plain = stripHtml(firstLine) || firstLine || "未命名灵感";
  return plain.length > maxLen ? `${plain.slice(0, maxLen)}…` : plain;
}
