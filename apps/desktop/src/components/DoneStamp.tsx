import React from "react";
import type { DoneStampColor, DoneStampStyle, DoneTimeLayout, OriginStampStyle } from "../types";
import { WEEKDAYS_SHORT, parseYMD, shortMD } from "../utils";

export interface DoneStampColorDef {
  id: DoneStampColor;
  label: string;
  swatch: string;
  light: string;
  lightSoft: string;
  lightBorder: string;
  lightInner: string;
  dark: string;
  darkSoft: string;
  darkBorder: string;
  darkInner: string;
}

export const DONE_STAMP_COLORS: DoneStampColorDef[] = [
  {
    id: "jade",
    label: "翠玉青绿",
    swatch: "#2d7d53",
    light: "#2d7d53",
    lightSoft: "rgba(45, 125, 83, 0.10)",
    lightBorder: "rgba(45, 125, 83, 0.42)",
    lightInner: "rgba(45, 125, 83, 0.22)",
    dark: "#5cc982",
    darkSoft: "rgba(92, 201, 130, 0.16)",
    darkBorder: "rgba(92, 201, 130, 0.45)",
    darkInner: "rgba(92, 201, 130, 0.24)"
  },
  {
    id: "pine",
    label: "松烟石绿",
    swatch: "#356859",
    light: "#356859",
    lightSoft: "rgba(53, 104, 89, 0.11)",
    lightBorder: "rgba(53, 104, 89, 0.42)",
    lightInner: "rgba(53, 104, 89, 0.22)",
    dark: "#6eb89f",
    darkSoft: "rgba(110, 184, 159, 0.16)",
    darkBorder: "rgba(110, 184, 159, 0.45)",
    darkInner: "rgba(110, 184, 159, 0.24)"
  },
  {
    id: "cinnabar",
    label: "国画朱砂",
    swatch: "#b33b2e",
    light: "#b33b2e",
    lightSoft: "rgba(179, 59, 46, 0.09)",
    lightBorder: "rgba(179, 59, 46, 0.40)",
    lightInner: "rgba(179, 59, 46, 0.20)",
    dark: "#e06658",
    darkSoft: "rgba(224, 102, 88, 0.16)",
    darkBorder: "rgba(224, 102, 88, 0.44)",
    darkInner: "rgba(224, 102, 88, 0.24)"
  }
];

export const DONE_STAMP_STYLES: Array<{
  id: DoneStampStyle;
  label: string;
  tag: string;
}> = [
  { id: "seal-rect", label: "引首章", tag: "已完成" },
  { id: "seal-oval", label: "腰圆章", tag: "已毕" },
  { id: "seal-check", label: "金石勾", tag: "笔锋印" }
];

export const DONE_TIME_LAYOUTS: Array<{
  id: DoneTimeLayout;
  label: string;
  desc: string;
}> = [
  { id: "subline", label: "下方时间轴", desc: "方案三 · 不挤正文" },
  { id: "merged", label: "印章合体", desc: "方案二 · 刻入印框" }
];

/** Single-font-metric stacks so CJK glyphs and ASCII numerals sit on ONE horizontal baseline */
const SEAL_UNIFIED_FONT = '"SimSun", "Songti SC", "STSong", "Noto Serif SC", serif';
const POSTMARK_UNIFIED_FONT = '"Microsoft YaHei UI", "PingFang SC", "Segoe UI", sans-serif';

function parseDoneTimeDisplay(
  doneAt: string,
  dayYmd?: string
): { compactMerged: string; fullSubline: string; tooltip: string } {
  const m = (doneAt || "").trim().match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})$/);
  if (!m) {
    return { compactMerged: doneAt, fullSubline: doneAt, tooltip: `完成于 ${doneAt}` };
  }
  const ymd = m[1];
  const hhmm = m[2];
  const wd = WEEKDAYS_SHORT[parseYMD(ymd).getDay()];
  const md = shortMD(ymd);

  const sameDay = Boolean(dayYmd && dayYmd === ymd);
  let gapHint = "";
  if (dayYmd && /^\d{4}-\d{2}-\d{2}$/.test(dayYmd) && dayYmd !== ymd) {
    const diffDays = Math.round((parseYMD(ymd).getTime() - parseYMD(dayYmd).getTime()) / 86400000);
    if (diffDays > 0) gapHint = `（延后 ${diffDays} 天完成）`;
    else if (diffDays < 0) gapHint = `（提前 ${Math.abs(diffDays)} 天完成）`;
  }

  return {
    compactMerged: sameDay ? hhmm : `${md} ${hhmm}`,
    fullSubline: `${md} ${wd} ${hhmm}`,
    tooltip: `完成于 ${ymd.replace(/-/g, ".")} ${wd} ${hhmm}${gapHint}`
  };
}

