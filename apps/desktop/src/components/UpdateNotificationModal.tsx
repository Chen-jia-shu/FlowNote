import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { UpdateCheckResult } from "../storage";
import {
  downloadAndInstallUpdate,
  listenUpdateProgress,
  openExternalUrl
} from "../storage";
import type { StructuredReleaseNotes } from "../releaseNotes";
import { hexToRgba } from "../utils";

interface NewVersionPromptModalProps {
  update: UpdateCheckResult;
  accentColor: string;
  bgIsLight: boolean;
  onRemindLater: () => void;
  onIgnoreVersion: (version: string) => void;
}

export const NewVersionPromptModal: React.FC<NewVersionPromptModalProps> = ({
  update,
  accentColor,
  bgIsLight,
  onRemindLater,
  onIgnoreVersion
}) => {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    listenUpdateProgress((payload) => setProgress(payload.message)).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  const handleInstallNow = async () => {
    if (!update.assets || update.assets.length === 0) {
      if (update.releaseUrl) void openExternalUrl(update.releaseUrl);
      return;
    }
    setBusy(true);
    setErr(null);
    setProgress("正在准备下载更新包…");
    try {
      await downloadAndInstallUpdate(update);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const summaryLines: string[] = (update.notes || "")
    .split(/\r?\n/)
    .map((l: string) => l.trim())
    .filter((l: string) => l && !l.startsWith("---") && !l.startsWith("|"))
    .slice(0, 8);

  return createPortal(
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/35 backdrop-blur-xs font-ui text-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onRemindLater();
      }}
    >
      <div
        className="w-[26rem] max-w-full rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: bgIsLight ? "rgba(255,253,248,0.98)" : "rgba(24,28,36,0.98)",
          borderColor: hexToRgba(accentColor, 0.4),
          color: bgIsLight ? "#22252a" : "#eceff4"
        }}
      >
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-2"
          style={{
            borderColor: bgIsLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.1)",
            backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.1 : 0.18)
          }}
        >
          <div>
            <div className="font-bold text-[0.875rem]">✨ 发现 FlowNote 新版本 v{update.latestVersion}</div>
            <div className="text-[0.65625rem] opacity-65 mt-0.5">
              当前版本 v{update.currentVersion} · 升级不会影响你的任何本地笔记数据
            </div>
          </div>
          {!busy && (
            <button
              type="button"
              onClick={onRemindLater}
              className="px-1.5 py-0.5 rounded opacity-60 hover:opacity-100 cursor-pointer"
            >
              ✕
            </button>
          )}
        </div>

        <div className="p-4 space-y-3 max-h-[52vh] overflow-y-auto fine-scroll">
          {summaryLines.length > 0 && (
            <div className="space-y-1 text-[0.71875rem] leading-relaxed opacity-90">
              {summaryLines.map((line, i) => (
                <div key={i} className={line.startsWith("#") ? "font-semibold pt-1" : ""}>
                  {line.replace(/^#+\s*/, "")}
                </div>
              ))}
            </div>
          )}
          {progress && (
            <div
              className="px-2.5 py-1.5 rounded-lg text-[0.6875rem]"
              style={{ backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.1 : 0.18) }}
            >
              {progress}
            </div>
          )}
          {err && (
            <div className="px-2.5 py-1.5 rounded-lg text-[0.6875rem] bg-red-500/12 text-red-500">
              更新失败：{err}
            </div>
          )}
        </div>

        <div
          className="px-4 py-2.5 border-t flex items-center justify-between gap-2"
          style={{ borderColor: bgIsLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.1)" }}
        >
          <button
            type="button"
            disabled={busy}
            onClick={() => onIgnoreVersion(update.latestVersion)}
            className="text-[0.65625rem] opacity-55 hover:opacity-100 cursor-pointer disabled:opacity-30"
          >
            忽略此版本
          </button>
          <div className="flex items-center gap-1.5">
            {update.releaseUrl && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void openExternalUrl(update.releaseUrl!)}
                className="px-2.5 py-1 rounded-lg border border-current/18 text-[0.6875rem] hover:bg-current/8 cursor-pointer"
              >
                查看详情
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={onRemindLater}
              className="px-2.5 py-1 rounded-lg border border-current/18 text-[0.6875rem] hover:bg-current/8 cursor-pointer"
            >
              稍后提醒
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleInstallNow()}
              className="px-3 py-1 rounded-lg text-[0.6875rem] font-semibold text-white cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: accentColor }}
            >
              {busy ? "正在更新…" : "立即下载更新"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

interface WhatsNewModalProps {
  notes: StructuredReleaseNotes;
  accentColor: string;
  bgIsLight: boolean;
  onClose: () => void;
}

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({
  notes,
  accentColor,
  bgIsLight,
  onClose
}) => {
  return createPortal(
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/35 backdrop-blur-xs font-ui text-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-[30rem] max-w-full rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: bgIsLight ? "rgba(255,253,248,0.98)" : "rgba(24,28,36,0.98)",
          borderColor: hexToRgba(accentColor, 0.4),
          color: bgIsLight ? "#22252a" : "#eceff4"
        }}
      >
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-2"
          style={{
            borderColor: bgIsLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.1)",
            backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.1 : 0.18)
          }}
        >
          <div>
            <div className="font-bold text-[0.9rem]">🎉 已更新至 FlowNote v{notes.version}</div>
            <div className="text-[0.6875rem] opacity-75 mt-0.5">{notes.headline}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-1.5 py-0.5 rounded opacity-60 hover:opacity-100 cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="p-4 space-y-3.5 max-h-[60vh] overflow-y-auto fine-scroll text-[0.75rem] leading-relaxed">
          {notes.major.length > 0 && (
            <section className="space-y-1.5">
              <div className="font-bold text-[0.78125rem] flex items-center gap-1.5" style={{ color: accentColor }}>
                <span>🚀</span>
                <span>大板块核心功能更新</span>
              </div>
              <ul className="space-y-1.5 pl-4 list-disc">
                {notes.major.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </section>
          )}

          {notes.improvements.length > 0 && (
            <section className="space-y-1.5">
              <div className="font-bold text-[0.78125rem] flex items-center gap-1.5">
                <span>✨</span>
                <span>体验与细节优化</span>
              </div>
              <ul className="space-y-1 pl-4 list-disc opacity-90">
                {notes.improvements.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </section>
          )}

          {notes.fixes.length > 0 && (
            <section className="space-y-1.5">
              <div className="font-bold text-[0.78125rem] flex items-center gap-1.5">
                <span>🛠</span>
                <span>问题修复</span>
              </div>
              <ul className="space-y-1 pl-4 list-disc opacity-85">
                {notes.fixes.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div
          className="px-4 py-2.5 border-t flex items-center justify-between"
          style={{ borderColor: bgIsLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.1)" }}
        >
          <span className="text-[0.625rem] opacity-55">以后随时可在「设置 → 扩展与关于」重看更新说明</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1 rounded-lg text-[0.71875rem] font-semibold text-white cursor-pointer"
            style={{ backgroundColor: accentColor }}
          >
            知道了，开始使用
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
