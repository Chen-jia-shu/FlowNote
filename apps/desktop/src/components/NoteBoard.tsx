import React, { useState, useRef, useEffect, useLayoutEffect } from "react";
import {
  archiveCard,
  addCard,
  bodyOf,
  cards,
  cardTitle,
  clearArchivedCards,
  deleteCard,
  descendantIds,
  duplicateCard,
  editCard,
  ensureSummary,
  layout,
  PRIMARY,
  restoreBoardSnapshot,
  snapshotBoard,
  stableCardToneIndex,
  SUMMARY,
  resolveLink,
  snippet,
  validParent,
  reparentCard,
  type BoardSnapshot,
  type Card,
  type Point
} from "../noteBoard";
import { summaryText } from "../noteSummary";
import { nowProjectStamp } from "../projectUtils";
import { exportMarkdownFile } from "../exportNoteUtils";
import { stripHtml, uid } from "../utils";
import type { ProjectTask } from "../types";
import type { SearchJump } from "../searchNavigation";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import "./noteBoard.css";

export type NoteBoardCardMeta = {
  title: string;
  exportTitle: string;
  isPrimary: boolean;
  isSummary: boolean;
};

type Props = {
  project: ProjectTask;
  projects: ProjectTask[];
  accent: string;
  light: boolean;
  update: (fn: (prev: ProjectTask) => ProjectTask) => void;
  showSummary: number;
  jump?: SearchJump | null;
  onLine?: (project: string, line: string) => void;
  focus: boolean;
  exitFocus: () => void;
  stageExpanded?: boolean;
  onEditingChange?: (cardId: string | null) => void;
  children: (
    id: string,
    value: string,
    save: (body: string) => void,
    meta: NoteBoardCardMeta
  ) => React.ReactNode;
};

const W = 288;
const H = 184;
const tones = ["#bf6843", "#408778", "#bf8c36", "#6382ad", "#9971a1"];

type Camera = Point & { k: number };
type Drag = { pointer: number; id: string; start: Point; from: Point; scale: number; pos?: Point };
type MenuState = { cardId: string; x: number; y: number };
type PendingAction = { mode: "archive" | "delete"; cardId: string };
type UndoToast = { label: string; snapshot: BoardSnapshot; restoreSelectId?: string };

const origin: Camera = { x: 0, y: 0, k: 1 };
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

