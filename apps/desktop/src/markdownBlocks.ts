/**
 * Fast O(N) block-level Markdown splitter with exact 0-indexed source line ranges `[startLine, endLine]`.
 * Enables Notion-like in-place block editing, image drag-resizing (`![alt|w=520](url)`),
 * interactive checkboxes, and exact split-pane scroll & hover synchronization on 70,000+ char notes.
 */

export type MarkdownBlockKind =
  | "heading"
  | "code"
  | "math"
  | "callout"
  | "blockquote"
  | "table"
  | "list"
  | "image"
  | "hr"
  | "paragraph";

export interface MarkdownBlock {
  index: number;
  kind: MarkdownBlockKind;
  /** 0-indexed inclusive start line in source Markdown */
  startLine: number;
  /** 0-indexed inclusive end line in source Markdown */
  endLine: number;
  /** Exact raw Markdown slice for this block */
  raw: string;
  /** Parsed image metadata when `kind === "image"` */
  imageMeta?: {
    alt: string;
    href: string;
    width?: string;
    align?: "left" | "center" | "right";
  };
}

const STANDALONE_IMG_RE = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/;

export function parseImageToken(rawLine: string): MarkdownBlock["imageMeta"] | undefined {
  const m = rawLine.trim().match(STANDALONE_IMG_RE);
  if (!m) return undefined;
  const rawAlt = m[1] || "";
  const href = m[2] || "";
  const parts = rawAlt.split("|").map((s) => s.trim());
  const alt = parts[0] || "image";
  let width: string | undefined;
  let align: "left" | "center" | "right" | undefined;
  for (const tok of parts.slice(1)) {
    const wm = tok.match(/^w=(\d+(?:px|%)?)$/i);
    if (wm) {
      width = /^\d+$/.test(wm[1]) ? `${wm[1]}px` : wm[1];
    } else if (/^(?:left|center|right)$/i.test(tok)) {
      align = tok.toLowerCase() as "left" | "center" | "right";
    }
  }
  return { alt, href, width, align };
}

export function formatImageMarkdown(meta: {
  alt: string;
  href: string;
  width?: string;
  align?: "left" | "center" | "right";
}): string {
  const tokens: string[] = [meta.alt || "image"];
  if (meta.width && meta.width !== "100%") {
    tokens.push(`w=${meta.width}`);
  }
  if (meta.align && meta.align !== "left") {
    tokens.push(meta.align);
  }
  return `![${tokens.join("|")}](${meta.href})`;
}

export function splitMarkdownIntoBlocks(source: string): MarkdownBlock[] {
  if (!source) return [];
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  const pushBlock = (kind: MarkdownBlockKind, startLine: number, endLine: number) => {
    const raw = lines.slice(startLine, endLine + 1).join("\n");
    const imageMeta = kind === "image" ? parseImageToken(raw) : undefined;
    blocks.push({
      index: blocks.length,
      kind,
      startLine,
      endLine,
      raw,
      ...(imageMeta ? { imageMeta } : {})
    });
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Skip blank separator lines
    if (!trimmed) {
      i += 1;
      continue;
    }

    // 1. Fenced code block (``` or ~~~)
    const fenceOpen = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceOpen) {
      const fChar = fenceOpen[1][0];
      const fLen = fenceOpen[1].length;
      const start = i;
      i += 1;
      while (i < lines.length) {
        const t = lines[i].trim();
        const closeM = t.match(/^(`{3,}|~{3,})\s*$/);
        if (closeM && closeM[1][0] === fChar && closeM[1].length >= fLen) {
          i += 1;
          break;
        }
        i += 1;
      }
      pushBlock("code", start, i - 1);
      continue;
    }

    // 2. Display math block ($$...$$)
    if (trimmed.startsWith("$$")) {
      const start = i;
      if (trimmed.length > 2 && trimmed.endsWith("$$")) {
        i += 1;
        pushBlock("math", start, start);
        continue;
      }
      i += 1;
      while (i < lines.length) {
        if (lines[i].trim().endsWith("$$")) {
          i += 1;
          break;
        }
        i += 1;
      }
      pushBlock("math", start, i - 1);
      continue;
    }

    // 3. Notion <aside>...</aside> callout
    if (/^<aside>/i.test(trimmed)) {
      const start = i;
      if (/<\/aside>\s*$/i.test(trimmed)) {
        i += 1;
        pushBlock("callout", start, start);
        continue;
      }
      i += 1;
      while (i < lines.length) {
        if (/<\/aside>/i.test(lines[i])) {
          i += 1;
          break;
        }
        i += 1;
      }
      pushBlock("callout", start, i - 1);
      continue;
    }

    // 4. ATX Heading (# .. ######)
    if (/^#{1,6}\s+/.test(trimmed)) {
      pushBlock("heading", i, i);
      i += 1;
      continue;
    }

    // 5. Horizontal Rule
    if (/^(?:---+|\*\*\*+|___+)\s*$/.test(trimmed)) {
      pushBlock("hr", i, i);
      i += 1;
      continue;
    }

    // 6. Standalone Image line
    if (STANDALONE_IMG_RE.test(trimmed)) {
      pushBlock("image", i, i);
      i += 1;
      continue;
    }

    // 7. Blockquote / Callout (`> ...`)
    if (trimmed.startsWith(">")) {
      const start = i;
      const isCallout = /^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.test(trimmed);
      i += 1;
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        i += 1;
      }
      pushBlock(isCallout ? "callout" : "blockquote", start, i - 1);
      continue;
    }

    // 8. GFM Pipe Table
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])
    ) {
      const start = i;
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        i += 1;
      }
      pushBlock("table", start, i - 1);
      continue;
    }

    // 9. List block (bullet / ordered / task list)
    if (/^(?:[-*+]|\d+\.)\s+/.test(trimmed)) {
      const start = i;
      i += 1;
      while (i < lines.length) {
        const t = lines[i].trim();
        if (!t) break;
        if (
          /^(?:[-*+]|\d+\.)\s+/.test(t) ||
          /^\s{2,}\S/.test(lines[i])
        ) {
          i += 1;
        } else {
          break;
        }
      }
      pushBlock("list", start, i - 1);
      continue;
    }

    // 10. Normal Paragraph (stops at blank line or start of structural block)
    const start = i;
    i += 1;
    while (i < lines.length) {
      const t = lines[i].trim();
      if (
        !t ||
        /^(`{3,}|~{3,})/.test(t) ||
        t.startsWith("$$") ||
        /^#{1,6}\s+/.test(t) ||
        /^(?:---+|\*\*\*+|___+)\s*$/.test(t) ||
        STANDALONE_IMG_RE.test(t) ||
        t.startsWith(">") ||
        /^<aside>/i.test(t) ||
        /^(?:[-*+]|\d+\.)\s+/.test(t)
      ) {
        break;
      }
      i += 1;
    }
    pushBlock("paragraph", start, i - 1);
  }

  return blocks;
}

