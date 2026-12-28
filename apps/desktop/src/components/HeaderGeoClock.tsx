import React, { useEffect, useRef, useState } from "react";
import type { LocationCoords } from "../types";
import { detectLocalCoordinatesNative, isTauriRuntime } from "../storage";

interface HeaderGeoClockProps {
  coords: LocationCoords | null;
  onUpdateCoords: (coords: LocationCoords | null) => void;
  bgIsLight: boolean;
  headerIsLight: boolean;
  /** Responsive header mode: full (coords+MM.DD HH:mm:ss), compact-hm (HH:mm only), hidden (empty drag spacer) */
  displayMode?: "full" | "compact-hm" | "hidden";
  /** Incrementing signal from the overflow `⋯` menu to open the geolocation editor even when pill is hidden */
  openRequestTick?: number;
  /** Font stack for place name & clock (CJK follows the chosen font, Latin/digits Times New Roman) */
  fontFamily?: string;
  /** True when active Chinese font is a calligraphy font with smaller optical em-box */
  isCalligraphyFont?: boolean;
  /** Auto-refresh interval in minutes (default 3; 0 = manual fixed) */
  refreshMinutes?: number;
  onChangeRefreshMinutes?: (mins: number) => void;
}

export function formatCoordPair(c: LocationCoords): string {
  const latDir = c.lat >= 0 ? "N" : "S";
  const lonDir = c.lon >= 0 ? "E" : "W";
  return `${Math.abs(c.lat).toFixed(2)}°${latDir} ${Math.abs(c.lon).toFixed(2)}°${lonDir}`;
}

export function formatCompactHM(dt: Date): string {
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

async function fetchGeoEndpoint(
  url: string,
  parse: (j: Record<string, unknown>) => LocationCoords | null,
  timeoutMs = 3500
): Promise<LocationCoords | null> {
  try {
    const ctrl = new AbortController();
    const tid = window.setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
    window.clearTimeout(tid);
    if (!res.ok) return null;
    const json = (await res.json()) as Record<string, unknown>;
    return parse(json);
  } catch {
    return null;
  }
}

function tryBrowserGeolocation(timeoutMs = 3000): Promise<LocationCoords | null> {
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
    return Promise.resolve(null);
  }
  return new Promise<LocationCoords | null>((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve({
            lat: Number(pos.coords.latitude.toFixed(4)),
            lon: Number(pos.coords.longitude.toFixed(4))
          });
        },
        () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve(null);
        },
        { enableHighAccuracy: false, timeout: Math.max(1000, timeoutMs - 200), maximumAge: 600_000 }
      );
    } catch {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        resolve(null);
      }
    }
  });
}

async function raceWebGeoEndpoints(): Promise<LocationCoords | null> {
  const endpoints: Array<{
    url: string;
    parse: (j: Record<string, unknown>) => LocationCoords | null;
  }> = [
    {
      url: "https://ipwho.is/",
      parse: (j) => {
        if (j.success === false) return null;
        const lat = Number(j.latitude);
        const lon = Number(j.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const label = typeof j.city === "string" && j.city ? j.city : undefined;
        return { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)), label };
      }
    },
    {
      url: "https://api.ip.sb/geoip",
      parse: (j) => {
        const lat = Number(j.latitude);
        const lon = Number(j.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const label = typeof j.city === "string" && j.city ? j.city : undefined;
        return { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)), label };
      }
    },
    {
      url: "https://ipinfo.io/json",
      parse: (j) => {
        if (typeof j.loc !== "string") return null;
        const [latS, lonS] = j.loc.split(",");
        const lat = Number(latS);
        const lon = Number(lonS);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const label = typeof j.city === "string" && j.city ? j.city : undefined;
        return { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)), label };
      }
    },
    {
      url: "https://get.geojs.io/v1/ip/geo.json",
      parse: (j) => {
        const lat = Number(j.latitude);
        const lon = Number(j.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const label = typeof j.city === "string" && j.city ? j.city : undefined;
        return { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)), label };
      }
    },
    {
      url: "https://ipapi.co/json/",
      parse: (j) => {
        const lat = Number(j.latitude);
        const lon = Number(j.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const label = typeof j.city === "string" && j.city ? j.city : undefined;
        return { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)), label };
      }
    }
  ];

  // Race browser geolocation and all IP endpoints concurrently (first non-null wins)
  const racers: Array<Promise<LocationCoords | null>> = [
    tryBrowserGeolocation(3200),
    ...endpoints.map((ep) => fetchGeoEndpoint(ep.url, ep.parse, 3500))
  ];

  return new Promise<LocationCoords | null>((resolve) => {
    let settled = false;
    let remaining = racers.length;
    const hardTimer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, 4200);

    for (const p of racers) {
      p.then((res) => {
        remaining -= 1;
        if (res && !settled) {
          settled = true;
          window.clearTimeout(hardTimer);
          resolve(res);
          return;
        }
        if (remaining === 0 && !settled) {
          settled = true;
          window.clearTimeout(hardTimer);
          resolve(null);
        }
      });
    }
  });
}

