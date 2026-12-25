import type { JobFolderSummary, TrackerStatus } from "../shared/schemas";
import { effectiveStatus, statusLabel } from "../shared/tracker";
import { jobCompany, jobLabel, plural } from "./app-shared";

/** What a status toast says: the job's name and the same word its chip and its board column use (Drafted, not Saved). */
export function movedLine(job: JobFolderSummary): string {
  // Without a company the title is what tells two jobs apart (#628).
  return `${job.company ? jobCompany(job) : jobLabel(job)}: ${statusLabel(job)}`;
}

/** What the toast says after several jobs move at once. Back before applying, jobs with drafts are Drafted and the rest Saved. */
export function bulkMovedLine(jobs: JobFolderSummary[], status: TrackerStatus): string {
  const counts = new Map<string, number>();
  for (const job of jobs) {
    const label = statusLabel({ ...job, tracker: { status, appliedAt: null } }).toLowerCase();
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return `Marked ${[...counts].map(([label, count], index) => `${index ? count : plural(count, "job")} as ${label}`).join(" and ")}`;
}

/** A job has one Undo at a time: a new move, or an Undo, takes away the toasts of its earlier moves (#586). */
export function withoutMovesOf<T extends { movedJobId?: string }>(toasts: T[], jobId: string): T[] {
  return toasts.some((toast) => toast.movedJobId === jobId) ? toasts.filter((toast) => toast.movedJobId !== jobId) : toasts;
}

/** Undo of a move of several jobs takes back only the jobs still where that move put them; a later move of one stays. */
export function undoApplies(job: JobFolderSummary | undefined, movedTo: TrackerStatus | undefined): boolean {
  return !movedTo || (job !== undefined && effectiveStatus(job) === movedTo);
}

/** The messages on screen after a new one: it and the two before it. One marked `keep` stays until the user closes it, however many follow (#650). */
export function withToast<T extends { keep?: boolean }>(toasts: T[], next: T): T[] {
  const passing = toasts.filter((toast) => !toast.keep).slice(-2);
  return [...toasts.filter((toast) => toast.keep || passing.includes(toast)), next];
}
