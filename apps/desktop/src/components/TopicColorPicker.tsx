import React, { useId } from "react";
import { TOPIC_COLOR_PALETTE } from "../projectUtils";
import { hexToRgba } from "../utils";

const lookup = (hex: string) =>
  TOPIC_COLOR_PALETTE.find((color) => color.hex.toLowerCase() === hex.toLowerCase());

function checkInk(hex: string) {
  // Pick the more legible of white and black for the check printed on the swatch.
  const channels = [1, 3, 5].map((i) => {
    const s = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const luma = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  return (luma + 0.05) / 0.05 > 1.05 / (luma + 0.05) ? "#000" : "#fff";
}

export function TopicColorToggle({ current, expanded, controls, onClick }: {
  current: string; expanded: boolean; controls: string; onClick: () => void;
}) {
  const name = lookup(current)?.label ?? current;
  return (
    <button
      type="button"
      aria-controls={controls}
      aria-expanded={expanded}
      aria-label={`课题配色，当前${name}`}
      title={`更换课题标记颜色（当前：${name}）`}
      onClick={onClick}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-current/25 px-2.5 font-ui text-xs font-medium cursor-pointer hover:bg-current/5 focus-visible:outline-2 focus-visible:outline-offset-2 pointer-coarse:min-h-11"
    >
      <span aria-hidden="true" className="size-3.5 shrink-0 rounded-full ring-1 ring-current/35" style={{ backgroundColor: current }} />
      <span>课题配色</span>
      <svg aria-hidden="true" viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ transform: expanded ? "rotate(180deg)" : undefined }}>
        <path d="m2.5 4.5 3.5 3.5 3.5-3.5" />
      </svg>
    </button>
  );
}

export function TopicColorChoices({ current, onSelect }: {
  current: string; onSelect: (hex: string) => void;
}) {
  const name = useId();
  // Imported files may legitimately use a hex outside our presets. Never
  // coerce those topics to the first swatch just because the picker opened.
  const colors = lookup(current) ? TOPIC_COLOR_PALETTE : [
    { id: "current", label: "当前色", hex: current }, ...TOPIC_COLOR_PALETTE
  ];
  return (
    <fieldset className="@container m-0 min-w-0 border-0 p-0 font-ui">
      <legend className="mb-1.5 px-0 text-xs font-semibold">课题标记颜色</legend>
      <div className="grid grid-cols-2 gap-1 @min-[14.75rem]:grid-cols-3 @min-[20rem]:grid-cols-4 @min-[30rem]:grid-cols-6">
        {colors.map((c) => {
          const active = current.toLowerCase() === c.hex.toLowerCase();
          return (
            <label key={c.id} title={`${c.label} · ${c.hex.toUpperCase()}`} className="relative block min-w-0 cursor-pointer">
              <input
                type="radio" name={name} value={c.hex} checked={active}
                onChange={() => onSelect(c.hex)} className="peer sr-only"
              />
              <span
                className="flex min-h-9 items-center gap-1.5 rounded-md border border-current/15 px-1.5 text-xs leading-none hover:bg-current/5 peer-checked:font-semibold peer-focus-visible:outline-2 peer-focus-visible:outline-current peer-focus-visible:outline-offset-1 pointer-coarse:min-h-11"
                style={active ? { borderColor: "currentColor", backgroundColor: hexToRgba(c.hex, 0.14) } : undefined}
              >
                <span aria-hidden="true" className="grid size-4 shrink-0 place-items-center rounded-full ring-1 ring-current/35" style={{ backgroundColor: c.hex }}>
                  {active && (
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke={checkInk(c.hex)} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m2.2 6.2 2.5 2.6 5.2-5.4" />
                    </svg>
                  )}
                </span>
                <span>{c.label}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
