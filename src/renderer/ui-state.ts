// What the renderer remembers between page visits and app restarts (issue #452). The one owner of window.localStorage
// in the renderer: every page reads and writes through here, never storage directly (a test checks it).
// App.tsx draws one page at a time, so leaving a page unmounts it; page-local useState is lost on every visit.
//   "session": kept in memory until the app closes (half-typed text, tabs, filters, scroll, the last loaded data).
//   saved codec: kept on this computer across restarts (layout choices), stored under the key as given.
import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore, type RefObject, type SetStateAction } from "react";

/** How a saved value is written as text. Old keys keep their old formats, so nothing the user set resets. */
export type Codec<T> = { read: (raw: string) => T | undefined; write: (value: T) => string };
export type Keep<T> = "session" | { saved: Codec<T> };

/** JSON, with an optional check; a value that fails it reads as missing. */
export function json<T>(check?: (value: unknown) => T | undefined): Codec<T> {
  return {
    read: (raw) => { try { const value: unknown = JSON.parse(raw); return check ? check(value) : value as T; } catch { return undefined; } },
    write: (value) => JSON.stringify(value),
  };
}

/** One of a fixed list of words, stored as the word itself. */
export function oneOf<T extends string>(values: readonly T[]): Codec<T> {
  return { read: (raw) => (values as readonly string[]).includes(raw) ? raw as T : undefined, write: (value) => value };
}

/** A yes/no stored as two words ("open"/"closed" by default). Anything else reads as missing. */
export function flag(on = "open", off = "closed"): Codec<boolean> {
  return { read: (raw) => raw === on ? true : raw === off ? false : undefined, write: (value) => value ? on : off };
}

// ---- Values two places show at once (useSharedUiState) ----

const watchers = new Map<string, Set<() => void>>();
function tellWatchers(key: string): void { for (const tell of [...watchers.get(key) ?? []]) tell(); }

// ---- Saved on this computer ----

export function readSaved(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

export function writeSaved(key: string, raw: string): void {
  try { window.localStorage.setItem(key, raw); } catch { /* storage unavailable: kept for this session only */ }
  tellWatchers(key);
}

export function forgetSaved(key: string): void {
  try { window.localStorage.removeItem(key); } catch { /* storage unavailable */ }
}

/** The saved store as a Storage-shaped object, for helpers that take one (chat history). */
export const savedStore = { getItem: readSaved, setItem: writeSaved, removeItem: forgetSaved };

/** Open this job once the window has reloaded on another candidate (Recruiter Edition). */
export const OPEN_JOB_REQUEST = "sensei-open-job";

/** A one-time request that survives a window reload (open this job after switching candidates). */
export function leaveRequest(key: string, value: string): void {
  try { window.sessionStorage.setItem(key, value); } catch { /* storage unavailable: the request is dropped */ }
}

export function takeRequest(key: string): string | null {
  try { const value = window.sessionStorage.getItem(key); window.sessionStorage.removeItem(key); return value; } catch { return null; }
}

export function loadSaved<T>(key: string, codec: Codec<T>, fallback: T): T {
  const raw = readSaved(key);
  if (raw === null) return fallback;
  return codec.read(raw) ?? fallback;
}

export function storeSaved<T>(key: string, codec: Codec<T>, value: T): void {
  writeSaved(key, codec.write(value));
}

// ---- Kept for this session ----

const memory = new Map<string, unknown>();

export function readSession<T>(key: string): T | undefined {
  return memory.get(key) as T | undefined;
}

export function writeSession<T>(key: string, value: T): void {
  memory.set(key, value);
  tellWatchers(key);
}

/** Tests only: start from an empty session. */
export function clearSession(): void { memory.clear(); }

function load<T>(key: string, initial: T | (() => T), keep: Keep<T>): T {
  const fallback = () => typeof initial === "function" ? (initial as () => T)() : initial;
  if (keep === "session") return memory.has(key) ? memory.get(key) as T : fallback();
  return loadSaved(key, keep.saved, fallback());
}

function store<T>(key: string, value: T, keep: Keep<T>): void {
  if (keep === "session") writeSession(key, value);
  else storeSaved(key, keep.saved, value);
}

/** useState that outlives the page. A key that names a job ("job:<id>:view") gives each job its own value. */
export function useUiState<T>(key: string, initial: T | (() => T), keep: Keep<T> = "session"): [T, (next: SetStateAction<T>) => void] {
  const [entry, setEntry] = useState(() => ({ key, value: load(key, initial, keep) }));
  let current = entry;
  if (entry.key !== key) { current = { key, value: load(key, initial, keep) }; setEntry(current); }
  const set = useCallback((next: SetStateAction<T>) => {
    setEntry((previous) => {
      const base = previous.key === key ? previous.value : load(key, initial, keep);
      const value = typeof next === "function" ? (next as (old: T) => T)(base) : next;
      store(key, value, keep);
      return { key, value };
    });
  }, [key]); // `initial` and a codec object only matter for a new key.
  return [current.value, set];
}

/**
 * A page's open part, which the sidebar marks and changes too (#817): every place with this key shows the same word at
 * once, also after a plain writeSession or writeSaved. Words only, so the same value is always the same snapshot.
 */
export function useSharedUiState<T extends string>(key: string, initial: T, keep: Keep<T> = "session"): [T, (next: T) => void] {
  const watch = useCallback((tell: () => void) => {
    const set = watchers.get(key) ?? new Set<() => void>();
    watchers.set(key, set.add(tell));
    return () => { set.delete(tell); };
  }, [key]);
  const read = () => load(key, initial, keep);
  return [useSyncExternalStore(watch, read, read), (next) => store(key, next, keep)];
}

const drafts = new Map<string, string>();

/**
 * Half-typed text that outlives its page, but not a reload. Its box may be off the screen, so opening another candidate
 * looks here as well as at the editors (switch-candidate.ts, #717). `name` says what the text is in that question.
 */
export function useTypedDraft(key: string, name: string): [string, (next: SetStateAction<string>) => void] {
  drafts.set(key, name);
  const [value, set] = useUiState(key, "");
  // Kept at once: a box that has left the screen never runs its update, and saved text would be asked about again (#718).
  const write = useCallback((next: SetStateAction<string>) => {
    writeSession(key, typeof next === "function" ? next(readSession<string>(key) ?? "") : next);
    set(next);
  }, [key, set]);
  return [value, write];
}
/** The names of the boxes that hold text now, each once. */
export const typedDraftNames = () => [...new Set([...drafts].filter(([key]) => readSession<string>(key)?.trim()).map(([, name]) => name))];
export const hasTypedDraft = () => typedDraftNames().length > 0;
export const dropTypedDrafts = () => { for (const key of drafts.keys()) memory.delete(key); };

/** Brings a scrolling element back to where it was the last time this key was shown (top when never shown). */
export function useScrollMemory(key: string, ref: RefObject<HTMLElement | null>): void {
  // In the same step as the new page: a shorter page moves the scroll by itself, and that is not where the person was.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const slot = `scroll:${key}`;
    const target = readSession<number>(slot) ?? 0;
    let restoring = true;
    let frames = 0;
    let frame = 0;
    // Content may still be loading: try for a few frames until the page is tall enough.
    const restore = () => {
      element.scrollTop = target;
      if (Math.abs(element.scrollTop - target) < 2 || ++frames > 20) { restoring = false; return; }
      frame = window.requestAnimationFrame(restore);
    };
    restore();
    const onScroll = () => { if (!restoring) writeSession(slot, element.scrollTop); };
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.cancelAnimationFrame(frame); element.removeEventListener("scroll", onScroll); };
  }, [key, ref]);
}
