import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { hexToRgba } from "../utils";

export interface ContextMenuItem {
  id: string;
  label?: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  divider?: boolean;
  /** When set, clicking once asks for lightweight inline confirmation inside the menu */
  confirmLabel?: string;
  onClick?: () => void;
}

interface ContextMenuProps {
  x: number;
  y: number;
  header?: string;
  items: ContextMenuItem[];
  accentColor: string;
  bgIsLight: boolean;
  onClose: () => void;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({
  x,
  y,
  header,
  items,
  accentColor,
  bgIsLight,
  onClose
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  // Keep menu strictly inside viewport bounds
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const place=()=>{
      const rect=el.getBoundingClientRect(),pad=8;
      const next={left:Math.min(Math.max(pad,x),Math.max(pad,window.innerWidth-rect.width-pad)),
        top:Math.min(Math.max(pad,y),Math.max(pad,window.innerHeight-rect.height-pad))};
      setPos(prev=>prev.left===next.left&&prev.top===next.top?prev:next);
    };
    place();
    const observer=new ResizeObserver(place);observer.observe(el);
    window.addEventListener("resize",place);
    return()=>{observer.disconnect();window.removeEventListener("resize",place);};
  }, [x,y,items.length,confirmingId]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    const onWindowBlur = () => onClose();
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [onClose]);

  const surfaceBg = bgIsLight ? "rgba(252, 250, 245, 0.98)" : "rgba(28, 31, 37, 0.98)";
  const borderColor = bgIsLight ? "rgba(0,0,0,0.14)" : "rgba(255,255,255,0.16)";
  const textColor = bgIsLight ? "#1e2022" : "#eceef0";

  return createPortal(
    <div
      ref={menuRef}
      data-context-menu="true"
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed z-[120] min-w-[min(10.5rem,calc(100vw-16px))] max-w-[min(16.25rem,calc(100vw-16px))] max-h-[calc(100vh-16px)] overflow-y-auto fine-scroll rounded-xl py-1.5 px-1 font-ui text-[0.71875rem] select-none backdrop-blur-md"
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        backgroundColor: surfaceBg,
        color: textColor,
        border: `1px solid ${borderColor}`,
        boxShadow: bgIsLight
          ? "0 10px 28px rgba(0,0,0,0.16), 0 2px 6px rgba(0,0,0,0.06)"
          : "0 12px 32px rgba(0,0,0,0.55), 0 2px 8px rgba(0,0,0,0.3)"
      }}
    >
      {header && (
        <div
          className="px-2.5 py-1 text-[0.65625rem] font-medium opacity-55 truncate border-b mb-1"
          style={{ borderColor: bgIsLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.08)" }}
        >
          {header}
        </div>
      )}

      {items.map((item) => {
        if (item.divider) {
          return (
            <div
              key={item.id}
              className="my-1 mx-1.5 h-px"
              style={{
                backgroundColor: bgIsLight ? "rgba(0,0,0,0.09)" : "rgba(255,255,255,0.1)"
              }}
            />
          );
        }

        if (confirmingId === item.id && item.confirmLabel) {
          return (
            <div
              key={item.id}
              className="px-2 py-1.5 rounded-lg space-y-1.5"
              style={{
                backgroundColor: bgIsLight ? "rgba(220,38,38,0.08)" : "rgba(239,68,68,0.16)",
                border: "1px solid rgba(239,68,68,0.3)"
              }}
            >
              <div className="text-[0.6875rem] font-medium text-red-500 leading-snug">
                {item.confirmLabel}
              </div>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmingId(null)}
                  className="px-2 py-0.5 rounded text-[0.65625rem] border border-current/20 opacity-75 hover:opacity-100 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    item.onClick?.();
                    onClose();
                  }}
                  className="px-2 py-0.5 rounded text-[0.65625rem] bg-red-500 text-white font-medium hover:bg-red-600 cursor-pointer"
                >
                  确定删除
                </button>
              </div>
            </div>
          );
        }

        return (
          <button
            key={item.id}
            type="button"
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return;
              if (item.confirmLabel) {
                setConfirmingId(item.id);
                return;
              }
              item.onClick?.();
              onClose();
            }}
            className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-3 transition-colors ${
              item.disabled
                ? "opacity-35 cursor-not-allowed"
                : item.danger
                  ? "text-red-500 hover:bg-red-500/12 cursor-pointer font-medium"
                  : "cursor-pointer"
            }`}
            onMouseEnter={(e) => {
              if (!item.disabled && !item.danger) {
                e.currentTarget.style.backgroundColor = hexToRgba(
                  accentColor,
                  bgIsLight ? 0.14 : 0.22
                );
              }
            }}
            onMouseLeave={(e) => {
              if (!item.disabled && !item.danger) {
                e.currentTarget.style.backgroundColor = "";
              }
            }}
          >
            <span className="truncate">{item.label}</span>
            {item.hint && <span className="text-[0.625rem] opacity-55 shrink-0">{item.hint}</span>}
          </button>
        );
      })}
    </div>,document.body
  );
};
