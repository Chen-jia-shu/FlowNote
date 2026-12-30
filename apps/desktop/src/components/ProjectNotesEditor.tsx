import {getScene,putScene} from "../readingScene";
import {useEditorScene} from "../useReadingScene";
import { MarkdownSource, type SourceHandle } from "./MarkdownSource";
import { NoteOutline } from "./NoteOutline";
import { resolveMarkdownAnchor, revealSearchElement, SEARCH_HIGHLIGHT_MS, type NoteSearchJump } from "../searchNavigation";
import {preferSourceOnOpen} from "../noteOutline";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  importFileAssetFromPath,
  listenNativeFileDrop,
  saveFileAsset,
  saveImageAsset
} from "../storage";
import { hexToRgba } from "../utils";
import { exportMarkdownFile, exportNoteAsPdf } from "../exportNoteUtils";
import { type HoveredLineRange, LiveMarkdownPreview } from "./LiveMarkdownPreview";
import { ScopedUndoManager } from "../undoHistory";
import { UndoRedoToolbar } from "./UndoRedoToolbar";
import {
  type SplitAnchorPoint,
  computeAlignedScrollTop,
  computeCaretAlignedPreviewScrollTop,
  getLineIndexAtOffset,
  interpolateSplitY,
  normalizeSplitAnchors
} from "../splitSyncUtils";
import type { NotesTimestampConfig } from "../types";
import { formatNotesTimestamp } from "../timestampUtils";

export type NotesViewMode = "edit" | "split" | "preview";

interface SlashCommandItem {
  id: string;
  label: string;
  desc: string;
  keywords: string;
  icon: string;
  build: (tsConfig?: NotesTimestampConfig) => {
    text: string;
    selectStartOffset?: number;
    selectEndOffset?: number;
  };
}

function nowReadableStamp(tsConfig?: NotesTimestampConfig): string {
  return formatNotesTimestamp(new Date(), tsConfig);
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
    desc: "按设置格式插入公历/干支/农历时辰",
    keywords: "time stamp date 时间 shijian",
    icon: "🕒",
    build: (tsConfig) => {
      const s = `> **${nowReadableStamp(tsConfig)}** — `;
      return { text: s, selectStartOffset: s.length, selectEndOffset: s.length };
    }
  }
];

interface ProjectNotesEditorProps {
  searchJump?: NoteSearchJump | null;
  projectId: string;
  projectTitle: string;
  /** Optional override for exported .md / .pdf title & filename */
  exportTitle?: string;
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
  /** Optional initial split-pane left width ratio (0.22..0.78) */
  splitRatio?: number;
  /** Persist split ratio change into AppSettings */
  onSplitRatioChange?: (ratio: number) => void;
  /** Optional hook to save selected text directly to the Quick Snippets clipboard */
  onSaveSnippet?: (text: string) => void;
  /** Configurable timestamp format from AppSettings.notesTimestamp */
  timestampConfig?: NotesTimestampConfig;
}

const SPLIT_RATIO_STORAGE_KEY = "flownote_notes_split_ratio_v1";

