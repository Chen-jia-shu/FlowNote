import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { SnippetItem } from "../types";
import {
  listenSnippetsChanges,
  loadSnippets,
  saveSnippets
} from "../storage";
import { copyTextToClipboard, hexToRgba, uid } from "../utils";

interface SnippetClipboardPanelProps {
  open: boolean;
  onClose: () => void;
  accentColor: string;
  bgIsLight: boolean;
  onInsertText?: (text: string) => void;
  pendingDraftText?: string | null;
  onClearPendingDraft?: () => void;
}

const PRESET_TAGS: Array<{ label: string; color: string }> = [
  { label: "集群路径", color: "#3b82f6" },
  { label: "计算命令", color: "#10b981" },
  { label: "常用语", color: "#f59e0b" },
  { label: "账号配置", color: "#ec4899" },
  { label: "论文公式", color: "#8b5cf6" },
  { label: "脚本片段", color: "#06b6d4" }
];

const TAG_COLOR_SWATCHES = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#06b6d4",
  "#ef4444",
  "#64748b"
];

export const SnippetClipboardPanel: React.FC<SnippetClipboardPanelProps> = ({
  open,
  onClose,
  accentColor,
  bgIsLight,
  onInsertText,
  pendingDraftText,
  onClearPendingDraft
}) => {
  const [snippets, setSnippets] = useState<SnippetItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [search, setSearch] = useState("");
  const [activeTag, setActiveTag] = useState<string>("all");
  const [pinnedPanel, setPinnedPanel] = useState(false);
  const [seqMode, setSeqMode] = useState(false);
  const [seqIndex, setSeqIndex] = useState(0);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Add / Edit form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftText, setDraftText] = useState("");
  const [draftTag, setDraftTag] = useState("常用语");
  const [draftColor, setDraftColor] = useState("#f59e0b");
  const [draftSensitive, setDraftSensitive] = useState(false);

  // Draggable floating position
  const [pos, setPos] = useState<{ left: number; top: number }>(() => {
    const vw = typeof window !== "undefined" ? window.innerWidth : 960;
    return { left: Math.max(12, vw - 388), top: 52 };
  });
  const [dragging, setDragging] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const selfSavedAtRef = useRef(0);

  const flashToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((c) => (c === msg ? null : c)), 1800);
  };

  useEffect(() => {
    let active = true;
    loadSnippets().then((items) => {
      if (!active) return;
      setSnippets(items);
      setLoaded(true);
    });
    let unlisten: (() => void) | null = null;
    listenSnippetsChanges((items) => {
      if (Date.now() - selfSavedAtRef.current < 500) return;
      setSnippets(items);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  // Clamp into viewport when opened
  useEffect(() => {
    if (!open) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(372, vw - 16);
    setPos((prev) => ({
      left: Math.max(8, Math.min(vw - w - 8, prev.left)),
      top: Math.max(8, Math.min(vh - 120, prev.top))
    }));
    window.requestAnimationFrame(() => searchRef.current?.focus());
  }, [open]);

  // Pre-fill creation form when user triggers "Save to Snippets" from editor
  useEffect(() => {
    if (!open || !pendingDraftText) return;
    const clean = pendingDraftText.trim();
    if (!clean) return;
    setEditingId(null);
    setDraftTitle(clean.split("\n")[0].slice(0, 24));
    setDraftText(clean);
    setDraftTag("常用语");
    setDraftColor("#f59e0b");
    setDraftSensitive(false);
    setFormOpen(true);
    onClearPendingDraft?.();
  }, [open, pendingDraftText, onClearPendingDraft]);

  // Close on Escape (when not pinned)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (formOpen) {
          setFormOpen(false);
        } else if (!pinnedPanel) {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, formOpen, pinnedPanel, onClose]);

  const persistSnippets = (next: SnippetItem[]) => {
    setSnippets(next);
    selfSavedAtRef.current = Date.now();
    void saveSnippets(next);
  };

  const allTags = useMemo(() => {
    const map = new Map<string, string>();
    for (const pt of PRESET_TAGS) map.set(pt.label, pt.color);
    for (const s of snippets) {
      if (s.category && !map.has(s.category)) {
        map.set(s.category, s.tagColor || "#64748b");
      }
    }
    return Array.from(map.entries()).map(([label, color]) => ({ label, color }));
  }, [snippets]);

  const filteredSnippets = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = snippets.filter((item) => {
      if (activeTag === "__pinned__" && !item.pinned) return false;
      if (activeTag !== "all" && activeTag !== "__pinned__" && (item.category || "") !== activeTag) {
        return false;
      }
      if (!q) return true;
      return (
        (item.title || "").toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q) ||
        (item.category || "").toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return (b.updatedAt || "").localeCompare(a.updatedAt || "");
    });
  }, [snippets, search, activeTag]);

  useEffect(() => {
    if (seqIndex >= filteredSnippets.length) setSeqIndex(0);
  }, [filteredSnippets.length, seqIndex]);

  if (!open) return null;

  const handleCopyItem = async (item: SnippetItem, advanceSeq = false) => {
    const ok = await copyTextToClipboard(item.content);
    if (!ok) {
      flashToast("复制失败");
      return;
    }
    setCopiedId(item.id);
    flashToast(`已复制${item.title ? `「${item.title}」` : ""}`);
    window.setTimeout(() => setCopiedId((c) => (c === item.id ? null : c)), 1400);
    const next = snippets.map((s) =>
      s.id === item.id ? { ...s, useCount: (s.useCount || 0) + 1 } : s
    );
    persistSnippets(next);
    if (advanceSeq && filteredSnippets.length > 0) {
      setSeqIndex((prev) => (prev + 1) % filteredSnippets.length);
    }
  };

  const handleInsertItem = (item: SnippetItem) => {
    if (onInsertText) {
      onInsertText(item.content);
      flashToast(`已插入${item.title ? `「${item.title}」` : ""}`);
      const next = snippets.map((s) =>
        s.id === item.id ? { ...s, useCount: (s.useCount || 0) + 1 } : s
      );
      persistSnippets(next);
    } else {
      void handleCopyItem(item);
    }
  };

  const handleCopyNextSequential = () => {
    if (filteredSnippets.length === 0) return;
    const item = filteredSnippets[seqIndex % filteredSnippets.length];
    if (item) void handleCopyItem(item, true);
  };

  const openNewForm = () => {
    setEditingId(null);
    setDraftTitle("");
    setDraftText("");
    const defTag = activeTag !== "all" && activeTag !== "__pinned__" ? activeTag : "常用语";
    setDraftTag(defTag);
    const match = allTags.find((t) => t.label === defTag);
    setDraftColor(match?.color || "#f59e0b");
    setDraftSensitive(false);
    setFormOpen(true);
  };

  const openEditForm = (item: SnippetItem) => {
    setEditingId(item.id);
    setDraftTitle(item.title || "");
    setDraftText(item.content);
    setDraftTag(item.category || "常用语");
    setDraftColor(item.tagColor || "#f59e0b");
    setDraftSensitive(Boolean(item.masked));
    setFormOpen(true);
  };

  const handleSaveForm = () => {
    const cleanText = draftText.trim();
    if (!cleanText) {
      flashToast("片段内容不能为空");
      return;
    }
    const nowIso = new Date().toISOString();
    if (editingId) {
      const next = snippets.map((s) =>
        s.id === editingId
          ? {
              ...s,
              title: draftTitle.trim() || undefined,
              content: cleanText,
              category: draftTag.trim() || "常用语",
              tagColor: draftColor,
              masked: draftSensitive || undefined,
              updatedAt: nowIso
            }
          : s
      );
      persistSnippets(next);
      flashToast("已更新片段 ✓");
    } else {
      const created: SnippetItem = {
        id: uid(),
        title: draftTitle.trim() || undefined,
        content: cleanText,
        category: draftTag.trim() || "常用语",
        tagColor: draftColor,
        masked: draftSensitive || undefined,
        pinned: false,
        useCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      persistSnippets([created, ...snippets]);
      flashToast("已添加常用片段 ✓");
    }
    setFormOpen(false);
    setEditingId(null);
  };

  const togglePinItem = (id: string) => {
    const next = snippets.map((s) => (s.id === id ? { ...s, pinned: !s.pinned } : s));
    persistSnippets(next);
  };

  const deleteItem = (id: string) => {
    persistSnippets(snippets.filter((s) => s.id !== id));
    flashToast("已删除片段");
  };

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest("button, input")) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const baseLeft = pos.left;
    const baseTop = pos.top;
    setDragging(true);
    const onMove = (ev: PointerEvent) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setPos({
        left: Math.max(8, Math.min(vw - 120, baseLeft + (ev.clientX - startX))),
        top: Math.max(8, Math.min(vh - 64, baseTop + (ev.clientY - startY)))
      });
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const panelNode = (
    <div
      ref={panelRef}
      data-fn-snippet-panel="true"
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-[92] w-[23.25rem] max-w-[calc(100vw-16px)] h-[32rem] max-h-[82vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden font-ui text-xs"
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        backgroundColor: bgIsLight ? "rgba(252, 250, 245, 0.96)" : "rgba(24, 27, 33, 0.96)",
        color: bgIsLight ? "#22252a" : "#eceff4",
        borderColor: hexToRgba(accentColor, 0.36),
        backdropFilter: "blur(18px)",
        WebkitBackdropFilter: "blur(18px)"
      }}
    >
      {/* Draggable Header */}
      <div
        onPointerDown={startDrag}
        title="按住标题栏可自由拖动位置"
        className={`px-3 py-2 border-b flex items-center justify-between gap-2 shrink-0 select-none ${
          dragging ? "cursor-grabbing" : "cursor-grab"
        }`}
        style={{
          borderColor: bgIsLight ? "rgba(0,0,0,0.09)" : "rgba(255,255,255,0.1)",
          backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.1 : 0.16)
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="opacity-45 text-[0.625rem]">⋮⋮</span>
          <span className="font-semibold text-[0.75rem] truncate">📋 常用片段与剪贴板</span>
          <span className="text-[0.625rem] opacity-60 tabular-nums">({snippets.length})</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {toast && (
            <span
              className="text-[0.625rem] px-1.5 py-0.5 rounded-full font-medium"
              style={{
                backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.16 : 0.28),
                color: bgIsLight ? accentColor : "#fff"
              }}
            >
              {toast}
            </span>
          )}
          <button
            type="button"
            onClick={() => setPinnedPanel((v) => !v)}
            title={pinnedPanel ? "已钉住面板（Esc 不关闭）" : "钉住面板，方便连续复制粘贴"}
            className={`px-1.5 py-0.5 rounded text-[0.65625rem] border cursor-pointer transition-colors ${
              pinnedPanel ? "font-semibold" : "border-transparent opacity-65 hover:opacity-100"
            }`}
            style={
              pinnedPanel
                ? {
                    borderColor: hexToRgba(accentColor, 0.5),
                    backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.16 : 0.24)
                  }
                : undefined
            }
          >
            📌
          </button>
          <button
            type="button"
            onClick={openNewForm}
            className="px-2 py-0.5 rounded-md text-[0.65625rem] font-semibold text-white cursor-pointer"
            style={{ backgroundColor: accentColor }}
          >
            + 新建
          </button>
          <button
            type="button"
            onClick={onClose}
            title="关闭 (Alt+Shift+C)"
            className="px-1.5 py-0.5 rounded opacity-65 hover:opacity-100 hover:bg-current/10 cursor-pointer"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Search + Sequential Mode Bar */}
      <div
        className="px-3 py-2 border-b space-y-1.5 shrink-0"
        style={{ borderColor: bgIsLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.08)" }}
      >
        <div className="flex items-center gap-1.5">
          <input
            ref={searchRef}
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索路径、命令、常用语或标签…"
            className="flex-1 min-w-0 px-2.5 py-1 rounded-lg border border-current/15 bg-transparent text-[0.71875rem] outline-none focus:border-current/35"
          />
          <button
            type="button"
            onClick={() => {
              setSeqMode((v) => !v);
              setSeqIndex(0);
            }}
            title="开启连续复制模式：按列表顺序逐条复制（适合连续粘贴多条登录/提交命令）"
            className={`px-2 py-1 rounded-lg border text-[0.65625rem] cursor-pointer shrink-0 transition-colors ${
              seqMode ? "font-semibold" : "border-current/15 opacity-70 hover:opacity-100"
            }`}
            style={
              seqMode
                ? {
                    borderColor: accentColor,
                    backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.15 : 0.24)
                  }
                : undefined
            }
          >
            {seqMode ? "⏭ 连续中" : "⏭ 连续"}
          </button>
        </div>

        {/* Tag Filter Pills with visible horizontal scroll */}
        <div className="flex items-center gap-1 overflow-x-auto fn-hscroll pb-0.5 select-none">
          <button
            type="button"
            onClick={() => setActiveTag("all")}
            className={`px-2 py-0.5 rounded-full border text-[0.625rem] shrink-0 cursor-pointer ${
              activeTag === "all" ? "font-semibold" : "border-current/15 opacity-70 hover:opacity-100"
            }`}
            style={
              activeTag === "all"
                ? { borderColor: accentColor, backgroundColor: hexToRgba(accentColor, 0.16) }
                : undefined
            }
          >
            全部
          </button>
          <button
            type="button"
            onClick={() => setActiveTag("__pinned__")}
            className={`px-2 py-0.5 rounded-full border text-[0.625rem] shrink-0 cursor-pointer ${
              activeTag === "__pinned__" ? "font-semibold" : "border-current/15 opacity-70 hover:opacity-100"
            }`}
            style={
              activeTag === "__pinned__"
                ? { borderColor: accentColor, backgroundColor: hexToRgba(accentColor, 0.16) }
                : undefined
            }
          >
            📌 置顶
          </button>
          {allTags.map((t) => {
            const active = activeTag === t.label;
            return (
              <button
                key={t.label}
                type="button"
                onClick={() => setActiveTag(active ? "all" : t.label)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[0.625rem] shrink-0 cursor-pointer ${
                  active ? "font-semibold" : "border-current/15 opacity-75 hover:opacity-100"
                }`}
                style={
                  active
                    ? { borderColor: t.color, backgroundColor: hexToRgba(t.color, 0.18) }
                    : undefined
                }
              >
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {seqMode && filteredSnippets.length > 0 && (
          <div
            className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg text-[0.65625rem]"
            style={{ backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.1 : 0.16) }}
          >
            <span className="truncate">
              下一条 ({seqIndex + 1}/{filteredSnippets.length})：
              <b>{filteredSnippets[seqIndex]?.title || filteredSnippets[seqIndex]?.content.slice(0, 18)}</b>
            </span>
            <button
              type="button"
              onClick={handleCopyNextSequential}
              className="px-2 py-0.5 rounded text-white font-semibold cursor-pointer shrink-0"
              style={{ backgroundColor: accentColor }}
            >
              复制下一条 ⏭
            </button>
          </div>
        )}
      </div>

      {/* Inline Add / Edit Drawer */}
      {formOpen && (
        <div
          className="px-3 py-2.5 border-b space-y-2 shrink-0"
          style={{
            borderColor: bgIsLight ? "rgba(0,0,0,0.1)" : "rgba(255,255,255,0.1)",
            backgroundColor: bgIsLight ? "rgba(0,0,0,0.025)" : "rgba(255,255,255,0.035)"
          }}
        >
          <div className="flex items-center justify-between text-[0.6875rem] font-semibold">
            <span>{editingId ? "编辑常用片段" : "新建常用片段"}</span>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="opacity-60 hover:opacity-100 cursor-pointer text-[0.65625rem]"
            >
              取消
            </button>
          </div>
          <input
            type="text"
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            placeholder="标题备注（可选，如：超算登录命令 / 常用回复）"
            className="w-full px-2 py-1 rounded-md border border-current/18 bg-transparent text-[0.71875rem] outline-none"
          />
          <textarea
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            rows={3}
            placeholder="粘贴命令、路径、脚本、回复模板或参数片段…"
            className="w-full px-2 py-1.5 rounded-md border border-current/18 bg-transparent text-[0.71875rem] font-mono-code outline-none resize-y fine-scroll"
          />
          <div className="flex items-center gap-1.5 flex-wrap">
            <input
              type="text"
              value={draftTag}
              onChange={(e) => setDraftTag(e.target.value)}
              placeholder="分类标签"
              className="w-24 px-2 py-0.5 rounded-md border border-current/18 bg-transparent text-[0.65625rem] outline-none"
            />
            <div className="flex items-center gap-1">
              {TAG_COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDraftColor(c)}
                  className={`w-3.5 h-3.5 rounded-full cursor-pointer transition-transform ${
                    draftColor === c ? "scale-125 ring-2 ring-current/40" : "opacity-75 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <label className="ml-auto inline-flex items-center gap-1 text-[0.625rem] opacity-80 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={draftSensitive}
                onChange={(e) => setDraftSensitive(e.target.checked)}
                style={{ accentColor }}
              />
              <span>隐私遮罩</span>
            </label>
          </div>
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-2.5 py-1 rounded-md border border-current/18 text-[0.65625rem] cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSaveForm}
              className="px-3 py-1 rounded-md text-[0.65625rem] font-semibold text-white cursor-pointer"
              style={{ backgroundColor: accentColor }}
            >
              {editingId ? "保存修改" : "添加到片段库"}
            </button>
          </div>
        </div>
      )}

      {/* Snippets List */}
      <div className="flex-1 min-h-0 overflow-y-auto fine-scroll p-2.5 space-y-1.5">
        {!loaded ? (
          <div className="py-10 text-center opacity-55">正在加载片段库…</div>
        ) : filteredSnippets.length === 0 ? (
          <div className="py-10 px-4 text-center space-y-2 opacity-65">
            <div className="text-sm">📋</div>
            <div className="text-[0.71875rem]">
              {snippets.length === 0
                ? "还没有保存常用片段，把常用的集群路径、Slurm 脚本、命令或回复存进来，点击即复制或一键插入当前光标处。"
                : "当前筛选条件下没有匹配的片段"}
            </div>
            {snippets.length === 0 && (
              <button
                type="button"
                onClick={openNewForm}
                className="px-3 py-1 rounded-lg text-[0.6875rem] font-semibold text-white cursor-pointer"
                style={{ backgroundColor: accentColor }}
              >
                + 新建第一条片段
              </button>
            )}
          </div>
        ) : (
          filteredSnippets.map((item, idx) => {
            const isSeqTarget = seqMode && idx === seqIndex;
            const isMasked = Boolean(item.masked) && !revealedIds[item.id];
            const isJustCopied = copiedId === item.id;
            const tagColor = item.tagColor || accentColor;

            return (
              <div
                key={item.id}
                onClick={() => void handleCopyItem(item, seqMode)}
                title="点击卡片立即复制内容"
                className="group rounded-xl border p-2 cursor-pointer transition-all hover:shadow-sm"
                style={{
                  borderColor: isSeqTarget
                    ? accentColor
                    : isJustCopied
                      ? "#10b981"
                      : bgIsLight
                        ? "rgba(0,0,0,0.09)"
                        : "rgba(255,255,255,0.1)",
                  backgroundColor: isSeqTarget
                    ? hexToRgba(accentColor, bgIsLight ? 0.1 : 0.16)
                    : bgIsLight
                      ? "rgba(255,255,255,0.72)"
                      : "rgba(255,255,255,0.035)"
                }}
              >
                <div className="flex items-center justify-between gap-1.5 mb-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {item.pinned && <span className="text-[0.625rem] shrink-0">📌</span>}
                    {item.category && (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-[0.5px] rounded-full text-[0.59375rem] font-medium shrink-0"
                        style={{
                          backgroundColor: hexToRgba(tagColor, bgIsLight ? 0.14 : 0.24),
                          color: bgIsLight ? tagColor : "#f0f4f8"
                        }}
                      >
                        <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: tagColor }} />
                        {item.category}
                      </span>
                    )}
                    {item.title && (
                      <span className="font-semibold text-[0.71875rem] truncate">{item.title}</span>
                    )}
                    {isSeqTarget && (
                      <span
                        className="text-[0.5625rem] px-1 rounded text-white font-semibold shrink-0"
                        style={{ backgroundColor: accentColor }}
                      >
                        下一步
                      </span>
                    )}
                  </div>

                  <div
                    className="flex items-center gap-0.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {isJustCopied && (
                      <span className="text-[0.625rem] text-emerald-600 dark:text-emerald-400 font-semibold mr-1">
                        ✓ 已复制
                      </span>
                    )}
                    {onInsertText && (
                      <button
                        type="button"
                        onClick={() => handleInsertItem(item)}
                        title="直接插入到当前编辑的光标处"
                        className="px-1.5 py-0.5 rounded border border-current/18 text-[0.625rem] hover:bg-current/10 cursor-pointer"
                      >
                        ↵ 插入
                      </button>
                    )}
                    {item.masked && (
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                        }
                        title={isMasked ? "显示原文" : "隐藏原文"}
                        className="px-1 py-0.5 rounded opacity-60 hover:opacity-100 hover:bg-current/10 cursor-pointer text-[0.65625rem]"
                      >
                        👁
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => togglePinItem(item.id)}
                      title={item.pinned ? "取消置顶" : "置顶"}
                      className={`px-1 py-0.5 rounded hover:bg-current/10 cursor-pointer text-[0.625rem] ${
                        item.pinned ? "opacity-100" : "opacity-0 group-hover:opacity-65 hover:!opacity-100"
                      }`}
                    >
                      📌
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(item)}
                      title="编辑"
                      className="px-1 py-0.5 rounded opacity-0 group-hover:opacity-65 hover:!opacity-100 hover:bg-current/10 cursor-pointer text-[0.625rem]"
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteItem(item.id)}
                      title="删除"
                      className="px-1 py-0.5 rounded opacity-0 group-hover:opacity-65 hover:!opacity-100 hover:bg-red-500/15 text-red-500 cursor-pointer text-[0.625rem]"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                <div
                  className={`text-[0.6875rem] leading-snug break-all line-clamp-3 font-mono-code ${
                    isMasked ? "tracking-widest opacity-55 select-none" : "opacity-85 whitespace-pre-wrap"
                  }`}
                >
                  {isMasked ? "••••••••••••••••••••" : item.content}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Hint */}
      <div
        className="px-3 py-1.5 border-t flex items-center justify-between text-[0.625rem] opacity-60 shrink-0 select-none"
        style={{ borderColor: bgIsLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.08)" }}
      >
        <span>点击卡片即复制 · 快捷键 Alt+Shift+C</span>
        <span>本地 .flownote/snippets.json</span>
      </div>
    </div>
  );

  return createPortal(panelNode, document.body);
};

