import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { resolveGridDropBeforeId, type GridCardRect } from "../layoutHarmonyUtils";

export interface CategoryTarget { categoryId: string; beforeId: string | null }

/** Do not use HTML5 drag/drop: the Windows Tauri WebView intercepts those events. */
export function useCategoryDrag(onMove: (taskId: string, target: CategoryTarget) => void) {
  const viewport = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<{ id: string; title: string } | null>(null);
  const [target, setTarget] = useState<CategoryTarget | null>(null);
  const finish = useRef<(() => void) | null>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const suppressClickUntil = useRef(0);
  useEffect(() => () => finish.current?.(), []);

  const start = (e: ReactPointerEvent<HTMLElement>, id: string, title: string, handle: boolean) => {
    if (e.button !== 0 || !e.isPrimary || (!handle && e.pointerType !== "mouse")) return;
    finish.current?.();
    const board = viewport.current;
    if (!board) return;
    const origin = e.currentTarget;
    const pid = e.pointerId;
    const startX = e.clientX, startY = e.clientY;
    let x = startX, y = startY, active = false, frame = 0;
    let lastTarget: CategoryTarget | null = null;
    const hit = (): CategoryTarget | null => {
      const node = document.elementFromPoint(x, y);
      const lane = node?.closest<HTMLElement>("[data-category-lane]");
      if (!lane || !board.contains(lane)) return null;
      const cards = lane.querySelectorAll<HTMLElement>("[data-task-card]");
      const rects: GridCardRect[] = [];
      for (const card of cards) {
        const cardId = card.dataset.taskCard;
        if (!cardId || cardId === id) continue;
        const rect = card.getBoundingClientRect();
        rects.push({
          id: cardId,
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom
        });
      }
      const beforeId = resolveGridDropBeforeId(rects, x, y);
      return { categoryId: lane.dataset.categoryLane!, beforeId };
    };
    const edgeSpeed = (v: number, lo: number, hi: number, zone: number) => {
      if (v < lo - 12 || v > hi + 12) return 0;
      if (v < lo + zone) return -Math.ceil(14 * Math.min(1, (lo + zone - v) / zone));
      if (v > hi - zone) return Math.ceil(14 * Math.min(1, (v - hi + zone) / zone));
      return 0;
    };
    const update = () => {
      const r = board.getBoundingClientRect();
      if (y >= r.top && y <= r.bottom) board.scrollLeft += edgeSpeed(x, r.left, r.right, Math.min(40, r.width / 5));
      const lane = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-category-lane]");
      const body = lane?.querySelector<HTMLElement>("[data-category-body]");
      if (body && lane && board.contains(lane)) {
        const b = body.getBoundingClientRect();
        body.scrollTop += edgeSpeed(y, b.top, b.bottom, Math.min(36, b.height / 4));
      }
      const t = hit();
      if (lastTarget?.categoryId !== t?.categoryId || lastTarget?.beforeId !== t?.beforeId) {
        lastTarget = t; setTarget(t);
      }
      if (ghost.current) {
        ghost.current.style.left = Math.max(4, Math.min(window.innerWidth - ghost.current.offsetWidth - 4, x + 12)) + "px";
        ghost.current.style.top = Math.max(4, Math.min(window.innerHeight - 40, y + 14)) + "px";
      }
      frame = requestAnimationFrame(update);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      x = ev.clientX; y = ev.clientY;
      if (!active && Math.hypot(x - startX, y - startY) < 5) return;
      if (!active) {
        active = true;
        try { origin.setPointerCapture(pid); } catch { /* global handlers still work */ }
        setDragging({ id, title });
        update();
      }
      ev.preventDefault();
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", stop);
      window.removeEventListener("keydown", key);
      origin.removeEventListener("lostpointercapture", stop);
      cancelAnimationFrame(frame);
      if (active) {
        suppressClickUntil.current = performance.now() + 300;
        setTarget(null); setDragging(null);
      }
      if (origin.hasPointerCapture(pid)) origin.releasePointerCapture(pid);
      finish.current = null;
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      x = ev.clientX; y = ev.clientY;
      const t = active ? hit() : null; // derive destination on release, never from a stale hover.
      stop();
      if (t) onMoveRef.current(id, t);
    };
    const cancel = (ev: PointerEvent) => { if (ev.pointerId === pid) stop(); };
    const key = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.preventDefault(); stop(); } };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", stop);
    window.addEventListener("keydown", key);
    origin.addEventListener("lostpointercapture", stop);
    finish.current = stop;
  };
  return { viewport, ghost, dragging, target, start, suppressClickUntil };
}
