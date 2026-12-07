import type { NoteLine, NumberStyle } from "./types";

export interface NumberStyleOption {
  id: NumberStyle;
  shortSample: string;
  sequenceSample: string;
  label: string;
}

export const NUMBER_STYLE_OPTIONS: NumberStyleOption[] = [
  { id: "arabic", shortSample: "1.", sequenceSample: "1. 2. 3.", label: "阿拉伯数字" },
  { id: "chinese", shortSample: "一、", sequenceSample: "一、 二、 三、", label: "中文序号" },
  { id: "circled", shortSample: "❶", sequenceSample: "❶ ❷ ❸", label: "实心圆码" },
  { id: "roman", shortSample: "I.", sequenceSample: "I. II. III.", label: "罗马数字" },
  { id: "alpha", shortSample: "a.", sequenceSample: "a. b. c.", label: "英文字母" },
  { id: "paren", shortSample: "(1)", sequenceSample: "(1) (2) (3)", label: "括号序号" }
];

const CN_DIGITS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

export function toChineseOrdinal(n: number): string {
  const num = Math.max(1, Math.floor(n));
  if (num < 10) return CN_DIGITS[num];
  if (num < 20) {
    return num === 10 ? "十" : `十${CN_DIGITS[num % 10]}`;
  }
  if (num < 100) {
    const tens = Math.floor(num / 10);
    const ones = num % 10;
    return ones === 0 ? `${CN_DIGITS[tens]}十` : `${CN_DIGITS[tens]}十${CN_DIGITS[ones]}`;
  }
  if (num < 1000) {
    const hundreds = Math.floor(num / 100);
    const rem = num % 100;
    if (rem === 0) return `${CN_DIGITS[hundreds]}百`;
    if (rem < 10) return `${CN_DIGITS[hundreds]}百零${CN_DIGITS[rem]}`;
    return `${CN_DIGITS[hundreds]}百${toChineseOrdinal(rem)}`;
  }
  return String(num);
}

export function toRomanOrdinal(n: number): string {
  let num = Math.max(1, Math.min(3999, Math.floor(n)));
  const table: Array<[number, string]> = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"]
  ];
  let out = "";
  for (const [val, sym] of table) {
    while (num >= val) {
      out += sym;
      num -= val;
    }
  }
  return out;
}

export function toAlphaOrdinal(n: number): string {
  let num = Math.max(1, Math.floor(n));
  let out = "";
  while (num > 0) {
    const rem = (num - 1) % 26;
    out = String.fromCharCode(97 + rem) + out;
    num = Math.floor((num - 1) / 26);
  }
  return out;
}

const CIRCLED_1_TO_20 = [
  "❶",
  "❷",
  "❸",
  "❹",
  "❺",
  "❻",
  "❼",
  "❽",
  "❾",
  "❿",
  "⓫",
  "⓬",
  "⓭",
  "⓮",
  "⓯",
  "⓰",
  "⓱",
  "⓲",
  "⓳",
  "⓴"
];

export function formatOrderedMarker(seq: number, style: NumberStyle = "arabic"): string {
  const s = Math.max(1, Math.floor(seq));
  switch (style) {
    case "chinese":
      return `${toChineseOrdinal(s)}、`;
    case "circled":
      return s <= CIRCLED_1_TO_20.length ? CIRCLED_1_TO_20[s - 1] : `${s}.`;
    case "roman":
      return `${toRomanOrdinal(s)}.`;
    case "alpha":
      return `${toAlphaOrdinal(s)}.`;
    case "paren":
      return `(${s})`;
    case "arabic":
    default:
      return `${s}.`;
  }
}

/**
 * Compute 1-based ordered sibling numbers (`1, 2, 3...`) for all `type === "numbered"` lines.
 * Deeper indent counters reset whenever an ancestor/shallower line is encountered so sub-sections
 * restart cleanly at `1` under each chapter while root chapters count continuously across the project.
 */
export function computeOrderedLineNumbers(lines: NoteLine[]): Map<string, number> {
  const result = new Map<string, number>();
  const counters = new Array<number>(12).fill(0);
  for (const line of lines) {
    if (line.type === "image") continue;
    const depth = Math.max(0, Math.min(9, line.indent ?? 0));
    for (let d = depth + 1; d < counters.length; d++) {
      counters[d] = 0;
    }
    if (line.type === "numbered" || (line.type === "todo" && Boolean(line.numberStyle))) {
      counters[depth] += 1;
      result.set(line.id, counters[depth]);
    }
  }
  return result;
}

/**
 * Strip manually typed leading ordinal prefixes (like "1.copy...", "一、...", "❶ ...", "(1) ...", "a. ...")
 * when converting an existing line into an auto-numbered heading so prefixes are never doubled.
 */
