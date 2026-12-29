// The job page's one main button (U208): what it says and does follows the job, from draft to interview.
import type { JobAction } from "./job-actions";
import type { RoundAction } from "../shared/interview-progress";
import { DRAFT_ACTION_ID } from "./job-actions";

export type PdfState = "none" | "stale" | "current";
export type MainAction = { kind: "agy" | "review" | "pdfs" | "applied" | "round"; label: string; /** For a round: the tab its button opens. */ tab?: "debrief" | "questions" | "mock" } | null;

export function mainAction(input: { next: JobAction | undefined; closed: boolean; ready: boolean; errors: number; /** null until read */ pdf: PdfState | null; letter: boolean; marksApplied: boolean; /** What the round that is next needs today (`roundAction`). */ round?: RoundAction }): MainAction {
  const { next, closed, ready, errors, pdf, letter, marksApplied, round } = input;
  if (closed) return null;
  if (next?.recommended && next.id === DRAFT_ACTION_ID) return { kind: "agy", label: next.label === "Draft again" ? "Draft again" : "Draft with Agy" };
  if (ready) {
    if (errors) return { kind: "review", label: `Review ${errors} to fix` };
    if (pdf === null) return null;
    if (pdf !== "current") return { kind: "pdfs", label: `${pdf === "stale" ? "Update" : "Make"} ${letter ? "PDFs" : "PDF"}${marksApplied ? " and mark applied" : ""}` };
    return { kind: "applied", label: "Mark applied" };
  }
  // The header does what the round's own button does (#587): Debrief after its day, its prep on the day, else the mock.
  if (next?.recommended && next.id === "start-current-mock") {
    if (round === "debrief") return { kind: "round", label: "Debrief", tab: "debrief" };
    if (round === "live") return { kind: "round", label: "Open prep", tab: "questions" };
    if (round === "mock") return { kind: "round", label: next.label, tab: "mock" };
  }
  return next?.recommended ? { kind: "agy", label: next.label } : null;
}

export type JobStep = { id: string; label: string; note: string; done: boolean; now: boolean; fix: boolean };

/** Where the application stands: each step says what it still needs. Checks get their tick only when nothing is left. */
export function jobSteps(input: { issues: number; errors: number; pdf: PdfState | null; applied: boolean; appliedOn: string | null; marksApplied: boolean; interviews: boolean }): JobStep[] {
  const { issues, errors, pdf, applied, appliedOn, marksApplied, interviews } = input;
  const checked = applied || issues === 0;
  const steps = [
    { id: "drafted", label: "Drafted", done: true, note: "", fix: false },
    { id: "checked", label: checked ? "Checked" : "Checks", done: checked, note: checked ? "" : errors ? "fix first" : `${issues} left`, fix: !checked && errors > 0 },
    { id: "pdf", label: "PDFs", done: pdf === "current", note: pdf === null ? "" : pdf === "current" ? "ready to drag" : pdf === "stale" ? "out of date" : "not made", fix: false },
    { id: "applied", label: "Applied", done: applied, note: applied ? appliedOn ?? "" : marksApplied && pdf !== "current" ? "with the PDFs" : "when sent", fix: false },
    ...(interviews ? [{ id: "interview", label: "Interview", done: false, note: "when invited", fix: false }] : []),
  ];
  // Things to check never hold the job up, so they are not the current step; things to fix are.
  const now = steps.findIndex((step) => !step.done && (step.id !== "checked" || step.fix) && !(applied && step.id === "pdf"));
  return steps.map((step, index) => ({ ...step, now: index === now }));
}