export const ProjectNotesEditor: React.FC<ProjectNotesEditorProps> = ({
  projectId, searchJump,
  projectTitle,
  exportTitle,
  value,
  onChange: onChangeProp,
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
  hideFocusToggle = false,
  splitRatio: splitRatioProp,
  onSplitRatioChange,
  onSaveSnippet,
  timestampConfig
}) => {
  const undoMgrRef = useRef<ScopedUndoManager | null>(null);
  if (!undoMgrRef.current) undoMgrRef.current = new ScopedUndoManager();
  const [, setUndoTick] = useState(0);
  const noteScope = `notes:${projectId}`;

  const onChange = (nextMarkdown: string, actionLabel = "编辑笔记") => {
    if (nextMarkdown !== value) {
      undoMgrRef.current!.push<string>({
        scope: noteScope,
        actionLabel,
        before: value,
        after: nextMarkdown,
        coalesceKey: actionLabel === "编辑笔记" ? `type:${noteScope}` : undefined
      });
      setUndoTick((t) => t + 1);
    }
    onChangeProp(nextMarkdown);
  };

  const handleLocalUndo = () => {
    const entry = undoMgrRef.current!.undo<string>(noteScope);
    if (!entry) return;
    setUndoTick((t) => t + 1);
    onChangeProp(entry.before);
  };

  const handleLocalRedo = () => {
    const entry = undoMgrRef.current!.redo<string>(noteScope);
    if (!entry) return;
    setUndoTick((t) => t + 1);
    onChangeProp(entry.after);
  };

  const handleLocalUndoTo = (entryId: string) => {
    const entry = undoMgrRef.current!.undoToEntry<string>(noteScope, entryId);
    if (!entry) return;
    setUndoTick((t) => t + 1);
    onChangeProp(entry.before);
  };
  const containerRef = useRef<HTMLDivElement>(null);
  const splitBodyRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<SourceHandle>(null);
  const previewScrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachInputRef = useRef<HTMLInputElement>(null);
  const syncLockRef = useRef<"editor" | "preview" | null>(null);
  const searchRevealUntilRef=useRef(0);
  const syncUnlockTimerRef = useRef<number | null>(null);

  const [collapsed, setCollapsed] = useState(false);
  const [mode, setMode] = useState<NotesViewMode>("edit");
  const [userPickedMode, setUserPickedMode] = useState(false);
  useLayoutEffect(()=>{
    const saved=flowNoteDir?getScene(flowNoteDir,"mode:"+projectId)?.mode:undefined;
    const manual=saved==="edit"||saved==="preview"||saved==="split";
    setUserPickedMode(manual);setMode(manual?saved:"edit");
  },[projectId,flowNoteDir]);
  const pickMode=(next:NotesViewMode)=>{
    setUserPickedMode(true);setMode(next);
    if(flowNoteDir)putScene(flowNoteDir,"mode:"+projectId,{top:0,ratio:0,mode:next});
  };
  const [splitRatio, setSplitRatio] = useState<number>(() => {
    if (typeof splitRatioProp === "number" && splitRatioProp >= 0.22 && splitRatioProp <= 0.78) {
      return splitRatioProp;
    }
    try {
      const saved = Number(localStorage.getItem(SPLIT_RATIO_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= 0.22 && saved <= 0.78) return saved;
    } catch {
      // ignore
    }
    return 0.5;
  });
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [hoveredRange, setHoveredRange] = useState<HoveredLineRange | null>(null);
  const [activeSourceLine, setActiveSourceLine] = useState<number | null>(null);
  const [editorScrollTop, setEditorScrollTop] = useState(0);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [nativeDragCount, setNativeDragCount] = useState(0);
  const [webDragOver, setWebDragOver] = useState(false);
  const [dropNotice, setDropNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const dropNoticeTimerRef = useRef<number | null>(null);
  const projectRefId = useRef(projectId);
  projectRefId.current = projectId;
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const searchToken = searchJump?.seq;
  useEditorScene(flowNoteDir||"",projectId,mode,collapsed,value,searchToken,textareaRef,previewScrollRef);
  useEffect(() => {
    if (!searchJump) return;
    setCollapsed(false);
    searchRevealUntilRef.current=performance.now()+1100;
    const resolved=resolveMarkdownAnchor(valueRef.current,searchJump.anchor);
    if (!resolved) {searchJump.onMiss?.();return;}
    let frame=0,timer=0,stopPreview:(()=>void)|undefined,stopSource:(()=>void)|undefined;
    let previewHighlight:object|undefined;
    let source:SourceHandle|null=null;
    const start=performance.now();
    const poll=()=>{
      if ((modeRef.current==="preview" || textareaRef.current) && (modeRef.current==="edit" || previewScrollRef.current)) {
        containerRef.current?.scrollIntoView({block:"center",behavior:"auto"});
        if(modeRef.current!=="preview"){
          source=textareaRef.current;
          source?.revealSearchRange(resolved.line,resolved.from,resolved.to);
          stopSource=revealSearchElement(()=>source?.element.querySelector<HTMLElement>(".cm-line[data-search-highlight=true]")??null,searchJump.onMiss);
          timer=window.setTimeout(()=>source?.clearSearchRange(),SEARCH_HIGHLIGHT_MS);
        }
        if(modeRef.current!=="edit"){
          stopPreview=revealSearchElement(()=>Array.from(previewScrollRef.current?.querySelectorAll<HTMLElement>("[data-start-line][data-end-line]")||[]).find(el=>Number(el.dataset.startLine)<=resolved.line&&Number(el.dataset.endLine)>=resolved.line)??null,searchJump.onMiss,el=>{
            const pv=previewScrollRef.current;if(!pv)return;
            const start=Number(el.dataset.startLine),end=Number(el.dataset.endLine);
            const query=searchJump.anchor.raw.slice(resolved.from,resolved.to).toLowerCase();
            const prefix=valueRef.current.replace(/\r\n?/g,"\n").split("\n").slice(start,resolved.line).join("\n")+"\n"+searchJump.anchor.raw.slice(0,resolved.from);
            let occurrence=0,scan=0;
            if(query)while((scan=prefix.toLowerCase().indexOf(query,scan))>=0){occurrence++;scan+=query.length;}
            const body=el.querySelector(".fn-block-body")||el,walker=document.createTreeWalker(body,NodeFilter.SHOW_TEXT);
            const nodes:Text[]=[];let n:Node|null;while((n=walker.nextNode()))nodes.push(n as Text);
            const rendered=nodes.map(x=>x.data).join("").toLowerCase();
            let index=-1;for(let i=0;i<=occurrence;i++){index=rendered.indexOf(query,index+1);if(index<0)break;}
            let rect:DOMRect|null=null;
            if(query&&index>=0){
              const range=document.createRange();let offset=0,fromSet=false;
              for(const node of nodes){const next=offset+node.length;if(!fromSet&&index<next){range.setStart(node,index-offset);fromSet=true;}
                if(fromSet&&index+query.length<=next){range.setEnd(node,index+query.length-offset);rect=range.getBoundingClientRect();break;} offset=next;}
              const css=CSS as unknown as {highlights?:Map<string,object>}, H=(window as unknown as {Highlight?:new(r:Range)=>object}).Highlight;
              if(rect&&H&&css.highlights){previewHighlight=new H(range);css.highlights.set("fn-search-preview-text",previewHighlight);}
            }
            const viewport=pv.getBoundingClientRect(),blockRect=el.getBoundingClientRect();
            const y=rect?.top??(blockRect.top+blockRect.height*(resolved.line-start+.5)/Math.max(1,end-start+1));
            pv.scrollTop+=y-viewport.top-viewport.height/2;
          });
        }
      } else if(performance.now()-start<2200)frame=requestAnimationFrame(poll);
      else searchJump.onMiss?.();
    };
    frame=requestAnimationFrame(poll);
    return()=>{cancelAnimationFrame(frame);window.clearTimeout(timer);stopPreview?.();stopSource?.();source?.clearSearchRange();const highlights=(CSS as unknown as {highlights?:Map<string,object>}).highlights;if(previewHighlight&&highlights?.get("fn-search-preview-text")===previewHighlight)highlights.delete("fn-search-preview-text");};
  }, [searchToken,projectId,mode]);
  const flashDropNotice = useCallback((text: string, isError = false) => {
    setDropNotice({ text, isError });
    if (dropNoticeTimerRef.current !== null) window.clearTimeout(dropNoticeTimerRef.current);
    dropNoticeTimerRef.current = window.setTimeout(() => {
      setDropNotice(null);
      dropNoticeTimerRef.current = null;
    }, 3200);
  }, []);
  const [slashState, setSlashState] = useState<{
    open: boolean;
    startPos: number;
    query: string;
    activeIdx: number;
  }>({ open: false, startPos: 0, query: "", activeIdx: 0 });
  const [uploadingImg, setUploadingImg] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);

  useEffect(() => {
    if (typeof splitRatioProp === "number" && splitRatioProp >= 0.22 && splitRatioProp <= 0.78) {
      setSplitRatio(splitRatioProp);
    }
  }, [splitRatioProp]);

  // Auto-select split view when wide enough (>= 620px), unless user manually switched mode
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      if (userPickedMode) return;
      const w = entries[0]?.contentRect.width || 0;
      if (w >= 620 && !preferSourceOnOpen(valueRef.current)) {
        setMode("split");
      } else {
        setMode((prev) => (prev === "split" ? "edit" : prev));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [userPickedMode,projectId]);

  // Reset slash popover when switching projects
  useEffect(() => {
    setSlashState({ open: false, startPos: 0, query: "", activeIdx: 0 });
    setHoveredRange(null);
    setActiveSourceLine(null);
    setExportMenuOpen(false);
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

  const totalSourceLines = useMemo(() => Math.max(1, value.split("\n").length), [value]);

  const acquireSyncLock = useCallback((owner: "editor" | "preview") => {
    syncLockRef.current = owner;
    if (syncUnlockTimerRef.current !== null) window.clearTimeout(syncUnlockTimerRef.current);
    syncUnlockTimerRef.current = window.setTimeout(() => {
      syncLockRef.current = null;
      syncUnlockTimerRef.current = null;
    }, 120);
  }, []);

  const measureTextareaLineTops = useCallback(
    (ta: SourceHandle, _text: string, needed: number[]) =>
      new Map(needed.map(n => [n, ta.lineTop(n)])), []
  );

  const buildSplitAnchorData = useCallback(
    (ta: SourceHandle, pv: HTMLDivElement, extraLines: number[] = []) => {
      const blockEls = Array.from(pv.querySelectorAll<HTMLElement>("[data-start-line]"));
      const needed: number[] = [...extraLines];
      for (let i = 0; i < blockEls.length; i++) {
        const s = Number(blockEls[i].dataset.startLine || 0);
        const e = Number(blockEls[i].dataset.endLine || s);
        needed.push(s, e + 1);
      }
      const lineTops = measureTextareaLineTops(ta, valueRef.current, needed);
      const pvRect = pv.getBoundingClientRect();
      const rawAnchors: SplitAnchorPoint[] = [];
      for (let i = 0; i < blockEls.length; i++) {
        const el = blockEls[i];
        const s = Number(el.dataset.startLine || 0);
        const e = Number(el.dataset.endLine || s);
        const elRect = el.getBoundingClientRect();
        const pvTop = elRect.top - pvRect.top + pv.scrollTop;
        const pvBottom = pvTop + elRect.height;
        const edTop = lineTops.get(s);
        const edBottom = lineTops.get(e + 1);
        if (edTop !== undefined) {
          rawAnchors.push({ editorY: edTop, previewY: pvTop });
        }
        if (edBottom !== undefined) {
          rawAnchors.push({ editorY: edBottom, previewY: pvBottom });
        }
      }
      const anchors = normalizeSplitAnchors(rawAnchors, ta.scrollHeight, pv.scrollHeight);
      return { anchors, lineTops, blockEls, pvRect };
    },
    [measureTextareaLineTops]
  );

  const alignPreviewToSourceLine = useCallback(
    (sourceLine: number) => {
      if (modeRef.current !== "split" || performance.now()<searchRevealUntilRef.current) return;
      const ta = textareaRef.current;
      const pv = previewScrollRef.current;
      if (!ta || !pv) return;
      const { anchors, lineTops, blockEls, pvRect } = buildSplitAnchorData(ta, pv, [sourceLine]);
      const editorLineY = lineTops.get(sourceLine);
      if (editorLineY === undefined) return;
      const caretViewportY = editorLineY - ta.scrollTop;

      // Prefer exact rendered DOM block covering `sourceLine`, interpolating proportionally for multi-line blocks
      let previewTargetY: number | null = null;
      for (let i = 0; i < blockEls.length; i++) {
        const el = blockEls[i];
        const s = Number(el.dataset.startLine || 0);
        const e = Number(el.dataset.endLine || s);
        if (sourceLine >= s && sourceLine <= e) {
          const elRect = el.getBoundingClientRect();
          const pvTop = elRect.top - pvRect.top + pv.scrollTop;
          const span = Math.max(1, e - s + 1);
          const ratio = span > 1 ? (sourceLine - s) / span : 0;
          previewTargetY = pvTop + ratio * elRect.height;
          break;
        }
      }
      if (previewTargetY === null) {
        previewTargetY = interpolateSplitY(anchors, editorLineY, "editor");
      }

      const nextPvScroll = computeCaretAlignedPreviewScrollTop({
        caretViewportY,
        previewTargetY,
        previewClientHeight: pv.clientHeight,
        previewScrollHeight: pv.scrollHeight
      });
      if (Math.abs(pv.scrollTop - nextPvScroll) > 1.5) {
        acquireSyncLock("editor");
        pv.scrollTop = nextPvScroll;
      }
    },
    [buildSplitAnchorData, acquireSyncLock]
  );

  const syncEditorCaretState = useCallback(
    (ta: SourceHandle, textOverride?: string, deferAlign = false) => {
      const text = textOverride ?? ta.value;
      const line = getLineIndexAtOffset(text, ta.selectionStart ?? 0);
      setActiveSourceLine(line);
      if (modeRef.current !== "split") return;
      if (deferAlign) {
        window.requestAnimationFrame(() => alignPreviewToSourceLine(line));
      } else {
        alignPreviewToSourceLine(line);
      }
    },
    [alignPreviewToSourceLine]
  );

  const handleEditorScroll = useCallback(
    (ta: SourceHandle) => {
      setEditorScrollTop(ta.scrollTop);
      if (mode !== "split" || syncLockRef.current === "preview" || performance.now()<searchRevealUntilRef.current) return;
      const pv = previewScrollRef.current;
      if (!pv) return;
      const { anchors } = buildSplitAnchorData(ta, pv);
      const nextPvScroll = computeAlignedScrollTop({
        anchors,
        sourceScrollTop: ta.scrollTop,
        sourceClientHeight: ta.clientHeight,
        sourceScrollHeight: ta.scrollHeight,
        targetClientHeight: pv.clientHeight,
        targetScrollHeight: pv.scrollHeight,
        from: "editor"
      });
      acquireSyncLock("editor");
      pv.scrollTop = nextPvScroll;
    },
    [mode, buildSplitAnchorData, acquireSyncLock]
  );

  const handlePreviewScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      if (mode !== "split" || syncLockRef.current === "editor" || performance.now()<searchRevealUntilRef.current) return;
      const pv = e.currentTarget;
      const ta = textareaRef.current;
      if (!ta) return;
      const { anchors } = buildSplitAnchorData(ta, pv);
      const nextEdScroll = computeAlignedScrollTop({
        anchors,
        sourceScrollTop: pv.scrollTop,
        sourceClientHeight: pv.clientHeight,
        sourceScrollHeight: pv.scrollHeight,
        targetClientHeight: ta.clientHeight,
        targetScrollHeight: ta.scrollHeight,
        from: "preview"
      });
      acquireSyncLock("preview");
      ta.scrollTop = nextEdScroll;
      setEditorScrollTop(nextEdScroll);
    },
    [mode, buildSplitAnchorData, acquireSyncLock]
  );

  const handleJumpToSourceLine = useCallback(
    (startLine: number, endLine: number) => {
      const ta = textareaRef.current;
      if (!ta) return;
      const lines = value.split("\n");
      let startOffset = 0;
      for (let i = 0; i < Math.min(startLine, lines.length); i++) {
        startOffset += lines[i].length + 1;
      }
      let endOffset = startOffset;
      for (let i = startLine; i <= Math.min(endLine, lines.length - 1); i++) {
        endOffset += lines[i].length + (i < endLine ? 1 : 0);
      }
      ta.focus();
      ta.setSelectionRange(startOffset, Math.min(value.length, endOffset));
      setActiveSourceLine(startLine);

      // Align the jumped source line to the exact same vertical height as the clicked preview block
      const pv = previewScrollRef.current;
      let targetScroll: number;
      if (pv) {
        const lineTops = measureTextareaLineTops(ta, value, [startLine]);
        const edTop = lineTops.get(startLine);
        const pvBlock = pv.querySelector<HTMLElement>(`[data-start-line="${startLine}"]`);
        if (edTop !== undefined && pvBlock) {
          const pvViewportY = pvBlock.getBoundingClientRect().top - pv.getBoundingClientRect().top;
          const clampedY = Math.max(24, Math.min(ta.clientHeight - 40, pvViewportY));
          targetScroll = Math.max(0, Math.min(Math.max(0, ta.scrollHeight - ta.clientHeight), edTop - clampedY));
        } else if (edTop !== undefined) {
          targetScroll = Math.max(0, edTop - 36);
        } else {
          const frac = startLine / Math.max(1, lines.length);
          targetScroll = Math.max(0, frac * Math.max(0, ta.scrollHeight - ta.clientHeight) - 36);
        }
      } else {
        const frac = startLine / Math.max(1, lines.length);
        targetScroll = Math.max(0, frac * Math.max(0, ta.scrollHeight - ta.clientHeight) - 36);
      }
      acquireSyncLock("preview");
      ta.scrollTop = targetScroll;
      setEditorScrollTop(targetScroll);
    },
    [value, acquireSyncLock, measureTextareaLineTops]
  );

  const startSplitResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const bodyEl = splitBodyRef.current;
    if (!bodyEl) return;
    const rect = bodyEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    setDraggingSplit(true);
    let latest = splitRatio;

    const onMove = (ev: PointerEvent) => {
      const raw = (ev.clientX - rect.left) / rect.width;
      latest = Math.max(0.22, Math.min(0.78, Math.round(raw * 200) / 200));
      setSplitRatio(latest);
    };
    const onUp = () => {
      setDraggingSplit(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      try {
        localStorage.setItem(SPLIT_RATIO_STORAGE_KEY, String(latest));
      } catch {
        // ignore
      }
      onSplitRatioChange?.(latest);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const resetSplitRatio = () => {
    setSplitRatio(0.5);
    try {
      localStorage.setItem(SPLIT_RATIO_STORAGE_KEY, "0.5");
    } catch {
      // ignore
    }
    onSplitRatioChange?.(0.5);
  };

  const focusEditorWithSelection = (start: number, end: number) => {
    window.requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(start, end);
    });
  };

  /** Insert or wrap selection in the Markdown textarea */
  const richFormat = (cmd: string) => {
    const active = document.activeElement;
    if (!active?.matches(".fn-rich-text") || !containerRef.current?.contains(active)) return false;
    return !active.dispatchEvent(new CustomEvent("fn-rich-format", { detail: cmd, cancelable: true }));
  };
  const applyMarkdownInsertion = (
    before: string,
    after = "",
    placeholder = "",
    replaceFrom?: number,
    replaceTo?: number
  ) => {
    const ta = textareaRef.current;
    const format = before === "**" ? "bold" : before === "*" ? "italic" : before === "<u>" ? "underline" : before === "> " ? "quote" : "";
    if (format && richFormat(format)) return;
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
    const built = cmd.build(timestampConfig);
    const next = value.slice(0, slashState.startPos) + built.text + value.slice(endPos);
    onChange(next);
    setSlashState({ open: false, startPos: 0, query: "", activeIdx: 0 });
    const sStart = slashState.startPos + (built.selectStartOffset ?? built.text.length);
    const sEnd = slashState.startPos + (built.selectEndOffset ?? built.text.length);
    focusEditorWithSelection(sStart, sEnd);
  };

  const insertImageAssetIntoNotes = async (file: File) => {
    const initialText = valueRef.current;
    const selectedBlock = document.activeElement?.closest<HTMLElement>(".fn-md-preview [data-end-line]");
    const previewLine = selectedBlock && containerRef.current?.contains(selectedBlock)
      ? Number(selectedBlock.dataset.endLine) : undefined;
    setUploadingImg(true);
    try {
      const assetPath = await saveImageAsset(file);
      if (projectRefId.current !== projectId || !containerRef.current) return;
      const label = (file.name || "截图").replace(/\.[^.]+$/, "").replace(/[\[\]\r\n]/g, "");
      const ta = textareaRef.current;
      const text = valueRef.current;
      const fromPreview = previewLine !== undefined;
      const pos = fromPreview
        ? text.split("\n").slice(0, previewLine + 1).join("\n").length
        : ta?.selectionStart ?? text.length;
      const prefix = pos > 0 && text[pos - 1] !== "\n" ? "\n" : "";
      const snippet = `${prefix}![${label}](${assetPath})\n`;
      const end = fromPreview || text !== initialText ? pos : ta?.selectionEnd ?? pos;
      const next = text.slice(0, pos) + snippet + text.slice(end);
      onChangeRef.current(next);
      if (!fromPreview) focusEditorWithSelection(pos + snippet.length, pos + snippet.length);
    } finally {
      setUploadingImg(false);
    }
  };

  // Listen to footer B/I/U/S/image formatting events when this textarea has focus (Fix #2)
  useEffect(() => {
    const handler = (ev: Event) => {
      const custom = ev as CustomEvent<{ action: string; file?: File }>;
      const ta = textareaRef.current;
      if (!ta?.focused) return;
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

  const handleTextareaChange = (ta: SourceHandle) => {
    const nextVal = ta.value;
    const caret = ta.selectionStart;
    onChange(nextVal);
    syncEditorCaretState(ta, nextVal, true);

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

  const handleTextareaKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing || e.keyCode === 229) return;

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

  /** Apply formatting directly to an active LiveMarkdownPreview block textarea when editing inline in Preview mode */
  const applyCmdToActivePreviewTextarea = (cmd: string): boolean => {
    const ae = document.activeElement;
    if (
      !(ae instanceof HTMLTextAreaElement) ||
      !containerRef.current?.contains(ae)
    ) {
      return false;
    }
    const val = ae.value;
    const start = ae.selectionStart ?? val.length;
    const end = ae.selectionEnd ?? val.length;
    const sel = val.slice(start, end);

    const commitNative = (nv: string, ns: number, ne: number) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
      if (setter) setter.call(ae, nv);
      else ae.value = nv;
      ae.dispatchEvent(new Event("input", { bubbles: true }));
      window.requestAnimationFrame(() => {
        ae.focus();
        ae.setSelectionRange(ns, ne);
      });
    };

    if (cmd === "bold" || cmd === "italic" || cmd === "strikeThrough" || cmd === "underline") {
      const [pre, post, ph] =
        cmd === "bold"
          ? ["**", "**", "重点"]
          : cmd === "italic"
            ? ["*", "*", "斜体"]
            : cmd === "strikeThrough"
              ? ["~~", "~~", "删除线"]
              : ["<u>", "</u>", "下划线"];
      const body = sel || ph;
      const nv = val.slice(0, start) + pre + body + post + val.slice(end);
      commitNative(nv, start + pre.length, start + pre.length + body.length);
      return true;
    }

    const lineStart = val.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    const lineEndIdx = val.indexOf("\n", end);
    const lineEnd = lineEndIdx >= 0 ? lineEndIdx : val.length;
    const segment = val.slice(lineStart, lineEnd);

    if (cmd === "todo" || cmd === "bullet") {
      const nextLines = segment.split("\n").map((ln) => {
        const m = ln.match(/^(\s*)(.*)$/);
        const pad = m?.[1] ?? "";
        const rest = m?.[2] ?? ln;
        if (cmd === "todo") {
          if (/^-\s+\[[ xX]\]\s*/.test(rest)) return pad + rest.replace(/^-\s+\[[ xX]\]\s*/, "");
          if (/^[-*+]\s+/.test(rest)) return pad + "- [ ] " + rest.replace(/^[-*+]\s+/, "");
          return pad + "- [ ] " + rest;
        }
        if (/^[-*+]\s+(?!\[[ xX]\])/.test(rest)) return pad + rest.replace(/^[-*+]\s+/, "");
        if (/^-\s+\[[ xX]\]\s*/.test(rest)) return pad + "- " + rest.replace(/^-\s+\[[ xX]\]\s*/, "");
        return pad + "- " + rest;
      });
      const joined = nextLines.join("\n");
      const nv = val.slice(0, lineStart) + joined + val.slice(lineEnd);
      commitNative(nv, lineStart + joined.length, lineStart + joined.length);
      return true;
    }

    if (cmd === "indent" || cmd === "outdent") {
      const nextLines = segment.split("\n").map((ln) =>
        cmd === "indent" ? `  ${ln}` : ln.replace(/^(?:  |\t|　)/, "")
      );
      const joined = nextLines.join("\n");
      const nv = val.slice(0, lineStart) + joined + val.slice(lineEnd);
      commitNative(nv, lineStart, lineStart + joined.length);
      return true;
    }

    return false;
  };

  /** Toggle Markdown task list (`- [ ] `) or bullet list (`- `) on current line(s) in notes textarea */
  const toggleNotesLinePrefix = (kind: "todo" | "bullet") => {
    const ta = textareaRef.current;
    if (!ta && mode === "preview") {
      pickMode("split");
      const trimmedEnd = value.replace(/\s+$/, "");
      const prefix = kind === "todo" ? "- [ ] " : "- ";
      onChange(trimmedEnd ? `${trimmedEnd}\n${prefix}` : prefix);
      return;
    }
    const start = ta?.selectionStart ?? value.length;
    const end = ta?.selectionEnd ?? value.length;
    const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    const lineEndIdx = value.indexOf("\n", end);
    const lineEnd = lineEndIdx >= 0 ? lineEndIdx : value.length;
    const segment = value.slice(lineStart, lineEnd);
    const nextLines = segment.split("\n").map((ln) => {
      const m = ln.match(/^(\s*)(.*)$/);
      const pad = m?.[1] ?? "";
      const rest = m?.[2] ?? ln;
      if (kind === "todo") {
        if (/^-\s+\[[ xX]\]\s*/.test(rest)) return pad + rest.replace(/^-\s+\[[ xX]\]\s*/, "");
        if (/^[-*+]\s+/.test(rest)) return pad + "- [ ] " + rest.replace(/^[-*+]\s+/, "");
        return pad + "- [ ] " + rest;
      }
      if (/^[-*+]\s+(?!\[[ xX]\])/.test(rest)) return pad + rest.replace(/^[-*+]\s+/, "");
      if (/^-\s+\[[ xX]\]\s*/.test(rest)) return pad + "- " + rest.replace(/^-\s+\[[ xX]\]\s*/, "");
      return pad + "- " + rest;
    });
    const joined = nextLines.join("\n");
    const nextVal = value.slice(0, lineStart) + joined + value.slice(lineEnd);
    onChange(nextVal);
    focusEditorWithSelection(lineStart + joined.length, lineStart + joined.length);
  };

  /** Indent or outdent current line(s) by 2 spaces in notes textarea */
  const adjustNotesLineIndent = (delta: 1 | -1) => {
    const ta = textareaRef.current;
    const start = ta?.selectionStart ?? value.length;
    const end = ta?.selectionEnd ?? value.length;
    const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    const lineEndIdx = value.indexOf("\n", end);
    const lineEnd = lineEndIdx >= 0 ? lineEndIdx : value.length;
    const segment = value.slice(lineStart, lineEnd);
    const nextLines = segment.split("\n").map((ln) =>
      delta > 0 ? `  ${ln}` : ln.replace(/^(?:  |\t|　)/, "")
    );
    const joined = nextLines.join("\n");
    const nextVal = value.slice(0, lineStart) + joined + value.slice(lineEnd);
    onChange(nextVal);
    focusEditorWithSelection(lineStart, lineStart + joined.length);
  };

  // Listen for footer formatting commands routed here whenever focus is inside this notes editor
  const notesCmdHandlerRef = useRef<(cmd: string) => boolean>(() => false);
  notesCmdHandlerRef.current = (cmd: string): boolean => {
    const el = containerRef.current;
    if (!el || el.offsetParent === null) return false;
    if (cmd === "image") {
      fileInputRef.current?.click();
      return true;
    }
    if (richFormat(cmd) || applyCmdToActivePreviewTextarea(cmd)) return true;
    if (cmd === "bold") {
      applyMarkdownInsertion("**", "**", "重点");
      return true;
    }
    if (cmd === "italic") {
      applyMarkdownInsertion("*", "*", "斜体");
      return true;
    }
    if (cmd === "underline") {
      applyMarkdownInsertion("<u>", "</u>", "下划线");
      return true;
    }
    if (cmd === "strikeThrough") {
      applyMarkdownInsertion("~~", "~~", "删除线");
      return true;
    }
    if (cmd === "todo") {
      toggleNotesLinePrefix("todo");
      return true;
    }
    if (cmd === "bullet") {
      toggleNotesLinePrefix("bullet");
      return true;
    }
    if (cmd === "indent") {
      adjustNotesLineIndent(1);
      return true;
    }
    if (cmd === "outdent") {
      adjustNotesLineIndent(-1);
      return true;
    }
    return false;
  };

  useEffect(() => {
    const onFormatCmd = (e: Event) => {
      const ce = e as CustomEvent<{ cmd: string; handled?: boolean }>;
      if (!ce.detail || ce.detail.handled) return;
      const el = containerRef.current;
      if (!el) return;
      const activeInside = Boolean(document.activeElement && el.contains(document.activeElement));
      const isVisible = el.offsetParent !== null;
      if (!activeInside && !isVisible) return;
      if (activeInside || !document.querySelector('[data-fn-notes-editor="true"]:focus-within')) {
        if (notesCmdHandlerRef.current(ce.detail.cmd)) {
          ce.detail.handled = true;
        }
      }
    };
    window.addEventListener("flownote:notes-format-cmd", onFormatCmd);
    return () => window.removeEventListener("flownote:notes-format-cmd", onFormatCmd);
  }, []);

  const insertImportedAssetsBatch = useCallback(
    (items: Array<{ relPath: string; fileName: string; isImage: boolean }>) => {
      if (items.length === 0) return;
      const lines = items.map((it) => {
        const cleanName = (it.fileName || it.relPath.split("/").pop() || "附件")
          .replace(/[\[\]\r\n]/g, "")
          .trim() || "附件";
        return it.isImage ? `![${cleanName}](${it.relPath})` : `[📎 ${cleanName}](${it.relPath})`;
      });
      const snippet = `${lines.join("\n")}\n`;
      const curVal = valueRef.current;
      const ta = modeRef.current !== "preview" ? textareaRef.current : null;
      const start = ta ? ta.selectionStart ?? curVal.length : curVal.length;
      const end = ta ? ta.selectionEnd ?? curVal.length : curVal.length;
      const needLeadingNl =
        start > 0 && curVal[start - 1] !== "\n"
          ? modeRef.current === "preview"
            ? "\n\n"
            : "\n"
          : "";
      const next = curVal.slice(0, start) + needLeadingNl + snippet + curVal.slice(end);
      setCollapsed(false);
      onChangeRef.current(next, items.length > 1 ? `插入 ${items.length} 个附件` : "插入附件");
      if (ta) {
        const pos = start + needLeadingNl.length + snippet.length;
        window.requestAnimationFrame(() => {
          ta.focus();
          ta.setSelectionRange(pos, pos);
        });
      } else {
        window.requestAnimationFrame(() => {
          containerRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        });
      }
    },
    []
  );

  const insertFilesBatchIntoNotes = useCallback(
    async (fileList: File[]) => {
      if (fileList.length === 0) return;
      const owner = projectRefId.current;
      setUploadingFile(true);
      const imported: Array<{ relPath: string; fileName: string; isImage: boolean }> = [];
      const errors: string[] = [];
      try {
        for (const file of fileList) {
          try {
            const isImg =
              file.type.startsWith("image/") ||
              /\.(?:png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(file.name || "");
            const relPath = isImg ? await saveImageAsset(file) : await saveFileAsset(file);
            imported.push({
              relPath,
              fileName: file.name || relPath.split("/").pop() || "附件",
              isImage: isImg
            });
          } catch (err) {
            errors.push(String(err instanceof Error ? err.message : err));
          }
        }
        if (projectRefId.current !== owner || !containerRef.current) return;
        if (imported.length > 0) {
          insertImportedAssetsBatch(imported);
          flashDropNotice(
            errors.length > 0
              ? `已添加 ${imported.length} 个附件（${errors.length} 个跳过：${errors[0]}）`
              : imported.length === 1
                ? `已添加${imported[0].isImage ? "图片" : "附件"}：${imported[0].fileName}`
                : `已批量添加 ${imported.length} 个附件`
          );
        } else if (errors.length > 0) {
          flashDropNotice(errors[0], true);
        }
      } finally {
        setUploadingFile(false);
      }
    },
    [insertImportedAssetsBatch, flashDropNotice]
  );

  const importDroppedFilePaths = useCallback(
    async (paths: string[]) => {
      if (!paths || paths.length === 0) return;
      const owner = projectRefId.current;
      setUploadingFile(true);
      const imported: Array<{ relPath: string; fileName: string; isImage: boolean }> = [];
      const errors: string[] = [];
      try {
        for (const p of paths) {
          try {
            const res = await importFileAssetFromPath(p);
            imported.push({
              relPath: res.relPath,
              fileName: res.fileName,
              isImage: res.isImage
            });
          } catch (err) {
            errors.push(String(err instanceof Error ? err.message : err));
          }
        }
        if (projectRefId.current !== owner || !containerRef.current) return;
        if (imported.length > 0) {
          insertImportedAssetsBatch(imported);
          flashDropNotice(
            errors.length > 0
              ? `已添加 ${imported.length} 个附件（${errors.length} 个跳过：${errors[0]}）`
              : imported.length === 1
                ? `已拖入${imported[0].isImage ? "图片" : "附件"}：${imported[0].fileName}`
                : `已批量拖入 ${imported.length} 个附件`
          );
        } else if (errors.length > 0) {
          flashDropNotice(errors[0], true);
        }
      } finally {
        setUploadingFile(false);
      }
    },
    [insertImportedAssetsBatch, flashDropNotice]
  );

  // Native Tauri v2 OS drag-and-drop listener (Windows WebView2 intercepts HTML5 drop events when dragDropEnabled is active)
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | null = null;
    listenNativeFileDrop((ev) => {
      if (!active) return;
      if (ev.type === "enter") {
        setNativeDragCount(Math.max(1, ev.paths?.length || 1));
      } else if (ev.type === "over") {
        setNativeDragCount((c) => Math.max(1, c));
      } else if (ev.type === "leave") {
        setNativeDragCount(0);
      } else if (ev.type === "drop") {
        setNativeDragCount(0);
        if (ev.paths && ev.paths.length > 0) {
          void importDroppedFilePaths(ev.paths);
        }
      }
    }).then((fn) => {
      if (!active) {
        fn?.();
      } else {
        unlisten = fn;
      }
    });
    return () => {
      active = false;
      unlisten?.();
      setNativeDragCount(0);
      if (dropNoticeTimerRef.current !== null) {
        window.clearTimeout(dropNoticeTimerRef.current);
      }
    };
  }, [importDroppedFilePaths]);

  const handleDropFiles = (e: React.DragEvent<HTMLDivElement>) => {
    setWebDragOver(false);
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    void insertFilesBatchIntoNotes(Array.from(files));
  };

  // Compute exact highlight band in the left textarea when hovering a block in right Preview
  const hoverBandStyle = useMemo<React.CSSProperties | null>(() => {
    if (mode !== "split" || !hoveredRange || !textareaRef.current) return null;
    const ta = textareaRef.current;
    const cs = window.getComputedStyle(ta.element);
    const padTop = parseFloat(cs.paddingTop) || 10;
    const fontSize = parseFloat(cs.fontSize) || 14;
    const rawLH = parseFloat(cs.lineHeight);
    const lineH = Number.isFinite(rawLH) ? rawLH : fontSize * 1.625;

    const tops = measureTextareaLineTops(ta, value, [
      hoveredRange.startLine,
      hoveredRange.endLine + 1
    ]);
    const measuredStart = tops.get(hoveredRange.startLine);
    const measuredEnd = tops.get(hoveredRange.endLine + 1);

    let topPx: number;
    let heightPx: number;
    if (measuredStart !== undefined) {
      topPx = measuredStart - editorScrollTop;
      heightPx =
        measuredEnd !== undefined && measuredEnd > measuredStart
          ? measuredEnd - measuredStart
          : Math.max(lineH, (hoveredRange.endLine - hoveredRange.startLine + 1) * lineH);
    } else {
      const estimatedTotalH = Math.max(ta.scrollHeight - padTop * 2, totalSourceLines * lineH);
      const avgLineH = estimatedTotalH / Math.max(1, totalSourceLines);
      topPx = padTop + hoveredRange.startLine * avgLineH - editorScrollTop;
      const spanLines = Math.max(1, hoveredRange.endLine - hoveredRange.startLine + 1);
      heightPx = Math.max(lineH, spanLines * avgLineH);
    }
    if (topPx + heightPx < 0 || topPx > ta.clientHeight) return null;
    return {
      top: `${Math.max(0, topPx)}px`,
      height: `${Math.min(heightPx, ta.clientHeight - Math.max(0, topPx))}px`,
      backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.13 : 0.22),
      borderLeft: `2.5px solid ${hexToRgba(accentColor, 0.72)}`
    };
  }, [
    mode,
    hoveredRange,
    value,
    totalSourceLines,
    editorScrollTop,
    accentColor,
    bgIsLight,
    measureTextareaLineTops
  ]);

  const charCount = value.trim().length;

  const isCollapsed = !disableCollapse && collapsed && !focusMode;

  return (
    <div
      onPasteCapture={e => {
        if (!(e.target instanceof Element) || !e.target.closest(".fn-md-preview")) return;
        const image = Array.from(e.clipboardData.files).find(file => file.type.startsWith("image/"));
        if (!image || e.clipboardData.getData("text/plain")) return;
        e.preventDefault();
        e.stopPropagation();
        void insertImageAssetIntoNotes(image);
      }}
      ref={containerRef}
      data-fn-notes-editor="true"
      className={`${disableCollapse ? "" : "pt-2.5 border-t border-current/12"} space-y-2 ${
        focusMode || disableCollapse ? "flex-1 flex flex-col min-h-0" : ""
      }`}
    >
      {/* Header row: Title + Mode switcher + First-line indent toggle + Export MD/PDF + Focus */}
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
              : titleLabel || "任务笔记（Markdown · 公式 · 代码 · 贴图 · 附件）"}
          </span>
          {charCount > 0 && (
            <span className="text-[0.625rem] opacity-55 tabular-nums">{charCount} 字</span>
          )}
        </button>

        <div className="fn-note-actions flex items-center flex-wrap gap-1 min-w-0 max-w-full">
          {!isCollapsed && (
            <UndoRedoToolbar
              canUndo={undoMgrRef.current!.canUndo(noteScope)}
              canRedo={undoMgrRef.current!.canRedo(noteScope)}
              undoLabel={undoMgrRef.current!.peekUndo(noteScope)?.actionLabel}
              redoLabel={undoMgrRef.current!.peekRedo(noteScope)?.actionLabel}
              historyItems={undoMgrRef.current!.getUndoList(noteScope)}
              onUndo={handleLocalUndo}
              onRedo={handleLocalRedo}
              onUndoToEntry={handleLocalUndoTo}
              accentColor={accentColor}
              bgIsLight={bgIsLight}
            />
          )}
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
                    pickMode(m.id);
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

          {/* One-click Export Note as .md or .pdf */}
          {!isCollapsed && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setExportMenuOpen((v) => !v)}
                title="一键将本篇笔记导出为 Markdown (.md) 或排版精美的 PDF 文件"
                className="px-1.5 py-0.5 rounded border border-current/15 text-[0.65625rem] opacity-75 hover:opacity-100 hover:bg-current/10 cursor-pointer"
              >
                导出 ▾
              </button>
              {exportMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setExportMenuOpen(false)}
                  />
                  <div
                    className="absolute right-0 top-full mt-1 z-40 w-36 rounded-lg border shadow-xl p-1 text-[0.65625rem] space-y-0.5"
                    style={{
                      backgroundColor: bgIsLight ? "#fffdf8" : "#22262e",
                      borderColor: hexToRgba(accentColor, 0.35),
                      color: bgIsLight ? "#222" : "#eee"
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        exportMarkdownFile(
                          exportTitle || projectTitle || titleLabel || "FlowNote_笔记",
                          value
                        );
                      }}
                      className="w-full text-left px-2 py-1 rounded hover:bg-current/10 cursor-pointer"
                    >
                      ⬇ 导出为 Markdown (.md)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        exportNoteAsPdf({
                          title: exportTitle || projectTitle || titleLabel || "FlowNote 笔记",
                          subtitle: `由 FlowNote 导出 · ${nowReadableStamp(timestampConfig)}`,
                          markdown: value,
                          flowNoteDir
                        });
                      }}
                      className="w-full text-left px-2 py-1 rounded hover:bg-current/10 cursor-pointer"
                    >
                      🖨 导出为 PDF (.pdf)
                    </button>
                  </div>
                </>
              )}
            </div>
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
          onDragOver={(e) => {
            if (e.dataTransfer?.types?.includes("Files")) {
              e.preventDefault();
              setWebDragOver(true);
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setWebDragOver(false);
            }
          }}
          onDrop={handleDropFiles}
          className={`rounded-xl border border-current/15 overflow-hidden flex flex-col ${
            focusMode || disableCollapse ? "flex-1 min-h-[340px]" : ""
          }`}
          style={{
            backgroundColor: bgIsLight ? "rgba(255,255,255,0.48)" : "rgba(0,0,0,0.20)"
          }}
        >
          {/* Compact Notion-Friendly Quick Insert Toolbar (shown in edit, split, and preview modes for fast attachments/images) */}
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
                label: "☑ 清单",
                title: "在笔记当前行插入或切换待办勾选框（- [ ] ，仅存于笔记内，不混入上方大纲）",
                fn: () => toggleNotesLinePrefix("todo")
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
                } ${btn.italic ? "italic font-ui" : ""}`}
              >
                {btn.label}
              </button>
            ))}

            <button
              type="button"
              data-notes-timestamp-btn="true"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                applyMarkdownInsertion(`> **${nowReadableStamp(timestampConfig)}** — `, "", "")
              }
              title={`插入当前时间戳：${nowReadableStamp(timestampConfig)}（可在「设置 → 笔记时间戳格式」自定义公历/干支/农历时辰）`}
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

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => attachInputRef.current?.click()}
              title="附上脚本或文档文件（如 .py / .sh / .in / .slurm / .pdf，自动存入数据目录 assets/files/，支持拖入）"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-current/10 opacity-75 hover:opacity-100 cursor-pointer"
            >
              <span>📎</span>
              <span>{uploadingFile ? "存附件…" : "附件"}</span>
            </button>
            <input
              ref={attachInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const list = e.target.files ? Array.from(e.target.files) : [];
                if (list.length > 0) void insertFilesBatchIntoNotes(list);
                e.target.value = "";
              }}
            />

            <span className="ml-auto text-[0.625rem] opacity-45 hidden min-[560px]:inline">
              {mode === "preview"
                ? "单击任意块直接编辑 · 悬停图片拖边缩放"
                : mode === "split"
                  ? "中线可拖动调宽 · 双向高亮 & 等高同步滚动"
                  : "/ 菜单 · Tab 缩进2格 · Ctrl+V 贴图 · 拖入脚本附件"}
            </span>
          </div>

          {/* Resizable Split / Edit / Live-Editable Preview Body */}
          <NoteOutline key={projectId} value={value} mode={mode} light={bgIsLight} accent={accentColor}
            source={textareaRef} preview={previewScrollRef} dir={flowNoteDir} searchToken={searchToken}
            pauseSync={searchRevealUntilRef}>
          <div
            ref={splitBodyRef}
            data-reading-region="note"
            className="relative flex flex-1 min-h-0"
          >
            {mode !== "preview" && (
              <div
                className="relative flex flex-col min-h-0 min-w-0"
                style={{
                  width: mode === "split" ? `${Math.round(splitRatio * 1000) / 10}%` : "100%"
                }}
              >
                {/* Hover sync line-band highlight overlay in Split mode */}
                {hoverBandStyle && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute left-0 right-0 z-0 transition-all duration-100"
                    style={hoverBandStyle}
                  />
                )}
                {mode === "split" && hoveredRange && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute right-2 top-1.5 z-20 px-1.5 py-0.5 rounded text-[0.5625rem] font-ui font-ui shadow-sm"
                    style={{
                      backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.16 : 0.28),
                      color: bgIsLight ? accentColor : "#fff"
                    }}
                  >
                    对应源码 L{hoveredRange.startLine + 1}
                    {hoveredRange.endLine > hoveredRange.startLine
                      ? `–${hoveredRange.endLine + 1}`
                      : ""}
                  </div>
                )}

                <MarkdownSource
                  key={projectId}
                  handle={textareaRef}
                  value={value}
                  dir={flowNoteDir}
                  onChange={handleTextareaChange}
                  onKeyDown={handleTextareaKeyDown}
                  onImage={insertImageAssetIntoNotes}
                  onScroll={handleEditorScroll}
                  onSelect={(ta) => syncEditorCaretState(ta, undefined, true)}
                  placeholder={
                    placeholder ||
                    `像 Notion 一样自由记录这个课题的思路、参数对比、公式与代码…\n\n小提示：\n• 输入 / 呼出快捷插入菜单（标题 / 提示框 / 代码块 / 公式 / 表格 / 时间戳）\n• 普通段落按 Tab 自动首行缩进两字符（　　），Shift+Tab 取消缩进；也可点右上角「首行缩进」一键整篇排版\n• 直接 Ctrl+V 粘贴光谱截图，或点「📎 附件」/ 直接拖入 .py/.sh/.in 脚本文件`
                  }
                  className={`relative z-10 w-full flex-1 bg-transparent outline-none resize-y fine-scroll font-mono-code text-[0.92em] leading-relaxed ${
                    focusMode || disableCollapse
                      ? "min-h-[340px]"
                      : mode === "split"
                        ? "min-h-[210px] max-h-[540px]"
                        : "min-h-[210px]"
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

            {/* Draggable vertical split divider (double-click resets 50:50) */}
            {mode === "split" && (
              <div
                onPointerDown={startSplitResize}
                onDoubleClick={resetSplitRatio}
                title="左右拖动无极调节编辑/预览宽度（双击恢复 50:50）"
                className={`fn-split-handle border-x border-current/10 ${
                  draggingSplit ? "is-dragging" : ""
                }`}
              />
            )}

            {mode !== "edit" && (
              <LiveMarkdownPreview
                key={projectId}
                value={value}
                onChange={onChange}
                flowNoteDir={flowNoteDir}
                accentColor={accentColor}
                bgIsLight={bgIsLight}
                firstLineIndent={firstLineIndent}
                isSplitMode={mode === "split"}
                activeSourceLine={mode === "split" ? activeSourceLine : null}
                placeholder={
                  mode === "split"
                    ? "在左侧输入 Markdown，或直接点击这里像 Notion 一样原地编辑…"
                    : "暂无笔记内容，直接点击此处开始像 Notion 一样自由写作…"
                }
                onHoverLineRange={mode === "split" ? setHoveredRange : undefined}
                onJumpToSourceLine={mode === "split" ? handleJumpToSourceLine : undefined}
                onSaveSnippet={onSaveSnippet}
                onPreviewScroll={mode === "split" ? handlePreviewScroll : undefined}
                scrollContainerRef={previewScrollRef}
                className={`flex-1 min-w-0 px-2.5 py-2.5 overflow-y-auto fine-scroll flownote-md-prose ${
                  bgIsLight ? "fn-prose-light" : "fn-prose-dark"
                } ${firstLineIndent ? "fn-prose-indent" : ""} ${
                  focusMode || disableCollapse ? "min-h-[340px]" : "min-h-[210px] max-h-[540px]"
                }`}
              />
            )}
          </div>
          </NoteOutline>
        </div>
      )}

      {/* Frosted OS file drag-and-drop overlay (works across Edit / Split / Preview & scrolled views) */}
      {(nativeDragCount > 0 || webDragOver) && (
        <div
          aria-hidden="true"
          className="fixed inset-3 z-[125] pointer-events-none rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-2 font-ui shadow-2xl"
          style={{
            borderColor: accentColor,
            backgroundColor: bgIsLight ? "rgba(252,250,245,0.88)" : "rgba(20,24,31,0.86)",
            backdropFilter: "blur(14px)",
            WebkitBackdropFilter: "blur(14px)",
            color: bgIsLight ? "#222" : "#f1f5f9"
          }}
        >
          <div
            className="w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shadow-sm"
            style={{ backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.14 : 0.24) }}
          >
            📎
          </div>
          <div className="text-sm font-semibold">
            {nativeDragCount > 1
              ? `松开鼠标，批量插入这 ${nativeDragCount} 个文件作为附件`
              : "松开鼠标即可作为附件插入当前笔记"}
          </div>
          <div className="text-[0.6875rem] opacity-70">
            图片自动渲染预览 · 脚本/PDF/表格/文档自动存入 assets/files/（单文件上限 50 MB）
          </div>
        </div>
      )}

      {/* Brief toast feedback after dropping attachments */}
      {dropNotice && (
        <div
          className="fixed bottom-4 right-4 z-[130] px-3 py-1.5 rounded-xl border shadow-xl text-xs font-ui font-medium"
          style={{
            backgroundColor: dropNotice.isError
              ? bgIsLight
                ? "rgba(254,242,242,0.97)"
                : "rgba(69,10,10,0.95)"
              : bgIsLight
                ? "rgba(255,253,248,0.97)"
                : "rgba(24,28,36,0.96)",
            borderColor: dropNotice.isError ? "rgba(220,38,38,0.45)" : hexToRgba(accentColor, 0.45),
            color: dropNotice.isError ? (bgIsLight ? "#b91c1c" : "#fecaca") : bgIsLight ? "#222" : "#f1f5f9"
          }}
        >
          {dropNotice.isError ? "⚠ " : "📎 "}
          {dropNotice.text}
        </div>
      )}
    </div>
  );
};
