import { jobLock, withWriteLock } from "./write-lock";
import { rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { jobTrackerSchema, jobTrackerUpdateSchema, type JobTracker } from "../src/shared/schemas";
import { readJson, writeJsonAtomic } from "./persistence";
import { assertInsideWorkspace } from "./workspace";
import { localDay } from "../src/shared/dates";

const JOB_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
function trackerPath(jobPath: string): string {
  return join(jobPath, ".sensei", "tracker.json");
}

/** The job's tracker, or null when the user has never set one (or the file is unreadable). */
export async function readJobTracker(jobPath: string): Promise<JobTracker | null> {
  const parsed = jobTrackerSchema.safeParse(await readJson<unknown>(trackerPath(jobPath)));
  return parsed.success ? parsed.data : null;
}

async function jobFolderOf(workspacePath: string, jobId: string): Promise<string> {
  if (!JOB_ID.test(jobId)) throw new Error("Job identifier is invalid.");
  const jobPath = assertInsideWorkspace(workspacePath, join(workspacePath, "jobs", jobId));
  if (!(await stat(jobPath).catch(() => null))?.isDirectory()) throw new Error(`No job folder found for "${jobId}".`);
  return jobPath;
}

/**
 * Undo (#718): the record the job had before a change, exactly; `before` null means it had none. Only while the job
 * still holds that change (`changedAt` is its updatedAt); otherwise nothing is written and the answer is undefined.
 */
export async function restoreJobTracker(workspacePath: string, jobId: string, before: unknown, changedAt: unknown): Promise<JobTracker | null | undefined> {
  return withWriteLock(jobLock(jobId), async () => {
    const jobPath = await jobFolderOf(workspacePath, jobId);
    if (!changedAt || (await readJobTracker(jobPath))?.updatedAt !== changedAt) return undefined;
    const tracker = before === null ? null : jobTrackerSchema.parse(before);
    if (tracker) await writeJsonAtomic(trackerPath(jobPath), tracker);
    else await rm(trackerPath(jobPath), { force: true });
    return tracker;
  });
}

/** Applies a user change. A status change is added to history; moving to "applied" fills an empty applied date with today. */
export async function updateJobTracker(workspacePath: string, jobId: string, input: unknown, now = new Date()): Promise<JobTracker> {
  return withWriteLock(jobLock(jobId), async () => {
    const jobPath = await jobFolderOf(workspacePath, jobId);
    const { undo, ...update } = jobTrackerUpdateSchema.parse(input);
    const current = (await readJobTracker(jobPath)) ?? jobTrackerSchema.parse({});
    const statusChanged = update.status !== undefined && update.status !== current.status;
    // News brings an archived job back (#650): a live status, or an interview added.
    const news = (statusChanged && !undo && ["applied", "interviewing", "offer"].includes(update.status!)) || (update.interviews?.length ?? 0) > current.interviews.length;
    const next = jobTrackerSchema.parse({
      ...current,
      ...(news ? { archivedAt: null } : {}),
      ...update,
      // An explicit null means "no date" (Undo); only a move that says nothing about the date gets today.
      appliedAt: statusChanged && update.status === "applied" && update.appliedAt === undefined && !current.appliedAt ? localDay(now)
        : update.appliedAt !== undefined ? update.appliedAt : current.appliedAt,
      history: undo && statusChanged && current.history.at(-1)?.status === current.status ? current.history.slice(0, -1)
        : statusChanged ? [...current.history, { at: now.toISOString(), status: update.status! }].slice(-200) : current.history,
      updatedAt: now.toISOString(),
    });
    await writeJsonAtomic(trackerPath(jobPath), next);
    return next;
  });
}

