import React, { useEffect, useMemo, useRef, useState } from "react";
import { renderResearchMarkdown } from "../markdownRender";
import { saveImageAsset } from "../storage";
import { hexToRgba } from "../utils";

export type NotesViewMode = "edit" | "split" | "preview";

interface SlashCommandItem {
  id: string;
  label: string;
  desc: string;
  keywords: string;
  icon: string;
  build: () => { text: string; selectStartOffset?: number; selectEndOffset?: number };
}

function nowReadableStamp(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}.${dd} ${hh}:${mi}`;
}

const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: "h1",
    label: "一级标题",
    desc: "# 大标题",
    keywords: "h1 title 标题 biaoti",
    icon: "H1",
    build: () => ({ text: "# 标题内容", selectStartOffset: 2, selectEndOffset: 6 })
  },
  {
    id: "h2",
    label: "二级标题",
    desc: "## 章节小标题",
    keywords: "h2 subtitle 小标题 zhangjie",
    icon: "H2",
    build: () => ({ text: "## 小节标题", selectStartOffset: 3, selectEndOffset: 7 })
  },
  {
    id: "h3",
    label: "三级标题",
    desc: "### 子要点",
    keywords: "h3 三级",
    icon: "H3",
    build: () => ({ text: "### 要点标题", selectStartOffset: 4, selectEndOffset: 8 })
  },
  {
    id: "code",
    label: "代码块 (Python)",
    desc: "语法高亮 + 一键复制",
    keywords: "code python script 代码 脚本 daima",
    icon: "</>",
    build: () => ({
      text: "```python\n# 在这里粘贴代码或脚本\n```",
      selectStartOffset: 10,
      selectEndOffset: 23
    })
  },
  {
    id: "bash",
    label: "终端命令块 (Bash)",
    desc: "集群 / Linux 命令",
    keywords: "bash shell linux cmd 命令 mingling",
    icon: "$_",
    build: () => ({
      text: "```bash\n# 输入集群命令\n```",
      selectStartOffset: 8,
      selectEndOffset: 16
    })
  },
  {
    id: "math",
    label: "独立数学公式 (LaTeX)",
    desc: "$$ ... $$ 居中公式渲染",
    keywords: "math latex formula 公式 gongshi katex",
    icon: "∑",
    build: () => ({
      text: "$$\nL(\\omega) = \\frac{\\eta}{\\pi(\\omega^2 + \\eta^2)}\n$$",
      selectStartOffset: 3,
      selectEndOffset: 48
    })
  },
  {
    id: "inline-math",
    label: "行内公式",
    desc: "$E_g$ 随文公式",
    keywords: "inline math 行内 公式",
    icon: "$x$",
    build: () => ({ text: "$E_g$", selectStartOffset: 1, selectEndOffset: 4 })
  },
  {
    id: "table",
    label: "数据对比表格",
    desc: "自动生成 3 列表格骨架",
    keywords: "table 表格 biaoge data",
    icon: "⊞",
    build: () => ({
      text: "| 参数 / 结构 | 数值 | 现象与结论 |\n| --- | --- | --- |\n| 示例1 | 0.05 eV | 峰位清晰 |\n| 示例2 | 0.10 eV | 展宽偏大 |",
      selectStartOffset: 2,
      selectEndOffset: 9
    })
  },
  {
    id: "callout",
    label: "提示框 (Callout)",
    desc: "仿 Notion 高亮卡片（放集群配置/关键命令）",
    keywords: "callout note tip aside 提示框 卡片 tishi",
    icon: "📌",
    build: () => ({
      text: "> [!NOTE] 要点标题\n> 在这里写集群路径、关键结论或注意事项",
      selectStartOffset: 10,
      selectEndOffset: 14
    })
  },
  {
    id: "quote",
    label: "引用 / 结论高亮块",
    desc: "> 重点结论或备注",
    keywords: "quote 引用 结论 yinyong",
    icon: "❝",
    build: () => ({ text: "> 结论：", selectStartOffset: 5, selectEndOffset: 5 })
  },
  {
    id: "todo",
    label: "笔记内小清单",
    desc: "- [ ] 随手检查项（不混入大纲进度）",
    keywords: "todo check 清单 待办",
    icon: "☐",
    build: () => ({ text: "- [ ] 检查项", selectStartOffset: 6, selectEndOffset: 9 })
  },
  {
    id: "divider",
    label: "分割线",
    desc: "--- 划分段落区域",
    keywords: "divider hr line 分割线 fengexian",
    icon: "—",
    build: () => ({ text: "---\n", selectStartOffset: 4, selectEndOffset: 4 })
  },
  {
    id: "timestamp",
    label: "插入当前时间戳",
    desc: "记录当下实验/思考节点",
    keywords: "time stamp date 时间 shijian",
    icon: "🕒",
    build: () => {
      const s = `> **${nowReadableStamp()}** — `;
      return { text: s, selectStartOffset: s.length, selectEndOffset: s.length };
    }
  }
];

