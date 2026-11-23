import React, { useEffect, useRef, useState } from "react";
import { BG_SWATCHES, HEADER_SWATCHES, TEXT_SWATCHES } from "../themes";
import type { TextSelectionState } from "../inlineFormat";

interface ColorPickerProps {
  headerColor: string;
  bgColor: string;
  textColor: string | null;
  autoTextColor: string;
  selectionState?: TextSelectionState;
  focusTabSignal?: { tab: "header" | "bg" | "text"; seq: number } | null;
  onChangeHeaderColor: (hex: string) => void;
  onChangeBgColor: (hex: string) => void;
  onChangeTextColor: (hex: string | null) => void;
  onApplySelectionColor?: (hex: string | null) => void;
  onClearSelection?: () => void;
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const c = (hex || "#63c76a").replace("#", "");
  const r = (parseInt(c.slice(0, 2), 16) || 0) / 255;
  const g = (parseInt(c.slice(2, 4), 16) || 0) / 255;
  const b = (parseInt(c.slice(4, 6), 16) || 0) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return { h: Math.round(h), s: max === 0 ? 0 : d / max, v: max };
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  const toHex = (n: number) => Math.round((n + m) * 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export const ColorPicker: React.FC<ColorPickerProps> = ({
  headerColor,
  bgColor,
  textColor,
  autoTextColor,
  selectionState,
  focusTabSignal,
  onChangeHeaderColor,
  onChangeBgColor,
  onChangeTextColor,
  onApplySelectionColor,
  onClearSelection
}) => {
  const hasSelection = Boolean(selectionState?.active && onApplySelectionColor);
  const [target, setTarget] = useState<"header" | "bg" | "text">(() =>
    hasSelection ? "text" : "header"
  );
  const prevSelectionActiveRef = useRef(hasSelection);

  // Auto-switch to "字体色" whenever the user newly selects text in the note
  useEffect(() => {
    if (hasSelection && !prevSelectionActiveRef.current) {
      setTarget("text");
    }
    prevSelectionActiveRef.current = hasSelection;
  }, [hasSelection]);

  // Explicit tab focus request (e.g. clicking "更多调色…" from bottom bar)
  useEffect(() => {
    if (focusTabSignal?.tab) {
      setTarget(focusTabSignal.tab);
    }
  }, [focusTabSignal]);

  const activeHex =
    target === "header"
      ? headerColor
      : target === "bg"
        ? bgColor
        : hasSelection
          ? selectionState?.currentColor || textColor || autoTextColor
          : textColor || autoTextColor;

  const [hsv, setHsv] = useState(() => hexToHsv(activeHex));
  const [hexDraft, setHexDraft] = useState(activeHex);
  const draggingRef = useRef(false);
  const padRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setHexDraft(activeHex.toLowerCase());
    if (!draggingRef.current) {
      setHsv(hexToHsv(activeHex));
    }
  }, [activeHex, target]);

  const emitColor = (hex: string) => {
    if (target === "header") {
      onChangeHeaderColor(hex);
    } else if (target === "bg") {
      onChangeBgColor(hex);
    } else if (hasSelection && onApplySelectionColor) {
      onApplySelectionColor(hex);
    } else {
      onChangeTextColor(hex);
    }
  };

