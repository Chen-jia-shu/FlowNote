import React, { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import type { TaskStatusKey } from "../types";
import { TASK_STATUS_ORDER, TASK_STATUS_SPECS } from "../taskStatusUtils";

export interface RadialStatusAnchor {
  lineId: string;
  cx: number;
  cy: number;
  width: number;
  currentStatus: TaskStatusKey;
  keyboard?: boolean;
  daily?: boolean;
}

interface RadialStatusPickerProps {
  anchor: RadialStatusAnchor | null;
  closing: boolean;
  bgIsLight: boolean;
  onSelect: (lineId: string, status: TaskStatusKey) => void;
  onKeepOpen: () => void;
  onScheduleClose: () => void;
  onCloseImmediate: () => void;
}

function polar(cx: number, cy: number, r: number, deg: number): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function buildRoundedWedgePath(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  aStart: number,
  aEnd: number,
  crOut = 14,
  crIn = 7.5
): string {
  const rad2deg = 180 / Math.PI;
  const maxSpan = (aEnd - aStart) * 0.42;
  const dOut = Math.min((crOut / rOut) * rad2deg, maxSpan);
  const dIn = Math.min((crIn / rIn) * rad2deg, maxSpan);

  const oStart = polar(cx, cy, rOut, aStart + dOut);
  const oEnd = polar(cx, cy, rOut, aEnd - dOut);
  const oCornerEnd = polar(cx, cy, rOut, aEnd);
  const rEndOut = polar(cx, cy, rOut - crOut, aEnd);

  const rEndIn = polar(cx, cy, rIn + crIn, aEnd);
  const iCornerEnd = polar(cx, cy, rIn, aEnd);
  const iEnd = polar(cx, cy, rIn, aEnd - dIn);

  const iStart = polar(cx, cy, rIn, aStart + dIn);
  const iCornerStart = polar(cx, cy, rIn, aStart);
  const rStartIn = polar(cx, cy, rIn + crIn, aStart);

  const rStartOut = polar(cx, cy, rOut - crOut, aStart);
  const oCornerStart = polar(cx, cy, rOut, aStart);

  const large = aEnd - aStart > 180 ? 1 : 0;

  return [
    `M ${oStart.x.toFixed(2)} ${oStart.y.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 ${large} 1 ${oEnd.x.toFixed(2)} ${oEnd.y.toFixed(2)}`,
    `Q ${oCornerEnd.x.toFixed(2)} ${oCornerEnd.y.toFixed(2)} ${rEndOut.x.toFixed(2)} ${rEndOut.y.toFixed(2)}`,
    `L ${rEndIn.x.toFixed(2)} ${rEndIn.y.toFixed(2)}`,
    `Q ${iCornerEnd.x.toFixed(2)} ${iCornerEnd.y.toFixed(2)} ${iEnd.x.toFixed(2)} ${iEnd.y.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 ${large} 0 ${iStart.x.toFixed(2)} ${iStart.y.toFixed(2)}`,
    `Q ${iCornerStart.x.toFixed(2)} ${iCornerStart.y.toFixed(2)} ${rStartIn.x.toFixed(2)} ${rStartIn.y.toFixed(2)}`,
    `L ${rStartOut.x.toFixed(2)} ${rStartOut.y.toFixed(2)}`,
    `Q ${oCornerStart.x.toFixed(2)} ${oCornerStart.y.toFixed(2)} ${oStart.x.toFixed(2)} ${oStart.y.toFixed(2)}`,
    "Z"
  ].join(" ");
}

function buildArcStrokePath(
  cx: number,
  cy: number,
  r: number,
  aStart: number,
  aEnd: number
): string {
  const p1 = polar(cx, cy, r, aStart);
  const p2 = polar(cx, cy, r, aEnd);
  const large = aEnd - aStart > 180 ? 1 : 0;
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
}

function PetalMicroIcon({
  status,
  x,
  y,
  color
}: {
  status: TaskStatusKey;
  x: number;
  y: number;
  color: string;
}) {
  const tx = `translate(${x.toFixed(1)}, ${y.toFixed(1)})`;
  if (status === "not_started") {
    return (
      <g transform={tx} style={{ pointerEvents: "none" }}>
        <rect
          x="-4.8"
          y="-4.8"
          width="9.6"
          height="9.6"
          rx="2.8"
          fill="none"
          stroke={color}
          strokeWidth="1.5"
          opacity="0.92"
        />
      </g>
    );
  }
  if (status === "queued") {
    return (
      <g transform={tx} style={{ pointerEvents: "none" }}>
        <circle r="6.2" fill={color} opacity="0.14" />
        <circle cx="-3" cy="0" r="1.2" fill={color} />
        <circle cx="0" cy="0" r="1.2" fill={color} />
        <circle cx="3" cy="0" r="1.2" fill={color} />
      </g>
    );
  }
  if (status === "running") {
    return (
      <g transform={tx} style={{ pointerEvents: "none" }}>
        <circle r="6.2" fill={color} opacity="0.16" />
        <circle r="3.3" fill={color} />
      </g>
    );
  }
  if (status === "succeeded") {
    return (
      <g transform={tx} style={{ pointerEvents: "none" }}>
        <circle r="6.0" fill={color} />
        <polyline
          points="-2.8,0.2 -0.7,2.3 3.1,-2.0"
          fill="none"
          stroke="#ffffff"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    );
  }
  if (status === "failed") {
    return (
      <g transform={tx} style={{ pointerEvents: "none" }}>
        <circle r="6.2" fill={color} opacity="0.15" />
        <line
          x1="0"
          y1="-3"
          x2="0"
          y2="0.8"
          stroke={color}
          strokeWidth="1.75"
          strokeLinecap="round"
        />
        <circle cx="0" cy="3.1" r="1.05" fill={color} />
      </g>
    );
  }
  return (
    <g transform={tx} style={{ pointerEvents: "none" }}>
      <circle r="6.0" fill={color} opacity="0.15" />
      <line
        x1="-3"
        y1="0"
        x2="3"
        y2="0"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </g>
  );
}

/**
 * Concentric Borderless Soft-Glass 6-State Radial Fan Picker (Frost-Glass V4):
 * - Circle center is locked strictly onto the checkbox / ordered marker center.
 * - Opens to the left by default (zero overlap with right-side task text) and
 *   automatically flips right when close to the left window boundary.
 * - Gently pivots around the same center when near the top/bottom viewport edges.
 */
export function dailyWheelArc(x:number,y:number,w:number,h:number,r:number) {
  const vert=y<r ? 1 : h-y<r ? -1 : 0;
  if(!vert) return null;
  const horiz=x<r ? 1 : w-x<r ? -1 : 0;
  if(!horiz) return {axis:vert>0?90:270,span:168};
  return {axis:vert>0?(horiz>0?45:135):(horiz>0?315:225),span:83};
}
export const RadialStatusPicker: React.FC<RadialStatusPickerProps> = ({
  anchor,
  closing,
  bgIsLight,
  onSelect,
  onKeepOpen,
  onScheduleClose,
  onCloseImmediate
}) => {
  const uid = useId().replace(/:/g, "");
  const [hoveredStatus, setHoveredStatus] = useState<TaskStatusKey | null>(null);

  useEffect(() => {
    setHoveredStatus(null);
  }, [anchor?.lineId, anchor?.currentStatus]);

  useEffect(() => {
    if (!anchor) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseImmediate();
    };
    const onGlobalClick = () => onCloseImmediate();
    const onViewportChange = () => onCloseImmediate();
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    document.addEventListener("click", onGlobalClick);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
      document.removeEventListener("click", onGlobalClick);
    };
  }, [anchor, onCloseImmediate]);

  useEffect(() => {
    if (!anchor?.keyboard) return;
    const origin = document.activeElement as HTMLElement | null;
    const choices = Array.from(document.querySelectorAll<SVGElement>('[data-fn-wheel-choice]'));
    const current = choices.find(el => el.dataset.fnWheelChoice === anchor.currentStatus);
    (current || choices[0])?.focus();
    return () => { if (origin?.isConnected && (!document.activeElement || document.activeElement === document.body || choices.includes(document.activeElement as unknown as SVGElement))) origin.focus({preventScroll:true}); };
  }, [anchor]);
  if (!anchor || typeof document === "undefined") return null;

  const isDark = !bgIsLight;
  const textFill = isDark ? "#f1f5f9" : "#26303d";

  // Concentric proportions centered strictly on (anchor.cx, anchor.cy)
  const rIn = Math.max(32, Math.min(40, Math.round(anchor.width / 2) + 14));
  const rOut = rIn + 86;
  const pad = 26;
  const size = (rOut + pad) * 2;
  const cx = size / 2;
  const cy = size / 2;

  const openRight = anchor.cx < rOut + 14;
  const wheelLeft = anchor.cx - cx;
  const wheelTop = anchor.cy - cy;

  // Pivot angle smoothly if close to top or bottom viewport boundary so center stays locked
  let tiltDeg = 0;
  const topRoom = anchor.cy - (rOut + 10);
  const bottomRoom = window.innerHeight - anchor.cy - (rOut + 10);
  if (topRoom < 0) {
    const needed = Math.min(24, Math.ceil((-topRoom / rOut) * 48));
    tiltDeg = openRight ? needed : -needed;
  } else if (bottomRoom < 0) {
    const needed = Math.min(24, Math.ceil((-bottomRoom / rOut) * 48));
    tiltDeg = openRight ? -needed : needed;
  }

  // Daily checkboxes can occur at the very last visible pixel of the scrollpane.
  // Keep the centre clickable and pivot the petals *into* the visible rectangle.
  const inward = anchor.daily ? dailyWheelArc(anchor.cx,anchor.cy,window.innerWidth,window.innerHeight,rOut+14) : null;
  const totalSpan = inward?.span ?? 176;
  const baseCenterAngle = inward?.axis ?? (openRight ? 0 : 180);
  const totalStart = baseCenterAngle - totalSpan / 2 + (inward ? 0 : tiltDeg);
  const gapDeg = 2.4;
  const segSpan = (totalSpan - gapDeg * (TASK_STATUS_ORDER.length - 1)) / TASK_STATUS_ORDER.length;
  const ordered = openRight ? TASK_STATUS_ORDER : [...TASK_STATUS_ORDER].reverse();
  const rLabel = rIn + (rOut - rIn) * 0.64;

  const trayPath = buildRoundedWedgePath(
    cx,
    cy,
    rIn - 5,
    rOut + 5,
    totalStart - 2,
    totalStart + totalSpan + 2,
    19,
    11
  );

  // Outer seamless hover corridor covering all petals & inter-petal gaps without blocking the left fold chevron
  const outerCorridorPath = buildRoundedWedgePath(
    cx,
    cy,
    rIn - 3,
    rOut + 12,
    totalStart - 12,
    totalStart + totalSpan + 12,
    4,
    2
  );
  // Inner hover bridges from checkbox -> inner arc, leaving the 152°..208° left chevron zone 100% clickable
  const innerBridgePaths: string[] = openRight || inward
    ? [
        buildRoundedWedgePath(
          cx,
          cy,
          10,
          rIn + 2,
          totalStart - 12,
          totalStart + totalSpan + 12,
          2,
          1
        )
      ]
    : [
        buildRoundedWedgePath(cx, cy, 10, rIn + 2, totalStart - 12, 152, 2, 1),
        buildRoundedWedgePath(cx, cy, 10, rIn + 2, 208, totalStart + totalSpan + 12, 2, 1)
      ];

  const gradId = `fnPorcelain_${uid}`;
  const shadowId = `fnVelvetShadow_${uid}`;

  return createPortal(
    <div
      className={`fixed pointer-events-none z-[9999] font-ui ${closing ? "fn-radial-wheel-closing" : ""}`}
      style={{
        left: `${wheelLeft.toFixed(1)}px`,
        top: `${wheelTop.toFixed(1)}px`,
        width: `${size}px`,
        height: `${size}px`
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Real CSS frosted glass 180-degree half-disc tray behind petals */}
      <div
        key={`tray_${anchor.lineId}`}
        className="fn-radial-frost fn-radial-tray-bloom absolute inset-0 pointer-events-none"
        style={{
          clipPath: `path('${trayPath}')`,
          background: isDark
            ? "linear-gradient(135deg, rgba(36,42,54,0.62), rgba(22,26,34,0.52))"
            : "linear-gradient(135deg, rgba(255,255,255,0.68), rgba(246,243,236,0.56))",
          boxShadow: "inset 0 1px 1px rgba(255,255,255,0.55)"
        }}
      />

      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="relative overflow-visible"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop
              offset="0%"
              stopColor={isDark ? "rgba(50,56,70,0.88)" : "rgba(255,255,255,0.94)"}
            />
            <stop
              offset="100%"
              stopColor={isDark ? "rgba(33,38,49,0.80)" : "rgba(248,246,241,0.84)"}
            />
          </linearGradient>
          <filter id={shadowId} x="-26%" y="-26%" width="152%" height="152%">
            <feGaussianBlur in="SourceAlpha" stdDeviation="3.2" result="blur" />
            <feOffset dx="0" dy="3" result="off" />
            <feComponentTransfer in="off" result="softShadow">
              <feFuncA type="linear" slope={isDark ? "0.34" : "0.08"} />
            </feComponentTransfer>
            <feMerge>
              <feMergeNode in="softShadow" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <path
          d={outerCorridorPath}
          fill="transparent"
          style={{ pointerEvents: "auto" }}
          onMouseEnter={onKeepOpen}
          onMouseLeave={onScheduleClose}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        />
        {innerBridgePaths.map((bp, bi) => (
          <path
            key={`bridge_${bi}`}
            d={bp}
            fill="transparent"
            style={{ pointerEvents: "auto" }}
            onMouseEnter={onKeepOpen}
            onMouseLeave={onScheduleClose}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          />
        ))}

        <g style={{ pointerEvents: "auto" }}>
          {ordered.map((sid, idx) => {
            const spec = TASK_STATUS_SPECS[sid];
            const a0 = totalStart + idx * (segSpan + gapDeg);
            const a1 = a0 + segSpan;
            const aMid = (a0 + a1) / 2;
            const d = buildRoundedWedgePath(cx, cy, rIn, rOut, a0, a1, 14, 7.5);
            const rawMid = polar(cx, cy, rLabel, aMid);
            const contentX = rawMid.x;
            const contentY = rawMid.y - 2.2;
            const fromVec = polar(0, 0, -24, aMid);
            const hoverVec = polar(0, 0, 6.2, aMid);
            const isCurrent = anchor.currentStatus === sid;
            const isHovered = hoveredStatus === sid;
            const staggerIdx = openRight ? idx : ordered.length - 1 - idx;
            const activeWash = isDark ? spec.washDark : spec.washLight;
            const rimArc = buildArcStrokePath(cx, cy, rOut - 4.2, a0 + 6.2, a1 - 6.2);

            return (
              <g
                key={`${anchor.lineId}_${sid}`}
                role="menuitemradio" aria-checked={isCurrent} aria-label={spec.label} tabIndex={anchor.keyboard ? 0 : -1}
                data-fn-wheel-choice={sid}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(anchor.lineId,sid); }
                  const d = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
                  if (d) {e.preventDefault(); const opts=Array.from(e.currentTarget.parentElement!.querySelectorAll<SVGElement>("[data-fn-wheel-choice]")); opts[(opts.indexOf(e.currentTarget)+d+opts.length)%opts.length]?.focus();}
                }}
                className="fn-radial-petal-group"
                style={
                  {
                    ["--stagger" as any]: `${staggerIdx * 18}ms`,
                    ["--tx" as any]: `${fromVec.x.toFixed(1)}px`,
                    ["--ty" as any]: `${fromVec.y.toFixed(1)}px`,
                    ["--hx" as any]: `${hoverVec.x.toFixed(1)}px`,
                    ["--hy" as any]: `${hoverVec.y.toFixed(1)}px`,
                    ["--glow" as any]: spec.glow
                  } as React.CSSProperties
                }
                onMouseEnter={() => {
                  onKeepOpen();
                  setHoveredStatus(sid);
                }}
                onMouseLeave={() => {
                  setHoveredStatus((cur) => (cur === sid ? null : cur));
                  onScheduleClose();
                }}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelect(anchor.lineId, sid);
                }}
              >
                <g className="fn-radial-petal-inner" filter={`url(#${shadowId})`}>
                  <path d={d} fill={`url(#${gradId})`} stroke="none" />
                  <path
                    d={d}
                    fill={activeWash}
                    opacity={isCurrent || isHovered ? 1 : 0}
                    style={{ transition: "opacity 180ms ease", pointerEvents: "none" }}
                  />
                  <path
                    d={rimArc}
                    fill="none"
                    stroke={spec.color}
                    strokeWidth={isCurrent || isHovered ? 2.7 : 2.0}
                    strokeLinecap="round"
                    opacity={isCurrent || isHovered ? 0.96 : 0.42}
                    style={{ transition: "opacity 180ms ease", pointerEvents: "none" }}
                  />
                  <PetalMicroIcon status={sid} x={contentX} y={contentY - 6.5} color={spec.color} />
                  <text
                    x={contentX.toFixed(1)}
                    y={(contentY + 9.5).toFixed(1)}
                    textAnchor="middle"
                    fill={isCurrent || isHovered ? spec.color : textFill}
                    fontSize="10.3"
                    fontWeight={isCurrent ? "700" : "500"}
                    style={{
                      pointerEvents: "none",
                      userSelect: "none",
                      letterSpacing: "0.02em"
                    }}
                  >
                    {spec.short}
                  </text>
                </g>
              </g>
            );
          })}
        </g>
      </svg>
    </div>,
    document.body
  );
};
