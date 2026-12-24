import type { JobFolderSummary, TrackerStatus } from "../shared/schemas";
import { effectiveStatus, statusLabel } from "../shared/tracker";
import { displayJobName } from "./app-shared";

/** What a status toast says: the job's name and the same word its chip and its board column use (Drafted, not Saved). */
export function movedLine(job: JobFolderSummary): string {
  return `${job.company ?? displayJobName(job.name)}: ${statusLabel(job)}`;
}

/** A job has one Undo at a time: a new move, or an Undo, takes away the toasts of its earlier moves (#586). */
export function withoutMovesOf<T extends { movedJobId?: string }>(toasts: T[], jobId: string): T[] {
  return toasts.some((toast) => toast.movedJobId === jobId) ? toasts.filter((toast) => toast.movedJobId !== jobId) : toasts;
}

/** Undo of a move of several jobs takes back only the jobs still where that move put them; a later move of one stays. */
export function undoApplies(job: JobFolderSummary | undefined, movedTo: TrackerStatus | undefined): boolean {
  return !movedTo || (job !== undefined && effectiveStatus(job) === movedTo);
}
