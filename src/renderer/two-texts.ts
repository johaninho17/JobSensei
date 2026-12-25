// What they ask and what the resume says, and how the two belong together (U229). TwoTexts.tsx draws it.
import type { RequestState } from "./words";

export type Request = {
  id: string;
  text: string;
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