/**
 * Tracks the last focused editable element (textarea / text input / contentEditable)
 * outside the snippet panel and exposes a helper that inserts snippet text cleanly
 * at its last caret position.
 */
export function useLastEditableInserter() {
  const lastElRef = useRef<HTMLElement | null>(null);
  const lastRangeRef = useRef<Range | null>(null);
  const lastSelStartRef = useRef<number | null>(null);
  const lastSelEndRef = useRef<number | null>(null);

  useEffect(() => {
    const capture = () => {
      const ae = document.activeElement as HTMLElement | null;
      if (!ae || !ae.isConnected) return;
      if (ae.closest("[data-fn-snippet-panel='true']")) return;
      if (ae instanceof HTMLTextAreaElement || (ae instanceof HTMLInputElement && (!ae.type || ae.type === "text" || ae.type === "search"))) {
        lastElRef.current = ae;
        lastSelStartRef.current = ae.selectionStart;
        lastSelEndRef.current = ae.selectionEnd;
        lastRangeRef.current = null;
      } else if (ae.isContentEditable) {
        lastElRef.current = ae;
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          lastRangeRef.current = sel.getRangeAt(0).cloneRange();
        }
      }
    };
    document.addEventListener("focusin", capture, true);
    document.addEventListener("keyup", capture, true);
    document.addEventListener("mouseup", capture, true);
    return () => {
      document.removeEventListener("focusin", capture, true);
      document.removeEventListener("keyup", capture, true);
      document.removeEventListener("mouseup", capture, true);
    };
  }, []);

  return (text: string): boolean => {
    const el = lastElRef.current;
    if (!el || !el.isConnected) return false;
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      el.focus();
      const start = lastSelStartRef.current ?? el.selectionStart ?? el.value.length;
      const end = lastSelEndRef.current ?? el.selectionEnd ?? start;
      const nextVal = el.value.slice(0, start) + text + el.value.slice(end);
      const proto =
        el instanceof HTMLTextAreaElement
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(el, nextVal);
      else el.value = nextVal;
      const nextPos = start + text.length;
      el.setSelectionRange(nextPos, nextPos);
      lastSelStartRef.current = nextPos;
      lastSelEndRef.current = nextPos;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }
    if (el.isContentEditable) {
      el.focus();
      const sel = window.getSelection();
      if (sel && lastRangeRef.current) {
        sel.removeAllRanges();
        sel.addRange(lastRangeRef.current);
      }
      document.execCommand("insertText", false, text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }
    return false;
  };
}

