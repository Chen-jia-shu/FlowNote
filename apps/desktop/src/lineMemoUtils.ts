import type { MemoContentStyle, NoteLine } from "./types";
import { stripHtml } from "./utils";
import { formatOrderedMarker, computeOrderedLineNumbers } from "./numberStyles";

export type MemoAiModeId = "structured" | "brief" | "report" | "polish";
export type MemoAiWriteMode = "merge" | "append" | "overwrite";

export interface MemoAiModeSpec {
  id: MemoAiModeId;
  label: string;
  desc: string;
  recommended?: boolean;
  prompt: string;
}

export const UNIVERSAL_MEMO_AI_MODES: MemoAiModeSpec[] = [
  {
    id: "structured",
    label: "结构化详细总结",
    desc: "按主题分节整合随记，必要时提炼对比表格，并列出待跟进项",
    recommended: true,
    prompt:
      "请将该任务大纲与各条待办下的「随记」整理为一篇结构清晰、便于长期归档的 Markdown 笔记：按大纲主线分节梳理，提炼核心结论；若包含多组对比数据自动组织为清晰的 Markdown 表格；并在文末单独列出仍在推进或待确认的事项。"
  },
  {
    id: "brief",
    label: "精简摘要",
    desc: "3–5 条高密度核心结论与当前进度，一眼看完重点",
    prompt:
      "请将所有「随记」提炼为高密度【精简摘要】：开头 1 句话概括当前主线进度，随后用 3–5 条要点列出最重要的结论与成果，去掉重复和过渡性描述，整体控制在 150–260 字。"
  },
  {
    id: "report",
    label: "阶段汇报 / 复盘提纲",
    desc: "按「成果 → 结论 → 待解决 → 下一步」整理，可直接用于周报或汇报",
    prompt:
      "请将分散的「随记」按汇报与复盘逻辑整理为四个清晰板块：① 本阶段主要成果；② 关键结论与已验证事项；③ 当前问题与待确认项；④ 下一步优先计划。语言简洁务实，便于直接用于周报或口头汇报。"
  },
  {
    id: "polish",
    label: "保留原貌 · 润色归整",
    desc: "完整保留每条随记的原文信息、公式、代码与图片，仅做顺句与排版",
    prompt:
      "请在完整保留所有原始信息、数据、命令、公式与图片的前提下，对分散的「随记」做语言润色、去重归并和 Markdown 排版优化，使其连贯易读且不丢失细节。"
  }
];

export function hasLineMemo(line: NoteLine): boolean {
  if ((line.memo || "").trim().length > 0) return true;
  if (line.memoLogs && line.memoLogs.some((lg) => (lg.text || "").trim().length > 0)) {
    return true;
  }
  return false;
}

export function countLineMemoEntries(line: NoteLine, style: MemoContentStyle): number {
  const logsCount = (line.memoLogs || []).filter((lg) => (lg.text || "").trim().length > 0).length;
  const hasFree = (line.memo || "").trim().length > 0;
  if (style === "timeline") {
    return logsCount + (hasFree ? 1 : 0);
  }
  return hasFree || logsCount > 0 ? Math.max(1, logsCount) : 0;
}

export function formatShortMemoStamp(ts?: string): string {
  if (!ts) return "";
  const cleaned = ts.trim().replace("T", " ");
  if (cleaned.length >= 16) return cleaned.slice(5, 16);
  return cleaned;
}