/**
 * Losslessly replace lines `[startLine..endLine]` in `source` with `replacement`.
 * Passing `replacement === null` deletes the block and cleans up extra blank lines.
 */
export function replaceMarkdownLineRange(
  source: string,
  startLine: number,
  endLine: number,
  replacement: string | null
): string {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  if (replacement === null) {
    let delStart = startLine;
    let delEnd = endLine;
    // Also clean one adjacent blank line to prevent double blank gaps
    if (delEnd + 1 < lines.length && lines[delEnd + 1].trim() === "") {
      delEnd += 1;
    } else if (delStart > 0 && lines[delStart - 1].trim() === "") {
      delStart -= 1;
    }
    lines.splice(delStart, delEnd - delStart + 1);
    return lines.join("\n").replace(/^\n+/, "");
  }
  const repLines = replacement.replace(/\r\n/g, "\n").split("\n");
  lines.splice(startLine, endLine - startLine + 1, ...repLines);
  return lines.join("\n");
}

export function insertBlockAfterLine(
  source: string,
  afterLine: number,
  newBlockMarkdown: string
): string {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const insertAt = Math.min(lines.length, afterLine + 1);
  const needsLeadingBlank = insertAt > 0 && lines[insertAt - 1].trim() !== "";
  const needsTrailingBlank = insertAt < lines.length && lines[insertAt].trim() !== "";
  const toInsert = [
    ...(needsLeadingBlank ? [""] : []),
    ...newBlockMarkdown.replace(/\r\n/g, "\n").split("\n"),
    ...(needsTrailingBlank ? [""] : [])
  ];
  lines.splice(insertAt, 0, ...toInsert);
  return lines.join("\n");
}

export function moveMarkdownBlock(
  source: string,
  blocks: MarkdownBlock[],
  blockIndex: number,
  direction: "up" | "down"
): string {
  const targetIndex = direction === "up" ? blockIndex - 1 : blockIndex + 1;
  if (targetIndex < 0 || targetIndex >= blocks.length) return source;
  const firstIdx = Math.min(blockIndex, targetIndex);
  const secondIdx = Math.max(blockIndex, targetIndex);
  const b1 = blocks[firstIdx];
  const b2 = blocks[secondIdx];
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const between = lines.slice(b1.endLine + 1, b2.startLine);
  const swapped = [
    ...b2.raw.split("\n"),
    ...(between.length > 0 ? between : [""]),
    ...b1.raw.split("\n")
  ];
  lines.splice(b1.startLine, b2.endLine - b1.startLine + 1, ...swapped);
  return lines.join("\n");
}
