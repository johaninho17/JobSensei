// Two texts side by side (U229): what they ask at the left, the document at the right. Choosing one side marks the other
// and brings it into view. The focus moves only when a line is asked for from outside. Where both don't fit, the list folds to a button (shell-layout.ts).
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { listFolds, pageFolds, useWidthRule } from "./shell-layout";
import { changedLines, firstRequests, pairOf, requestGroups, type Picked, type Request } from "./two-texts";
import { MetMark, SourceMark } from "./StageMark";
import { REQUEST_MET, REQUEST_WORDS } from "./words";
import { theirWords } from "../shared/whose";

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Brings a request or a line into view. The focus stays where it is. */
function show(root: HTMLElement | null, kind: "line" | "request", id: string | undefined): void {
  if (id) root?.querySelector(`[data-${kind}="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest", behavior: calm() ? "auto" : "smooth" });
}

export function TwoTexts({ listTitle, list, picked, requests, page = false, children }: {
  listTitle: string;
  /** Usually a RequestList; it can be anything that stands beside the document, such as the full posting. */
  list: ReactNode;
  /** Kept in state by the page: a new object, even for the same line, brings it into view again. */
  picked: Picked;
  requests: Request[];
  /** The document is the finished page, which needs more room than lines of text do (#805). */
  page?: boolean;
  /** The document. Its lines carry `data-line` (LineCard does). */
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const folded = useWidthRule(root, page ? pageFolds : listFolds);
  const [asked, setAsked] = useState(false);
  useEffect(() => setAsked(false), [page]);
  const listOn = !folded || asked;
  const pair = pairOf(picked, requests);
  const first = useRef(true);
  useEffect(() => {
    const opening = first.current;
    first.current = false;
    if (!picked) return;
    if (picked.side === "line") {
      show(root.current, "request", pair.requests[0]);
      if (root.current?.contains(document.activeElement)) return;
      // Asked for from outside, by the next step or the Agy panel: the line comes into view and gets the focus, on its
      // text, never on a choice.
      setAsked(false);
      const frame = requestAnimationFrame(() => {
        show(root.current, "line", picked.id);
        if (!opening) root.current?.querySelector<HTMLElement>(`[data-line="${CSS.escape(picked.id)}"] .line-why`)?.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(frame);
    }
    if (!pair.lines.length) return;
    // In one column the document comes back, with the line marked.
    setAsked(false);
    const frame = requestAnimationFrame(() => show(root.current, "line", pair.lines[0]));
    return () => cancelAnimationFrame(frame);
  }, [picked]);
  return <div className={folded ? "two-texts is-folded" : "two-texts"} ref={root}>
    {folded && <button type="button" className="btn-quiet two-texts-switch" aria-expanded={asked} onClick={() => setAsked(!asked)}>{asked ? "Back to the document" : listTitle}</button>}
    {/* Folded, not gone: it comes back as it was, with all its requests open if they were. */}
    <section className="two-texts-list" aria-label={listTitle} hidden={!listOn}>{!folded && <h2 className="source-head by-posting"><SourceMark source="posting" />{listTitle}</h2>}{list}</section>
    {/* Hidden, not gone: words being typed in it stay. */}
    <div className="two-texts-doc" hidden={folded && asked}>{children}</div>
  </div>;
}

/** The requests of a posting. One that goes with no line can't be chosen, so it is text. */
export function RequestList({ requests, picked, lineWords, onPick, under }: { requests: Request[]; picked: Picked; /** The words of a line, to name the one the chosen request goes with. */ lineWords: (id: string) => string | undefined; onPick: (id: string | null) => void; /** What stands below a request, outside its button. */ under?: (id: string) => ReactNode }) {
  const marked = pairOf(picked, requests).requests;
  const [all, setAll] = useState(false);
  const first = firstRequests(requests);
  // One more than the few is shown too: a button for a single request saves nothing. A request the person chose joins the few.
  const open = all || requests.length <= first.size + 1;
  const shown = (id: string) => open || first.has(id) || marked.includes(id);
  const row = (request: Request) => {
    const on = marked.includes(request.id);
    // Only for the request the person chose: a chosen line is already marked, and its words under every request it
    // answers would only push the list down.
    const goesWith = on && picked?.side === "request" ? request.lines.map(lineWords).find(Boolean) : undefined;
    const met = request.state === "met" && <span className="request-met" title={theirWords(REQUEST_MET)}><MetMark /><span className="sr-only">{theirWords(REQUEST_MET)}</span></span>;
    const words = <>{request.text}{met}{request.state && request.state !== "met" && <small className={request.state === "missing" ? "is-missing" : undefined}>{theirWords(REQUEST_WORDS[request.state])}</small>}{goesWith && <small className="goes-with">Goes with: {goesWith}</small>}</>;
    return <li key={request.id} data-request={request.id} className={on ? "is-on" : undefined}>
      {request.lines.length ? <button type="button" aria-pressed={on} onClick={() => onPick(on ? null : request.id)}>{words}</button> : <div>{words}</div>}
      {under?.(request.id)}
    </li>;
  };
  const groups = requestGroups(requests).map((group) => ({ ...group, requests: group.requests.filter((request) => shown(request.id)) })).filter((group) => group.requests.length);
  return <>{groups.map((group) => <section key={group.title ?? "all"} aria-label={group.title ?? undefined}>
    {group.title && <h3 className="request-group">{group.title}</h3>}
    <ul className="request-list">{group.requests.map(row)}</ul>
  </section>)}
    {requests.length > first.size + 1 && <button type="button" className="btn-link request-more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${requests.length}`}</button>}
  </>;
}

/**
 * The lines that changed since the page last read the file, by Agy or another program. The first one comes into view,
 * unless the person is typing in the document: then it is only marked. `own` is called with the words of every line the
 * page itself saves, so those are not marked. `document` names the file; another file starts afresh.
 */
export function useOutsideChanges(root: RefObject<HTMLElement | null>, document_: string, lines: Array<{ id: string; text: string }>): { changed: string[]; own: (text: string) => void } {
  const before = useRef<{ document: string; lines: Array<{ id: string; text: string }> } | null>(null);
  const mine = useRef(new Set<string>());
  const [changed, setChanged] = useState<string[]>([]);
  const words = lines.map((line) => line.text).join("\n");
  useEffect(() => {
    const last = before.current;
    if (lines.length) before.current = { document: document_, lines };
    if (!last || !lines.length || last.document !== document_) { mine.current.clear(); setChanged([]); return; }
    const found = changedLines(last.lines, lines, mine.current);
    // A line the person has since written themselves is no longer news.
    const theirs = new Set(lines.filter((line) => mine.current.has(line.text)).map((line) => line.id));
    if (theirs.size) setChanged((now) => now.filter((id) => !theirs.has(id)));
    mine.current.clear();
    if (!found.length) return;
    setChanged(found);
    const typing = root.current?.contains(document.activeElement) && document.activeElement?.matches("textarea, input");
    if (typing) return;
    const frame = requestAnimationFrame(() => show(root.current, "line", found[0]));
    return () => cancelAnimationFrame(frame);
  }, [document_, words]);
  return { changed, own: (text) => { mine.current.add(text); } };
}
