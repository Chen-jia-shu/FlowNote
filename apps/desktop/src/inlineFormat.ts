export interface TextSelectionState {
  active: boolean;
  preview: string;
  currentColor: string | null;
}

export interface SavedTextSelection extends TextSelectionState {
  ymd: string;
  lineId: string;
  start: number;
  end: number;
}

interface StyledRun {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color: string | null;
}

const HEX6_RE = /^#[0-9a-fA-F]{6}$/;
const HEX3_RE = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/;
const RGB_RE = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/;

export function normalizeCssColorToHex(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (HEX6_RE.test(s)) return s.toLowerCase();
  const m3 = s.match(HEX3_RE);
  if (m3) {
    return `#${m3[1]}${m3[1]}${m3[2]}${m3[2]}${m3[3]}${m3[3]}`.toLowerCase();
  }
  const mRgb = s.match(RGB_RE);
  if (mRgb) {
    const toHex = (v: string) => Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, "0");
    return `#${toHex(mRgb[1])}${toHex(mRgb[2])}${toHex(mRgb[3])}`;
  }
  return null;
}

function escapeHtmlText(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function collectRunsFromNode(
  node: Node,
  inherited: Omit<StyledRun, "text">,
  out: StyledRun[]
): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent || "").replace(/\u200B/g, "");
    if (text.length > 0) {
      out.push({ text, ...inherited });
    }
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  const next: Omit<StyledRun, "text"> = { ...inherited };

  if (tag === "b" || tag === "strong") next.bold = true;
  if (tag === "i" || tag === "em") next.italic = true;
  if (tag === "u") next.underline = true;
  if (tag === "s" || tag === "strike" || tag === "del") next.strike = true;

  const fontWeight = el.style?.fontWeight;
  if (fontWeight === "bold" || Number(fontWeight) >= 600) next.bold = true;
  if (el.style?.fontStyle === "italic") next.italic = true;
  const textDec = el.style?.textDecoration || el.style?.textDecorationLine || "";
  if (textDec.includes("underline")) next.underline = true;
  if (textDec.includes("line-through")) next.strike = true;

  const inlineColor = normalizeCssColorToHex(el.style?.color) || normalizeCssColorToHex(el.getAttribute("color"));
  if (inlineColor) {
    next.color = inlineColor;
  }

  for (const child of Array.from(el.childNodes)) {
    collectRunsFromNode(child, next, out);
  }
}

