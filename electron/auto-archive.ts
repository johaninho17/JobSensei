/**
 * Applications with no reply archive themselves (#650), once the user has said yes. The choice is in the workspace's
 * `.sensei/auto-archive.json`: a number of days, or null (never, the default). `staleApplications` owns what "no
 * reply" means. Archiving sets `archivedAt` only: the status stays Applied and the application still counts.
 */
import { join } from "node:path";
import { z } from "zod";
import { archivedApplicationSchema, autoArchiveDaysSchema, type ArchivedApplication, type AutoArchiveDays } from "../src/shared/schemas";
import { localDay } from "../src/shared/dates";
import { effectiveAppliedAt, effectiveStatus, staleApplications } from "../src/shared/tracker";
import { listJobs } from "./application-history";
import { readJson, writeJsonAtomic } from "./persistence";
import { readJobTracker, updateJobTracker } from "./tracker";

const settingPath = (workspace: string) => join(workspace, ".sensei", "auto-archive.json");

export async function readAutoArchiveDays(workspace: string): Promise<AutoArchiveDays> {
  return autoArchiveDaysSchema.catch(null).parse((await readJson<{ days?: unknown }>(settingPath(workspace)))?.days ?? null);
}

export async function saveAutoArchiveDays(workspace: string, days: unknown): Promise<AutoArchiveDays> {
  const next = autoArchiveDaysSchema.parse(days);
  await writeJsonAtomic(settingPath(workspace), { days: next });
  return next;
}

/** Archives every application with no reply, except `keep` (starred jobs and jobs waiting for Agy). Does nothing while the choice is Never. */
export async function archiveQuiet(workspace: string, keep: unknown, now = new Date()): Promise<ArchivedApplication[]> {
  const days = await readAutoArchiveDays(workspace);
  if (days === null) return [];
  const kept = new Set(z.array(z.string()).parse(keep));
  const quiet = staleApplications(await listJobs(workspace), now.getTime(), days).filter((job) => !kept.has(job.id));
  const archived: ArchivedApplication[] = [];
  for (const job of quiet) {
    // Like every first change to a job, this keeps the status and date the app worked out.
    const seed = job.tracker ? {} : { status: effectiveStatus(job), appliedAt: effectiveAppliedAt(job) };
    const tracker = await updateJobTracker(workspace, job.id, { ...seed, archivedAt: localDay(now) }, now).catch(() => null);
    if (tracker) archived.push({ jobId: job.id, updatedAt: tracker.updatedAt! });
  }
  if (archived.length) await listJobs(workspace);
  return archived;
}

/** Undo: brings back the jobs a sweep archived. One the user changed since then stays as they left it. */
export async function undoArchive(workspace: string, archived: unknown): Promise<void> {
  for (const { jobId, updatedAt } of z.array(archivedApplicationSchema).parse(archived)) {
    const tracker = await readJobTracker(join(workspace, "jobs", jobId));
    if (tracker?.updatedAt === updatedAt) await updateJobTracker(workspace, jobId, { archivedAt: null }).catch(() => undefined);
  }
  await listJobs(workspace);
}
