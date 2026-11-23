import React from "react";
import type { DoneStampColor, DoneStampStyle } from "../types";

export interface DoneStampColorDef {
  id: DoneStampColor;
  label: string;
  swatch: string;
  light: string;
  lightSoft: string;
  dark: string;
  darkSoft: string;
}

export const DONE_STAMP_COLORS: DoneStampColorDef[] = [
  {
    id: "jade",
    label: "翠玉青绿",
    swatch: "#2d7d53",
    light: "#2d7d53",
    lightSoft: "rgba(45, 125, 83, 0.10)",
    dark: "#5cc982",
    darkSoft: "rgba(92, 201, 130, 0.16)"
  },
  {
    id: "pine",
    label: "松烟石绿",
    swatch: "#356859",
    light: "#356859",
    lightSoft: "rgba(53, 104, 89, 0.11)",
    dark: "#6eb89f",
    darkSoft: "rgba(110, 184, 159, 0.16)"
  },
  {
    id: "cinnabar",
    label: "国画朱砂",
    swatch: "#b33b2e",
    light: "#b33b2e",
    lightSoft: "rgba(179, 59, 46, 0.09)",
    dark: "#e06658",
    darkSoft: "rgba(224, 102, 88, 0.16)"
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

const SEAL_FONT_STACK = '"SimSun", "Songti SC", "STSong", "KaiTi", Georgia, serif';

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
  animate?: boolean;
}

export const DoneStamp: React.FC<DoneStampProps> = ({
  styleType,
  colorKey,
  bgIsLight,
  animate = true
}) => {
  const palette = DONE_STAMP_COLORS.find((c) => c.id === colorKey) || DONE_STAMP_COLORS[0];
  const color = bgIsLight ? palette.light : palette.dark;
  const softFill = bgIsLight ? palette.lightSoft : palette.darkSoft;
  const animClass = animate ? "seal-stamp-pop" : "";

  if (styleType === "seal-oval") {
    return (
      <span
        title="已完成（腰圆闲章）"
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
            style={{ fontFamily: SEAL_FONT_STACK }}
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
        title="已完成（金石笔锋印）"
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

  // Default: C - Rectangular double-frame Yinshou seal (双框引首章「已完成」)
  return (
    <span
      title="已完成（双框引首章）"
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
          style={{ fontFamily: SEAL_FONT_STACK }}
        >
          已完成
        </text>
      </svg>
    </span>
  );
};