interface ProjectNotesEditorProps {
  projectId: string;
  projectTitle: string;
  value: string;
  onChange: (nextMarkdown: string) => void;
  flowNoteDir?: string;
  accentColor: string;
  bgIsLight: boolean;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  firstLineIndent?: boolean;
  onToggleFirstLineIndent?: () => void;
  onExportProjectMd?: () => void;
  /** Optional custom header label when embedded in DailyNotesView */
  titleLabel?: string;
  /** Optional custom placeholder text */
  placeholder?: string;
  /** Disable collapsing header (e.g. when notes editor is the primary view in DailyNotesView) */
  disableCollapse?: boolean;
  /** Optional extra action buttons rendered inside the header bar (e.g. 汇总随记 / AI 整理) */
  headerExtra?: React.ReactNode;
  /** Hide the built-in focus mode toggle button (e.g. when already mounted inside a Focus Modal) */
  hideFocusToggle?: boolean;
}

export const ProjectNotesEditor: React.FC<ProjectNotesEditorProps> = ({
  projectId,
  projectTitle,
  value,
  onChange,
  flowNoteDir,
  accentColor,
  bgIsLight,
  focusMode,
  onToggleFocusMode,
  firstLineIndent = false,
  onToggleFirstLineIndent,
  onExportProjectMd,
  titleLabel,
  placeholder,
  disableCollapse = false,
  headerExtra,
  hideFocusToggle = false
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [collapsed, setCollapsed] = useState(false);
  const [mode, setMode] = useState<NotesViewMode>("edit");
  const [userPickedMode, setUserPickedMode] = useState(false);
  const [slashState, setSlashState] = useState<{
    open: boolean;
    startPos: number;
    query: string;
    activeIdx: number;
  }>({ open: false, startPos: 0, query: "", activeIdx: 0 });
  const [uploadingImg, setUploadingImg] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);

  // Auto-select split view when wide enough (>= 620px), unless user manually switched mode
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      if (userPickedMode) return;
      const w = entries[0]?.contentRect.width || 0;
      if (w >= 620) {
        setMode("split");
      } else {
        setMode((prev) => (prev === "split" ? "edit" : prev));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [userPickedMode]);

  // Reset slash popover when switching projects
  useEffect(() => {
    setSlashState({ open: false, startPos: 0, query: "", activeIdx: 0 });
  }, [projectId]);

  const filteredSlash = useMemo(() => {
    const q = slashState.query.trim().toLowerCase();
    if (!q) return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        item.desc.toLowerCase().includes(q)
    );
  }, [slashState.query]);

  const renderedHtml = useMemo(() => {
    if (mode === "edit") return "";
    return renderResearchMarkdown(value, flowNoteDir);
  }, [value, mode, flowNoteDir]);

  const focusEditorWithSelection = (start: number, end: number) => {
    window.requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(start, end);
    });
  };

  /** Insert or wrap selection in the Markdown textarea */
  const applyMarkdownInsertion = (
    before: string,
    after = "",
    placeholder = "",
    replaceFrom?: number,
    replaceTo?: number
  ) => {
    const ta = textareaRef.current;
    const start = replaceFrom ?? ta?.selectionStart ?? value.length;
    const end = replaceTo ?? ta?.selectionEnd ?? value.length;
    const selected = replaceFrom !== undefined ? "" : value.slice(start, end);
    const body = selected || placeholder;
    const next = value.slice(0, start) + before + body + after + value.slice(end);
    onChange(next);
    const selStart = start + before.length;
    const selEnd = selStart + body.length;
    focusEditorWithSelection(selStart, selEnd);
  };

  const applySlashCommand = (cmd: SlashCommandItem) => {
    const ta = textareaRef.current;
    const endPos = ta?.selectionEnd ?? slashState.startPos + 1 + slashState.query.length;
    const built = cmd.build();
    const next = value.slice(0, slashState.startPos) + built.text + value.slice(endPos);
    onChange(next);
    setSlashState({ open: false, startPos: 0, query: "", activeIdx: 0 });
    const sStart = slashState.startPos + (built.selectStartOffset ?? built.text.length);
    const sEnd = slashState.startPos + (built.selectEndOffset ?? built.text.length);
    focusEditorWithSelection(sStart, sEnd);
  };

  const insertImageAssetIntoNotes = async (file: File) => {
    setUploadingImg(true);
    try {
      const assetPath = await saveImageAsset(file);
      const label = (file.name || "光谱截图").replace(/\.[^.]+$/, "");
      const ta = textareaRef.current;
      const pos = ta?.selectionStart ?? value.length;
      const prefix = pos > 0 && value[pos - 1] !== "\n" ? "\n" : "";
      const snippet = `${prefix}![${label}](${assetPath})\n`;
      const next = value.slice(0, pos) + snippet + value.slice(pos);
      onChange(next);
      focusEditorWithSelection(pos + snippet.length, pos + snippet.length);
    } finally {
      setUploadingImg(false);
    }
  };

  // Listen to footer B/I/U/S/image formatting events when this textarea has focus (Fix #2)
  useEffect(() => {
    const handler = (ev: Event) => {
      const custom = ev as CustomEvent<{ action: string; file?: File }>;
      const ta = textareaRef.current;
      if (!ta || document.activeElement !== ta) return;
      const act = custom.detail?.action;
      if (act === "bold") applyMarkdownInsertion("**", "**", "加粗文字");
      else if (act === "italic") applyMarkdownInsertion("*", "*", "斜体文字");
      else if (act === "strikeThrough") applyMarkdownInsertion("~~", "~~", "删除文字");
      else if (act === "underline") applyMarkdownInsertion("<u>", "</u>", "下划线文字");
      else if (act === "image" && custom.detail?.file) {
        insertImageAssetIntoNotes(custom.detail.file);
      }
    };
    window.addEventListener("flownote:notes-format", handler);
    return () => window.removeEventListener("flownote:notes-format", handler);
  });

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextVal = e.target.value;
    const caret = e.target.selectionStart;
    onChange(nextVal);

    // Detect Notion-style `/` slash command trigger at line start or after whitespace
    const textBefore = nextVal.slice(0, caret);
    const match = textBefore.match(/(?:^|\n|\s)\/([^\s/\n]{0,18})$/);
    if (match) {
      const slashPos = caret - match[1].length - 1;
      setSlashState({
        open: true,
        startPos: slashPos,
        query: match[1],
        activeIdx: 0
      });
    } else if (slashState.open) {
      setSlashState({ open: false, startPos: 0, query: "", activeIdx: 0 });
    }
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.nativeEvent as KeyboardEvent).isComposing || e.keyCode === 229) return;

    if (slashState.open && filteredSlash.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashState((s) => ({ ...s, activeIdx: (s.activeIdx + 1) % filteredSlash.length }));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashState((s) => ({
          ...s,
          activeIdx: (s.activeIdx - 1 + filteredSlash.length) % filteredSlash.length
        }));
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        applySlashCommand(filteredSlash[Math.min(slashState.activeIdx, filteredSlash.length - 1)]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSlashState({ open: false, startPos: 0, query: "", activeIdx: 0 });
        return;
      }
    }

    // Smart Tab / Shift+Tab:
    // - Inside fenced code blocks or list/quote/table lines: standard 2-space indent/outdent
    // - On normal Chinese prose lines: inserts two full-width spaces (　　) so Markdown NEVER turns it into a 4-space code block!
    if (e.key === "Tab") {
      e.preventDefault();
      const ta = textareaRef.current;
      const start = ta?.selectionStart ?? value.length;
      const end = ta?.selectionEnd ?? value.length;
      const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
      const lineEndIdx = value.indexOf("\n", start);
      const currentLine = value.slice(lineStart, lineEndIdx === -1 ? value.length : lineEndIdx);

      // Count fenced code delimiters before current line
      const beforeLines = value.slice(0, lineStart).split("\n");
      let fenceCount = 0;
      for (const ln of beforeLines) {
        if (/^\s*(?:```|~~~)/.test(ln)) fenceCount += 1;
      }
      const inCodeBlock = fenceCount % 2 === 1;
      const isStructuredMd = /^\s*(?:[-*+]\s|\d+\.\s|#|>|\|)/.test(currentLine);

      if (e.shiftKey) {
        // Outdent current line cleanly (remove leading 　　 or up to 2 ASCII spaces)
        let removeLen = 0;
        if (currentLine.startsWith("\u3000\u3000")) removeLen = 2;
        else if (currentLine.startsWith("\u3000")) removeLen = 1;
        else if (currentLine.startsWith("  ")) removeLen = 2;
        else if (currentLine.startsWith(" ")) removeLen = 1;
        if (removeLen > 0) {
          const next = value.slice(0, lineStart) + value.slice(lineStart + removeLen);
          onChange(next);
          const nextStart = Math.max(lineStart, start - removeLen);
          const nextEnd = Math.max(lineStart, end - removeLen);
          focusEditorWithSelection(nextStart, nextEnd);
        }
        return;
      }

      if (inCodeBlock || isStructuredMd) {
        applyMarkdownInsertion("  ", "");
      } else {
        applyMarkdownInsertion("\u3000\u3000", "");
      }
      return;
    }

    // Standard shortcuts: Ctrl+B / Ctrl+I / Ctrl+E
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
      const k = e.key.toLowerCase();
      if (k === "b") {
        e.preventDefault();
        applyMarkdownInsertion("**", "**", "重点");
      } else if (k === "i") {
        e.preventDefault();
        applyMarkdownInsertion("*", "*", "斜体");
      } else if (k === "e") {
        e.preventDefault();
        applyMarkdownInsertion("`", "`", "code");
      }
    }
  };

  /** Toggle 2-character Chinese full-width first-line indent (　　) on the current paragraph */
  const toggleParagraphTwoSpaceIndent = () => {
    const ta = textareaRef.current;
    const start = ta?.selectionStart ?? value.length;
    const end = ta?.selectionEnd ?? value.length;
    const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    const lineEndIdx = value.indexOf("\n", start);
    const currentLine = value.slice(lineStart, lineEndIdx === -1 ? value.length : lineEndIdx);

    if (currentLine.startsWith("\u3000\u3000")) {
      const next = value.slice(0, lineStart) + value.slice(lineStart + 2);
      onChange(next);
      focusEditorWithSelection(Math.max(lineStart, start - 2), Math.max(lineStart, end - 2));
    } else {
      const next = value.slice(0, lineStart) + "\u3000\u3000" + value.slice(lineStart);
      onChange(next);
      focusEditorWithSelection(start + 2, end + 2);
    }
  };

  const handleTextareaPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith("image/")) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          insertImageAssetIntoNotes(file);
          return;
        }
      }
    }
  };

  const handlePreviewClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-copy-code]");
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      const raw = decodeURIComponent(btn.dataset.copyCode || "");
      navigator.clipboard?.writeText(raw).catch(() => {});
      const prev = btn.textContent;
      btn.textContent = "已复制 ✓";
      window.setTimeout(() => {
        btn.textContent = prev || "复制";
      }, 1300);
    }
  };

  const charCount = value.trim().length;

  const isCollapsed = !disableCollapse && collapsed && !focusMode;

  return (
    <div
      ref={containerRef}
      className={`${disableCollapse ? "" : "pt-2.5 border-t border-current/12"} space-y-2 ${
        focusMode || disableCollapse ? "flex-1 flex flex-col min-h-0" : ""
      }`}
    >
      {/* Header row: Title + Mode switcher + First-line indent toggle + Focus & Export */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[0.6875rem] font-ui select-none">
        <button
          type="button"
          onClick={() => {
            if (!focusMode && !disableCollapse) setCollapsed((v) => !v);
          }}
          className={`inline-flex items-center gap-1.5 opacity-80 ${
            disableCollapse ? "cursor-default" : "hover:opacity-100 cursor-pointer"
          }`}
        >
          {!disableCollapse && <span>{isCollapsed ? "▸" : "▾"}</span>}
          <span className="font-semibold">
            {focusMode
              ? `笔记专注 · ${projectTitle || "长任务"}`
              : titleLabel || "任务笔记（Markdown · 公式 · 代码 · 贴图）"}
          </span>
          {charCount > 0 && (
            <span className="text-[0.625rem] opacity-55 tabular-nums">{charCount} 字</span>
          )}
        </button>

        <div className="flex items-center flex-wrap gap-1 shrink-0">
          {!isCollapsed && headerExtra}

          {!isCollapsed && (
            <div
              className="inline-flex items-center rounded-md p-0.5 border border-current/15 text-[0.65625rem]"
              style={{ backgroundColor: bgIsLight ? "rgba(0,0,0,0.04)" : "rgba(255,255,255,0.05)" }}
            >
              {(
                [
                  { id: "edit", label: "编辑" },
                  { id: "split", label: "分屏" },
                  { id: "preview", label: "预览" }
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setUserPickedMode(true);
                    setMode(m.id);
                  }}
                  className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                    mode === m.id ? "font-semibold" : "opacity-65 hover:opacity-100"
                  }`}
                  style={
                    mode === m.id
                      ? { backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.22 : 0.3) }
                      : undefined
                  }
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          {!isCollapsed && onToggleFirstLineIndent && (
            <button
              type="button"
              onClick={onToggleFirstLineIndent}
              title={
                firstLineIndent
                  ? "当前已开启：预览区所有普通正文段落自动首行缩进两字符（点击关闭）"
                  : "点击开启：预览区普通正文段落自动首行缩进两字符（默认关闭；也可在行首按 Tab 手动缩进单段）"
              }
              className="px-1.5 py-0.5 rounded border text-[0.65625rem] cursor-pointer transition-colors"
              style={
                firstLineIndent
                  ? {
                      borderColor: hexToRgba(accentColor, 0.55),
                      backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.18 : 0.26),
                      fontWeight: 600
                    }
                  : { borderColor: "color-mix(in srgb, currentColor 18%, transparent)", opacity: 0.7 }
              }
            >
              首行缩进
            </button>
          )}

          {onExportProjectMd && (
            <button
              type="button"
              onClick={() => {
                onExportProjectMd();
                setCopiedAll(true);
                window.setTimeout(() => setCopiedAll(false), 1400);
              }}
              title="复制完整 Markdown"
              className="px-1.5 py-0.5 rounded border border-current/15 text-[0.65625rem] opacity-75 hover:opacity-100 hover:bg-current/10 cursor-pointer"
            >
              {copiedAll ? "已复制 ✓" : "复制MD"}
            </button>
          )}

          {!hideFocusToggle && (
            <button
              type="button"
              onClick={() => {
                if (collapsed) setCollapsed(false);
                onToggleFocusMode();
              }}
              title={focusMode ? "退出专注模式，恢复显示上方内容" : "收起上方区块，进入专注写作视野"}
              className="px-2 py-0.5 rounded border text-[0.65625rem] cursor-pointer transition-colors"
              style={
                focusMode
                  ? {
                      borderColor: hexToRgba(accentColor, 0.6),
                      backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.2 : 0.28),
                      fontWeight: 600
                    }
                  : { borderColor: "currentColor", opacity: 0.72 }
              }
            >
              {focusMode ? "↙ 退出专注" : "⤢ 专注笔记"}
            </button>
          )}
        </div>
      </div>

      {!isCollapsed && (
        <div
          className={`rounded-xl border border-current/15 overflow-hidden flex flex-col ${
            focusMode || disableCollapse ? "flex-1 min-h-[340px]" : ""
          }`}
          style={{
            backgroundColor: bgIsLight ? "rgba(255,255,255,0.48)" : "rgba(0,0,0,0.20)"
          }}
        >
          {/* Compact Notion-Friendly Quick Insert Toolbar (shown in edit & split modes) */}
          {mode !== "preview" && (
            <div
              className="px-2 py-1 border-b border-current/10 flex flex-wrap items-center gap-0.5 text-[0.6875rem] font-ui select-none"
              style={{ backgroundColor: bgIsLight ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.035)" }}
            >
              {[
                { label: "H1", title: "一级标题", fn: () => applyMarkdownInsertion("# ", "", "标题") },
                { label: "H2", title: "二级标题", fn: () => applyMarkdownInsertion("## ", "", "小节标题") },
                { label: "B", title: "加粗 (Ctrl+B)", bold: true, fn: () => applyMarkdownInsertion("**", "**", "重点") },
                { label: "I", title: "斜体 (Ctrl+I)", italic: true, fn: () => applyMarkdownInsertion("*", "*", "斜体") },
                {
                  label: "⇥2格",
                  title: "切换当前段首行缩进两字符（　　，普通正文按 Tab / Shift+Tab 同样生效）",
                  fn: toggleParagraphTwoSpaceIndent
                },
                {
                  label: "提示框",
                  title: "插入仿 Notion 提示卡片（适合放集群命令、配置与结论）",
                  fn: () => applyMarkdownInsertion("> [!NOTE] ", "\n> 在此记录要点内容", "要点标题")
                },
                { label: "引用", title: "插入引用/结论块", fn: () => applyMarkdownInsertion("> ", "", "重点结论") },
                {
                  label: "代码",
                  title: "插入 Python 代码块",
                  fn: () => applyMarkdownInsertion("```python\n", "\n```", "# 在此粘贴代码")
                },
                {
                  label: "公式$",
                  title: "插入独立 LaTeX 公式",
                  fn: () =>
                    applyMarkdownInsertion(
                      "$$\n",
                      "\n$$",
                      "L(\\omega) = \\frac{\\eta}{\\pi(\\omega^2 + \\eta^2)}"
                    )
                },
                {
                  label: "表格",
                  title: "插入 3 列数据对比表格",
                  fn: () =>
                    applyMarkdownInsertion(
                      "| 参数 | 数值 | 说明 |\n| --- | --- | --- |\n| ",
                      " |  |  |\n",
                      "项1"
                    )
                },
                {
                  label: "分割线",
                  title: "插入分割线",
                  fn: () => applyMarkdownInsertion("\n---\n", "", "")
                }
              ].map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={btn.fn}
                  title={btn.title}
                  className={`px-1.5 py-0.5 rounded hover:bg-current/10 opacity-75 hover:opacity-100 cursor-pointer ${
                    btn.bold ? "font-bold" : ""
                  } ${btn.italic ? "italic font-serif" : ""}`}
                >
                  {btn.label}
                </button>
              ))}

              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyMarkdownInsertion(`> **${nowReadableStamp()}** — `, "", "")}
                title="插入当前时间戳"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-current/10 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
                <span>时间</span>
              </button>

              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => fileInputRef.current?.click()}
                title="插入本地图片（也支持直接 Ctrl+V 粘贴截图，自动存入数据目录 assets/）"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-current/10 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
                  <circle cx="9" cy="9" r="2" />
                  <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
                </svg>
                <span>{uploadingImg ? "存图中…" : "贴图"}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) insertImageAssetIntoNotes(f);
                  e.target.value = "";
                }}
              />

              <span className="ml-auto text-[0.625rem] opacity-45 hidden min-[560px]:inline">
                / 菜单 · Tab 缩进2格 · Ctrl+V 贴图
              </span>
            </div>
          )}

          {/* Editor + Preview Body */}
          <div
            className={`relative grid flex-1 min-h-0 ${
              mode === "split" ? "grid-cols-2 divide-x divide-current/12" : "grid-cols-1"
            }`}
          >
            {mode !== "preview" && (
              <div className="relative flex flex-col min-h-0">
                <textarea
                  ref={textareaRef}
                  data-notes-textarea="true"
                  value={value}
                  onChange={handleTextareaChange}
                  onKeyDown={handleTextareaKeyDown}
                  onPaste={handleTextareaPaste}
                  placeholder={
                    placeholder ||
                    `像 Notion 一样自由记录这个课题的思路、参数对比、公式与代码…\n\n小提示：\n• 输入 / 呼出快捷插入菜单（标题 / 提示框 / 代码块 / 公式 / 表格 / 时间戳）\n• 普通段落按 Tab 自动首行缩进两字符（　　），Shift+Tab 取消缩进；也可点右上角「首行缩进」一键整篇排版\n• 直接 Ctrl+V 粘贴光谱截图，自动保存到本地 assets 文件夹`
                  }
                  className={`w-full flex-1 bg-transparent px-3 py-2.5 outline-none resize-y fine-scroll font-mono-code text-[0.92em] leading-relaxed ${
                    focusMode || disableCollapse ? "min-h-[300px]" : "min-h-[210px]"
                  }`}
                />

                {/* Notion-style `/` Slash Command Popover */}
                {slashState.open && filteredSlash.length > 0 && (
                  <div
                    className="absolute left-3 bottom-3 z-40 w-64 max-h-60 overflow-y-auto fine-scroll rounded-xl p-1.5 shadow-xl font-ui"
                    style={{
                      backgroundColor: bgIsLight ? "#fdfcf8" : "#21252b",
                      border: `1px solid ${hexToRgba(accentColor, 0.45)}`
                    }}
                  >
                    <div className="px-2 py-0.5 text-[0.625rem] opacity-55 flex items-center justify-between">
                      <span>快捷插入（↑↓ 选择 · Enter 确认）</span>
                      <span>/{slashState.query}</span>
                    </div>
                    {filteredSlash.map((cmd, idx) => (
                      <button
                        key={cmd.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applySlashCommand(cmd);
                        }}
                        className="w-full text-left px-2 py-1.5 rounded-lg flex items-center gap-2 text-xs cursor-pointer transition-colors"
                        style={
                          idx === slashState.activeIdx
                            ? { backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.18 : 0.28) }
                            : undefined
                        }
                      >
                        <span className="w-6 h-6 rounded-md bg-current/10 inline-flex items-center justify-center text-[0.65625rem] font-mono-code shrink-0">
                          {cmd.icon}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium leading-tight truncate">{cmd.label}</div>
                          <div className="text-[0.625rem] opacity-55 truncate">{cmd.desc}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {mode !== "edit" && (
              <div
                onClick={handlePreviewClick}
                onDoubleClick={() => {
                  if (mode === "preview") {
                    setUserPickedMode(true);
                    setMode("edit");
                    window.setTimeout(() => textareaRef.current?.focus(), 20);
                  }
                }}
                title={mode === "preview" ? "双击进入编辑模式" : undefined}
                className={`px-3.5 py-2.5 overflow-y-auto fine-scroll ${
                  focusMode ? "min-h-[340px]" : "min-h-[210px] max-h-[540px]"
                } ${mode === "preview" ? "cursor-text" : ""}`}
              >
                {renderedHtml ? (
                  <div
                    className={`flownote-md-prose ${bgIsLight ? "fn-prose-light" : "fn-prose-dark"} ${
                      firstLineIndent ? "fn-prose-indent" : ""
                    }`}
                    dangerouslySetInnerHTML={{ __html: renderedHtml }}
                  />
                ) : (
                  <div className="text-xs opacity-45 py-6 text-center font-ui select-none">
                    {mode === "split"
                      ? "在左侧输入 Markdown，这里会实时渲染公式、代码、表格与截图…"
                      : "暂无笔记内容，双击此处或点击右上角「编辑」开始记录…"}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
