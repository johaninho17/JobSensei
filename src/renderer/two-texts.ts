// What they ask and what the resume says, and how the two belong together (U229). TwoTexts.tsx draws it.
import type { PagePreview } from "../shared/schemas";
import { REQUEST_GROUPS, type RequestState } from "./words";

export type Request = {
  id: string;
  text: string;
  /** A requirement or a duty of the job; absent where the list holds something else. */
  kind?: "required" | "responsibility" | null;
  /** Null before a draft, or when the saved evaluation names no evidence: then nothing is said about it. */
  state: RequestState | null;
  /** The lines of the document it goes with. */
  lines: string[];
};
export type Picked = { side: "request" | "line"; id: string } | null;

/** Everything marked for what the person chose: a request marks its lines, a line marks its requests. */
export function pairOf(picked: Picked, requests: Request[]): { requests: string[]; lines: string[] } {
  if (!picked) return { requests: [], lines: [] };
  if (picked.side === "line") return { requests: requests.filter((request) => request.lines.includes(picked.id)).map((request) => request.id), lines: [picked.id] };
  return { requests: [picked.id], lines: requests.find((request) => request.id === picked.id)?.lines ?? [] };
}

/** Those that need a look come first; otherwise the posting's own order. */
export function inOrder(requests: Request[]): Request[] {
  const needsLook = (request: Request) => request.state === "missing" || request.state === "unused";
  return [...requests.filter(needsLook), ...requests.filter((request) => !needsLook(request))];
}

/** Requirements and duties apart (#789), each with its heading; one list without headings when only one kind is known. */
export function requestGroups(requests: Request[]): Array<{ title: string | null; requests: Request[] }> {
  const duties = requests.filter((request) => request.kind === "responsibility");
  const rest = requests.filter((request) => request.kind !== "responsibility");
  if (!duties.length || !rest.some((request) => request.kind === "required")) return [{ title: null, requests: inOrder(requests) }];
  return [{ title: REQUEST_GROUPS.required, requests: inOrder(rest) }, { title: REQUEST_GROUPS.responsibility, requests: inOrder(duties) }];
}

/** How many requests stand open; the rest is behind one button, because few people read twelve of them (#789). */
export const FIRST_REQUESTS = 5;
/** The requests to read first: those that need a look, then the posting's own order, what the job requires before duties. */
export function firstRequests(requests: Request[]): Set<string> {
  const urgent = (request: Request) => request.state === "missing" || request.state === "unused" ? 0 : request.state === "close" ? 1 : request.kind === "responsibility" ? 3 : 2;
  return new Set([...requests].sort((a, b) => urgent(a) - urgent(b)).slice(0, FIRST_REQUESTS).map((request) => request.id));
}

/** The lines whose words were not in the document before, except those the person wrote here just now. */
export function changedLines(before: Array<{ text: string }>, after: Array<{ id: string; text: string }>, own: ReadonlySet<string> = new Set()): string[] {
  const left = new Map<string, number>();
  for (const { text } of before) left.set(text, (left.get(text) ?? 0) + 1);
  return after.filter(({ text }) => {
    const count = left.get(text) ?? 0;
    if (count > 0) { left.set(text, count - 1); return false; }
    return !own.has(text);
  }).map(({ id }) => id);
}

/** Beside the finished page of a document that is longer than it may be (#799). */
export const pagesTooLong = (name: string, page: Pick<PagePreview, "pages" | "allowedPages">) =>
  `The ${name} takes ${page.pages} pages and may take ${page.allowedPages}. Shorten it before you make the PDF.`;