/**
 * Shared SVG displacement filter for subtle hand-carved Chinese stone seal edges.
 * Render ONCE per window root so every stamp shares the same filter ID cleanly.
 */
export const DoneStampFilterDefs: React.FC = () => (
  <svg width="0" height="0" aria-hidden="true" className="absolute pointer-events-none">
    <defs>
      <filter id="flownote-seal-carve" x="-6%" y="-6%" width="112%" height="112%">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" result="noise" seed="7" />
        <feDisplacementMap in="SourceGraphic" in2="noise" scale="0.7" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </defs>
  </svg>
);

interface DoneStampProps {
  styleType: DoneStampStyle;
  colorKey: DoneStampColor;
  bgIsLight: boolean;
  doneAt?: string;
  dayYmd?: string;
  layout?: DoneTimeLayout;
  animate?: boolean;
}

export const DoneStamp: React.FC<DoneStampProps> = ({
  styleType,
  colorKey,
  bgIsLight,
  doneAt,
  dayYmd,
  layout = "subline",
  animate = true
}) => {
  const palette = DONE_STAMP_COLORS.find((c) => c.id === colorKey) || DONE_STAMP_COLORS[0];
  const color = bgIsLight ? palette.light : palette.dark;
  const softFill = bgIsLight ? palette.lightSoft : palette.darkSoft;
  const borderCol = bgIsLight ? palette.lightBorder : palette.darkBorder;
  const innerLine = bgIsLight ? palette.lightInner : palette.darkInner;
  const animClass = animate ? "seal-stamp-pop" : "";
  const timeInfo = doneAt ? parseDoneTimeDisplay(doneAt, dayYmd) : null;

  // Option 2 (merged): integrate completion timestamp cleanly inside the seal frame
  if (layout === "merged" && timeInfo) {
    const isOval = styleType === "seal-oval";
    const headText = styleType === "seal-oval" ? "已毕" : styleType === "seal-check" ? "✓" : "已完成";
    return (
      <span
        title={timeInfo.tooltip}
        className={`inline-flex items-center gap-1 px-1.5 h-[19px] select-none shrink-0 ${animClass}`}
        style={{
          color,
          backgroundColor: softFill,
          border: `1px solid ${borderCol}`,
          borderRadius: isOval ? "999px" : "3px",
          boxShadow: `inset 0 0 0 1.5px transparent, inset 0 0 0 2px ${innerLine}`,
          fontFamily: SEAL_UNIFIED_FONT,
          fontSize: "10.5px",
          lineHeight: 1,
          fontVariantNumeric: "tabular-nums"
        }}
      >
        <span className="font-bold leading-none">{headText}</span>
        <span className="opacity-45 leading-none">·</span>
        <span className="leading-none">{timeInfo.compactMerged}</span>
      </span>
    );
  }

  // Classic standalone SVG Chinese seal (used in Option 3 subline mode or legacy items without doneAt)
  const title = timeInfo ? timeInfo.tooltip : "已完成";

  if (styleType === "seal-oval") {
    return (
      <span
        title={title}
        className={`inline-flex items-center shrink-0 select-none ${animClass}`}
        style={{ color }}
      >
        <svg width="36" height="19" viewBox="0 0 40 20" fill="none" filter="url(#flownote-seal-carve)">
          <rect
            x="1.6"
            y="2"
            width="36.8"
            height="16"
            rx="8"
            fill={softFill}
            stroke="currentColor"
            strokeWidth="1.4"
          />
          <rect
            x="3.8"
            y="4.1"
            width="32.4"
            height="11.8"
            rx="5.9"
            stroke="currentColor"
            strokeWidth="0.55"
            opacity="0.42"
          />
          <text
            x="20"
            y="13.3"
            textAnchor="middle"
            fill="currentColor"
            fontSize="9.2"
            fontWeight="700"
            letterSpacing="2"
            style={{ fontFamily: SEAL_UNIFIED_FONT }}
          >
            已毕
          </text>
        </svg>
      </span>
    );
  }

  if (styleType === "seal-check") {
    return (
      <span
        title={title}
        className={`inline-flex items-center shrink-0 select-none ${animClass}`}
        style={{ color }}
      >
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" filter="url(#flownote-seal-carve)">
          <path
            d="M4.2 3.2C8.5 2.9 15.5 2.9 19.8 3.3C20.5 3.4 20.8 3.9 20.8 4.7C21.1 9.2 21.1 14.8 20.7 19.4C20.6 20.2 20.2 20.6 19.4 20.7C14.8 21.0 9.1 21.0 4.6 20.6C3.8 20.5 3.3 20.0 3.2 19.2C2.9 14.7 3.0 9.2 3.3 4.5C3.4 3.7 3.7 3.3 4.2 3.2Z"
            fill={softFill}
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinejoin="round"
          />
          <path
            d="M7.3 12.2C8.9 13.7 10.1 15.1 10.9 16.3C12.8 13.1 15.1 10.1 17.6 7.5"
            stroke="currentColor"
            strokeWidth="2.15"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }

  return (
    <span
      title={title}
      className={`inline-flex items-center shrink-0 select-none ${animClass}`}
      style={{ color }}
    >
      <svg width="42" height="19" viewBox="0 0 46 20" fill="none" filter="url(#flownote-seal-carve)">
        <rect
          x="1.5"
          y="1.8"
          width="43"
          height="16.4"
          rx="2.2"
          fill={softFill}
          stroke="currentColor"
          strokeWidth="1.35"
        />
        <rect
          x="3.5"
          y="3.8"
          width="39"
          height="12.4"
          rx="1"
          stroke="currentColor"
          strokeWidth="0.55"
          opacity="0.45"
        />
        <text
          x="23"
          y="13.4"
          textAnchor="middle"
          fill="currentColor"
          fontSize="9.2"
          fontWeight="700"
          letterSpacing="1.8"
          style={{ fontFamily: SEAL_UNIFIED_FONT }}
        >
          已完成
        </text>
      </svg>
    </span>
  );
};

interface DoneTimeStampProps {
  doneAt: string;
  dayYmd?: string;
  colorKey: DoneStampColor;
  stampStyle: OriginStampStyle;
  bgIsLight: boolean;
}

/**
 * Option 3 (subline): completion timestamp pill placed cleanly in the metadata row
 * beneath the todo text, pairing visually with OriginStamp ("原 · ..." -> "完 · ...").
 */
export const DoneTimeStamp: React.FC<DoneTimeStampProps> = ({
  doneAt,
  dayYmd,
  colorKey,
  stampStyle,
  bgIsLight
}) => {
  const palette = DONE_STAMP_COLORS.find((c) => c.id === colorKey) || DONE_STAMP_COLORS[0];
  const color = bgIsLight ? palette.light : palette.dark;
  const softBg = bgIsLight ? palette.lightSoft : palette.darkSoft;
  const borderCol = bgIsLight ? palette.lightBorder : palette.darkBorder;
  const innerLine = bgIsLight ? palette.lightInner : palette.darkInner;
  const { fullSubline, tooltip } = parseDoneTimeDisplay(doneAt, dayYmd);

  if (stampStyle === "stamp-postmark") {
    return (
      <span
        title={tooltip}
        className="inline-flex items-center gap-1 px-2 h-[19px] rounded-full select-none shrink-0"
        style={{
          color,
          backgroundColor: softBg,
          border: `1px dashed ${borderCol}`,
          fontFamily: POSTMARK_UNIFIED_FONT,
          fontSize: "10.5px",
          lineHeight: 1,
          fontVariantNumeric: "tabular-nums"
        }}
      >
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" className="shrink-0 opacity-85">
          <path
            d="M2.4 6.2L4.9 8.7L9.6 3.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="leading-none">{fullSubline}</span>
      </span>
    );
  }

  return (
    <span
      title={tooltip}
      className="inline-flex items-center gap-1 px-1.5 h-[19px] rounded-[3px] select-none shrink-0"
      style={{
        color,
        backgroundColor: softBg,
        border: `1px solid ${borderCol}`,
        boxShadow: `inset 0 0 0 1.5px transparent, inset 0 0 0 2px ${innerLine}`,
        fontFamily: SEAL_UNIFIED_FONT,
        fontSize: "10.5px",
        lineHeight: 1,
        fontVariantNumeric: "tabular-nums"
      }}
    >
      <span className="font-bold leading-none">完</span>
      <span className="opacity-45 leading-none">·</span>
      <span className="leading-none tracking-[0.01em]">{fullSubline}</span>
    </span>
  );
};
