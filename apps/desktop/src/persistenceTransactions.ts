import { invoke } from "@tauri-apps/api/core";
import { BaseRef, MergeConflict, currentRoot, setCurrentRoot } from "./concurrentMerge";
import type { CrossDateOperation } from "./crossDateMove";

export type PersistenceConflictDetail = {
  root: string;
  kind: string;
  id: string;
  message: string;
  path: string;
  count: number;
  base: string | null;
  remote: string | null;
  attempted: string;
  reason: string;
  operation?: CrossDateOperation;
};

export type PersistGuardedOptions = {
  /** When true (daily markdown), empty/whitespace-only content represents non-existent file (`null`). */
  emptyAsNull?: boolean;
  /** Custom canonical normalizer for comparison & post-write baseline updates. */
  normalize?: (raw: string | null | undefined) => string | null;
  /** A transaction leg is not independently replayable as a normal daily edit. */
  operation?: CrossDateOperation;
  /** Validate the actual post-write snapshot for a transaction leg. */
  validateCommitted?: (raw: string | null) => void;
};

type ConflictEntry = {
  path: string;
  base: string | null;
  reason: string;
  attempted: string;
  count: number;
  operation?: CrossDateOperation;
};

const refs = new Map<string, BaseRef>();
const tails = new Map<string, Promise<unknown>>();
const activeConflicts = new Map<string, ConflictEntry>();

const key = (kind: string, id: string) => kind + ":" + id;
const conflictKey = (root: string, kind: string, id: string) => `${root}::${kind}:${id}`;

/** Normalize markdown EOL and trailing whitespace to match Rust disk persistence. */
export function normalizeMarkdownRaw(
  raw: string | null | undefined,
  emptyAsNull = false
): string | null {
  if (raw === null || raw === undefined) return null;
  const lf = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (lf.trim() === "") return emptyAsNull ? null : "";
  return `${lf.trimEnd()}\n`;
}

export function rememberBaseline(kind: string, id: string, raw: string | null): BaseRef {
  const k = key(kind, id);
  const ref = { key: k, raw, root: currentRoot() };
  refs.set(k, ref);
  return ref;
}

export function baseline(kind: string, id = ""): BaseRef {
  return refs.get(key(kind, id)) || rememberBaseline(kind, id, null);
}

export function setPersistenceRoot(root: string) {
  const old = currentRoot();
  if (old && old !== root) {
    for (const r of refs.values()) r.root ??= old;
    refs.clear();
    activeConflicts.clear();
  }
  setCurrentRoot(root);
}

export function clearConflictCacheFor(root: string, kind: string, id: string) {
  activeConflicts.delete(conflictKey(root, kind, id));
}