function cleanPreviewString(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt) => (alt ? `[图片:${alt}]` : "[图片]"))
    .replace(/```[\s\S]*?```/g, "[代码块]")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*>\s*\[![A-Z]+\]\s*/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function getLineMemoPreviewText(line: NoteLine, style: MemoContentStyle): string {
  const logs = (line.memoLogs || []).filter((lg) => (lg.text || "").trim().length > 0);
  const free = (line.memo || "").trim();

  if (style === "timeline" && logs.length > 0) {
    const last = logs[logs.length - 1];
    const tsPrefix = last.ts ? `${formatShortMemoStamp(last.ts)} · ` : "";
    return `${tsPrefix}${cleanPreviewString(last.text)}`;
  }
  if (free) {
    return cleanPreviewString(free);
  }
  if (logs.length > 0) {
    const last = logs[logs.length - 1];
    const tsPrefix = last.ts ? `${formatShortMemoStamp(last.ts)} · ` : "";
    return `${tsPrefix}${cleanPreviewString(last.text)}`;
  }
  return "";
}

export function getLineMemoFullMarkdown(line: NoteLine): string {
  const parts: string[] = [];
  const free = (line.memo || "").trim();
  if (free) parts.push(free);
  const logs = (line.memoLogs || []).filter((lg) => (lg.text || "").trim().length > 0);
  if (logs.length > 0) {
    parts.push(
      logs
        .map((lg) => {
          const body = lg.text.trim();
          if (body.includes("\n")) {
            return lg.ts ? `**${lg.ts}**\n\n${body}` : body;
          }
          return lg.ts ? `- \`${lg.ts}\` ${body}` : `- ${body}`;
        })
        .join("\n")
    );
  }
  return parts.join("\n\n");
}

export function isLineMemoTouchedOnDate(line: NoteLine, ymd: string): boolean {
  if (!ymd) return false;
  if ((line.memoUpdatedAt || "").startsWith(ymd)) return true;
  if ((line.memoCreatedAt || "").startsWith(ymd)) return true;
  if (line.memoLogs?.some((lg) => (lg.ts || "").startsWith(ymd))) return true;
  return false;
}

/** Build ancestor breadcrumb chain for an outline row so summaries retain hierarchy context */
export function buildOutlineBreadcrumb(lines: NoteLine[], targetIndex: number): string[] {
  const target = lines[targetIndex];
  if (!target || target.type === "image") return [];
  const depth = target.indent ?? 0;
  if (depth <= 0) return [];

  const chain: string[] = [];
  let need = depth - 1;
  for (let i = targetIndex - 1; i >= 0 && need >= 0; i--) {
    const cand = lines[i];
    if (cand.type === "image") continue;
    const ind = cand.indent ?? 0;
    if (ind <= need) {
      const txt = stripHtml(cand.html).trim();
      if (txt) chain.unshift(txt);
      need = ind - 1;
    }
  }
  return chain;
}

/** Pure local deterministic Markdown summary of item memos (zero API call, 100% faithful to original text/formulas/images) */
export function buildDirectMemoSummaryMarkdown(
  lines: NoteLine[],
  options?: {
    onlyDateYmd?: string;
    headingTitle?: string;
  }
): { markdown: string; count: number } {
  const onlyDate = options?.onlyDateYmd;
  const orderedMap = computeOrderedLineNumbers(lines);
  const sections: string[] = [];
  let count = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.type === "image" || !hasLineMemo(line)) continue;
    if (onlyDate && !isLineMemoTouchedOnDate(line, onlyDate)) continue;

    const title = stripHtml(line.html).trim();
    if (!title) continue;

    const seq = orderedMap.get(line.id);
    const prefix =
      seq && (line.type === "numbered" || (line.type === "todo" && line.numberStyle))
        ? `${formatOrderedMarker(seq, line.numberStyle || "arabic")} `
        : "";
    const statusTag =
      line.type === "todo"
        ? line.done
          ? "（已完成）"
          : line.doing
            ? "（进行中）"
            : ""
        : "";
    const crumbs = buildOutlineBreadcrumb(lines, i);
    const crumbLine = crumbs.length > 0 ? `> 所属层级：${crumbs.join(" › ")}\n\n` : "";
    const body = getLineMemoFullMarkdown(line);
    if (!body) continue;

    sections.push(`### ${prefix}${title}${statusTag}\n\n${crumbLine}${body}`);
    count += 1;
  }

  if (count === 0) {
    return { markdown: "", count: 0 };
  }

  const header =
    options?.headingTitle ||
    (onlyDate ? `## 随记汇总（${onlyDate} 新增/更新）` : "## 随记汇总");

  return {
    markdown: `${header}\n\n${sections.join("\n\n")}`,
    count
  };
}

