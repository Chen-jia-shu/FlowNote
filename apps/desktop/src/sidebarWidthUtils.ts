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

export function matchSidebarWidthPreset(widthPx: number): SidebarWidthMode | null {
  const rounded = Math.round(widthPx);
  if (rounded === SIDEBAR_WIDTH_PRESET_PX.compact) return "compact";
  if (rounded === SIDEBAR_WIDTH_PRESET_PX.normal) return "normal";
  if (rounded === SIDEBAR_WIDTH_PRESET_PX.wide) return "wide";
  return null;
}
