/** Navigation preferences only: never mutate the owning topic's actual queue. */
export type PinRanks = Record<string, number>;
export type PinAction = "pin" | "unpin" | "up" | "down";

export function pinRank(ranks: PinRanks | undefined, id: string): number {
  const n = ranks?.[id];
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : 0;
}
export function orderedSidebarTasks<T extends {id:string}>(
  tasks: readonly T[], mode: "manual" | "recent", recent?: Record<string,number>, pins?: PinRanks
): T[] {
  return [...tasks].sort((a,b) => {
    const x = pinRank(pins,a.id), y = pinRank(pins,b.id);
    if (x || y) return y-x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    return mode === "recent" ? (recent?.[b.id] || 0) - (recent?.[a.id] || 0) : 0;
  });
}

/** Omitted/deleted projects are never recreated from a display preference.
 * Pins follow the stable task ID across lane moves and disappear from archived views. */
export function changedSidebarPins(prior: PinRanks | undefined, lane: readonly {id:string}[],
    id: string, op: PinAction, now = Date.now()): PinRanks | undefined {
  if (!lane.some(t=>t.id===id) || ["constructor","__proto__","prototype"].includes(id)) return;
  const next = {...prior};
  const before=pinRank(next,id);
  if(op==="unpin") {
    if(!before)return;
    delete next[id]; return next;
  }
  const pinned = orderedSidebarTasks(lane,"manual",undefined,next).filter(t=>pinRank(next,t.id));
  if(op==="pin") {
    if(before)return;
    next[id] = Math.max(1, now, pinRank(next,pinned[0]?.id || "")+1); return next;
  }
  const at=pinned.findIndex(t=>t.id===id), target=at+(op==="up"?-1:1);
  if(at<0||target<0||target>=pinned.length)return;
  const other=pinned[target].id;
  const ranks=pinned.map(t=>pinRank(next,t.id));
  if(new Set(ranks).size<ranks.length) {
    // Even simultaneous pins with the same clock tick can be explicitly reordered.
    const top=Math.max(now, ranks[0],pinned.length);
    pinned.forEach((t,i)=>{next[t.id]=top-i;});
  }
  [next[other],next[id]]=[next[id],next[other]];
  return next;
}