/** Build universal system & user prompts for AI summarization of a Long-Term Task's memos */
export function buildMemoAiPrompts(params: {
  projectTitle: string;
  lines: NoteLine[];
  existingNotes: string;
  modeId: MemoAiModeId;
  writeMode: MemoAiWriteMode;
  customPrompt?: string;
}): { systemPrompt: string; userPrompt: string; memoCount: number } {
  const modeSpec =
    UNIVERSAL_MEMO_AI_MODES.find((m) => m.id === params.modeId) || UNIVERSAL_MEMO_AI_MODES[0];
  const orderedMap = computeOrderedLineNumbers(params.lines);

  const outlineRows: string[] = [];
  let memoCount = 0;

  for (let i = 0; i < params.lines.length; i++) {
    const l = params.lines[i];
    if (l.type === "image") continue;
    const text = stripHtml(l.html).trim();
    if (!text) continue;
    const pad = "  ".repeat(Math.max(0, Math.min(9, l.indent ?? 0)));
    const status =
      l.type === "todo"
        ? l.done
          ? "[已完成]"
          : l.doing
            ? "[进行中]"
            : "[待办]"
        : l.type === "numbered"
          ? `${formatOrderedMarker(orderedMap.get(l.id) ?? 1, l.numberStyle || "arabic")}`
          : "-";

    outlineRows.push(`${pad}${status} ${text}`);

    if (hasLineMemo(l)) {
      memoCount += 1;
      const body = getLineMemoFullMarkdown(l);
      const stampHint = l.memoUpdatedAt ? `（更新于 ${l.memoUpdatedAt}）` : "";
      outlineRows.push(`${pad}  【随记${stampHint}】：\n${body.split("\n").map((s) => `${pad}  > ${s}`).join("\n")}`);
    }
  }

  const mergeInstruction =
    params.writeMode === "merge" && params.existingNotes.trim().length > 0
      ? "\n\n【重要：智能融入已有笔记】你会收到用户当前已有的「任务笔记」底稿。请以已有笔记的结构和手写内容为基础，将大纲随记中的新信息精准归位、整合进对应章节（必要时补充小节或表格行），绝不删除用户已手写的重要说明，也不要重复堆砌已有内容，输出融合后的完整 Markdown 正文。"
      : "";

  const extraCustom = (params.customPrompt || "").trim()
    ? `\n\n【用户附加风格要求】：\n${params.customPrompt!.trim()}`
    : "";

  const systemPrompt =
    `你是一位严谨高效的个人知识整理助手。${modeSpec.prompt}\n` +
    `严格遵守以下通用原则：\n` +
    `1. 忠实于原始信息，绝不编造未提及的数据、编号、路径、链接或结论；\n` +
    `2. 完整保留原文中的数学公式（LaTeX）、代码块、文件路径、链接及 Markdown 图片引用（![...](...)），不要丢弃；\n` +
    `3. 直接输出清晰美观的 Markdown 正文，不要加多余开场白或寒暄。` +
    mergeInstruction +
    extraCustom;

  const userBlocks: string[] = [
    `任务名称：${params.projectTitle}`,
    `## 大纲结构与各条目随记\n${outlineRows.join("\n")}`
  ];

  if (params.writeMode === "merge" && params.existingNotes.trim().length > 0) {
    userBlocks.push(`## 用户当前已有的任务笔记底稿\n${params.existingNotes.trim()}`);
  }

  return {
    systemPrompt,
    userPrompt: userBlocks.join("\n\n"),
    memoCount
  };
}
