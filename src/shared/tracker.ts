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

const END_GROUPS: StatusGroup[] = ["rejected", "withdrawn"];
/** The one place before applying a job can go back to: drafts are what make a job drafted, never a choice. */
const beforeApplying = (job: StatusInputs): StatusGroup => job.hasApplicationMaterials ? "drafted" : "saved";
/** The statuses a job can have, in order: every status menu and the board offer these. Nobody rejects or withdraws what
 * was never sent: Archive puts that away. */
export const statusChoices = (job: StatusInputs): StatusGroup[] => [beforeApplying(job), "applied", "interviewing", "offer", ...(effectiveStatus(job) === "saved" ? [] : END_GROUPS)];
/** The status saved for a group: drafted is saved with drafts. */
export const statusOfGroup = (group: StatusGroup): TrackerStatus => group === "drafted" ? "saved" : group;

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

/**
 * True when the job got as far as interviews: a recorded interview, or the user's status was ever Interviewing or Offer.
 * Prep is not an interview, so prepared rounds (and the Interviewing status they alone give) never count.
 */
export function reachedInterview(job: { tracker: { status: TrackerStatus; history?: Array<{ status?: TrackerStatus | null }>; interviews?: unknown[] } | null }): boolean {
  if ((job.tracker?.interviews?.length ?? 0) > 0) return true;
  const statuses = [job.tracker?.status, ...(job.tracker?.history ?? []).map((event) => event.status)];
  return statuses.some((status) => status === "interviewing" || status === "offer");
}

export const STALE_DAYS = 30;

type MaybeQuiet = TrackedJob & { interviewRoundCount?: number; tracker: (TrackedJob["tracker"] & Partial<Pick<JobTracker, "updatedAt" | "archivedAt" | "history" | "interviews">>) | null };
/**
 * Applications with no reply: Applied (set or derived), not archived, never in an interview process (none recorded,
 * none prepared), and the applied date and last tracker change both older than `days`. The one rule for Overview's
 * line, the Jobs filter, and archiving them (#650).
 */
export function staleApplications<T extends MaybeQuiet>(jobs: T[], now = Date.now(), days = STALE_DAYS): T[] {
  const cutoff = now - days * 86_400_000;
  return jobs.filter((job) => {
    if (effectiveStatus(job) !== "applied" || isArchived(job) || reachedInterview(job) || (job.interviewRoundCount ?? 0) > 0) return false;
    const appliedAt = effectiveAppliedAt(job);
    const lastTouch = Math.max(appliedAt ? Date.parse(appliedAt) : 0, job.tracker?.updatedAt ? Date.parse(job.tracker.updatedAt) : 0);
    return lastTouch > 0 && lastTouch < cutoff;
  });
}

/** Archived (#211): rejected or withdrawn, or put away by the user (status kept). Archived jobs sit only in Archived. */
export function isArchived(job: StatusInputs & { tracker: (StatusInputs["tracker"] & { archivedAt?: string | null }) | null }): boolean {
  return Boolean(job.tracker?.archivedAt) || ["rejected", "withdrawn"].includes(effectiveStatus(job));
}

/** How many live applications there are (#211): only those (Applied, Interviewing, Offer), never archived ones. */
export function liveApplicationCount(jobs: Array<StatusInputs & { tracker: (StatusInputs["tracker"] & { archivedAt?: string | null }) | null }>): number {
  return jobs.filter((job) => !isArchived(job) && ["applied", "interviewing", "offer"].includes(effectiveStatus(job))).length;
}

/** Undo of a status move: the earlier status and applied date (#577), and the move leaves the history (#651). A date changed after the move is the user's, so it stays. */
export function undoMove(before: TrackedJob & { tracker: (TrackedJob["tracker"] & { archivedAt?: string | null }) | null }, moved: Pick<JobTracker, "appliedAt">, current: Pick<JobTracker, "appliedAt"> = moved): JobTrackerUpdate {
  return { undo: true, status: effectiveStatus(before), ...(current.appliedAt === moved.appliedAt ? { appliedAt: effectiveAppliedAt(before) } : {}), ...(before.tracker?.archivedAt ? { archivedAt: before.tracker.archivedAt } : {}) };
}

/**
 * What Undo saves when making the PDFs marked a drafted job applied (U62), or null when Undo gives back the earlier
 * record. A job with no record would count as applied again at once, because its PDFs now exist (#773).
 */
export function draftedAgain(before: TrackedJob, update: JobTrackerUpdate): JobTrackerUpdate | null {
  return update.status === "applied" && !before.tracker && readyToSend(before) ? { undo: true, status: "saved", appliedAt: null } : null;
}

type MarkedJob = StatusInputs & { tracker: (StatusInputs["tracker"] & Partial<Pick<JobTracker, "history">>) | null };
/**
 * A saved or drafted job that was marked applied today, as making the PDFs does (U62), so the job page can offer "Not
 * sent yet" (U229). Read from the saved history, so it is still there after the app was closed, until it is used, the
 * status moves on, or the day is over. Not in the Recruiter Edition, where only Mark applied counts.
 */
export function appliedToday(job: MarkedJob, now = new Date()): boolean {
  const history = job.tracker?.history ?? [];
  const last = history.at(-1);
  if (!pdfsMarkApplied || job.tracker?.status !== "applied" || last?.status !== "applied") return false;
  return localDay(new Date(last.at)) === localDay(now) && (history.at(-2)?.status ?? "saved") === "saved";
}

/** "I didn't send it": the job goes back to what it was, and the move leaves the history, as Undo does. A date the user set stays. */
export function notSentYet(job: MarkedJob, now = new Date()): JobTrackerUpdate | null {
  if (!appliedToday(job, now)) return null;
  return { undo: true, status: "saved", ...(job.tracker!.appliedAt === localDay(now) ? { appliedAt: null } : {}) };
}