function center(list: Point[], w: number, h: number): Camera {
  if (!list.length) return origin;
  const xs = list.map((pt) => pt.x);
  const ys = list.map((pt) => pt.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const dx = Math.max(...xs) - x + W;
  const dy = Math.max(...ys) - y + H;
  const k = clamp(Math.min((w - 46) / dx, (h - 96) / dy), 0.12, 1);
  return { x: (w - dx * k) / 2 - x * k, y: (h - dy * k) / 2 - y * k - 6, k };
}

function buildExportTitle(project: ProjectTask, card: Card): string {
  const title = cardTitle(project, card);
  if (card.id === PRIMARY && !card.title.trim()) return project.title || title;
  return project.title ? `${project.title} - ${title}` : title;
}

export function NoteBoard({
  project: p,
  projects,
  accent,
  light,
  update,
  jump,
  showSummary,
  onLine,
  focus,
  exitFocus,
  stageExpanded = false,
  onEditingChange,
  children
}: Props) {
  const map = cards(p);
  const all = Object.values(map);
  const live = all.filter((n) => !n.archived);
  const archived = all.filter((n) => n.archived);

  const [id, select] = useState("");
  const [tree, setTree] = useState(false);
  const [reading, setReading] = useState(false);
  const [bin, setBin] = useState(false);
  const [query, search] = useState("");
  const [picker, setPicker] = useState(false);
  const [filter, setFilter] = useState("");
  const [fold, setFold] = useState<string[]>([]);
  const [cam, setCam] = useState<Camera | null>(null);
  const [auto, setAuto] = useState<Camera>(origin);
  const [undoMoves, setUndoMoves] = useState<Array<{ id: string; pos: Point }>>([]);
  const [moving, move] = useState<(Point & { id: string }) | null>(null);

  const [relation,setRelation] = useState<{project:string;id:string;old?:string} | null>(null);
  const [nextParent,setNextParent] = useState("");
  const relationDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dlg=relationDialog.current;
    if (relation?.project===p.id && dlg && !dlg.open) dlg.showModal();
    return () => { if (dlg?.open) dlg.close(); };
  }, [relation,p.id]);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [confirmBinDeleteId, setConfirmBinDeleteId] = useState<string | null>(null);
  const [confirmClearBin, setConfirmClearBin] = useState(false);
  const [undoToast, setUndoToast] = useState<UndoToast | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const drag = useRef<Drag | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const undoTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const current = map[id] as Card | undefined;
  const editing = !!id && !!current && !current.archived;

  useEffect(() => {
    onEditingChange?.(editing ? id : null);
  }, [editing, id, onEditingChange]);

  useEffect(() => {
    return () => {
      onEditingChange?.(null);
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, [onEditingChange]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 2200);
  };

  const pushUndoToast = (label: string, snapshot: BoardSnapshot, restoreSelectId?: string) => {
    setUndoToast({ label, snapshot, restoreSelectId });
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => setUndoToast(null), 9000);
  };

  const visible = live.filter((n) => {
    for (let parent = n.parent; parent && map[parent] && !map[parent].archived; parent = map[parent].parent) {
      if (fold.includes(parent)) return false;
    }
    return true;
  });

  const grid = tree || reading ? layout(visible) : {};
  const pos = (n: Card): Point => (moving?.id === n.id ? moving : grid[n.id] || n);
  const camera = cam || auto;
  const list = [p, ...projects.filter((a) => a.id !== p.id)];
  const label = p.kind === "topic" ? "课题笔记" : "任务笔记";
  const style = {
    "--nb-accent": accent,
    "--nb-paper": light ? "#fffdf8" : "#302f2e",
    "--nb-bg": light ? "#faf6ee" : "#242322",
    "--nb-ink": light ? "#382f29" : "#f2eae2"
  } as React.CSSProperties;

  function change(key: string, patch: Partial<Card>, text = false) {
    update((prev) => (prev.id === p.id ? editCard(prev, key, patch, text ? nowProjectStamp() : undefined) : prev));
  }

  function open(key: string) {
    select(key);
    setPicker(false);
    setPendingAction(null);
    setMenu(null);
    search("");
    setBin(false);
    requestAnimationFrame(() => root.current?.scrollIntoView({ block: "nearest" }));
  }

  function back() {
    exitFocus();
    select("");
    setPicker(false);
    setPendingAction(null);
    setMenu(null);
    requestAnimationFrame(() => root.current?.scrollIntoView({ block: "nearest" }));
  }

  function performArchive(cardId: string, includeChildren = false) {
    const target = map[cardId];
    if (!target) return;
    const snap = snapshotBoard(p);
    const title = cardTitle(p, target);
    update((prev) =>
      prev.id === p.id ? archiveCard(prev, cardId, { includeChildren, stamp: nowProjectStamp() }) : prev
    );
    setPendingAction(null);
    setMenu(null);
    if (id === cardId || (includeChildren && descendantIds(map, cardId, false).includes(id))) {
      back();
    }
    pushUndoToast(
      includeChildren ? `已归档「${title}」及子笔记` : `已归档「${title}」`,
      snap,
      id === cardId ? cardId : undefined
    );
  }

  function performDelete(cardId: string, includeChildren = false) {
    const target = map[cardId];
    if (!target) return;
    const snap = snapshotBoard(p);
    const title = cardTitle(p, target);
    update((prev) =>
      prev.id === p.id ? deleteCard(prev, cardId, { includeChildren, stamp: nowProjectStamp() }) : prev
    );
    setPendingAction(null);
    setConfirmBinDeleteId(null);
    setMenu(null);
    if (id === cardId || (includeChildren && descendantIds(map, cardId, true).includes(id))) {
      back();
    }
    pushUndoToast(
      includeChildren ? `已删除「${title}」及子笔记` : `已删除「${title}」`,
      snap,
      id === cardId ? cardId : undefined
    );
  }

  function performClearArchive() {
    if (!archived.length) return;
    const snap = snapshotBoard(p);
    const count = archived.length;
    update((prev) => (prev.id === p.id ? clearArchivedCards(prev, nowProjectStamp()) : prev));
    setConfirmClearBin(false);
    setConfirmBinDeleteId(null);
    setBin(false);
    pushUndoToast(`已清空归档（${count} 篇）`, snap);
  }

  function requestArchive(cardId: string) {
    const childCount = descendantIds(map, cardId, false).length;
    if (childCount > 0) {
      setPendingAction({ mode: "archive", cardId });
      setMenu(null);
      return;
    }
    performArchive(cardId, false);
  }

  function requestDelete(cardId: string, forceBanner = false) {
    const childCount = descendantIds(map, cardId, false).length;
    if (forceBanner || childCount > 0 || cardId === PRIMARY || cardId === SUMMARY) {
      setPendingAction({ mode: "delete", cardId });
      setMenu(null);
      return;
    }
    performDelete(cardId, false);
  }

  function handleDuplicate(cardId: string) {
    const src = map[cardId];
    if (!src) return;
    const newId = "n" + uid() + uid();
    update((prev) =>
      prev.id === p.id
        ? duplicateCard(prev, cardId, {
            newId,
            x: src.x + 34,
            y: src.y + 34,
            stamp: nowProjectStamp()
          })
        : prev
    );
    setMenu(null);
    showNotice(`已复制「${cardTitle(p, src)}」✓`);
  }

  function beginRename(card: Card) {
    setMenu(null);
    setRenamingId(card.id);
    setRenameDraft(card.title || "");
  }

  function commitRename() {
    if (!renamingId) return;
    const target = map[renamingId];
    const nextTitle = renameDraft.trim();
    setRenamingId(null);
    if (!target || target.id === SUMMARY) return;
    if (nextTitle !== target.title) {
      change(target.id, { title: nextTitle }, true);
      showNotice("已更新标题 ✓");
    }
  }

  function applyUndoToast() {
    if (!undoToast) return;
    const snap = undoToast.snapshot;
    setUndoToast(null);
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    update((prev) => (prev.id === p.id ? restoreBoardSnapshot(prev, snap, nowProjectStamp()) : prev));
    showNotice("已撤销操作 ✓");
  }

  useEffect(() => {
    if (jump?.hit.kind === "project-note") {
      const target = jump.hit.cardId || PRIMARY;
      if (map[target] && !map[target].archived) open(target);
    }
  }, [jump?.seq]);

  useEffect(() => {
    if (id && !editing) back();
  }, [id, editing]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      if (el.clientWidth < 10 || el.clientHeight < 10) return;
      setAuto(center(visible.map(pos), el.clientWidth, el.clientHeight));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [
    editing,
    reading,
    tree,
    stageExpanded,
    visible.map((n) => [n.id, n.parent, n.x, n.y].join(",")).join("|")
  ]);

  const lastSummary = useRef(0);
  useEffect(() => {
    if (showSummary > 0 && lastSummary.current !== showSummary) {
      lastSummary.current = showSummary;
      open(SUMMARY);
    }
  }, [showSummary]);

  function summarize() {
    if (!map[SUMMARY]) {
      update((prev) => (prev.id === p.id ? ensureSummary(prev) : prev));
    }
    setReading(false);
    setFold([]);
    open(SUMMARY);
  }

  function create(parent?: Card, at?: Point) {
    const first = !map.main;
    const key = first ? PRIMARY : "n" + uid() + uid();
    let x = at?.x ?? parent?.x ?? 0;
    let y = at?.y ?? (parent ? parent.y + H + 64 : 0);
    if (!at) {
      let i = 0;
      while (live.some((n) => Math.abs(n.x - x) < W + 16 && Math.abs(n.y - y) < H + 18)) {
        i++;
        x = (parent?.x || 0) + (i % 3) * (W + 34);
        y = (parent ? parent.y + H + 64 : 0) + Math.floor(i / 3) * (H + 38);
      }
    }
    const n: Card = {
      id: key,
      title: "",
      x: Math.round(x),
      y: Math.round(y),
      parent: parent?.id,
      ...(first ? {} : { body: "" })
    };
    update((prev) => (prev.id === p.id ? addCard(prev, n) : prev));
    setTree(false);
    setReading(false);
    setFold([]);
    setFilter("");
    open(key);
  }

  function zoom(r: number) {
    const el = box.current;
    if (!el) return;
    const x = el.clientWidth / 2;
    const y = el.clientHeight / 2;
    const k = clamp(camera.k * r, 0.12, 2);
    setCam({ x: x - ((x - camera.x) * k) / camera.k, y: y - ((y - camera.y) * k) / camera.k, k });
  }

  function start(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || drag.current || (e.target as Element).closest("button,input,select")) return;
    setMenu(null);
    const key = (e.target as Element).closest<HTMLElement>("[data-card]")?.dataset.card || "";
    const { x, y } = key ? pos(map[key]) : camera;
    drag.current = { id: key, pointer: e.pointerId, from: { x, y }, start: { x: e.clientX, y: e.clientY }, scale: key ? camera.k : 1 };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function motion(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    const dx = e.clientX - d.start.x;
    const dy = e.clientY - d.start.y;
    if (!d.pos && Math.hypot(dx, dy) < 5) return;
    d.pos = { x: Math.round(d.from.x + dx / d.scale), y: Math.round(d.from.y + dy / d.scale) };
    if (!d.id) setCam({ ...d.pos, k: camera.k });
    else if (!tree) move({ ...d.pos, id: d.id });
  }

  function end(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    drag.current = null;
    move(null);
    if (!d.id || e.type !== "pointerup") return;
    if (!d.pos) open(d.id);
    else if (!tree) {
      setCam(camera);
      setUndoMoves((old) => [...old.slice(-29), { id: d.id, pos: d.from }]);
      change(d.id, d.pos);
    }
  }

  function renderPendingActionBanner() {
    if (!pendingAction) return null;
    const target = map[pendingAction.cardId];
    if (!target) return null;
    const title = cardTitle(p, target);
    const childCount = descendantIds(map, target.id, pendingAction.mode === "delete").length;
    const isDelete = pendingAction.mode === "delete";
    const isPrimary = target.id === PRIMARY;
    const isSummary = target.id === SUMMARY;

    return (
      <div className="nb-confirm-bar" role="alert">
        <span className="nb-confirm-text">
          {isDelete ? (
            isPrimary ? (
              <>确认删除主笔记「{title}」？<strong>将同时清空原课题正文</strong>（可立即撤销）。</>
            ) : isSummary ? (
              <>确认删除总结笔记「{title}」？（需要时可点「总结笔记」重新生成）</>
            ) : childCount > 0 ? (
              <>删除「{title}」：{childCount} 篇子笔记如何处理？</>
            ) : (
              <>确认永久删除「{title}」？（可立即撤销）</>
            )
          ) : (
            <>归档「{title}」：{childCount} 篇子笔记如何处理？</>
          )}
        </span>
        <div className="nb-confirm-actions">
          {childCount > 0 ? (
            <>
              <button
                type="button"
                className={isDelete ? "nb-danger-btn" : "nb-action"}
                onClick={() => (isDelete ? performDelete(target.id, false) : performArchive(target.id, false))}
              >
                {isDelete ? "仅删本篇（保留子笔记）" : "仅归档本篇（保留子笔记）"}
              </button>
              <button
                type="button"
                className={isDelete ? "nb-danger-outline" : ""}
                onClick={() => (isDelete ? performDelete(target.id, true) : performArchive(target.id, true))}
              >
                {isDelete ? `连同 ${childCount} 篇删除` : `连同 ${childCount} 篇归档`}
              </button>
            </>
          ) : (
            <button
              type="button"
              className={isDelete ? "nb-danger-btn" : "nb-action"}
              onClick={() => (isDelete ? performDelete(target.id, false) : performArchive(target.id, false))}
            >
              {isDelete ? "确认删除" : "确认归档"}
            </button>
          )}
          <button type="button" onClick={() => setPendingAction(null)}>
            取消
          </button>
        </div>
      </div>
    );
  }

  function renderUndoAndNoticeBar() {
    if (!undoToast && !notice) return null;
    return (
      <div className="nb-toast-row" role="status">
        {undoToast && (
          <div className="nb-undo-toast">
            <span>{undoToast.label}</span>
            <button type="button" className="nb-undo-btn" onClick={applyUndoToast}>
              撤销
            </button>
            <button type="button" aria-label="关闭提示" onClick={() => setUndoToast(null)}>
              ×
            </button>
          </div>
        )}
        {notice && !undoToast && <div className="nb-undo-toast">{notice}</div>}
      </div>
    );
  }

  function buildCardMenuItems(card: Card): ContextMenuItem[] {
    const title = cardTitle(p, card);
    const body = bodyOf(p, card);
    const hasChildren = descendantIds(map, card.id, false).length > 0;
    const isPrimary = card.id === PRIMARY;
    const isSummary = card.id === SUMMARY;

    const items: ContextMenuItem[] = [
      { id: "open", label: "打开编辑", onClick: () => open(card.id) }
    ];
    if (!isSummary) {
      items.push({ id: "rename", label: "重命名", hint: "F2", onClick: () => beginRename(card) });
    }
    items.push(
      { id:"reparent", label:"调整上级笔记…", onClick:() => {
        setMenu(null); setNextParent(card.parent || ""); setRelation({project:p.id,id:card.id,old:card.parent});
      } },
      { id: "add-child", label: "新建子笔记", onClick: () => create(card) },
      { id: "duplicate", label: "复制为新笔记", onClick: () => handleDuplicate(card.id) },
      {
        id: "copy-md",
        label: "复制正文 Markdown",
        onClick: () => {
          void navigator.clipboard?.writeText(body).then(
            () => showNotice("已复制正文 Markdown ✓"),
            () => showNotice("复制失败，请打开编辑后复制")
          );
        }
      },
      {
        id: "export-md",
        label: "导出此笔记 (.md)",
        onClick: () => {
          exportMarkdownFile(buildExportTitle(p, card), body);
          showNotice(`已导出「${title}」.md ✓`);
        }
      },
      { id: "div-1", divider: true }
    );
    if (card.parent && map[card.parent] && !map[card.parent].archived) {
      items.push({
        id: "detach",
        label: "设为独立笔记",
        hint: "解除上级",
        onClick: () => {
          update(prev=>reparentCard(prev,p.id,card.id,card.parent,undefined,nowProjectStamp()));
          setFold([]);
          showNotice("已设为独立笔记 ✓");
        }
      });
    }
    items.push({
      id: "archive",
      label: "收起到归档",
      hint: hasChildren ? "含子笔记可选" : "可恢复",
      onClick: () => requestArchive(card.id)
    });
    if (isPrimary || isSummary || hasChildren) {
      items.push({
        id: "delete",
        label: "删除此笔记",
        danger: true,
        hint: isPrimary ? "将清空旧正文" : hasChildren ? "含子笔记" : "可重建",
        onClick: () => requestDelete(card.id, true)
      });
    } else {
      items.push({
        id: "delete",
        label: "删除此笔记",
        danger: true,
        confirmLabel: "确认删除（可撤销）",
        onClick: () => performDelete(card.id, false)
      });
    }
    return items;
  }

  if (p.boardRaw !== undefined) {
    return (
      <div role="alert">
        白板信息无法读取，已保留原始数据。请先备份并检查项目文件。
        <pre style={{ whiteSpace: "pre-wrap" }}>{p.notes}</pre>
      </div>
    );
  }

  if (current && editing) {
    const links = current.links || [];
    const q = query.trim().toLowerCase();
    const options = picker
      ? list
          .flatMap((project) =>
            project.lines
              .filter((l) => l.type !== "image")
              .map((row) => ({ project, row, text: stripHtml(row.html) }))
          )
          .filter((o) => o.text && (o.project.title + " " + o.text).toLowerCase().includes(q))
          .slice(0, 80)
      : [];
    const meta: NoteBoardCardMeta = {
      title: cardTitle(p, current),
      exportTitle: buildExportTitle(p, current),
      isPrimary: id === PRIMARY,
      isSummary: id === SUMMARY
    };

    return (
      <div
        ref={root}
        style={style}
        className={focus ? "h-full flex flex-col min-h-0" : ""}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !e.defaultPrevented) {
            if (picker) {
              e.stopPropagation();
              setPicker(false);
            } else if (pendingAction) {
              e.stopPropagation();
              setPendingAction(null);
            }
          }
        }}
      >
        <div className="nb nb-edit" key={id}>
          <div className="nb-bar">
            <button className="nb-action" onClick={back}>
              ← 返回白板
            </button>
            <input
              readOnly={id === SUMMARY}
              aria-label="笔记标题"
              className="nb-name"
              placeholder={id === PRIMARY ? "主笔记 · 可填写标题" : "笔记标题"}
              value={current.title}
              onChange={(e) => change(id, { title: e.target.value }, true)}
            />
            <select
              aria-label="上级笔记"
              value={current.parent || ""}
              onChange={(e) => {
                const parent=e.target.value || undefined;
                update(prev=>reparentCard(prev,p.id,id,current.parent,parent,nowProjectStamp()));
                setFold([]);
              }}
            >
              <option value="">独立笔记</option>
              {all
                .filter((n) => (!n.archived || n.id === current.parent) && validParent(map, id, n.id))
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    上级 · {cardTitle(p, n)}
                  </option>
                ))}
            </select>
            <button onClick={() => create(current)}>＋ 子笔记</button>
            <button aria-pressed={picker} onClick={() => setPicker(!picker)}>
              关联待办 {links.length || ""}
            </button>
            <button onClick={() => handleDuplicate(id)} title="复制当前笔记为新卡片">
              复制
            </button>
          </div>
          {renderPendingActionBanner()}
          {renderUndoAndNoticeBar()}
          {id === SUMMARY && (
            <SummaryPanel
              project={p}
              list={list}
              onOpen={open}
              append={(text) =>
                change(id, { body: current.body ? current.body.trimEnd() + "\n\n" + text : text }, true)
              }
            />
          )}
          {!!links.length && (
            <div className="nb-bar nb-links-bar">
              {links.map((l, i) => {
                const target = resolveLink(list, l);
                return (
                  <span key={i} className="nb-link-chip">
                    <button
                      disabled={!target || !onLine}
                      onClick={() => {
                        if (target) {
                          back();
                          onLine?.(target.project.id, target.row.id);
                        }
                      }}
                    >
                      {target ? "↗ " + target.project.title + " / " + stripHtml(target.row.html).slice(0, 34) : "待办暂不可用"}
                    </button>
                    <button
                      title="取消关联，不会删除原待办"
                      onClick={() => change(id, { links: links.filter((_, j) => j !== i) })}
                    >
                      ×
                    </button>
                  </span>
                );
              })}
            </div>
          )}
          {picker && (
            <div className="nb-picker">
              <input
                autoFocus
                placeholder="搜索长任务或待办…"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {!options.length && <div>未找到匹配项</div>}
              {options.map((o) => {
                const i = links.findIndex((l) => l.line === o.row.id && l.project === o.project.id);
                return (
                  <button
                    key={o.project.id + ":" + o.row.id}
                    aria-pressed={i >= 0}
                    onClick={() =>
                      change(id, {
                        links:
                          i >= 0
                            ? links.filter((_, j) => j !== i)
                            : [...links, { project: o.project.id, line: o.row.id }]
                      })
                    }
                  >
                    {i >= 0 ? "✓ " : "＋ "}
                    {o.project.title} / {o.text}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <React.Fragment key={id + "-editor"}>
          {children(id, bodyOf(p, current), (body) => change(id, { body }, true), meta)}
        </React.Fragment>
        {/* Note-level lifecycle footer (replaces misleading topic/project delete bar while editing a single note) */}
        <div className="nb nb-note-footer" data-nb-note-footer="true">
          <button
            type="button"
            className="nb-footer-btn"
            onClick={() => requestArchive(id)}
          >
            收起此笔记到归档
          </button>
          <button
            type="button"
            className="nb-footer-btn nb-footer-danger"
            onClick={() => requestDelete(id, true)}
          >
            删除此笔记
          </button>
        </div>
      </div>
    );
  }

  const order = [...visible].sort(
    (a, b) => (grid[a.id]?.y || 0) - (grid[b.id]?.y || 0) || (grid[a.id]?.x || 0) - (grid[b.id]?.x || 0)
  );
  const q = filter.trim().toLowerCase();
  const menuCard = menu ? map[menu.cardId] : undefined;

  return (
    <div
      className="nb"
      ref={root}
      style={style}
      data-note-board={p.id}
      data-stage-expanded={stageExpanded ? "true" : undefined}
    >
      <div className="nb-bar">
        <strong>{label}</strong>
        <small>{live.length} 篇</small>
        <input
          type="search"
          value={filter}
          placeholder="查找这面墙…"
          onChange={(e) => setFilter(e.target.value)}
        />
        <span style={{ flex: 1 }} />
        {archived.length > 0 && (
          <button aria-pressed={bin} onClick={() => setBin(!bin)}>
            归档 {archived.length}
          </button>
        )}
        <button aria-pressed={!reading} onClick={() => setReading(false)}>
          ▦ 自由白板
        </button>
        <button
          aria-pressed={reading}
          onClick={() => {
            setReading(true);
            setFold([]);
          }}
        >
          连读
        </button>
        <button title="汇总本页大纲、进展、随记与各篇笔记" onClick={summarize}>
          ≡ 总结笔记
        </button>
        <button className="nb-action" onClick={() => create()}>
          ＋ 新笔记
        </button>
      </div>

      {renderPendingActionBanner()}
      {renderUndoAndNoticeBar()}

      {bin && (
        <div className="nb-picker nb-archive-bin" data-nb-archive-bin="true">
          <div className="nb-bin-head">
            <span>已归档笔记（{archived.length} 篇）</span>
            {archived.length > 0 &&
              (!confirmClearBin ? (
                <button type="button" className="nb-footer-danger" onClick={() => setConfirmClearBin(true)}>
                  清空归档
                </button>
              ) : (
                <span className="nb-inline-confirm">
                  <span>确认彻底清空？</span>
                  <button type="button" className="nb-danger-btn" onClick={performClearArchive}>
                    确定清空
                  </button>
                  <button type="button" onClick={() => setConfirmClearBin(false)}>
                    取消
                  </button>
                </span>
              ))}
          </div>
          {!archived.length && <div className="nb-bin-empty">暂无归档笔记</div>}
          {archived.map((n) => (
            <div key={n.id} className="nb-bin-row">
              <span className="nb-bin-title">
                {cardTitle(p, n)}
                {n.id === PRIMARY && <em className="nb-bin-tag">主笔记</em>}
                {n.id === SUMMARY && <em className="nb-bin-tag">总结笔记</em>}
              </span>
              <span className="nb-bin-actions">
                <button
                  type="button"
                  onClick={() => {
                    change(n.id, { archived: false });
                    setFold([]);
                    if (archived.length <= 1) setBin(false);
                    showNotice(`已恢复「${cardTitle(p, n)}」✓`);
                  }}
                >
                  恢复
                </button>
                {confirmBinDeleteId === n.id ? (
                  <>
                    <button type="button" className="nb-danger-btn" onClick={() => performDelete(n.id, false)}>
                      彻底删除
                    </button>
                    <button type="button" onClick={() => setConfirmBinDeleteId(null)}>
                      取消
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="nb-footer-danger"
                    onClick={() => setConfirmBinDeleteId(n.id)}
                  >
                    彻底删除
                  </button>
                )}
              </span>
            </div>
          ))}
        </div>
      )}

      {q && (
        <div className="nb-picker">
          {live
            .filter((n) => (cardTitle(p, n) + " " + bodyOf(p, n)).toLowerCase().includes(q))
            .map((n) => (
              <button
                key={n.id}
                onClick={() => {
                  setFilter("");
                  open(n.id);
                }}
              >
                {cardTitle(p, n)}
              </button>
            ))}
          <small>仅搜索本白板 · 清空搜索返回</small>
        </div>
      )}

      {reading ? (
        <div className="nb-read">
          {order.map((n) => {
            const body = bodyOf(p, n);
            return (
              <section key={n.id}>
                <div className="nb-read-head">
                  <button className="nb-read-title" onClick={() => open(n.id)}>
                    {cardTitle(p, n)}　↗ 编辑
                  </button>
                  <span className="nb-read-actions">
                    <button type="button" onClick={() => requestArchive(n.id)}>
                      归档
                    </button>
                    <button type="button" className="nb-footer-danger" onClick={() => requestDelete(n.id, true)}>
                      删除
                    </button>
                  </span>
                </div>
                {body.trim() ? (
                  <pre>{body}</pre>
                ) : (
                  <div className="nb-read-empty">（暂无正文，点击「编辑」开始书写）</div>
                )}
              </section>
            );
          })}
          {!live.length && "还没有笔记"}
        </div>
      ) : (
        <div
          className="nb-canvas"
          ref={box}
          onPointerDown={start}
          onPointerMove={motion}
          onPointerUp={end}
          onPointerCancel={end}
          onLostPointerCapture={end}
          onDoubleClick={(e) => {
            if (tree || (e.target as Element).closest("button,[data-card],input")) return;
            const r = e.currentTarget.getBoundingClientRect();
            create(undefined, {
              x: (e.clientX - r.left - camera.x) / camera.k - W / 2,
              y: (e.clientY - r.top - camera.y) / camera.k - H / 2
            });
          }}
          style={{ backgroundPosition: camera.x + "px " + camera.y + "px" }}
        >
          <span className="nb-tip">
            {tree
              ? "树形预览 · 返回后保留手摆位置"
              : "拖动卡片摆放 · 双击空白处新建 · 点卡片编辑 · 右键卡片更多操作"}
          </span>
          {!live.length && (
            <button className="nb-blank" onClick={() => create()}>
              ＋　写第一篇笔记
            </button>
          )}
          <div
            className="nb-world"
            style={{ transform: "translate(" + camera.x + "px," + camera.y + "px) scale(" + camera.k + ")" }}
          >
            <svg width="1" height="1" style={{ overflow: "visible", position: "absolute", pointerEvents: "none" }}>
              {visible.map((n) => {
                const parent = n.parent && map[n.parent];
                if (!parent || parent.archived) return null;
                const a = pos(parent);
                const b = pos(n);
                const x = a.x + W / 2;
                const y = a.y + H;
                const z = b.x + W / 2;
                const m = (y + b.y) / 2;
                return (
                  <path
                    key={n.id}
                    d={`M${x},${y} C${x},${m} ${z},${m} ${z},${b.y}`}
                    fill="none"
                    stroke={accent}
                    strokeWidth={2}
                    opacity={0.56}
                  />
                );
              })}
            </svg>
            {visible.map((n) => {
              const a = pos(n);
              const kids = live.filter((t) => t.parent === n.id);
              const text = snippet(bodyOf(p, n));
              const isRenaming = renamingId === n.id;
              const tone = tones[stableCardToneIndex(n.id, tones.length)];
              return (
                <article
                  className="nb-card"
                  key={n.id}
                  data-card={n.id}
                  tabIndex={0}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMenu({ cardId: n.id, x: e.clientX, y: e.clientY });
                  }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (["Enter", " "].includes(e.key)) {
                      e.preventDefault();
                      open(n.id);
                    } else if (e.key === "F2" && n.id !== SUMMARY) {
                      e.preventDefault();
                      beginRename(n);
                    } else if (e.key === "Delete") {
                      e.preventDefault();
                      requestDelete(n.id, true);
                    }
                  }}
                  style={
                    {
                      left: a.x,
                      top: a.y,
                      width: W,
                      height: H,
                      "--tone": tone,
                      zIndex: moving?.id === n.id ? 2 : 1
                    } as React.CSSProperties
                  }
                >
                  <div className="nb-meta">
                    <span>
                      {n.id === SUMMARY
                        ? "自动概览 · 手写总结"
                        : n.id === PRIMARY
                          ? "主笔记"
                          : n.parent && map[n.parent] && !map[n.parent].archived
                            ? "子笔记"
                            : "独立笔记"}
                    </span>
                    <span className="nb-meta-right">
                      <button
                        type="button"
                        className="nb-card-more"
                        aria-label="更多操作"
                        title="更多操作（右键卡片亦可打开）"
                        onClick={(e) => {
                          e.stopPropagation();
                          const r = e.currentTarget.getBoundingClientRect();
                          setMenu({ cardId: n.id, x: r.left, y: r.bottom + 4 });
                        }}
                      >
                        ⋯
                      </button>
                      <span className="nb-grip" aria-hidden="true">
                        ⠿
                      </span>
                    </span>
                  </div>
                  {isRenaming ? (
                    <input
                      autoFocus
                      className="nb-rename-input"
                      value={renameDraft}
                      aria-label="重命名笔记"
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter") commitRename();
                        if (e.key === "Escape") setRenamingId(null);
                      }}
                    />
                  ) : (
                    <h3>{cardTitle(p, n)}</h3>
                  )}
                  <p>{text || (n.id === SUMMARY ? "查看当前进度、随记和各篇笔记摘要" : "点击开始书写…")}</p>
                  <footer>
                    {kids.length > 0 && (
                      <button
                        onClick={() =>
                          setFold((f) => (f.includes(n.id) ? f.filter((k) => k !== n.id) : [...f, n.id]))
                        }
                      >
                        {fold.includes(n.id) ? "▸" : "▾"} {kids.length} 篇子笔记
                      </button>
                    )}
                    {!!n.links?.length && <button onClick={() => open(n.id)}>↗ {n.links.length} 条待办</button>}
                    <button title="添加子笔记" style={{ marginLeft: "auto" }} onClick={() => create(n)}>
                      ＋
                    </button>
                  </footer>
                </article>
              );
            })}
          </div>
          {!!live.length && (
            <div className="nb-tools">
              <button aria-label="缩小" onClick={() => zoom(0.8)}>
                −
              </button>
              <button title="适应画布" onClick={() => setCam(null)}>
                {Math.round(camera.k * 100)}%　全览
              </button>
              <button aria-label="放大" onClick={() => zoom(1.25)}>
                ＋
              </button>
              <button
                onClick={() => {
                  setCam(null);
                  setTree(!tree);
                }}
              >
                {tree ? "返回手摆" : "按树查看"}
              </button>
              <button
                disabled={tree || !undoMoves.length}
                onClick={() => {
                  const last = undoMoves.at(-1)!;
                  change(last.id, last.pos);
                  setUndoMoves(undoMoves.slice(0, -1));
                  setCam(null);
                }}
              >
                撤销移动
              </button>
            </div>
          )}
        </div>
      )}

      {relation?.project === p.id && (
        <dialog ref={relationDialog} className="nb-parent-dialog" aria-label="调整上级笔记" aria-modal="true"
          onCancel={(e)=>{e.preventDefault();setRelation(null);}}
          onClick={e=>{if(e.target===e.currentTarget)setRelation(null);}}>
          <form method="dialog" onSubmit={e=>{
            e.preventDefault();
            if (!map[relation.id] || map[relation.id].parent!==relation.old) { setRelation(null); showNotice("上级已更改，请重新选择"); return; }
            update(prev=>reparentCard(prev,relation.project,relation.id,relation.old,nextParent || undefined,nowProjectStamp()));
            setFold([]); setRelation(null);
          }}>
            <strong>调整上级笔记</strong>
            <label>{map[relation.id] ? cardTitle(p,map[relation.id]) : "笔记"}<select autoFocus aria-label="选择上级笔记" value={nextParent} onChange={e=>setNextParent(e.target.value)}>
              <option value="">无上级（独立笔记）</option>
              {live.filter(n=>validParent(map,relation.id,n.id)).map(n=><option key={n.id} value={n.id}>{cardTitle(p,n)}</option>)}
            </select></label>
            <div><button type="button" onClick={()=>setRelation(null)}>取消</button>
            <button type="submit" disabled={nextParent===(relation.old || "") || (!!nextParent && (!map[nextParent] || map[nextParent].archived || !validParent(map,relation.id,nextParent)))}>应用</button></div>
          </form>
        </dialog>
      )}
      {menu && menuCard && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          header={cardTitle(p, menuCard)}
          items={buildCardMenuItems(menuCard)}
          accentColor={accent}
          bgIsLight={light}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

function SummaryPanel({
  project,
  list,
  onOpen,
  append
}: {
  project: ProjectTask;
  list: ProjectTask[];
  onOpen: (id: string) => void;
  append: (s: string) => void;
}) {
  const digest = React.useMemo(() => summaryText(project, list), [project, list]);
  const snapshots = project.board?.[SUMMARY]?.body || "";
  return (
    <details className="nb-summary" open>
      <summary>实时概览 · 本地生成，手写总结在下方</summary>
      <div className="nb-read">
        <pre>{digest}</pre>
        <div className="nb-bar">
          {Object.values(cards(project))
            .filter((n) => n.id !== SUMMARY && !n.archived)
            .map((n) => (
              <button key={n.id} onClick={() => onOpen(n.id)}>
                ↗ {cardTitle(project, n)}
              </button>
            ))}
        </div>
      </div>
      <button
        disabled={snapshots.includes(digest)}
        onClick={() => append("## 总结快照 · " + nowProjectStamp() + "\n\n" + digest)}
      >
        {snapshots.includes(digest) ? "本版已写入" : "追加概览到总结正文"}
      </button>
    </details>
  );
}
