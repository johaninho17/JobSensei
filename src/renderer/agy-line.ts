// Asking Agy to change one line (U229): which line the box in the Agy panel is about, which line a page should show, and
// the lines of a job as they are now. The page and the panel are two places of one window, so they share it here.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AgyAsk, JobLines } from "../shared/job-lines";
import { linesOf } from "../shared/job-lines";
import { lineText, type NoteDocument } from "../shared/line-notes";
import { messageOf } from "./app-shared";
import { writeSession } from "./ui-state";

export type LineRef = { jobId: string; document: NoteDocument; line: string };
type State = { /** The line the box is about; null shows the chat. */ about: LineRef | null; /** A line some other place asks the job page to show. */ show: LineRef | null };

let state: State = { about: null, show: null };
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => { state = { ...state, ...next }; listeners.forEach((listener) => listener()); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useAgyLine = (): State => useSyncExternalStore(subscribe, () => state);

/** Where the words for one line are kept, so closing the panel or choosing another line loses none. */
export const wordsKey = ({ jobId, document, line }: LineRef) => `agy-words:${jobId}:${document}:${lineText(line)}`;
/** Opens the box on a line, with the words typed on its card. */
export function askAbout(about: LineRef, typed = ""): void {
  if (typed) writeSession(wordsKey(about), typed);
  set({ about });
}
/** The box follows the line the person chooses while it is open on that job. */
export function followLine(about: LineRef): void { if (state.about?.jobId === about.jobId) set({ about }); }
/** The line the panel is about: only while its own job is on screen, so it never speaks of a job the person left. */
export const lineInView = (about: LineRef | null, jobId: string | null): LineRef | null => about && about.jobId === jobId ? about : null;
export function leaveLine(): void { set({ about: null }); }
export function showLine(line: LineRef): void { set({ show: { ...line } }); }
export function lineShown(): void { set({ show: null }); }

/** The request about a line: the one Agy has now, else the last answer. After a change the request names the new line. */
export function askOf(lines: JobLines | null, about: Omit<LineRef, "jobId">): AgyAsk | null {
  const about_ = lines?.asks.filter((ask) => ask.document === about.document && lineText(ask.line) === lineText(about.line)) ?? [];
  return about_.find((ask) => ask.state === "waiting" || ask.state === "working") ?? about_.at(-1) ?? null;
}
export const isRunning = (ask: AgyAsk | null): boolean => ask?.state === "waiting" || ask?.state === "working";

/** The lines of a job, read again whenever a document or a request changes. `version` reads them again as well. */
export function useJobLines(jobId: string | null, version: unknown = null): { lines: JobLines | null; problem: string | null; put: (next: JobLines) => void; read: () => void } {
  const [found, setFound] = useState<{ jobId: string; lines: JobLines | null; problem: string | null } | null>(null);
  // Only the last reading counts, whatever order they come back in.
  const turn = useRef(0);
  const read = useCallback(() => {
    if (!jobId) return;
    const mine = ++turn.current;
    void window.sensei.jobs.lines(jobId).then(
      (lines) => { if (mine === turn.current) setFound({ jobId, lines, problem: null }); },
      (caught) => { if (mine === turn.current) setFound({ jobId, lines: null, problem: messageOf(caught, "The resume and letter could not be read.") }); });
  }, [jobId]);
  useEffect(() => { read(); return () => { turn.current += 1; }; }, [read, version]);
  useEffect(() => {
    if (!jobId) return;
    const stop = window.sensei.jobs.onLinesChanged((changed) => { if (changed === jobId) read(); });
    window.addEventListener("sensei-docs-changed", read);
    return () => { stop(); window.removeEventListener("sensei-docs-changed", read); };
  }, [jobId, read]);
  const put = useCallback((lines: JobLines) => { turn.current += 1; if (jobId) setFound({ jobId, lines, problem: null }); }, [jobId]);
  const mine = found?.jobId === jobId ? found : null;
  return { lines: mine?.lines ?? null, problem: mine?.problem ?? null, put, read };
}

/** The line as it is now, wherever it moved. */
export const lineNow = (lines: JobLines | null, { document, line }: Omit<LineRef, "jobId">) => linesOf(lines?.[document] ?? null).find((candidate) => lineText(candidate.text) === lineText(line)) ?? null;

let onScreen: { jobId: string; document: NoteDocument } | null = null;
/** The document the job page shows now; null when it shows none. */
export function useDocumentOnScreen(jobId: string, document: NoteDocument | null): void {
  useEffect(() => { onScreen = document ? { jobId, document } : null; return () => { onScreen = null; }; }, [jobId, document]);
}
/** Tells about an answer from Agy whose document isn't on screen. One that is shows it itself. */
export function useLineNews(tell: (about: LineRef, ask: AgyAsk) => void): void {
  const latest = useRef(tell);
  latest.current = tell;
  useEffect(() => {
    const waiting = new Set<string>();
    return window.sensei.jobs.onLinesChanged((jobId) => {
      void window.sensei.jobs.lines(jobId).then((lines) => {
        for (const ask of lines.asks) {
          if (isRunning(ask)) { waiting.add(ask.id); continue; }
          if (waiting.delete(ask.id) && !(onScreen?.jobId === jobId && onScreen.document === ask.document)) latest.current({ jobId, document: ask.document, line: ask.line }, ask);
        }
      }, () => undefined);
    });
  }, []);
}