function mergeAdjacentRuns(runs: StyledRun[]): StyledRun[] {
  const merged: StyledRun[] = [];
  for (const r of runs) {
    if (!r.text) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.bold === r.bold &&
      prev.italic === r.italic &&
      prev.underline === r.underline &&
      prev.strike === r.strike &&
      prev.color === r.color
    ) {
      prev.text += r.text;
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

function runsToHtml(runs: StyledRun[]): string {
  return mergeAdjacentRuns(runs)
    .map((r) => {
      let out = escapeHtmlText(r.text);
      if (r.strike) out = `<s>${out}</s>`;
      if (r.underline) out = `<u>${out}</u>`;
      if (r.italic) out = `<i>${out}</i>`;
      if (r.bold) out = `<b>${out}</b>`;
      if (r.color) out = `<span style="color:${r.color}">${out}</span>`;
      return out;
    })
    .join("");
}

function parseRunsFromElement(el: HTMLElement): StyledRun[] {
  const runs: StyledRun[] = [];
  collectRunsFromNode(
    el,
    { bold: false, italic: false, underline: false, strike: false, color: null },
    runs
  );
  return mergeAdjacentRuns(runs);
}

/**
 * Inspects current browser selection inside an EditableLine element and returns
 * plain-text character offsets [start, end] so the selection survives cross-window blur.
 */
export function getSelectionInElement(
  el: HTMLElement
): { start: number; end: number; preview: string; currentColor: string | null } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return null;

  const preRange = document.createRange();
  preRange.selectNodeContents(el);
  preRange.setEnd(range.startContainer, range.startOffset);
  const start = preRange.toString().replace(/\u200B/g, "").length;

  const selText = range.toString().replace(/\u200B/g, "");
  const end = start + selText.length;
  if (end <= start) return null;

  // Detect any explicit inline color already applied on the start of the selection
  let currentColor: string | null = null;
  let cur: Node | null = range.startContainer;
  while (cur && cur !== el) {
    if (cur.nodeType === Node.ELEMENT_NODE) {
      const h = cur as HTMLElement;
      const hex = normalizeCssColorToHex(h.style?.color) || normalizeCssColorToHex(h.getAttribute("color"));
      if (hex) {
        currentColor = hex;
        break;
      }
    }
    cur = cur.parentNode;
  }

  const trimmed = selText.trim();
  const preview = trimmed.length > 14 ? `${trimmed.slice(0, 14)}…` : trimmed || selText.slice(0, 14);
  return { start, end, preview, currentColor };
}

/**
 * Applies a hex color (or clears inline color when null) strictly to the plain-text slice
 * [start, end] inside an EditableLine element, preserving B/I/U/S and avoiding nested spans.
 */
export function applyColorToElementRange(
  el: HTMLElement,
  start: number,
  end: number,
  color: string | null
): string {
  const normalizedColor = color ? normalizeCssColorToHex(color) : null;
  const runs = parseRunsFromElement(el);
  const nextRuns: StyledRun[] = [];
  let cursor = 0;

  for (const run of runs) {
    const rStart = cursor;
    const rEnd = cursor + run.text.length;
    cursor = rEnd;

    if (rEnd <= start || rStart >= end) {
      nextRuns.push(run);
      continue;
    }

    const localStart = Math.max(0, start - rStart);
    const localEnd = Math.min(run.text.length, end - rStart);

    if (localStart > 0) {
      nextRuns.push({ ...run, text: run.text.slice(0, localStart) });
    }
    if (localEnd > localStart) {
      nextRuns.push({
        ...run,
        text: run.text.slice(localStart, localEnd),
        color: normalizedColor
      });
    }
    if (localEnd < run.text.length) {
      nextRuns.push({ ...run, text: run.text.slice(localEnd) });
    }
  }

  const nextHtml = runsToHtml(nextRuns);
  el.innerHTML = nextHtml;
  return nextHtml;
}

/**
 * Serializes EditableLine innerHTML into clean, GFM-compatible Markdown.
 * Plain unformatted lines serialize identically to plain text (zero markup noise).
 */
export function htmlToInlineMarkdown(html: string): string {
  if (!html) return "";
  if (typeof document === "undefined") {
    return html
      .replace(/<[^>]*>/g, "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
      .trim();
  }
  const div = document.createElement("div");
  div.innerHTML = html;
  const runs = parseRunsFromElement(div);
  if (runs.length === 0) return "";

  return runs
    .map((r) => {
      let out = r.text;
      if (r.strike) out = `~~${out}~~`;
      if (r.underline) out = `<u>${out}</u>`;
      if (r.italic) out = `*${out}*`;
      if (r.bold) out = `**${out}**`;
      if (r.color) out = `<span style="color:${r.color}">${out}</span>`;
      return out;
    })
    .join("")
    .trim();
}

/**
 * Safely parses our allowlisted GFM inline syntax (<span style="color:#rrggbb">, <u>, **, ~~, *)
 * back into clean EditableLine HTML. All non-allowlisted HTML is strictly escaped.
 */
export function inlineMarkdownToHtml(md: string): string {
  if (!md) return "";

  const renderInline = (segment: string): string => {
    // 1. Handle safe <span style="color:#rrggbb">...</span> (non-nested)
    const spanRe = /<span\s+style=["']color\s*:\s*(#[0-9a-fA-F]{6})\s*;?["']>([\s\S]*?)<\/span>/gi;
    let out = "";
    let lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = spanRe.exec(segment)) !== null) {
      if (m.index > lastIndex) {
        out += renderFormattingOnly(segment.slice(lastIndex, m.index));
      }
      const hex = m[1].toLowerCase();
      out += `<span style="color:${hex}">${renderFormattingOnly(m[2])}</span>`;
      lastIndex = m.index + m[0].length;
    }
    if (lastIndex < segment.length) {
      out += renderFormattingOnly(segment.slice(lastIndex));
    }
    return out;
  };

  const renderFormattingOnly = (segment: string): string => {
    // Handle safe <u>...</u>
    const uRe = /<u>([\s\S]*?)<\/u>/gi;
    let out = "";
    let lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = uRe.exec(segment)) !== null) {
      if (m.index > lastIndex) {
        out += renderMarkdownDelimiters(segment.slice(lastIndex, m.index));
      }
      out += `<u>${renderMarkdownDelimiters(m[1])}</u>`;
      lastIndex = m.index + m[0].length;
    }
    if (lastIndex < segment.length) {
      out += renderMarkdownDelimiters(segment.slice(lastIndex));
    }
    return out;
  };

  const renderMarkdownDelimiters = (segment: string): string => {
    let escaped = escapeHtmlText(segment);
    // Bold **...**
    escaped = escaped.replace(/\*\*([^\s*](?:[\s\S]*?[^\s*])?)\*\*/g, "<b>$1</b>");
    // Strikethrough ~~...~~
    escaped = escaped.replace(/~~([^\s~](?:[\s\S]*?[^\s~])?)~~/g, "<s>$1</s>");
    // Italic *...* (require non-space boundaries so `2 * 3 = 6` stays untouched)
    escaped = escaped.replace(/(?<!\*)\*([^\s*](?:[^*]*[^\s*])?)\*(?!\*)/g, "<i>$1</i>");
    return escaped;
  };

  return renderInline(md);
}
