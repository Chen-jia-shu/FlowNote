import React from "react";
import type { OriginStampStyle } from "../types";
import { WEEKDAYS_SHORT, parseYMD, shortMD } from "../utils";

export const ORIGIN_STAMP_STYLES: Array<{
  id: OriginStampStyle;
  label: string;
  desc: string;
}> = [
  { id: "stamp-seal", label: "书画边款印", desc: "双细线金石框" },
  { id: "stamp-postmark", label: "手账虚线邮戳", desc: "轻盈胶囊戳" }
];

/**
 * Single-font-metric stacks so CJK characters and ASCII numerals share
 * one identical baseline and cap-height (razor-level horizontal alignment).
 */
const SEAL_UNIFIED_FONT = '"SimSun", "Songti SC", "STSong", "Noto Serif SC", serif';
const POSTMARK_UNIFIED_FONT = '"Microsoft YaHei UI", "PingFang SC", "Segoe UI", sans-serif';

function parseOriginDisplay(origin: string, targetYmd?: string): {
  shortText: string;
  tooltip: string;
} {
  const m = (origin || "").trim().match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})$/);
  if (!m) {
    return { shortText: origin, tooltip: `原拟于 ${origin}` };
  }
  const ymd = m[1];
  const hhmm = m[2];
  const wd = WEEKDAYS_SHORT[parseYMD(ymd).getDay()];
  const md = shortMD(ymd);

  let gapHint = "";
  if (targetYmd && /^\d{4}-\d{2}-\d{2}$/.test(targetYmd)) {
    const diffDays = Math.round(
      (parseYMD(targetYmd).getTime() - parseYMD(ymd).getTime()) / 86400000
    );
    if (diffDays > 0) gapHint = `（早于当前日期 ${diffDays} 天拟定）`;
    else if (diffDays < 0) gapHint = `（来自 ${Math.abs(diffDays)} 天后）`;
  }

  return {
    shortText: `${md} ${wd} ${hhmm}`,
    tooltip: `原拟于 ${ymd.replace(/-/g, ".")} ${wd} ${hhmm}${gapHint}`
  };
}

interface OriginStampProps {
  styleType: OriginStampStyle;
  origin: string;
  targetYmd?: string;
  bgIsLight: boolean;
  onDismiss?: () => void;
}

export const OriginStamp: React.FC<OriginStampProps> = ({
  styleType,
  origin,
  targetYmd,
  bgIsLight,
  onDismiss
}) => {
  const { shortText, tooltip } = parseOriginDisplay(origin, targetYmd);

  // Calm warm bronze / ink tone that pairs cleanly with both jade/cinnabar seals and paper/dark themes
  const ink = bgIsLight ? "#85623d" : "#cfb890";
  const softBg = bgIsLight ? "rgba(133, 98, 61, 0.08)" : "rgba(207, 184, 144, 0.12)";
  const borderCol = bgIsLight ? "rgba(133, 98, 61, 0.38)" : "rgba(207, 184, 144, 0.40)";
  const innerLine = bgIsLight ? "rgba(133, 98, 61, 0.22)" : "rgba(207, 184, 144, 0.24)";

  if (styleType === "stamp-postmark") {
    return (
      <span
        title={tooltip}
        className="group/origin inline-flex items-center gap-1 px-2 h-[19px] rounded-full select-none shrink-0"
        style={{
          color: ink,
          backgroundColor: softBg,
          border: `1px dashed ${borderCol}`,
          fontFamily: POSTMARK_UNIFIED_FONT,
          fontSize: "10.5px",
          lineHeight: 1,
          fontVariantNumeric: "tabular-nums"
        }}
      >
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" className="shrink-0 opacity-80">
          <path
            d="M2.2 3.2V6.4C2.2 7.2 2.8 7.8 3.6 7.8H9.5M7.3 5.6L9.6 7.8L7.3 10"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="leading-none">{shortText}</span>
        {onDismiss && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDismiss();
            }}
            title="移除此来源印戳"
            className="hidden group-hover/origin:inline-flex items-center justify-center w-3 h-3 rounded-full hover:bg-current/15 cursor-pointer text-[9px] leading-none ml-0.5"
          >
            ✕
          </button>
        )}
      </span>
    );
  }

  // Style 01: 书画边款印戳 (double hairline Chinese marginalia seal, unified single-font baseline)
  return (
    <span
      title={tooltip}
      className="group/origin inline-flex items-center gap-1 px-1.5 h-[19px] rounded-[3px] select-none shrink-0"
      style={{
        color: ink,
        backgroundColor: softBg,
        border: `1px solid ${borderCol}`,
        boxShadow: `inset 0 0 0 1.5px transparent, inset 0 0 0 2px ${innerLine}`,
        fontFamily: SEAL_UNIFIED_FONT,
        fontSize: "10.5px",
        lineHeight: 1,
        fontVariantNumeric: "tabular-nums"
      }}
    >
      <span className="font-bold leading-none">原</span>
      <span className="opacity-45 leading-none">·</span>
      <span className="leading-none tracking-[0.01em]">{shortText}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          title="移除此来源印戳"
          className="hidden group-hover/origin:inline-flex items-center justify-center w-3 h-3 rounded-full hover:bg-current/15 cursor-pointer text-[9px] leading-none ml-0.5"
        >
          ✕
        </button>
      )}
    </span>
  );
};
