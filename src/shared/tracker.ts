import { localDay } from "./dates";
import type { JobTracker, JobTrackerUpdate, TrackerStatus } from "./schemas";

export const TRACKER_LABELS: Record<TrackerStatus, string> = { saved: "Saved", applied: "Applied", interviewing: "Interviewing", offer: "Offer", rejected: "Rejected", withdrawn: "Withdrawn" };

type TrackedJob = { tracker: Pick<JobTracker, "status" | "appliedAt"> | null; hasApplicationMaterials: boolean; interviewRoundLabel: string | null; createdAt: string; hasPdfs?: boolean; pdfsAt?: string | null };
type StatusInputs = Pick<TrackedJob, "tracker" | "hasApplicationMaterials" | "interviewRoundLabel" | "hasPdfs">;

/**
 * Drafting is not applying (owner of this rule). A job with drafts is "Drafted" until it is marked applied.
 * Regular app: making the PDFs is what marks it applied (the user's last step before sending). Recruiter Edition:
 * only the recruiter's Mark applied does, and the label is "Ready to send". Set once at start by each process from
 * `features.pdfsMarkApplied`.
 */
let pdfsMarkApplied = true;
export function setPdfsMarkApplied(value: boolean): void { pdfsMarkApplied = value; }

/**
 * The status shown for a job. A status the user set always wins. Otherwise it is derived:
 * interview prep exists -> interviewing; drafts with PDFs -> applied (regular app); else saved.
 */
export function effectiveStatus(job: StatusInputs): TrackerStatus {
  if (job.tracker) return job.tracker.status;
  if (job.interviewRoundLabel) return "interviewing";
  return job.hasApplicationMaterials && pdfsMarkApplied && job.hasPdfs ? "applied" : "saved";
}

/** Drafts are done but the job isn't applied yet: shown as Drafted (regular app) or Ready to send (Recruiter Edition). */
export function readyToSend(job: StatusInputs): boolean {
  return job.hasApplicationMaterials && effectiveStatus(job) === "saved";
}

/** The name of that in-between state in this edition. */
export function draftedLabel(): string { return pdfsMarkApplied ? "Drafted" : "Ready to send"; }

/** The groups the Jobs list and board sort jobs into: the statuses, with drafted jobs apart from saved ones (U207). */
export type StatusGroup = TrackerStatus | "drafted";
export const STATUS_GROUPS: StatusGroup[] = ["saved", "drafted", "applied", "interviewing", "offer", "rejected", "withdrawn"];
/** A job's group: the same thing its status chip says, so a Saved group never holds a Drafted job. */
export function statusGroupOf(job: StatusInputs): StatusGroup { return readyToSend(job) ? "drafted" : effectiveStatus(job); }
export function statusGroupLabel(group: StatusGroup): string { return group === "drafted" ? draftedLabel() : TRACKER_LABELS[group]; }

/** The status as shown on a job. */
export function statusLabel(job: StatusInputs): string {
  return readyToSend(job) ? draftedLabel() : TRACKER_LABELS[effectiveStatus(job)];
}

/** The applied date: the user's date; else, when the status counts as applied or later, the local day the PDFs were made, or the day the job was added. */
export function effectiveAppliedAt(job: TrackedJob): string | null {
  if (job.tracker?.appliedAt) return job.tracker.appliedAt;
  const status = effectiveStatus(job);
  if (status === "saved" || job.tracker) return null;
  const added = new Date(job.pdfsAt && status === "applied" ? job.pdfsAt : job.createdAt);
  return localDay(added);
}

/** True when the job got as far as interviews: recorded interviews, prepared rounds, or the tracker was ever Interviewing or Offer. */
export function reachedInterview(job: { interviewRoundLabel: string | null; interviewRoundCount?: number; tracker: { status: TrackerStatus; history?: Array<{ status?: TrackerStatus | null }>; interviews?: unknown[] } | null }): boolean {
  if ((job.tracker?.interviews?.length ?? 0) > 0) return true;
  if (job.interviewRoundLabel || (job.interviewRoundCount ?? 0) > 0) return true;
  const statuses = [job.tracker?.status, ...(job.tracker?.history ?? []).map((event) => event.status)];
  return statuses.some((status) => status === "interviewing" || status === "offer");
}

export const STALE_DAYS = 30;

/** Applied jobs (set or derived) whose applied date and last tracker change are both older than STALE_DAYS. */
export function staleApplications<T extends TrackedJob & { tracker: (TrackedJob["tracker"] & { updatedAt?: string | null }) | null }>(jobs: T[], now = Date.now()): T[] {
  const cutoff = now - STALE_DAYS * 86_400_000;
  return jobs.filter((job) => {
    if (effectiveStatus(job) !== "applied") return false;
    const appliedAt = effectiveAppliedAt(job);
    const lastTouch = Math.max(appliedAt ? Date.parse(appliedAt) : 0, job.tracker?.updatedAt ? Date.parse(job.tracker.updatedAt) : 0);
    return lastTouch > 0 && lastTouch < cutoff;
  });
}

/** Archived (#211): rejected or withdrawn, or put away by the user (status kept). Archived jobs sit only in Archived. */
export function isArchived(job: StatusInputs & { tracker: (StatusInputs["tracker"] & { archivedAt?: string | null }) | null }): boolean {
  return Boolean(job.tracker?.archivedAt) || ["rejected", "withdrawn"].includes(effectiveStatus(job));
}

/** The sidebar's Jobs number (#211): live applications only (Applied, Interviewing, Offer), never archived ones. */
export function liveApplicationCount(jobs: Array<StatusInputs & { tracker: (StatusInputs["tracker"] & { archivedAt?: string | null }) | null }>): number {
  return jobs.filter((job) => !isArchived(job) && ["applied", "interviewing", "offer"].includes(effectiveStatus(job))).length;
}

/** Undo of a status move: the earlier status and applied date (#577). A date changed after the move is the user's, so it stays. */
export function undoMove(before: TrackedJob, moved: Pick<JobTracker, "appliedAt">, current: Pick<JobTracker, "appliedAt"> = moved): JobTrackerUpdate {
  return { status: effectiveStatus(before), ...(current.appliedAt === moved.appliedAt ? { appliedAt: effectiveAppliedAt(before) } : {}) };
}