async function detectLocalCoordinates(): Promise<LocationCoords | null> {
  // In Tauri desktop, race native CORS-free backend command against web IP endpoints
  if (isTauriRuntime()) {
    const nativeResult = await detectLocalCoordinatesNative();
    if (nativeResult) return nativeResult;
  }
  return raceWebGeoEndpoints();
}

export function formatLiveClock(dt: Date): string {
  const mo = String(dt.getMonth() + 1).padStart(2, "0");
  const da = String(dt.getDate()).padStart(2, "0");
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  const ss = String(dt.getSeconds()).padStart(2, "0");
  return `${mo}.${da} ${hh}:${mm}:${ss}`;
}

export const HeaderGeoClock: React.FC<HeaderGeoClockProps> = ({
  coords,
  onUpdateCoords,
  bgIsLight,
  headerIsLight,
  displayMode = "full",
  openRequestTick = 0,
  fontFamily,
  isCalligraphyFont = false,
  refreshMinutes = 3,
  onChangeRefreshMinutes
}) => {
  const [now, setNow] = useState(() => new Date());
  const [open, setOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [statusHint, setStatusHint] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [latDraft, setLatDraft] = useState("");
  const [lonDraft, setLonDraft] = useState("");
  const [labelDraft, setLabelDraft] = useState("");

  const mountedRef = useRef(true);
  const attemptedAutoRef = useRef(false);
  const lastOpenTickRef = useRef(openRequestTick);
  const coordsRef = useRef(coords);
  coordsRef.current = coords;
  const onUpdateCoordsRef = useRef(onUpdateCoords);
  onUpdateCoordsRef.current = onUpdateCoords;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Allow overflow `⋯` menu to open the geolocation & clock popover even when the header pill is hidden
  useEffect(() => {
    if (openRequestTick > 0 && openRequestTick !== lastOpenTickRef.current) {
      lastOpenTickRef.current = openRequestTick;
      const c = coordsRef.current;
      setLatDraft(c ? String(c.lat) : "");
      setLonDraft(c ? String(c.lon) : "");
      setLabelDraft(c?.label || "");
      setOpen(true);
    }
  }, [openRequestTick]);

  // Close editor on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Tick real-time clock every second
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Auto-detect once shortly after startup (allows async loadSettings() to hydrate cached coords first)
  useEffect(() => {
    if (coords || attemptedAutoRef.current) return;
    const delayId = window.setTimeout(async () => {
      if (!mountedRef.current || coordsRef.current || attemptedAutoRef.current) return;
      attemptedAutoRef.current = true;
      setLocating(true);
      setStatusHint(null);
      try {
        const found = await detectLocalCoordinates();
        if (!mountedRef.current) return;
        if (found) {
          onUpdateCoordsRef.current(found);
          setLastUpdatedAt(new Date());
          setStatusHint(null);
        } else {
          setStatusHint("未能自动获取，可重试或手动填写");
        }
      } finally {
        if (mountedRef.current) {
          setLocating(false);
        }
      }
    }, 450);

    return () => window.clearTimeout(delayId);
  }, [coords]);

  // Periodic silent auto-refresh of geolocation (default every 3 minutes; 0 = manual fixed)
  useEffect(() => {
    const mins = typeof refreshMinutes === "number" ? refreshMinutes : 3;
    if (mins <= 0 || open) return;
    const intervalMs = Math.max(60_000, mins * 60_000);
    const id = window.setInterval(async () => {
      if (!mountedRef.current) return;
      try {
        const found = await detectLocalCoordinates();
        if (!mountedRef.current || !found) return;
        const cur = coordsRef.current;
        const changed =
          !cur ||
          Math.abs(cur.lat - found.lat) >= 0.005 ||
          Math.abs(cur.lon - found.lon) >= 0.005 ||
          (found.label && cur.label !== found.label);
        if (changed) {
          onUpdateCoordsRef.current(found);
        }
        setLastUpdatedAt(new Date());
      } catch {
        // silent background refresh
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [refreshMinutes, open]);

  const openEditor = () => {
    setLatDraft(coords ? String(coords.lat) : "");
    setLonDraft(coords ? String(coords.lon) : "");
    setLabelDraft(coords?.label || "");
    setOpen((v) => !v);
  };

  const handleRelocate = async () => {
    if (locating) return;
    attemptedAutoRef.current = true;
    setLocating(true);
    setStatusHint("正在通过网络/系统定位…");
    try {
      const found = await detectLocalCoordinates();
      if (!mountedRef.current) return;
      if (found) {
        onUpdateCoordsRef.current(found);
        setLastUpdatedAt(new Date());
        setLatDraft(String(found.lat));
        setLonDraft(String(found.lon));
        setLabelDraft(found.label || "");
        setStatusHint("定位成功 ✓");
      } else {
        setStatusHint("自动定位失败，请检查网络或手动输入经纬度");
      }
    } finally {
      if (mountedRef.current) {
        setLocating(false);
      }
    }
  };

  const handleSaveManual = () => {
    const lat = Number(latDraft.trim());
    const lon = Number(lonDraft.trim());
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      setStatusHint("请输入有效的经纬度数字（纬度 -90~90，经度 -180~180）");
      return;
    }
    onUpdateCoords({
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      label: labelDraft.trim() || undefined
    });
    setLastUpdatedAt(new Date());
    setStatusHint(null);
    setOpen(false);
  };

  const slotRef = useRef<HTMLDivElement>(null);
  const [slotWidth, setSlotWidth] = useState(400);

  useEffect(() => {
    const el = slotRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => setSlotWidth(el.clientWidth);
    update();
    const obs = new ResizeObserver(update);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const timeStr = formatLiveClock(now);
  const compactHmStr = formatCompactHM(now);
  const coordStr = coords ? formatCoordPair(coords) : locating ? "定位中…" : "点击定位";
  const showFullCoords = slotWidth >= (coords?.label ? 295 : 240);
  const showLabelOnly = !showFullCoords && Boolean(coords?.label) && slotWidth >= 175;
  const showFullTime = slotWidth >= 115;

  return (
    <div
      ref={slotRef}
      data-tauri-drag-region
      className="relative flex-1 min-w-[12px] flex items-center justify-center px-1.5 h-full overflow-hidden"
    >
      {displayMode !== "hidden" && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openEditor();
          }}
          title={
            coords
              ? `${coords.label ? `${coords.label} · ` : ""}${formatCoordPair(coords)} · ${timeStr} · ${
                  refreshMinutes > 0 ? `每 ${refreshMinutes} 分钟自动更新` : "已设为手动固定"
                } · 点击调整`
              : `${timeStr} · 点击获取或手动设置当地经纬度`
          }
          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[0.6875rem] leading-none tabular-nums cursor-pointer transition-colors max-w-full whitespace-nowrap shrink-0"
          style={{
            backgroundColor: headerIsLight ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.07)",
            color: "inherit",
            fontFamily: fontFamily || 'var(--fn-font-ui, inherit)'
          }}
        >
          {displayMode === "full" && showFullTime ? (
            <>
              {(showFullCoords || showLabelOnly) && (
                <>
                  <span className="inline-flex items-center gap-1 opacity-85 shrink-0">
                    <svg
                      width="10"
                      height="10"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="shrink-0 opacity-80"
                    >
                      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                      <circle cx="12" cy="10" r="3" />
                    </svg>
                    {coords?.label && (
                      <span className={`font-semibold leading-none ${isCalligraphyFont ? "text-[0.96875rem]" : "text-[0.84375rem]"}`}>
                        {coords.label}
                      </span>
                    )}
                    {showFullCoords && (
                      <span className="font-semibold text-[0.78125rem]" style={{ fontFamily: fontFamily || 'var(--fn-font-ui, inherit)' }}>
                        {coordStr}
                      </span>
                    )}
                  </span>
                  <span className="opacity-45">·</span>
                </>
              )}
              <span className="font-semibold text-[0.78125rem]" style={{ fontFamily: fontFamily || 'var(--fn-font-ui, inherit)' }}>
                {timeStr}
              </span>
            </>
          ) : (
            <span className="font-semibold text-[0.78125rem]" style={{ fontFamily: fontFamily || 'var(--fn-font-ui, inherit)' }}>
              {compactHmStr}
            </span>
          )}
        </button>
      )}

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed top-11 left-1/2 -translate-x-1/2 z-[110] w-72 max-w-[calc(100vw-16px)] rounded-xl p-3 font-ui text-xs space-y-2 shadow-xl"
          style={{
            backgroundColor: bgIsLight ? "#fbfaf6" : "#22252b",
            color: bgIsLight ? "#1e2022" : "#eceef0",
            border: bgIsLight ? "1px solid rgba(0,0,0,0.14)" : "1px solid rgba(255,255,255,0.16)"
          }}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[0.71875rem]">当地经纬度 & 实时时钟</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="opacity-60 hover:opacity-100 cursor-pointer px-1"
            >
              ✕
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 text-[0.6875rem] opacity-85">
            <span className="truncate">
              {coords ? `${coords.label ? `${coords.label} · ` : ""}${formatCoordPair(coords)}` : "尚未获取经纬度"}
            </span>
            <button
              type="button"
              onClick={handleRelocate}
              disabled={locating}
              className="px-2 py-0.5 rounded-md border border-current/20 hover:bg-current/10 cursor-pointer disabled:opacity-40 shrink-0"
            >
              {locating ? "定位中…" : "重新定位"}
            </button>
          </div>

          {lastUpdatedAt && (
            <div className="text-[0.625rem] opacity-55 tabular-nums">
              最近定位更新：{formatLiveClock(lastUpdatedAt)}
            </div>
          )}

          {statusHint && (
            <div className="text-[0.65625rem] opacity-70 leading-snug">{statusHint}</div>
          )}

          {onChangeRefreshMinutes && (
            <div className="pt-1.5 border-t border-current/10 space-y-1">
              <div className="text-[0.625rem] opacity-60">定时自动刷新定位</div>
              <div className="grid grid-cols-4 gap-1 text-[0.625rem]">
                {[
                  { mins: 1, label: "1分钟" },
                  { mins: 3, label: "3分钟" },
                  { mins: 10, label: "10分钟" },
                  { mins: 0, label: "手动固定" }
                ].map((opt) => {
                  const active = (refreshMinutes ?? 3) === opt.mins;
                  return (
                    <button
                      key={opt.mins}
                      type="button"
                      onClick={() => onChangeRefreshMinutes(opt.mins)}
                      className={`py-1 rounded border cursor-pointer transition-colors ${
                        active ? "font-semibold border-current/45 bg-current/12" : "border-current/15 opacity-70 hover:opacity-100"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-current/10">
            <label className="space-y-0.5">
              <span className="text-[0.625rem] opacity-60">纬度 (Lat)</span>
              <input
                type="text"
                value={latDraft}
                onChange={(e) => setLatDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSaveManual();
                }}
                placeholder="如 27.83"
                className="w-full px-1.5 py-1 rounded border border-current/20 bg-transparent text-[0.6875rem] outline-none"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[0.625rem] opacity-60">经度 (Lon)</span>
              <input
                type="text"
                value={lonDraft}
                onChange={(e) => setLonDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSaveManual();
                }}
                placeholder="如 112.93"
                className="w-full px-1.5 py-1 rounded border border-current/20 bg-transparent text-[0.6875rem] outline-none"
              />
            </label>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={labelDraft}
              onChange={(e) => setLabelDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSaveManual();
              }}
              placeholder="地点备注（可选，如 北京 / 上海）"
              className="flex-1 px-1.5 py-1 rounded border border-current/20 bg-transparent text-[0.6875rem] outline-none"
            />
            <button
              type="button"
              onClick={handleSaveManual}
              className="px-2.5 py-1 rounded-md text-[0.6875rem] font-medium border border-current/25 hover:bg-current/10 cursor-pointer shrink-0"
            >
              保存
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