export function stripLeadingManualOrdinal(rawHtml: string): string {
  if (!rawHtml) return rawHtml;
  return rawHtml.replace(
    /^\s*(?:\d{1,3}[.、．]\s*|[一二三四五六七八九十百]+[、.．]\s*|[❶❷❸❹❺❻❼❽❾❿⓫⓬⓭⓮⓯⓰⓱⓲⓳⓴]\s*|[（(]\d{1,3}[)）]\s*|(?:[IVXLCDM]{1,6}|[a-z])[.、．]\s+)/,
    ""
  );
}

/**
 * Infer the line type & numberStyle from the sibling group at `targetIndent` within the same parent block
 * around `anchorIndex` (bounded by any shallower non-image line with indent < targetIndent).
 * Prioritizes numbered siblings (`todo + numberStyle` or `numbered`) so creating/moving a sibling into a
 * numbered list automatically continues the sequence (`1. ☐` -> `2. ☐`).
 */
export function inferSiblingTemplate(
  lines: NoteLine[],
  targetIndent: number,
  anchorIndex: number,
  excludeId?: string
): { type: "todo" | "bullet" | "numbered"; numberStyle?: NumberStyle } | null {
  const depth = Math.max(0, targetIndent);
  if (lines.length === 0) return null;
  const clampedAnchor = Math.max(0, Math.min(lines.length - 1, anchorIndex));

  const toTemplate = (
    l: NoteLine
  ): { type: "todo" | "bullet" | "numbered"; numberStyle?: NumberStyle } | null => {
    if (l.type === "image" || (excludeId && l.id === excludeId)) return null;
    if (l.type === "numbered") {
      return { type: "numbered", numberStyle: l.numberStyle || "arabic" };
    }
    if (l.type === "todo") {
      return { type: "todo", numberStyle: l.numberStyle };
    }
    return { type: "bullet", numberStyle: undefined };
  };

  let fallbackTpl: { type: "todo" | "bullet" | "numbered"; numberStyle?: NumberStyle } | null = null;

  // 1. Walk backward from anchorIndex within the same parent block
  for (let i = clampedAnchor; i >= 0; i--) {
    const l = lines[i];
    if (l.type === "image") continue;
    const ind = Math.max(0, l.indent ?? 0);
    if (ind < depth) break;
    if (ind === depth) {
      const tpl = toTemplate(l);
      if (tpl) {
        if (tpl.type === "numbered" || tpl.numberStyle) return tpl;
        if (!fallbackTpl) fallbackTpl = tpl;
      }
    }
  }

  // 2. Walk forward from anchorIndex + 1 within the same parent block
  for (let i = clampedAnchor + 1; i < lines.length; i++) {
    const l = lines[i];
    if (l.type === "image") continue;
    const ind = Math.max(0, l.indent ?? 0);
    if (ind < depth) break;
    if (ind === depth) {
      const tpl = toTemplate(l);
      if (tpl) {
        if (tpl.type === "numbered" || tpl.numberStyle) return tpl;
        if (!fallbackTpl) fallbackTpl = tpl;
      }
    }
  }

  return fallbackTpl;
}

/**
 * Infer the preferred NumberStyle for a sibling group at `targetIndent` around `anchorIndex`.
 * Prioritizes any sibling in the same group that already uses numbering (pure numbered or numbered-todo).
 */
export function inferSiblingNumberStyle(
  lines: NoteLine[],
  targetIndent: number,
  anchorIndex: number,
  fallback: NumberStyle,
  excludeId?: string
): NumberStyle {
  const depth = Math.max(0, targetIndent);
  if (lines.length === 0) return depth === 0 ? fallback : "arabic";
  const clampedAnchor = Math.max(0, Math.min(lines.length - 1, anchorIndex));

  const extractStyle = (l: NoteLine): NumberStyle | null => {
    if (l.type === "image" || (excludeId && l.id === excludeId)) return null;
    if (l.type === "numbered") return l.numberStyle || (depth === 0 ? fallback : "arabic");
    if (l.type === "todo" && l.numberStyle) return l.numberStyle;
    return null;
  };

  for (let i = clampedAnchor; i >= 0; i--) {
    const l = lines[i];
    if (l.type === "image") {
      if (depth > 0) break;
      continue;
    }
    const ind = Math.max(0, l.indent ?? 0);
    if (ind < depth) break;
    if (ind === depth) {
      const st = extractStyle(l);
      if (st) return st;
    }
  }

  for (let i = clampedAnchor + 1; i < lines.length; i++) {
    const l = lines[i];
    if (l.type === "image") {
      if (depth > 0) break;
      continue;
    }
    const ind = Math.max(0, l.indent ?? 0);
    if (ind < depth) break;
    if (ind === depth) {
      const st = extractStyle(l);
      if (st) return st;
    }
  }

  return depth === 0 ? fallback : "arabic";
}
