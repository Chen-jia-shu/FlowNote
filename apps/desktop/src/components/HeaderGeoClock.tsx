import React, { useEffect, useState } from "react";
import type { LocationCoords } from "../types";

interface HeaderGeoClockProps {
  coords: LocationCoords | null;
  onUpdateCoords: (coords: LocationCoords | null) => void;
  bgIsLight: boolean;
  headerIsLight: boolean;
}

export function formatCoordPair(c: LocationCoords): string {
  const latDir = c.lat >= 0 ? "N" : "S";
  const lonDir = c.lon >= 0 ? "E" : "W";
  return `${Math.abs(c.lat).toFixed(2)}°${latDir} ${Math.abs(c.lon).toFixed(2)}°${lonDir}`;
}

async function fetchGeoEndpoint(
  url: string,
  parse: (j: Record<string, unknown>) => LocationCoords | null,
  timeoutMs = 2600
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

async function detectLocalCoordinates(): Promise<LocationCoords | null> {
  // 1. Try native OS / WebView2 geolocation first (tight 2s budget so it never hangs)
  if (typeof navigator !== "undefined" && "geolocation" in navigator) {
    const geo = await new Promise<LocationCoords | null>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, 2000);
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
        { enableHighAccuracy: false, timeout: 1900, maximumAge: 600_000 }
      );
    });
    if (geo) return geo;
  }

  // 2. Race lightweight read-only IP geolocation endpoints in parallel (including China-friendly mirrors)
  const endpoints: Array<{
    url: string;
    parse: (j: Record<string, unknown>) => LocationCoords | null;
  }> = [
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
      url: "https://get.geojs.io/v1/ip/geo.json",
      parse: (j) => {
        const lat = Number(j.latitude);
        const lon = Number(j.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const label = typeof j.city === "string" && j.city ? j.city : undefined;
        return { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)), label };
      }
    }
  ];

  // Return the first non-null response (never waiting for slow/blocked endpoints)
  return new Promise<LocationCoords | null>((resolve) => {
    let settled = false;
    let remaining = endpoints.length;
    const hardTimer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, 3000);

    for (const ep of endpoints) {
      fetchGeoEndpoint(ep.url, ep.parse, 2600).then((res) => {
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

function formatLiveClock(dt: Date): string {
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
  headerIsLight
}) => {
  const [now, setNow] = useState(() => new Date());
  const [open, setOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [latDraft, setLatDraft] = useState("");
  const [lonDraft, setLonDraft] = useState("");
  const [labelDraft, setLabelDraft] = useState("");
  const [attemptedAuto, setAttemptedAuto] = useState(false);

  // Tick real-time clock every second
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Auto-detect once on startup if coordinates are not cached yet
  useEffect(() => {
    if (coords || attemptedAuto) return;
    setAttemptedAuto(true);
    let active = true;
    setLocating(true);
    detectLocalCoordinates().then((found) => {
      if (!active) return;
      setLocating(false);
      if (found) onUpdateCoords(found);
    });
    return () => {
      active = false;
    };
  }, [coords, attemptedAuto, onUpdateCoords]);

  const openEditor = () => {
    setLatDraft(coords ? String(coords.lat) : "");
    setLonDraft(coords ? String(coords.lon) : "");
    setLabelDraft(coords?.label || "");
    setOpen((v) => !v);
  };

  const handleRelocate = async () => {
    setLocating(true);
    const found = await detectLocalCoordinates();
    setLocating(false);
    if (found) {
      onUpdateCoords(found);
      setLatDraft(String(found.lat));
      setLonDraft(String(found.lon));
      setLabelDraft(found.label || "");
    }
  };

  const handleSaveManual = () => {
    const lat = Number(latDraft.trim());
    const lon = Number(lonDraft.trim());
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return;
    }
    onUpdateCoords({
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      label: labelDraft.trim() || undefined
    });
    setOpen(false);
  };

  const timeStr = formatLiveClock(now);
  const coordStr = coords ? formatCoordPair(coords) : locating ? "定位中…" : "点击定位";

  return (
    <div
      data-tauri-drag-region
      className="relative flex-1 min-w-0 flex items-center justify-center px-2 h-full"
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          openEditor();
        }}
        title={
          coords
            ? `${coords.label ? `${coords.label} · ` : ""}${formatCoordPair(coords)} · 点击重新定位或自定义经纬度`
            : "点击获取或手动设置当地经纬度"
        }
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] leading-none tabular-nums cursor-pointer transition-colors max-w-full"
        style={{
          backgroundColor: headerIsLight ? "rgba(0,0,0,0.08)" : "rgba(0,0,0,0.18)",
          color: "inherit"
        }}
      >
        <span className="hidden min-[500px]:inline-flex items-center gap-1 opacity-85 truncate">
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
            <span className="hidden min-[680px]:inline opacity-90">{coords.label}</span>
          )}
          <span className="font-mono-code text-[10.5px] tracking-tight">{coordStr}</span>
        </span>
        <span className="hidden min-[500px]:inline opacity-45">·</span>
        <span className="font-mono-code font-medium text-[11.5px] tracking-tight">{timeStr}</span>
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute top-full mt-1.5 left-1/2 -translate-x-1/2 z-50 w-64 rounded-xl p-3 font-ui text-xs space-y-2 shadow-xl"
          style={{
            backgroundColor: bgIsLight ? "#fbfaf6" : "#22252b",
            color: bgIsLight ? "#1e2022" : "#eceef0",
            border: bgIsLight ? "1px solid rgba(0,0,0,0.14)" : "1px solid rgba(255,255,255,0.16)"
          }}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[11.5px]">当地经纬度 & 实时时钟</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="opacity-60 hover:opacity-100 cursor-pointer px-1"
            >
              ✕
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] opacity-80">
            <span>{coords ? formatCoordPair(coords) : "尚未获取经纬度"}</span>
            <button
              type="button"
              onClick={handleRelocate}
              disabled={locating}
              className="px-2 py-0.5 rounded-md border border-current/20 hover:bg-current/10 cursor-pointer disabled:opacity-40"
            >
              {locating ? "定位中…" : "重新定位"}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-current/10">
            <label className="space-y-0.5">
              <span className="text-[10px] opacity-60">纬度 (Lat)</span>
              <input
                type="text"
                value={latDraft}
                onChange={(e) => setLatDraft(e.target.value)}
                placeholder="如 27.83"
                className="w-full px-1.5 py-1 rounded border border-current/20 bg-transparent text-[11px] outline-none"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[10px] opacity-60">经度 (Lon)</span>
              <input
                type="text"
                value={lonDraft}
                onChange={(e) => setLonDraft(e.target.value)}
                placeholder="如 112.93"
                className="w-full px-1.5 py-1 rounded border border-current/20 bg-transparent text-[11px] outline-none"
              />
            </label>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={labelDraft}
              onChange={(e) => setLabelDraft(e.target.value)}
              placeholder="地点备注（可选，如 湘潭）"
              className="flex-1 px-1.5 py-1 rounded border border-current/20 bg-transparent text-[11px] outline-none"
            />
            <button
              type="button"
              onClick={handleSaveManual}
              className="px-2.5 py-1 rounded-md text-[11px] font-medium border border-current/25 hover:bg-current/10 cursor-pointer shrink-0"
            >
              保存
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
