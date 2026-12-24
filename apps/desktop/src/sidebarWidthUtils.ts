import type { SidebarWidthMode } from "./types";

export const SIDEBAR_WIDTH_MIN_PX = 156;
export const SIDEBAR_WIDTH_MAX_PX = 420;
export const SIDEBAR_MIN_MAIN_CANVAS_PX = 320;

export const SIDEBAR_WIDTH_PRESET_PX: Record<SidebarWidthMode, number> = {
  compact: 184,
  normal: 214,
  wide: 248
};

export function getMaxSidebarWidthPx(viewportWidth?: number): number {
  if (typeof viewportWidth !== "number" || !Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return SIDEBAR_WIDTH_MAX_PX;
  }
  return Math.min(
    SIDEBAR_WIDTH_MAX_PX,
    Math.max(SIDEBAR_WIDTH_MIN_PX, Math.floor(viewportWidth - SIDEBAR_MIN_MAIN_CANVAS_PX))
  );
}

export function clampSidebarWidthPx(widthPx: number, viewportWidth?: number): number {
  const maxAllowed = getMaxSidebarWidthPx(viewportWidth);
  const rounded = Math.round(Number.isFinite(widthPx) ? widthPx : SIDEBAR_WIDTH_PRESET_PX.normal);
  return Math.max(SIDEBAR_WIDTH_MIN_PX, Math.min(maxAllowed, rounded));
}

export function resolveSidebarWidthPx(
  preset?: SidebarWidthMode,
  customPx?: number,
  viewportWidth?: number
): number {
  if (typeof customPx === "number" && Number.isFinite(customPx)) {
    return clampSidebarWidthPx(customPx, viewportWidth);
  }
  const base =
    preset === "compact"
      ? SIDEBAR_WIDTH_PRESET_PX.compact
      : preset === "wide"
        ? SIDEBAR_WIDTH_PRESET_PX.wide
        : SIDEBAR_WIDTH_PRESET_PX.normal;
  return clampSidebarWidthPx(base, viewportWidth);
}

export const SIDEBAR_RUBBER_MAX_OVERSHOOT_PX = 14;

export function matchSidebarWidthPreset(widthPx: number): SidebarWidthMode | null {
  const rounded = Math.round(widthPx);
  if (rounded === SIDEBAR_WIDTH_PRESET_PX.compact) return "compact";
  if (rounded === SIDEBAR_WIDTH_PRESET_PX.normal) return "normal";
  if (rounded === SIDEBAR_WIDTH_PRESET_PX.wide) return "wide";
  return null;
}

/**
 * Compute silky rubber-band display width when dragging near/past min or max bounds.
 * Inside `[min, max]` it is 1:1 stepless; beyond bounds it applies gentle iOS-style
 * elastic resistance up to `maxOvershootPx` so releasing triggers a crisp Q-bouncy snap-back.
 */
export function computeRubberBandSidebarWidth(
  rawWidthPx: number,
  viewportWidth?: number,
  maxOvershootPx: number = SIDEBAR_RUBBER_MAX_OVERSHOOT_PX
): { displayPx: number; clampedPx: number; edge: "min" | "max" | null } {
  const maxAllowed = getMaxSidebarWidthPx(viewportWidth);
  const safeRaw = Number.isFinite(rawWidthPx) ? rawWidthPx : SIDEBAR_WIDTH_PRESET_PX.normal;
  const overshootCap = Math.max(0, maxOvershootPx);

  if (safeRaw < SIDEBAR_WIDTH_MIN_PX) {
    const over = SIDEBAR_WIDTH_MIN_PX - safeRaw;
    const elastic = overshootCap * (1 - Math.exp(-over / 38));
    return {
      displayPx: SIDEBAR_WIDTH_MIN_PX - elastic,
      clampedPx: SIDEBAR_WIDTH_MIN_PX,
      edge: "min"
    };
  }
  if (safeRaw > maxAllowed) {
    const over = safeRaw - maxAllowed;
    const elastic = overshootCap * (1 - Math.exp(-over / 38));
    return {
      displayPx: maxAllowed + elastic,
      clampedPx: maxAllowed,
      edge: "max"
    };
  }
  return {
    displayPx: safeRaw,
    clampedPx: Math.round(safeRaw),
    edge: null
  };
}

/**
 * Frame-rate-independent ultra-responsive spring smoothing step for 60Hz–144Hz drag loops.
 * Tracks the pointer almost instantaneously while removing sub-frame mouse micro-jitter.
 */
export function stepSpringSidebarWidth(
  currentPx: number,
  targetPx: number,
  dtSec: number
): number {
  const diff = targetPx - currentPx;
  if (Math.abs(diff) < 0.2) return targetPx;
  const dt = Math.max(0.001, Math.min(0.05, Number.isFinite(dtSec) ? dtSec : 0.016));
  const alpha = 1 - Math.exp(-38 * dt);
  return currentPx + diff * alpha;
}

