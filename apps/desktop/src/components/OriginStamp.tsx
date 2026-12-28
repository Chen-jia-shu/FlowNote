import React from "react";
import type { OriginStampStyle } from "../types";
import { WEEKDAYS_SHORT, parseYMD, shortMD } from "../utils";

export const ORIGIN_STAMP_STYLES: Array<{
  id: OriginStampStyle;
  label: string;
  desc: string;
}> = [
  { id: "stamp-postmark", label: "来源时间戳", desc: "from 11.23 周一 14:30" }
];

const POSTMARK_UNIFIED_FONT =
  '"Times New Roman", "Microsoft YaHei UI", "PingFang SC", "Segoe UI", sans-serif';

function parseOriginDisplay(origin: string, targetYmd?: string): {
  shortText: string;
  tooltip: string;
} {
  const m = (origin || "").trim().match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})$/);
  if (!m) {
    return { shortText: origin, tooltip: `from ${origin}` };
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
    tooltip: `from ${ymd.replace(/-/g, ".")} ${wd} ${hhmm}${gapHint}`
  };
}

interface OriginStampProps {
  styleType?: OriginStampStyle;
  origin: string;
  targetYmd?: string;
  bgIsLight: boolean;
  onDismiss?: () => void;
}

export const OriginStamp: React.FC<OriginStampProps> = ({
  origin,
  targetYmd,
  bgIsLight,
  onDismiss
}) => {
  const { shortText, tooltip } = parseOriginDisplay(origin, targetYmd);

  const ink = bgIsLight ? "#85623d" : "#cfb890";
  const softBg = bgIsLight ? "rgba(133, 98, 61, 0.08)" : "rgba(207, 184, 144, 0.12)";
  const borderCol = bgIsLight ? "rgba(133, 98, 61, 0.38)" : "rgba(207, 184, 144, 0.40)";

  return (
    <span
      title={tooltip}
      className="group/origin inline-flex items-center gap-1 px-2 h-[19px] rounded-full select-none shrink-0"
      style={{
        color: ink,
        backgroundColor: softBg,
        border: `1px dashed ${borderCol}`,
        fontFamily: "var(--fn-font-ui, inherit)",
        fontSize: "10.5px",
        lineHeight: 1,
        fontVariantNumeric: "tabular-nums"
      }}
    >
      <span className="leading-none">from {shortText}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          title="移除"
          className="hidden group-hover/origin:inline-flex items-center justify-center w-3 h-3 rounded-full hover:bg-current/15 cursor-pointer text-[9px] leading-none ml-0.5"
        >
          ✕
        </button>
      )}
    </span>
  );
};
