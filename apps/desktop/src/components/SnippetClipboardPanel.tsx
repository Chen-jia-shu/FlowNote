import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { SnippetItem } from "../types";
import {
  DEFAULT_SNIPPET_CATEGORIES,
  closeSnippetsWindow,
  emitInsertSnippetText,
  isTauriRuntime,
  listenSnippetsChanges,
  loadSnippetStore,
  minimizeWindow,
  saveSnippetStore,
  startNativeResize,
  toggleMaximizeWindow
} from "../storage";
import { copyTextToClipboard, hexToRgba, uid } from "../utils";
import { attachRef, baseOf } from "../concurrentMerge";
import { exportMarkdownFile } from "../exportNoteUtils";

interface SnippetCategory {
  label: string;
  color: string;
}

interface SnippetClipboardPanelProps {
  open: boolean;
  onClose: () => void;
  accentColor: string;
  bgIsLight: boolean;
  onInsertText?: (text: string) => void;
  pendingDraftText?: string | null;
  onClearPendingDraft?: () => void;
  /** True when rendered inside its own native Tauri window (`?window=snippets`) */
  standalone?: boolean;
  isMaximized?: boolean;
}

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
  onClearPendingDraft,
  standalone = false,
  isMaximized = false
}) => {
  const [snippets, setSnippets] = useState<SnippetItem[]>([]);
  const [categories, setCategories] = useState<SnippetCategory[]>([...DEFAULT_SNIPPET_CATEGORIES]);
  const [loaded, setLoaded] = useState(false);
  const [search, setSearch] = useState("");
  const [activeTag, setActiveTag] = useState<string>("all");
  const [pinnedPanel, setPinnedPanel] = useState<boolean>(() => {
    if (!standalone) return false;
    try {
      const saved = localStorage.getItem("flownote_snippets_always_on_top_v1");
      if (saved !== null) return saved === "true";
    } catch {
      // ignore
    }
    return true;
  });
  const [expandedPanel, setExpandedPanel] = useState(false);
  const [seqMode, setSeqMode] = useState(false);
  const [seqIndex, setSeqIndex] = useState(0);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [persistenceNotice,setPersistenceNotice]=useState<{message:string;path:string}|null>(null);
  useEffect(()=>{
    if(!standalone)return;
    const handle=(event:Event)=>{
      event.preventDefault();
      setPersistenceNotice((event as CustomEvent<{message:string;path:string}>).detail);
    };
    window.addEventListener("flownote-persistence-conflict",handle);
    return ()=>window.removeEventListener("flownote-persistence-conflict",handle);
  },[standalone]);

  // Add / Edit snippet form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftText, setDraftText] = useState("");
  const [draftTag, setDraftTag] = useState("常用语");
  const [draftColor, setDraftColor] = useState("#f59e0b");
  const [draftSensitive, setDraftSensitive] = useState(false);

  // Category right-click context menu & inline rename/add state
  const [catMenu, setCatMenu] = useState<{ label: string; color: string; x: number; y: number } | null>(null);
  const [renamingCat, setRenamingCat] = useState<{ oldLabel: string; newLabel: string } | null>(null);
  const [addingCat, setAddingCat] = useState<{ label: string; color: string } | null>(null);

  // Pointer-event drag-reorder for category tabs (except 全部/置顶) and non-pinned snippet cards
  const [itemDrag, setItemDrag] = useState<{
    kind: "card" | "cat";
    id: string;
    label: string;
    color: string;
    startX: number;
    startY: number;
    x: number;
    y: number;
    active: boolean;
  } | null>(null);
  const [itemDrop, setItemDrop] = useState<{
    kind: "card" | "cat";
    targetId: string;
    position: "before" | "after";
  } | null>(null);
  const justDraggedAtRef = useRef(0);
  const latestStoreRef = useRef({ snippets, categories, allTags: [] as SnippetCategory[] });
  const editBaseRef=useRef<{snippets:SnippetItem[];categories:SnippetCategory[]}|null>(null);
  const captureEditBase=()=>{
    const store=latestStoreRef.current,items=store.snippets.slice();
    const ref=baseOf(store.snippets,"snippets:");
    if(ref)attachRef(items,{...ref});
    editBaseRef.current={snippets:items,categories:store.categories.slice()};
  };
  const itemDragRef = useRef(itemDrag);
  itemDragRef.current = itemDrag;
  const itemDropRef = useRef(itemDrop);
  itemDropRef.current = itemDrop;
  const catStripRef = useRef<HTMLDivElement>(null);

  // Draggable floating position (used only in non-standalone fallback mode)
  const [pos, setPos] = useState<{ left: number; top: number }>(() => {
    const vw = typeof window !== "undefined" ? window.innerWidth : 960;
    return { left: Math.max(12, vw - 388), top: 52 };
  });
  const [dragging, setDragging] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const draftTextareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingWrites=useRef(0);
  const writeFailed=useRef(false);
  const storeRevision=useRef(0);
  const initialLoad=useRef(false);

  const flashToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((c) => (c === msg ? null : c)), 1800);
  };

  useEffect(() => {
    if (!standalone || !isTauriRuntime()) return;
    void getCurrentWindow().setAlwaysOnTop(pinnedPanel).catch(() => {});
    try {
      localStorage.setItem("flownote_snippets_always_on_top_v1", String(pinnedPanel));
    } catch {
      // ignore
    }
  }, [standalone, pinnedPanel]);

  useEffect(() => {
    let active = true;
    loadSnippetStore().then((store) => {
      if (!active) return;
      if(!initialLoad.current){setSnippets(store.items);setCategories(store.categories);}
      initialLoad.current=true;
      setLoaded(true);
    });
    let unlisten: (() => void) | null = null;
    listenSnippetsChanges((items, cats) => {
      // A pending local edit must retain its own baseline until CAS finishes.
      // On success the final reload adopts merged disk data, not just the local proposal.
      if(pendingWrites.current || writeFailed.current || !active) return;
      initialLoad.current=true;
      storeRevision.current++;
      setSnippets(items);
      if (cats && cats.length > 0) setCategories(cats);
    }).then((fn) => {
      if(active)unlisten=fn;
      else fn?.();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  // Clamp into viewport when opened (floating mode only)
  useEffect(() => {
    if (!open || standalone) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(expandedPanel ? 560 : 372, vw - 16);
    setPos((prev) => ({
      left: Math.max(8, Math.min(vw - w - 8, prev.left)),
      top: Math.max(8, Math.min(vh - 120, prev.top))
    }));
    window.requestAnimationFrame(() => searchRef.current?.focus());
  }, [open, standalone, expandedPanel]);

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
    window.requestAnimationFrame(() => draftTextareaRef.current?.focus());
  }, [open, pendingDraftText, onClearPendingDraft]);

  // Dismiss category context menu on outside click
  useEffect(() => {
    if (!catMenu) return;
    const close = () => setCatMenu(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [catMenu]);

  // Close on Escape (when not pinned & not standalone)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (catMenu) {
          setCatMenu(null);
        } else if (renamingCat) {
          setRenamingCat(null);
        } else if (addingCat) {
          setAddingCat(null);
        } else if (formOpen) {
          setFormOpen(false);
        } else if (!pinnedPanel && !standalone) {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, formOpen, pinnedPanel, standalone, catMenu, renamingCat, addingCat, onClose]);

  const persistStore = (nextItems: SnippetItem[], nextCats: SnippetCategory[] = latestStoreRef.current.categories, previous=latestStoreRef.current.snippets) => {
    latestStoreRef.current={...latestStoreRef.current,snippets:nextItems,categories:nextCats};
    setSnippets(nextItems);
    setCategories(nextCats);
    const revision=++storeRevision.current;
    pendingWrites.current++;
    return saveSnippetStore(nextItems,nextCats,previous).then(()=>{
      if(revision===storeRevision.current)writeFailed.current=false;
      return true;
    }).catch(()=>{
      // Keep the user's draft; persistGuarded already created a recovery copy and emitted notice.
      writeFailed.current=true;
      return false;
    }).finally(async()=>{
      pendingWrites.current--;
      if(pendingWrites.current||writeFailed.current||revision!==storeRevision.current)return;
      const committed=await loadSnippetStore();
      if(revision!==storeRevision.current||pendingWrites.current||writeFailed.current)return;
      latestStoreRef.current={...latestStoreRef.current,snippets:committed.items,categories:committed.categories};
      setSnippets(committed.items);setCategories(committed.categories);
    });
  };

  const allTags = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) map.set(c.label, c.color);
    for (const s of snippets) {
      if (s.category && !map.has(s.category)) {
        map.set(s.category, s.tagColor || "#64748b");
      }
    }
    return Array.from(map.entries()).map(([label, color]) => ({ label, color }));
  }, [categories, snippets]);

  latestStoreRef.current = { snippets, categories, allTags };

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
    // Keep pinned items fixed at the top and preserve exact custom drag order within each group
    return [...list].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return 0;
    });
  }, [snippets, search, activeTag]);

  useEffect(() => {
    if (seqIndex >= filteredSnippets.length) setSeqIndex(0);
  }, [filteredSnippets.length, seqIndex]);

  const hasItemDrag = Boolean(itemDrag);
  useEffect(() => {
    if (!hasItemDrag) return;
    const onMove = (ev: PointerEvent) => {
      const cur = itemDragRef.current;
      if (!cur) return;
      const dist = Math.hypot(ev.clientX - cur.startX, ev.clientY - cur.startY);
      const nextActive = cur.active || dist >= 5;
      if (!cur.active && nextActive) {
        document.body.style.userSelect = "none";
      }
      if (nextActive) {
        const updated = { ...cur, active: true, x: ev.clientX, y: ev.clientY };
        itemDragRef.current = updated;
        setItemDrag(updated);

        if (cur.kind === "cat") {
          const strip = catStripRef.current;
          if (strip) {
            const sr = strip.getBoundingClientRect();
            if (ev.clientX < sr.left + 28) strip.scrollLeft -= 14;
            else if (ev.clientX > sr.right - 28) strip.scrollLeft += 14;
          }
          const els = document.elementsFromPoint(ev.clientX, ev.clientY);
          const hit = els.find((el) => el instanceof HTMLElement && el.hasAttribute("data-snip-cat-label")) as
            | HTMLElement
            | undefined;
          const targetLabel = hit?.getAttribute("data-snip-cat-label") || null;
          if (hit && targetLabel && targetLabel !== cur.id) {
            const rect = hit.getBoundingClientRect();
            const position: "before" | "after" = ev.clientX < rect.left + rect.width / 2 ? "before" : "after";
            const nextDrop = { kind: "cat" as const, targetId: targetLabel, position };
            itemDropRef.current = nextDrop;
            setItemDrop(nextDrop);
          } else {
            itemDropRef.current = null;
            setItemDrop(null);
          }
        } else {
          const els = document.elementsFromPoint(ev.clientX, ev.clientY);
          const hit = els.find(
            (el) =>
              el instanceof HTMLElement &&
              el.hasAttribute("data-snip-card-id") &&
              el.getAttribute("data-snip-card-pinned") === "0"
          ) as HTMLElement | undefined;
          const targetId = hit?.getAttribute("data-snip-card-id") || null;
          if (hit && targetId && targetId !== cur.id) {
            const rect = hit.getBoundingClientRect();
            const position: "before" | "after" = ev.clientY < rect.top + rect.height / 2 ? "before" : "after";
            const nextDrop = { kind: "card" as const, targetId, position };
            itemDropRef.current = nextDrop;
            setItemDrop(nextDrop);
          } else {
            itemDropRef.current = null;
            setItemDrop(null);
          }
        }
      }
    };

    const finishDrag = (cancelled: boolean) => {
      document.body.style.userSelect = "";
      const cur = itemDragRef.current;
      const drop = itemDropRef.current;
      if (cur?.active) {
        justDraggedAtRef.current = Date.now();
        if (!cancelled && drop && drop.kind === cur.kind && drop.targetId !== cur.id) {
          const store = latestStoreRef.current;
          if (cur.kind === "cat") {
            const list = [...store.allTags];
            const fromIdx = list.findIndex((c) => c.label === cur.id);
            if (fromIdx >= 0) {
              const [moved] = list.splice(fromIdx, 1);
              const targetIdx = list.findIndex((c) => c.label === drop.targetId);
              if (targetIdx >= 0) {
                const insertIdx = drop.position === "before" ? targetIdx : targetIdx + 1;
                list.splice(insertIdx, 0, moved);
                persistStore(store.snippets, list);
                flashToast("已调整分类顺序");
              }
            }
          } else {
            const list = [...store.snippets];
            const fromIdx = list.findIndex((s) => s.id === cur.id && !s.pinned);
            if (fromIdx >= 0) {
              const [moved] = list.splice(fromIdx, 1);
              const targetIdx = list.findIndex((s) => s.id === drop.targetId && !s.pinned);
              if (targetIdx >= 0) {
                const insertIdx = drop.position === "before" ? targetIdx : targetIdx + 1;
                list.splice(insertIdx, 0, moved);
                persistStore(list, store.categories);
                flashToast("已调整片段顺序");
              }
            }
          }
        }
      }
      itemDragRef.current = null;
      itemDropRef.current = null;
      setItemDrag(null);
      setItemDrop(null);
    };

    const onUp = () => finishDrag(false);
    const onCancel = () => finishDrag(true);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [hasItemDrag]);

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
    const next = latestStoreRef.current.snippets.map((s) =>
      s.id === item.id ? { ...s, useCount: (s.useCount || 0) + 1 } : s
    );
    persistStore(next);
    if (advanceSeq && filteredSnippets.length > 0) {
      setSeqIndex((prev) => (prev + 1) % filteredSnippets.length);
    }
  };

  const handleInsertItem = async (item: SnippetItem) => {
    if (standalone) {
      await emitInsertSnippetText(item.content);
      flashToast(`已发送到编辑区${item.title ? `「${item.title}」` : ""}`);
      const next = latestStoreRef.current.snippets.map((s) =>
        s.id === item.id ? { ...s, useCount: (s.useCount || 0) + 1 } : s
      );
      persistStore(next);
      return;
    }
    if (onInsertText) {
      onInsertText(item.content);
      flashToast(`已插入${item.title ? `「${item.title}」` : ""}`);
      const next = latestStoreRef.current.snippets.map((s) =>
        s.id === item.id ? { ...s, useCount: (s.useCount || 0) + 1 } : s
      );
      persistStore(next);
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
    captureEditBase();
    setEditingId(null);
    setDraftTitle("");
    setDraftText("");
    const defTag = activeTag !== "all" && activeTag !== "__pinned__" ? activeTag : categories[0]?.label || "常用语";
    setDraftTag(defTag);
    const match = allTags.find((t) => t.label === defTag);
    setDraftColor(match?.color || "#f59e0b");
    setDraftSensitive(false);
    setFormOpen(true);
    window.requestAnimationFrame(() => draftTextareaRef.current?.focus());
  };

  const openEditForm = (item: SnippetItem) => {
    captureEditBase();
    setEditingId(item.id);
    setDraftTitle(item.title || "");
    setDraftText(item.content);
    setDraftTag(item.category || "常用语");
    setDraftColor(item.tagColor || "#f59e0b");
    setDraftSensitive(Boolean(item.masked));
    setFormOpen(true);
    window.requestAnimationFrame(() => draftTextareaRef.current?.focus());
  };

  const handleSaveForm = async () => {
    const cleanText = draftText.trim();
    if (!cleanText) {
      flashToast("片段内容不能为空");
      return;
    }
    const cleanTag = draftTag.trim() || "常用语";
    const nowIso = new Date().toISOString();
    const editBase=editBaseRef.current||latestStoreRef.current;
    let nextCats = editBase.categories;
    if (!editBase.categories.some((c) => c.label === cleanTag)) {
      nextCats = [...editBase.categories, { label: cleanTag, color: draftColor }];
    }
    if (editingId) {
      const next = editBase.snippets.map((s) =>
        s.id === editingId
          ? {
              ...s,
              title: draftTitle.trim() || undefined,
              content: cleanText,
              category: cleanTag,
              tagColor: draftColor,
              masked: draftSensitive || undefined,
              updatedAt: nowIso
            }
          : s
      );
      if(!await persistStore(next,nextCats,editBase.snippets))return;
      flashToast("已更新片段 ✓");
    } else {
      const created: SnippetItem = {
        id: uid(),
        title: draftTitle.trim() || undefined,
        content: cleanText,
        category: cleanTag,
        tagColor: draftColor,
        masked: draftSensitive || undefined,
        pinned: false,
        useCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      if(!await persistStore([created,...editBase.snippets],nextCats,editBase.snippets))return;
      flashToast("已添加常用片段 ✓");
    }
    editBaseRef.current=null;
    setFormOpen(false);
    setEditingId(null);
  };

  const togglePinItem = (id: string) => {
    const next = snippets.map((s) => (s.id === id ? { ...s, pinned: !s.pinned } : s));
    persistStore(next);
  };

  const deleteItem = (id: string) => {
    persistStore(snippets.filter((s) => s.id !== id));
    flashToast("已删除片段");
  };

  // Category customization handlers (Right-click menu)
  const handleRecolorCategory = (label: string, color: string) => {
    const nextCats = categories.some((c) => c.label === label)
      ? categories.map((c) => (c.label === label ? { ...c, color } : c))
      : [...categories, { label, color }];
    const nextItems = snippets.map((s) =>
      s.category === label ? { ...s, tagColor: color } : s
    );
    persistStore(nextItems, nextCats);
    setCatMenu(null);
    flashToast(`已更新「${label}」颜色`);
  };

  const handleConfirmRenameCategory = () => {
    if (!renamingCat) return;
    const oldLabel = renamingCat.oldLabel;
    const newLabel = renamingCat.newLabel.trim();
    if (!newLabel || newLabel === oldLabel) {
      setRenamingCat(null);
      return;
    }
    const existingColor = allTags.find((t) => t.label === oldLabel)?.color || "#64748b";
    const nextCats = categories.some((c) => c.label === oldLabel)
      ? categories.map((c) => (c.label === oldLabel ? { ...c, label: newLabel } : c))
      : [...categories, { label: newLabel, color: existingColor }];
    // Deduplicate if target name already exists
    const dedupCats: SnippetCategory[] = [];
    const seen = new Set<string>();
    for (const c of nextCats) {
      if (!seen.has(c.label)) {
        seen.add(c.label);
        dedupCats.push(c);
      }
    }
    const nextItems = snippets.map((s) =>
      s.category === oldLabel ? { ...s, category: newLabel } : s
    );
    persistStore(nextItems, dedupCats);
    if (activeTag === oldLabel) setActiveTag(newLabel);
    setRenamingCat(null);
    flashToast(`已重命名为「${newLabel}」`);
  };

  const handleDeleteCategory = (label: string) => {
    const nextCats = categories.filter((c) => c.label !== label);
    const fallbackCat = nextCats[0]?.label || "常用语";
    const fallbackColor = nextCats[0]?.color || "#f59e0b";
    const nextItems = snippets.map((s) =>
      s.category === label ? { ...s, category: fallbackCat, tagColor: fallbackColor } : s
    );
    persistStore(nextItems, nextCats.length > 0 ? nextCats : [{ label: "常用语", color: "#f59e0b" }]);
    if (activeTag === label) setActiveTag("all");
    setCatMenu(null);
    flashToast(`已删除分类「${label}」`);
  };

  const handleConfirmAddCategory = () => {
    if (!addingCat) return;
    const label = addingCat.label.trim();
    if (!label) {
      setAddingCat(null);
      return;
    }
    if (allTags.some((t) => t.label === label)) {
      flashToast("该分类已存在");
      return;
    }
    const nextCats = [...categories, { label, color: addingCat.color }];
    persistStore(snippets, nextCats);
    if (formOpen) {
      setDraftTag(label);
      setDraftColor(addingCat.color);
      flashToast(`已新增并归类到「${label}」`);
    } else {
      setActiveTag(label);
      flashToast(`已新增分类「${label}」`);
    }
    setAddingCat(null);
  };

  const handleExportMarkdown = () => {
    if (snippets.length === 0) {
      flashToast("暂无片段可导出");
      return;
    }
    const groups = new Map<string, SnippetItem[]>();
    for (const item of snippets) {
      const cat = item.category || "未分类";
      const arr = groups.get(cat) || [];
      arr.push(item);
      groups.set(cat, arr);
    }
    const lines: string[] = [
      `# FlowNote 常用片段与剪贴板`,
      ``,
      `> 导出时间：${new Date().toLocaleString("zh-CN")} · 共 ${snippets.length} 条（隐私遮罩项已自动脱敏）`,
      ``
    ];
    for (const [cat, items] of groups.entries()) {
      lines.push(`## ${cat}（${items.length}）`, ``);
      for (const item of items) {
        const heading = item.title ? `### ${item.pinned ? "📌 " : ""}${item.title}` : `### ${item.pinned ? "📌 " : ""}未命名片段`;
        lines.push(heading);
        if (item.masked) {
          lines.push(`> *（已开启隐私遮罩，导出已自动脱敏）*`, ``);
        } else if (item.content.includes("\n")) {
          lines.push("```text", item.content, "```", ``);
        } else {
          lines.push(`\`${item.content}\``, ``);
        }
      }
    }
    exportMarkdownFile("FlowNote-常用片段库", lines.join("\n"));
    flashToast("已导出 Markdown ✓");
  };

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (standalone) return;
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

  const handleToggleExpand = () => {
    if (standalone) {
      void toggleMaximizeWindow("snippets");
    } else {
      setExpandedPanel((v) => !v);
    }
  };

  const handleHeaderNativeMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!standalone) return;
    if (e.button !== 0 || e.detail !== 1) return;
    if ((e.target as HTMLElement | null)?.closest("button, input, textarea, a")) return;
    void getCurrentWindow().startDragging().catch(() => {});
  };

  const handleNativeResizeMouseDown = (
    e: React.MouseEvent<HTMLDivElement>,
    dir: "North" | "South" | "East" | "West" | "NorthWest" | "NorthEast" | "SouthWest" | "SouthEast"
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    void startNativeResize(dir).catch(() => {});
  };

  const panelNode = (
    <div
      ref={panelRef}
      data-fn-snippet-panel="true"
      onMouseDown={standalone ? undefined : (e) => e.stopPropagation()}
      className={
        standalone
          ? `relative w-screen h-screen flex flex-col overflow-hidden font-ui text-xs border ${isMaximized ? "rounded-none" : "rounded-2xl"}`
          : `fixed z-[92] ${
              expandedPanel ? "w-[36rem] h-[42rem]" : "w-[23.25rem] h-[32rem]"
            } max-w-[calc(100vw-16px)] max-h-[88vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden font-ui text-xs transition-[width,height] duration-150`
      }
      style={
        standalone
          ? {
              backgroundColor: bgIsLight ? "rgba(252, 250, 245, 0.985)" : "rgba(24, 27, 33, 0.985)",
              color: bgIsLight ? "#22252a" : "#eceff4",
              borderColor: hexToRgba(accentColor, 0.36)
            }
          : {
              left: `${pos.left}px`,
              top: `${pos.top}px`,
              backgroundColor: bgIsLight ? "rgba(252, 250, 245, 0.96)" : "rgba(24, 27, 33, 0.96)",
              color: bgIsLight ? "#22252a" : "#eceff4",
              borderColor: hexToRgba(accentColor, 0.36),
              backdropFilter: "blur(18px)",
              WebkitBackdropFilter: "blur(18px)"
            }
      }
    >
      {/* 8-way Native Resize Handles for standalone window */}
      {standalone && isTauriRuntime() && !isMaximized && (
        <>
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "North")} className="absolute top-0 left-3 right-3 h-1.5 z-50 cursor-ns-resize" />
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "South")} className="absolute bottom-0 left-3 right-3 h-1.5 z-50 cursor-ns-resize" />
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "West")} className="absolute top-3 bottom-3 left-0 w-1.5 z-50 cursor-ew-resize" />
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "East")} className="absolute top-3 bottom-3 right-0 w-1.5 z-50 cursor-ew-resize" />
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "NorthWest")} className="absolute top-0 left-0 w-3.5 h-3.5 z-50 cursor-nwse-resize" />
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "NorthEast")} className="absolute top-0 right-0 w-3.5 h-3.5 z-50 cursor-nesw-resize" />
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "SouthWest")} className="absolute bottom-0 left-0 w-3.5 h-3.5 z-50 cursor-nesw-resize" />
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "SouthEast")} className="absolute bottom-0 right-0 w-3.5 h-3.5 z-50 cursor-nwse-resize" />
        </>
      )}

      {/* Draggable Header (native OS cross-monitor drag in standalone Tauri window) */}
      <div
        data-tauri-drag-region={standalone ? true : undefined}
        onMouseDown={handleHeaderNativeMouseDown}
        onPointerDown={startDrag}
        onDoubleClick={handleToggleExpand}
        title={standalone ? "按住标题栏可跨屏自由拖动 · 双击放大/还原" : "按住标题栏可自由拖动 · 双击放大/还原"}
        className={`px-3 py-2 border-b flex items-center justify-between gap-2 shrink-0 select-none ${
          standalone ? "cursor-move" : dragging ? "cursor-grabbing" : "cursor-grab"
        }`}
        style={{
          borderColor: bgIsLight ? "rgba(0,0,0,0.09)" : "rgba(255,255,255,0.1)",
          backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.1 : 0.16)
        }}
      >
        <div
          data-tauri-drag-region={standalone ? true : undefined}
          className="flex items-center gap-1.5 min-w-0 flex-1"
        >
          <span data-tauri-drag-region={standalone ? true : undefined} className="opacity-45 text-[0.625rem]">⋮⋮</span>
          <span data-tauri-drag-region={standalone ? true : undefined} className="font-semibold text-[0.75rem] truncate">📋 常用片段与剪贴板</span>
          <span data-tauri-drag-region={standalone ? true : undefined} className="text-[0.625rem] opacity-60 tabular-nums">({snippets.length})</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {toast && (
            <span
              className="text-[0.625rem] px-1.5 py-0.5 rounded-full font-medium whitespace-nowrap"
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
            onClick={handleExportMarkdown}
            title="按分类导出为 Markdown 文件（隐私遮罩项自动脱敏）"
            className="px-1.5 py-0.5 rounded text-[0.625rem] border border-current/15 opacity-75 hover:opacity-100 hover:bg-current/10 cursor-pointer whitespace-nowrap"
          >
            导出.md
          </button>
          <button
            type="button"
            onClick={openNewForm}
            className="px-2 py-0.5 rounded-md text-[0.65625rem] font-semibold text-white cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: accentColor }}
          >
            + 新建
          </button>
          {standalone && (
            <button
              type="button"
              onClick={() => void minimizeWindow("snippets")}
              title="最小化到任务栏"
              className="px-1.5 py-0.5 rounded opacity-65 hover:opacity-100 hover:bg-current/10 cursor-pointer"
            >
              —
            </button>
          )}
          <button
            type="button"
            onClick={handleToggleExpand}
            title={(standalone ? isMaximized : expandedPanel) ? "还原窗口大小" : "一键放大窗口"}
            className="px-1.5 py-0.5 rounded opacity-65 hover:opacity-100 hover:bg-current/10 cursor-pointer"
          >
            {(standalone ? isMaximized : expandedPanel) ? "⤡" : "⤢"}
          </button>
          <button
            type="button"
            onClick={() => {
              setPinnedPanel((v) => {
                const next = !v;
                flashToast(standalone ? (next ? "已开启窗口置顶" : "已取消窗口置顶") : next ? "已钉住面板" : "已取消钉住");
                return next;
              });
            }}
            title={
              standalone
                ? pinnedPanel
                  ? "当前已置顶（点击取消置顶，改为普通窗口）"
                  : "当前未置顶（点击开启窗口置顶）"
                : pinnedPanel
                  ? "已钉住面板（Esc 不关闭）"
                  : "钉住面板，方便连续复制粘贴"
            }
            className={`px-1.5 py-0.5 rounded text-[0.65625rem] border cursor-pointer transition-colors ${
              pinnedPanel ? "font-semibold" : "border-transparent opacity-60 hover:opacity-100"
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
            onClick={() => {
              if (standalone) void closeSnippetsWindow();
              else onClose();
            }}
            title="关闭 (Alt+Shift+C)"
            className="px-1.5 py-0.5 rounded opacity-65 hover:opacity-100 hover:bg-current/10 cursor-pointer"
          >
            ✕
          </button>
        </div>
      </div>

      {persistenceNotice && (
        <div role="alert" data-fn-snippet-conflict="true" className="mx-2 my-1 p-2 shrink-0 min-w-0 max-h-[45vh] flex flex-col rounded-lg border border-amber-400 bg-amber-50 text-amber-950 text-[0.6875rem]">
          <div className="font-semibold">保存冲突：原记录未覆盖</div>
          <p className="mt-1 min-h-0 overflow-y-auto select-text" style={{overflowWrap:"anywhere"}}>{persistenceNotice.path ? "待处理副本："+persistenceNotice.path : "未建立恢复副本；请保留当前窗口并复制未保存内容。"}</p>
          <div className="shrink-0 mt-1 flex flex-wrap gap-1 justify-end bg-amber-50">
            {persistenceNotice.path && <button type="button" className="px-2 py-1 rounded border border-amber-400" onClick={()=>void copyTextToClipboard(persistenceNotice.path)}>复制副本路径</button>}
            <button type="button" className="px-2 py-1 rounded border border-amber-400" onClick={()=>setPersistenceNotice(null)}>知道了</button>
          </div>
        </div>
      )}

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
            placeholder="搜索路径、命令、Prompt 或标签…"
            className="flex-1 min-w-0 px-2.5 py-1 rounded-lg border border-current/15 bg-transparent text-[0.71875rem] outline-none focus:border-current/35"
          />
          <button
            type="button"
            onClick={() => {
              setSeqMode((v) => !v);
              setSeqIndex(0);
            }}
            title="开启连续复制模式：按列表顺序逐条复制（适合连续粘贴多条登录/提交命令）"
            className={`px-2 py-1 rounded-lg border text-[0.65625rem] cursor-pointer shrink-0 transition-colors whitespace-nowrap ${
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

        {/* Tag Filter Pills (Drag to reorder · Click to auto-classify while editing · Right-click to edit) */}
        <div
          ref={catStripRef}
          className="flex items-center gap-1 overflow-x-auto fn-hscroll pb-0.5 select-none"
        >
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
            const isEditingTarget = formOpen && draftTag.trim() === t.label;
            const isDraggingThis = itemDrag?.active && itemDrag.kind === "cat" && itemDrag.id === t.label;
            const dropPos = itemDrop?.kind === "cat" && itemDrop.targetId === t.label ? itemDrop.position : null;
            const highlighted = formOpen ? isEditingTarget : active;
            return (
              <button
                key={t.label}
                type="button"
                data-snip-cat-label={t.label}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  const next = {
                    kind: "cat" as const,
                    id: t.label,
                    label: t.label,
                    color: t.color,
                    startX: e.clientX,
                    startY: e.clientY,
                    x: e.clientX,
                    y: e.clientY,
                    active: false
                  };
                  itemDragRef.current = next;
                  setItemDrag(next);
                }}
                onClick={() => {
                  if (Date.now() - justDraggedAtRef.current < 260) return;
                  if (formOpen) {
                    setDraftTag(t.label);
                    setDraftColor(t.color);
                    flashToast(`已归类到「${t.label}」`);
                    return;
                  }
                  setActiveTag(active ? "all" : t.label);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setCatMenu({
                    label: t.label,
                    color: t.color,
                    x: Math.min(e.clientX, window.innerWidth - 190),
                    y: Math.min(e.clientY, window.innerHeight - 160)
                  });
                }}
                title={
                  formOpen
                    ? `点击自动归类到「${t.label}」· 按住左右拖动可排序`
                    : "左键筛选 · 按住左右拖动排序 · 右键自定义名称/颜色或删除分类"
                }
                className={`relative inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[0.625rem] shrink-0 cursor-pointer transition-opacity ${
                  highlighted ? "font-semibold" : "border-current/15 opacity-75 hover:opacity-100"
                } ${isDraggingThis ? "opacity-35" : ""}`}
                style={
                  highlighted
                    ? { borderColor: t.color, backgroundColor: hexToRgba(t.color, 0.2) }
                    : undefined
                }
              >
                {dropPos === "before" && (
                  <span
                    className="pointer-events-none absolute -left-1 top-0.5 bottom-0.5 w-0.5 rounded-full"
                    style={{ backgroundColor: accentColor }}
                  />
                )}
                {dropPos === "after" && (
                  <span
                    className="pointer-events-none absolute -right-1 top-0.5 bottom-0.5 w-0.5 rounded-full"
                    style={{ backgroundColor: accentColor }}
                  />
                )}
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                <span>{t.label}</span>
                {isEditingTarget && <span className="text-[0.5625rem] leading-none">✓</span>}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setAddingCat({ label: "", color: TAG_COLOR_SWATCHES[0] })}
            title="新建自定义分类"
            className="px-2 py-0.5 rounded-full border border-dashed border-current/25 text-[0.625rem] shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
          >
            + 分类
          </button>
        </div>

        {/* Inline rename category bar */}
        {renamingCat && (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-current/15 text-[0.65625rem]">
            <span className="opacity-65 shrink-0">重命名：</span>
            <input
              autoFocus
              type="text"
              value={renamingCat.newLabel}
              onChange={(e) => setRenamingCat({ ...renamingCat, newLabel: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleConfirmRenameCategory();
                if (e.key === "Escape") setRenamingCat(null);
              }}
              className="flex-1 min-w-0 px-1.5 py-0.5 rounded border border-current/20 bg-transparent outline-none"
            />
            <button
              type="button"
              onClick={handleConfirmRenameCategory}
              className="px-2 py-0.5 rounded text-white font-semibold cursor-pointer"
              style={{ backgroundColor: accentColor }}
            >
              确定
            </button>
            <button
              type="button"
              onClick={() => setRenamingCat(null)}
              className="px-1.5 py-0.5 rounded opacity-65 hover:opacity-100 cursor-pointer"
            >
              取消
            </button>
          </div>
        )}

        {/* Inline add category bar */}
        {addingCat && (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-current/15 text-[0.65625rem] flex-wrap">
            <input
              autoFocus
              type="text"
              value={addingCat.label}
              onChange={(e) => setAddingCat({ ...addingCat, label: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleConfirmAddCategory();
                if (e.key === "Escape") setAddingCat(null);
              }}
              placeholder="输入新分类名称…"
              className="flex-1 min-w-[7rem] px-1.5 py-0.5 rounded border border-current/20 bg-transparent outline-none"
            />
            <div className="flex items-center gap-1">
              {TAG_COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setAddingCat({ ...addingCat, color: c })}
                  className={`w-3 h-3 rounded-full cursor-pointer ${
                    addingCat.color === c ? "scale-125 ring-2 ring-current/40" : "opacity-75"
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={handleConfirmAddCategory}
              className="px-2 py-0.5 rounded text-white font-semibold cursor-pointer"
              style={{ backgroundColor: accentColor }}
            >
              添加
            </button>
          </div>
        )}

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
          <div className="flex items-center justify-between gap-2 text-[0.6875rem] font-semibold">
            <div className="flex items-center gap-2 min-w-0">
              <span className="shrink-0">{editingId ? "编辑常用片段" : "新建常用片段"}</span>
              <span
                className="text-[0.59375rem] font-normal px-1.5 py-0.5 rounded-full truncate"
                style={{
                  backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.12 : 0.2),
                  color: bgIsLight ? accentColor : "#f0f4f8"
                }}
              >
                点上方分类标签即可自动归类
              </span>
            </div>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="opacity-60 hover:opacity-100 cursor-pointer text-[0.65625rem] shrink-0"
            >
              取消
            </button>
          </div>
          <input
            type="text"
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            placeholder="标题备注（可选，如：常用 Prompt / 超算登录命令）"
            className="w-full px-2 py-1 rounded-md border border-current/18 bg-transparent text-[0.71875rem] outline-none focus:border-current/40"
          />
          <textarea
            ref={draftTextareaRef}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                handleSaveForm();
              }
            }}
            rows={standalone && isMaximized ? 7 : 4}
            placeholder="直接输入或粘贴常用 Prompt、命令、路径、脚本或回复模板（Ctrl+Enter 快捷保存）…"
            className="w-full px-2 py-1.5 rounded-md border border-current/18 bg-transparent text-[0.71875rem] font-mono-code outline-none focus:border-current/40 resize-y fine-scroll"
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
                ? "还没有保存常用片段，把常用的 Prompt、集群路径、Slurm 脚本或回复存进来，点击即复制或一键插入当前光标处。"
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
            const isDraggingThisCard = itemDrag?.active && itemDrag.kind === "card" && itemDrag.id === item.id;
            const cardDropPos = itemDrop?.kind === "card" && itemDrop.targetId === item.id ? itemDrop.position : null;

            return (
              <div
                key={item.id}
                data-snip-card-id={item.id}
                data-snip-card-pinned={item.pinned ? "1" : "0"}
                onPointerDown={(e) => {
                  if (item.pinned || e.button !== 0) return;
                  const target = e.target as HTMLElement | null;
                  if (target?.closest("button, input, textarea, a")) return;
                  const next = {
                    kind: "card" as const,
                    id: item.id,
                    label: item.title || item.content.split("\n")[0].slice(0, 26),
                    color: tagColor,
                    startX: e.clientX,
                    startY: e.clientY,
                    x: e.clientX,
                    y: e.clientY,
                    active: false
                  };
                  itemDragRef.current = next;
                  setItemDrag(next);
                }}
                onClick={() => {
                  if (Date.now() - justDraggedAtRef.current < 260) return;
                  void handleCopyItem(item, seqMode);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  openEditForm(item);
                }}
                title={
                  item.pinned
                    ? "单击复制 · 双击编辑（置顶片段固定在顶部）"
                    : "单击复制 · 双击编辑 · 按住上下拖动排序"
                }
                className={`relative group rounded-xl border p-2 cursor-pointer transition-all hover:shadow-sm ${
                  isDraggingThisCard ? "opacity-35" : ""
                }`}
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
                {cardDropPos === "before" && (
                  <div
                    className="pointer-events-none absolute left-2 right-2 -top-1 h-0.5 rounded-full"
                    style={{ backgroundColor: accentColor }}
                  />
                )}
                {cardDropPos === "after" && (
                  <div
                    className="pointer-events-none absolute left-2 right-2 -bottom-1 h-0.5 rounded-full"
                    style={{ backgroundColor: accentColor }}
                  />
                )}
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
                    {(standalone || onInsertText) && (
                      <button
                        type="button"
                        onClick={() => void handleInsertItem(item)}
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
        <span>单击复制 · 双击编辑 · 拖动排序 · 右键分类改名改色</span>
        <span>.flownote/snippets.json</span>
      </div>

      {/* Category Right-Click Context Menu */}
      {catMenu && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed z-[120] w-44 rounded-xl border shadow-xl p-1.5 text-[0.6875rem] space-y-1 font-ui"
          style={{
            left: `${catMenu.x}px`,
            top: `${catMenu.y}px`,
            backgroundColor: bgIsLight ? "rgba(255,253,248,0.98)" : "rgba(26,30,38,0.98)",
            borderColor: hexToRgba(accentColor, 0.35),
            color: bgIsLight ? "#222" : "#eee"
          }}
        >
          <div className="px-2 py-0.5 text-[0.625rem] opacity-55 truncate">分类：{catMenu.label}</div>
          <button
            type="button"
            onClick={() => {
              setRenamingCat({ oldLabel: catMenu.label, newLabel: catMenu.label });
              setCatMenu(null);
            }}
            className="w-full text-left px-2 py-1 rounded-md hover:bg-current/10 cursor-pointer"
          >
            ✎ 重命名分类
          </button>
          <div className="px-2 py-1">
            <div className="text-[0.59375rem] opacity-60 mb-1">标签颜色</div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {TAG_COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => handleRecolorCategory(catMenu.label, c)}
                  className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                    catMenu.color === c ? "scale-125 ring-2 ring-current/40" : "hover:scale-110"
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
          <div className="border-t border-current/10 my-0.5" />
          <button
            type="button"
            onClick={() => handleDeleteCategory(catMenu.label)}
            className="w-full text-left px-2 py-1 rounded-md text-red-500 hover:bg-red-500/12 cursor-pointer"
          >
            🗑 删除分类
          </button>
        </div>
      )}

      {/* Floating drag ghost for category pill or snippet card */}
      {itemDrag?.active &&
        createPortal(
          <div
            className="fixed z-[140] pointer-events-none inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border shadow-xl text-[0.6875rem] font-semibold font-ui max-w-[16rem]"
            style={{
              left: `${itemDrag.x + 12}px`,
              top: `${itemDrag.y + 10}px`,
              backgroundColor: bgIsLight ? "rgba(255,253,248,0.96)" : "rgba(26,30,38,0.96)",
              borderColor: itemDrag.color || accentColor,
              color: bgIsLight ? "#222" : "#eee"
            }}
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: itemDrag.color || accentColor }}
            />
            <span className="truncate">{itemDrag.label}</span>
          </div>,
          document.body
        )}
    </div>
  );

  if (standalone) return panelNode;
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