export async function persistGuarded(
  kind: string,
  id: string,
  command: string,
  payload: Record<string, unknown>,
  desired: string,
  ref: BaseRef,
  merge: (base: string | null, local: string, remote: string | null) => string,
  options?: PersistGuardedOptions
): Promise<string | null> {
  const k = key(kind, id);
  const rootAtSchedule = ref.root ?? currentRoot();
  const previous = tails.get(k) || Promise.resolve();
  const norm =
    options?.normalize ||
    (options?.emptyAsNull
      ? (raw: string | null | undefined) => normalizeMarkdownRaw(raw, true)
      : undefined);

  const next = previous.catch(() => {}).then(async () => {
    const rawBase = ref.raw;
    const base = norm ? norm(rawBase) : rawBase;
    const desiredNorm = norm ? norm(desired) : desired;
    const expectedRoot = rootAtSchedule ?? (await invoke<string>("get_flownote_dir"));
    ref.root ??= expectedRoot;
    let lastRemote: string | null = null;
    try {
      for (let i = 0; i < 6; i++) {
        const remote = await invoke<string | null>("read_persistence_document", {
          kind,
          id,
          expectedRoot
        });
        lastRemote = remote;
        const remoteNorm = norm ? norm(remote) : remote;

        // Blank day that does not exist on disk + empty desired content = clean no-op (`null`).
        if (options?.emptyAsNull && base === null && remoteNorm === null && desiredNorm === null) {
          ref.raw = null;
          clearConflictCacheFor(expectedRoot, kind, id);
          return null;
        }

        const didMerge = remoteNorm !== base;
        const localForWrite = desiredNorm === null ? "" : desiredNorm;
        const content = didMerge ? merge(base, localForWrite, remoteNorm) : localForWrite;
        const contentForCompare = norm ? norm(content) : content;

        // If a merge produced the exact bytes already on disk, avoid a redundant write.
        if (didMerge && contentForCompare === remoteNorm) {
          options?.validateCommitted?.(remoteNorm);
          ref.raw = desiredNorm;
          clearConflictCacheFor(expectedRoot, kind, id);
          return remoteNorm;
        }

        try {
          const persisted = await invoke<string | null | void>(command, {
            ...payload,
            content,
            expected: remote,
            expectedRoot
          });
          // Rust Result<(), _> becomes JSON null across the Tauri bridge, not
          // undefined. Null is an on-disk absence only for the nullable daily
          // Markdown contract. JSON documents persist exact submitted bytes.
          const committedRaw =
            typeof persisted === "string"
              ? (norm ? norm(persisted) : persisted)
              : persisted === null && options?.emptyAsNull
                ? null
                : contentForCompare;
          // A transaction leg must be verified against a fresh disk read,
          // not just the return value of its command. A failed validation
          // goes through the same scoped recovery-copy/warning path.
          let confirmedRaw = committedRaw;
          if (options?.validateCommitted) {
            const confirmed = await invoke<string | null>("read_persistence_document", { kind, id, expectedRoot });
            lastRemote = confirmed;
            confirmedRaw = norm ? norm(confirmed) : confirmed;
            options.validateCommitted(confirmedRaw);
          }
          clearConflictCacheFor(expectedRoot, kind, id);
          // Retain what THIS editor actually submitted when a 3-way merge included
          // external-only changes, so remote fields stay external until adopted.
          ref.raw = didMerge ? desiredNorm : committedRaw;
          return confirmedRaw;
        } catch (e) {
          if (String(e).includes("STALE_WRITE")) continue;
          throw e;
        }
      }
      throw new MergeConflict("continuous concurrent writer");
    } catch (e) {
      const reason = String(e);
      const ck = conflictKey(expectedRoot, kind, id);
      const prevConflict = activeConflicts.get(ck);
      const sameUnresolved =
        prevConflict && prevConflict.base === base && prevConflict.reason === reason &&
        JSON.stringify(prevConflict.operation) === JSON.stringify(options?.operation);
      let where = "";
      let count = 1;
      if (sameUnresolved && prevConflict.attempted === desired && prevConflict.path) {
        where = prevConflict.path;
        count = prevConflict.count + 1;
        prevConflict.count = count;
      } else {
        const reusePath = sameUnresolved && prevConflict.path ? prevConflict.path : undefined;
        count = sameUnresolved ? prevConflict.count + 1 : 1;
        try {
          where = await invoke<string>("record_persistence_conflict", {
            kind,
            id,
            base,
            attempted: desired,
            reason,
            expectedRoot,
            ...(reusePath ? { reusePath } : {}),
            ...(options?.operation ? { operation: options.operation } : {})
          });
        } catch {
          try {
            const n = "flownote-unsaved-" + Date.now() + "-" + Math.random().toString(36).slice(2);
            localStorage.setItem(
              n,
              JSON.stringify({ kind, id, base, current: lastRemote, attempted: desired, reason, operation: options?.operation })
            );
            where = "本窗口恢复记录 " + n;
          } catch {
            /* no false claim */
          }
        }
        if (where) {
          activeConflicts.set(ck, { path: where, base, reason, attempted: desired, count, operation: options?.operation });
        }
      }

      const countHint = count > 1 ? `（已合并 ${count} 次相同冲突提示）` : "";
      const msg =
        `本次更改未覆盖现有数据${countHint}。` +
        (where
          ? `待处理副本：${where}。`
          : "无法建立恢复副本，请保持此窗口打开并复制未保存内容。");
      if (typeof window !== "undefined") {
        const detail: PersistenceConflictDetail = {
          root: expectedRoot,
          kind,
          id,
          message: msg,
          path: where,
          count,
          base,
          remote: lastRemote,
          attempted: desired,
          reason,
          operation: options?.operation
        };
        const handled = !window.dispatchEvent(
          new CustomEvent("flownote-persistence-conflict", { detail, cancelable: true })
        );
        if (!handled) window.alert(msg);
      }
      throw new Error(msg);
    }
  });

  tails.set(k, next);
  try {
    return (await next) as string | null;
  } finally {
    if (tails.get(k) === next) tails.delete(k);
  }
}
