/**
 * Scoped Undo/Redo History Manager for FlowNote.
 * Maintains independent 50-step stacks per editing surface (e.g. `day:2026-12-14`,
 * `project-outline:<id>`, `project-notes:<id>`, `daily-note:2026-12-14`) with
 * 600ms typing coalescing so continuous typing undoes cleanly as one logical step
 * while never accidentally undoing edits in another tab or date.
 */

export interface UndoEntry<T = unknown> {
  id: string;
  scope: string;
  actionLabel: string;
  timestamp: number;
  before: T;
  after: T;
  coalesceKey?: string;
}

interface ScopeStack<T = unknown> {
  undo: UndoEntry<T>[];
  redo: UndoEntry<T>[];
}

const MAX_STEPS_PER_SCOPE = 50;
const COALESCE_WINDOW_MS = 600;

export class ScopedUndoManager {
  private stacks = new Map<string, ScopeStack>();
  private lastActiveByGroup = new Map<string, string>();
  private seq = 0;

  push<T>(opts: {
    scope: string;
    group?: string;
    actionLabel: string;
    before: T;
    after: T;
    coalesceKey?: string;
    now?: number;
  }): void {
    const now = opts.now ?? Date.now();
    const stack = this.ensureStack<T>(opts.scope);
    const top = stack.undo[stack.undo.length - 1];
    if (
      opts.coalesceKey &&
      top &&
      top.coalesceKey === opts.coalesceKey &&
      now - top.timestamp <= COALESCE_WINDOW_MS
    ) {
      top.after = opts.after;
      top.timestamp = now;
      top.actionLabel = opts.actionLabel;
    } else {
      stack.undo.push({
        id: `u_${++this.seq}`,
        scope: opts.scope,
        actionLabel: opts.actionLabel,
        timestamp: now,
        before: opts.before,
        after: opts.after,
        coalesceKey: opts.coalesceKey
      });
      if (stack.undo.length > MAX_STEPS_PER_SCOPE) {
        stack.undo.shift();
      }
    }
    stack.redo = [];
    if (opts.group) {
      this.lastActiveByGroup.set(opts.group, opts.scope);
    }
  }

  canUndo(scope: string): boolean {
    return (this.stacks.get(scope)?.undo.length ?? 0) > 0;
  }

  canRedo(scope: string): boolean {
    return (this.stacks.get(scope)?.redo.length ?? 0) > 0;
  }

  peekUndo<T = unknown>(scope: string): UndoEntry<T> | null {
    const arr = this.stacks.get(scope)?.undo;
    if (!arr || arr.length === 0) return null;
    return arr[arr.length - 1] as UndoEntry<T>;
  }

  peekRedo<T = unknown>(scope: string): UndoEntry<T> | null {
    const arr = this.stacks.get(scope)?.redo;
    if (!arr || arr.length === 0) return null;
    return arr[arr.length - 1] as UndoEntry<T>;
  }

  getUndoList(scope: string, limit = 15): Array<{ id: string; actionLabel: string; timestamp: number }> {
    const arr = this.stacks.get(scope)?.undo ?? [];
    return arr
      .slice(-limit)
      .reverse()
      .map((e) => ({ id: e.id, actionLabel: e.actionLabel, timestamp: e.timestamp }));
  }

  undo<T = unknown>(scope: string): UndoEntry<T> | null {
    const stack = this.stacks.get(scope) as ScopeStack<T> | undefined;
    if (!stack || stack.undo.length === 0) return null;
    const entry = stack.undo.pop()!;
    stack.redo.push(entry);
    if (stack.redo.length > MAX_STEPS_PER_SCOPE) stack.redo.shift();
    return entry;
  }

  redo<T = unknown>(scope: string): UndoEntry<T> | null {
    const stack = this.stacks.get(scope) as ScopeStack<T> | undefined;
    if (!stack || stack.redo.length === 0) return null;
    const entry = stack.redo.pop()!;
    stack.undo.push(entry);
    if (stack.undo.length > MAX_STEPS_PER_SCOPE) stack.undo.shift();
    return entry;
  }

  /**
   * Undoes multiple steps down to (and including) the entry with `entryId`,
   * returning the final entry whose `before` state should be restored.
   */
  undoToEntry<T = unknown>(scope: string, entryId: string): UndoEntry<T> | null {
    const stack = this.stacks.get(scope) as ScopeStack<T> | undefined;
    if (!stack || stack.undo.length === 0) return null;
    const idx = stack.undo.findIndex((e) => e.id === entryId);
    if (idx < 0) return null;
    let lastPopped: UndoEntry<T> | null = null;
    while (stack.undo.length > idx) {
      lastPopped = stack.undo.pop()!;
      stack.redo.push(lastPopped);
      if (stack.redo.length > MAX_STEPS_PER_SCOPE) stack.redo.shift();
    }
    return lastPopped;
  }

  getLastActiveScope(group: string, fallbackScope: string): string {
    return this.lastActiveByGroup.get(group) || fallbackScope;
  }

  clearScope(scope: string): void {
    this.stacks.delete(scope);
  }

  private ensureStack<T>(scope: string): ScopeStack<T> {
    let stack = this.stacks.get(scope) as ScopeStack<T> | undefined;
    if (!stack) {
      stack = { undo: [], redo: [] };
      this.stacks.set(scope, stack as ScopeStack);
    }
    return stack;
  }
}

export function formatHistoryTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}
