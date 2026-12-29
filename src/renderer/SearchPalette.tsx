import { useEffect, useMemo, useRef, useState } from "react";
import type { SearchResult, SearchResultKind } from "../shared/schemas";
import { readSaved, writeSaved } from "./ui-state";

export type PaletteAction = {
  id: string;
  title: string;
  subtitle: string;
  keywords: string;
  run: () => void;
  /** Shown next to the action so people learn the shortcut. */
  shortcut?: string;
};

const RECENTS_KEY = "sensei-palette-recent";
function readRecents(): string[] {
  try { return JSON.parse(readSaved(RECENTS_KEY) ?? "[]") as string[]; } catch { return []; }
}
function rememberRecent(id: string): void {
  writeSaved(RECENTS_KEY, JSON.stringify([id, ...readRecents().filter((value) => value !== id)].slice(0, 5)));
}
const KIND_LABEL: Record<SearchResultKind, string> = { job: "Job", career: "Context", application: "File", interview: "Interview", action: "Action" };

export type PaletteEntry =
  | { type: "result"; result: SearchResult }
  | { type: "action"; action: PaletteAction };

const same = (a: string | null, b: string) => a !== null && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * What Enter opens, and what is marked: the entry the person moved to with the arrow keys, else the one job whose company
 * or title is exactly what they typed (U229), else the first match (#718). -1, before anything is typed, opens nothing.
 */
export function entryForEnter(query: string, entries: PaletteEntry[], moved: number): number {
  if (moved >= 0) return moved < entries.length ? moved : -1;
  const exact = entries.flatMap((entry, index) => entry.type === "result" && entry.result.kind === "job" && [entry.result.title, entry.result.company, entry.result.subtitle].some((name) => same(name, query)) ? [index] : []);
  if (exact.length === 1) return exact[0]!;
  return query.trim() ? entries.findIndex((entry) => entry.type === "action" || entry.result.kind === "job" || Boolean(entry.result.relativePath)) : -1;
}

const resultGroups: Array<[SearchResultKind, string]> = [
  ["job", "Jobs"],
  ["career", "Career context"],
  ["application", "Application files"],
  ["interview", "Interview and challenge material"],
];

export function SearchPalette({ open, actions, onClose, onOpenResult }: { open: boolean; actions: PaletteAction[]; onClose: () => void; onOpenResult: (result: SearchResult) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  /** The entry the arrow keys moved to; -1 until they are used. */
  const [moved, setMoved] = useState(-1);

  const listRef = useRef<HTMLDivElement>(null);
  /** The arrow keys keep the marked result in sight; the mouse never scrolls the list. */
  const move = (to: number) => {
    setMoved(to);
    window.requestAnimationFrame(() => listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }));
  };

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setResults([]);
    setError("");
    setMoved(-1);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    if (!open || !query.trim()) {
      setResults([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setResults([]);
    setError("");
    const timer = window.setTimeout(() => {
      void window.sensei.search.query({ query, limit: 60 })
        .then((response) => { if (!cancelled) setResults(response.results); })
        .catch((caught: unknown) => { if (!cancelled) setError(caught instanceof Error ? caught.message : "Search could not run."); })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, 140);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const matchingActions = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) {
      // Before typing: recent actions first, then the rest.
      const recents = readRecents();
      return [...recents.map((id) => actions.find((action) => action.id === id)).filter((action): action is PaletteAction => Boolean(action)), ...actions.filter((action) => !recents.includes(action.id))];
    }
    const words = normalized.split(/\s+/);
    return actions.filter((action) => { const text = `${action.title} ${action.subtitle} ${action.keywords}`.toLowerCase(); return words.every((word) => text.includes(word)); });
  }, [actions, query, open]);
  const orderedResults = useMemo(() => resultGroups.flatMap(([kind]) => results.filter((result) => result.kind === kind)), [results]);
  const entries = useMemo<PaletteEntry[]>(() => [
    ...orderedResults.map((result) => ({ type: "result" as const, result })),
    ...matchingActions.map((action) => ({ type: "action" as const, action })),
  ], [orderedResults, matchingActions]);

  // Results that arrive after an arrow key change what stands where, so the place is chosen again.
  useEffect(() => setMoved(-1), [entries]);
  // While the search is still out, only actions are listed; none of them is marked for Enter before the jobs arrive.
  const activeIndex = loading && moved < 0 ? -1 : entryForEnter(query, entries, moved);

  if (!open) return null;

  function choose(entry: PaletteEntry) {
    if (entry.type === "result") onOpenResult(entry.result);
    else { rememberRecent(entry.action.id); entry.action.run(); }
    onClose();
  }

  function indexForResult(id: string): number {
    return entries.findIndex((entry) => entry.type === "result" && entry.result.id === id);
  }

  function indexForAction(id: string): number {
    return entries.findIndex((entry) => entry.type === "action" && entry.action.id === id);
  }

  return <div className="search-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="search-palette" role="dialog" aria-modal="true" aria-label="Search Sensei workspace" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }}>
      <div className="search-input-row">
        <span aria-hidden="true">⌕</span>
        <input
          ref={inputRef}
          value={query}
          placeholder="Search jobs, context, artifacts, and actions…"
          aria-label="Search jobs, context, artifacts, and actions"
          onChange={(event) => { setQuery(event.target.value); setMoved(-1); }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") { event.preventDefault(); move(Math.min(entries.length - 1, activeIndex + 1)); }
            if (event.key === "ArrowUp") { event.preventDefault(); move(activeIndex < 0 ? entries.length - 1 : Math.max(0, activeIndex - 1)); }
            if (event.key === "Enter" && entries[activeIndex]) { event.preventDefault(); choose(entries[activeIndex]); }
          }}
        />
        <kbd>Esc</kbd>
      </div>
      <div className="search-results" ref={listRef} role="listbox" aria-label="Search results">
        {loading && <p className="search-state">Searching local workspace…</p>}
        {error && <p className="search-state is-error">{error}</p>}
        {!loading && !error && resultGroups.map(([kind, label]) => {
          const grouped = results.filter((result) => result.kind === kind);
          if (!grouped.length) return null;
          return <section className="search-group" key={kind}><h2>{label}<span>{grouped.length}</span></h2>{grouped.map((result) => {
            const index = indexForResult(result.id);
            return <button key={result.id} className={index === activeIndex ? "is-active" : ""} role="option" aria-selected={index === activeIndex} disabled={result.kind !== "job" && !result.relativePath} onClick={() => choose({ type: "result", result })}>
              <span className="search-result-icon">{KIND_LABEL[kind]}</span>
              <span className="search-result-copy"><strong>{result.title}</strong><small>{[result.subtitle, result.relativePath].filter(Boolean).join(" · ")}</small>{result.excerpt && <em>{result.excerpt}</em>}</span>
            </button>;
          })}</section>;
        })}
        {!loading && matchingActions.length > 0 && <section className="search-group"><h2>{query.trim() ? "Actions" : "Actions, recent first"}<span>{matchingActions.length}</span></h2>{matchingActions.map((action) => {
          const index = indexForAction(action.id);
          return <button key={action.id} className={index === activeIndex ? "is-active" : ""} role="option" aria-selected={index === activeIndex} onClick={() => choose({ type: "action", action })}>
            <span className="search-result-icon">Action</span>
            <span className="search-result-copy"><strong>{action.title}</strong><small>{action.subtitle}</small></span>
            {action.shortcut && <kbd className="search-shortcut">{action.shortcut}</kbd>}
          </button>;
        })}</section>}
        {!loading && !error && query.trim() && results.length === 0 && matchingActions.length === 0 && <p className="search-state">No matching workspace results.</p>}
      </div>
      <footer className="search-footer"><span>↑↓ to move</span><span>↵ to open</span><span>? for all shortcuts</span></footer>
    </section>
  </div>;
}
