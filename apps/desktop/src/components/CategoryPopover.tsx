import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export function CategoryPopover({ anchor, label, bg, ink, onClose, children }: {
  anchor: HTMLElement; label: string; bg: string; ink: string; onClose: () => void; children: React.ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [pos, setPos] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const place = () => {
      if (!anchor.isConnected) { closeRef.current(); return; }
      if (!panel.current) return;
      const r = anchor.getBoundingClientRect(), d = panel.current.getBoundingClientRect();
      setPos({
        left: Math.max(6, Math.min(window.innerWidth - d.width - 6, r.left)),
        top: Math.max(6, Math.min(window.innerHeight - d.height - 6,
          r.bottom + d.height + 10 > window.innerHeight && r.top >= d.height + 6 ? r.top - d.height - 5 : r.bottom + 5))
      });
    };
    place();
    const obs = new ResizeObserver(place);
    if (panel.current) obs.observe(panel.current);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { obs.disconnect(); window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [anchor]);
  useEffect(() => {
    const prev = anchor;
    panel.current?.querySelector<HTMLElement>("button:not(:disabled),input")?.focus({ preventScroll: true });
    const out = (e: PointerEvent) => {
      if (!panel.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) closeRef.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); closeRef.current(); }
      if (e.key === "Tab") {
        const items = panel.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input, [tabindex='0']");
        if (!items?.length) return;
        if (e.shiftKey && document.activeElement === items[0]) { e.preventDefault(); items[items.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === items[items.length - 1]) { e.preventDefault(); items[0].focus(); }
      }
    };
    document.addEventListener("pointerdown", out, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", out, true);
      document.removeEventListener("keydown", key, true);
      if (prev.isConnected) prev.focus({ preventScroll: true });
    };
  }, [anchor]);
  return createPortal(<div className="tf-category-pop font-ui" role="dialog" aria-label={label} ref={panel} style={{ ...pos, background: bg, color: ink }}>
    <div className="tf-pop-heading"><strong>{label}</strong><button type="button" onClick={onClose} aria-label="关闭菜单">×</button></div>
    {children}
  </div>, document.body);
}
