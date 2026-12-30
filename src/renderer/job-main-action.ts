// The job page's one main button (U208, #823): what it says and does follows the job, from draft to interview.
import type { JobAction } from "./job-actions";
import type { RoundAction } from "../shared/interview-progress";
import { DRAFT_ACTION_ID } from "./job-actions";

export type PdfState = "none" | "stale" | "current";
/** The open job's next step, as the Agy panel offers it. */
export type NextStep = { label: string; run: () => void };
export type MainAction = { kind: "agy" | "pdfs" | "applied" | "round"; label: string; /** Said on hover: what pressing it does beyond its name. */ hint?: string; /** For a round: the tab its button opens. */ tab?: "debrief" | "questions" | "mock" } | null;

/**
 * A drafted job always has Make PDFs: nothing a check found takes its place, and a newer career file only adds Draft
 * again to the job's menu. Where PDFs don't mark a job applied (Recruiter Edition), Mark applied follows them.
 */
export function mainAction(input: { next: JobAction | undefined; closed: boolean; ready: boolean; /** There is a resume to make a PDF of. */ resume: boolean; /** null until read */ pdf: PdfState | null; marksApplied: boolean; /** What the round that is next needs today (`roundAction`). */ round?: RoundAction }): MainAction {
  const { next, closed, ready, resume, pdf, marksApplied, round } = input;
  if (closed) return null;
  if (ready && resume) {
    if (!marksApplied && pdf === "current") return { kind: "applied", label: "Mark applied" };
    return { kind: "pdfs", label: "Make PDFs", ...(marksApplied ? { hint: "Makes the PDFs and marks the job applied." } : {}) };
  }
  if (next?.recommended && next.id === DRAFT_ACTION_ID) return { kind: "agy", label: next.label };
  // The header does what the round's own button does (#587): Debrief after its day, its prep on the day, else the mock.
  if (next?.recommended && next.id === "start-current-mock") {
    if (round === "debrief") return { kind: "round", label: "Debrief", tab: "debrief" };
    if (round === "live") return { kind: "round", label: "Open prep", tab: "questions" };
    if (round === "mock") return { kind: "round", label: next.label, tab: "mock" };
  }
  if (next?.recommended) return { kind: "agy", label: next.label };
  // Marked applied before its PDFs were made: they can still be made here, not only from the menu (#843).
  return resume && pdf === "none" ? { kind: "pdfs", label: "Make PDFs" } : null;
}
