import { splitMarkdownIntoBlocks } from "./markdownBlocks";

export interface OutlineEntry {
  title: string;
  line: number;
  end: number;
  level: number;
  parents: number[];
  order: number;
  total: number;
  hint: string;
}

function label(raw: string) {
  return raw.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, 180);
}

// Use the same block boundaries and 0-based line numbers as the live preview.
// Never infer a section from a comment in a fenced script or a math block.
export function buildOutline(text: string) {
  const blocks = splitMarkdownIntoBlocks(text);
  const headings = blocks.some(b => b.kind === "heading");
  const entries: OutlineEntry[] = [];
  const stack: number[] = [];
  const totals = new Map<string, number>();
  const last = text.split("\n").length - 1;
  blocks.forEach((block, i) => {
    if ((headings && block.kind !== "heading") || (!headings && (!block.raw.trim() || block.kind === "hr"))) return;
    const h = headings ? /^(#{1,6})\s+(.+)/.exec(block.raw.trim()) : null;
    const level = h ? h[1].length : 1;
    const raw = label(h ? h[2].replace(/\s+#+$/, "") : block.raw);
    const title = headings ? (raw || "未命名章节") : (raw.slice(0, 56) || "内容块");
    while (stack.length && entries[stack[stack.length - 1]].level >= level) {
      entries[stack.pop()!].end = block.startLine - 1;
    }
    const order = (totals.get(title) || 0) + 1;
    totals.set(title, order);
    entries.push({
      title, line: block.startLine, end: last, level, parents: stack.slice(), order, total: 1,
      hint: label(blocks[i + 1]?.raw || "").slice(0, 55)
    });
    stack.push(entries.length - 1);
  });
  for (const entry of entries) entry.total = totals.get(entry.title)!;
  return { headings, entries };
}

export function outlineRows(entries: OutlineEntry[], depth: number, folded: ReadonlySet<number>, query: string) {
  const q = query.trim().toLowerCase();
  const visible = new Set<number>();
  let hits = 0;
  entries.forEach((n, i) => {
    if (q) {
      if (!n.title.toLowerCase().includes(q)) return;
      hits++;
      for (const p of n.parents) visible.add(p);
    } else if (n.parents.length >= depth || n.parents.some(p => folded.has(p))) return;
    visible.add(i);
  });
  return { visible, hits };
}

// Calling lineTop on every CodeMirror line during scroll is expensive.
export function sectionAt(length: number, before: (i: number) => boolean) {
  let lo = 0, hi = length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (before(mid)) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

// The live preview creates one editable DOM subtree per block. On very
// fragmented documents defer that cost until the user explicitly asks.
export function preferSourceOnOpen(text:string){
  let count=0;
  for(let i=0;i<text.length;i++)if(text.charCodeAt(i)===10&&++count>=3200)return true;
  return false;
}