  const handleSvPointer = (clientX: number, clientY: number) => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const s = Math.min(Math.max(0, clientX - rect.left), rect.width) / rect.width;
    const v = 1 - Math.min(Math.max(0, clientY - rect.top), rect.height) / rect.height;
    setHsv((prev) => {
      const next = { ...prev, s, v };
      emitColor(hsvToHex(next.h, next.s, next.v));
      return next;
    });
  };

  const startDrag = (ev: React.MouseEvent) => {
    ev.preventDefault();
    draggingRef.current = true;
    handleSvPointer(ev.clientX, ev.clientY);
    const onMove = (e: MouseEvent) => handleSvPointer(e.clientX, e.clientY);
    const onUp = () => {
      draggingRef.current = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const swatches =
    target === "header" ? HEADER_SWATCHES : target === "bg" ? BG_SWATCHES : TEXT_SWATCHES;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-1">
        <span className="text-[11px] text-white/55 font-medium shrink-0">自定义调色盘</span>
        <div className="inline-flex rounded-md p-0.5 bg-white/8 border border-white/10 text-[11px]">
          <button
            type="button"
            onClick={() => setTarget("header")}
            className={`px-1.5 py-0.5 rounded cursor-pointer ${
              target === "header" ? "bg-white/20 text-white font-semibold" : "text-white/60 hover:text-white"
            }`}
          >
            顶栏色
          </button>
          <button
            type="button"
            onClick={() => setTarget("bg")}
            className={`px-1.5 py-0.5 rounded cursor-pointer ${
              target === "bg" ? "bg-white/20 text-white font-semibold" : "text-white/60 hover:text-white"
            }`}
          >
            背景色
          </button>
          <button
            type="button"
            onClick={() => setTarget("text")}
            className={`px-1.5 py-0.5 rounded cursor-pointer flex items-center gap-1 ${
              target === "text" ? "bg-white/20 text-white font-semibold" : "text-white/60 hover:text-white"
            }`}
          >
            <span>字体色</span>
            {hasSelection && <span className="w-1.5 h-1.5 rounded-full bg-[#63c76a]" />}
          </button>
        </div>
      </div>

      {/* Scope indicator for text color: Selected partial text vs Global default */}
      {target === "text" && (
        hasSelection ? (
          <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-md bg-[#63c76a]/15 border border-[#63c76a]/35 text-[11px]">
            <span className="text-[#a8e6ad] truncate" title={`仅修改选中文字：${selectionState?.preview}`}>
              局部改色：“{selectionState?.preview}”
            </span>
            {onClearSelection && (
              <button
                type="button"
                onClick={onClearSelection}
                className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white/80 shrink-0 cursor-pointer"
                title="取消局部选区，改为调整全局默认字色"
              >
                改全局
              </button>
            )}
          </div>
        ) : (
          <div className="text-[10px] text-white/45 leading-snug">
            当前作用于全局默认字色；用鼠标选中便签内任意文字后再调色，即可只改选中部分。
          </div>
        )
      )}

      {/* 2D Saturation / Brightness Pad */}
      <div
        ref={padRef}
        onMouseDown={startDrag}
        className="relative w-full h-24 rounded-lg overflow-hidden cursor-crosshair border border-white/15 select-none"
        style={{ backgroundColor: `hsl(${hsv.h}, 100%, 50%)` }}
      >
        <div className="absolute inset-0" style={{ background: "linear-gradient(to right, #fff, rgba(255,255,255,0))" }} />
        <div className="absolute inset-0" style={{ background: "linear-gradient(to top, #000, rgba(0,0,0,0))" }} />
        <div
          className="absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 border-white shadow-md pointer-events-none"
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: activeHex }}
        />
      </div>

      {/* Rainbow Hue Bar */}
      <input
        type="range"
        min={0}
        max={360}
        value={hsv.h}
        onChange={(e) => {
          const h = Number(e.target.value);
          draggingRef.current = true;
          setHsv((prev) => {
            const next = { ...prev, h };
            emitColor(hsvToHex(next.h, next.s, next.v));
            return next;
          });
          setTimeout(() => { draggingRef.current = false; }, 0);
        }}
        className="w-full h-2.5 rounded-full appearance-none cursor-pointer"
        style={{
          background:
            "linear-gradient(to right,#ff0000 0%,#ffff00 17%,#00ff00 33%,#00ffff 50%,#0000ff 67%,#ff00ff 83%,#ff0000 100%)"
        }}
      />

      {/* Hex Input */}
      <div className="flex items-center gap-2">
        <span className="w-6 h-6 rounded-md border border-white/25 shrink-0" style={{ backgroundColor: activeHex }} />
        <input
          type="text"
          maxLength={7}
          value={hexDraft}
          onChange={(e) => {
            const v = e.target.value;
            setHexDraft(v);
            if (/^#[0-9a-fA-F]{6}$/.test(v.trim())) {
              emitColor(v.trim());
            }
          }}
          className="flex-1 px-2 py-1 rounded-md bg-white/8 border border-white/12 font-mono-code text-xs text-white outline-none focus:border-[#63c76a]"
        />
        {target === "text" && hasSelection && onApplySelectionColor ? (
          <button
            type="button"
            onClick={() => onApplySelectionColor(null)}
            title="清除选中文字的局部颜色，恢复默认字色"
            className="px-1.5 py-0.5 rounded bg-white/12 hover:bg-white/20 text-[11px] text-white/85 cursor-pointer shrink-0"
          >
            还原
          </button>
        ) : target === "text" && textColor ? (
          <button
            type="button"
            onClick={() => onChangeTextColor(null)}
            title="恢复自动适配背景深浅"
            className="px-1.5 py-0.5 rounded bg-white/12 hover:bg-white/20 text-[11px] text-white/85 cursor-pointer shrink-0"
          >
            自动
          </button>
        ) : (
          <span className="text-[11px] text-white/50 shrink-0">
            {target === "header" ? "顶栏" : target === "bg" ? "背景" : "自动"}
          </span>
        )}
      </div>

      {/* Curated Quick Swatches */}
      <div className="flex items-center gap-2 flex-wrap">
        {swatches.map((sw) => (
          <button
            key={sw}
            type="button"
            onClick={() => emitColor(sw)}
            title={sw}
            className={`w-5 h-5 rounded-full border cursor-pointer transition-transform hover:scale-110 ${
              sw.toLowerCase() === activeHex.toLowerCase() ? "ring-2 ring-white border-transparent" : "border-white/30"
            }`}
            style={{ backgroundColor: sw }}
          />
        ))}
      </div>
    </div>
  );
};
