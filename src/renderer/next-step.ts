// What the next step says about a resume, from facts alone (U229). It never says a resume is ready, checked or proven
// while a line still needs a look, and it names the changed lines nobody opened instead of calling them checked.
import { plural } from "./app-shared";
import { appliedToday } from "../shared/tracker";
import { NOT_SENT } from "./words";

export type ResumeStep = { kind: "check" | "pdfs" | "applied"; sentence: string; detail?: string; action: string };

/** The words of every button that makes a job's PDFs; it says when that also marks the job applied (U62, #771). */
export function makePdfsLabel({ one = false, again = false, marks = true }: { one?: boolean; again?: boolean; /** The job is drafted and not applied yet. */ marks?: boolean } = {}): string {
  return `Make the PDF${one ? "" : "s"}${again ? " again" : ""}${marks && FEATURES.pdfsMarkApplied ? " and mark applied" : ""}`;
}

export function resumeStep({ toCheck, notOpened, pdfs, job, now }: {
  /** Lines the check flagged and the person has not kept, put back or reworded. */
  toCheck: number;
  /** Changed or new lines the person has not opened yet. */
  notOpened: number;
  /** The PDFs are made and as new as the documents. */
  pdfs: boolean;
  job: Parameters<typeof appliedToday>[0];
  now?: Date;
}): ResumeStep | null {
  if (appliedToday(job, now)) return { kind: "applied", sentence: "Marked as applied today", action: NOT_SENT };
  if (toCheck > 0) return { kind: "check", sentence: `${plural(toCheck, "line")} ${toCheck === 1 ? "needs" : "need"} your check`, action: toCheck === 1 ? "Show the line" : "Show the first one" };
  if (pdfs) return null;
  return { kind: "pdfs", sentence: "The PDFs aren't made yet", ...(notOpened ? { detail: `You haven't opened ${plural(notOpened, "changed line")}.` } : {}), action: makePdfsLabel() };
}
