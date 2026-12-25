/**
 * The record of every application (#648): `.sensei/application-history.json`, outside the job folders, so an
 * application is still counted and named after its job is deleted. `listJobs` brings it up to date from the job
 * folders each time the app reads them; a folder that is gone (Trash, Finder) keeps its last entry until the user
 * forgets it. It holds what the numbers count (`rememberedApplicationSchema`), never documents or notes.
 */
import { rename, stat } from "node:fs/promises";
import { join } from "node:path";
import { rememberedApplicationSchema, type JobFolderSummary, type RememberedApplication } from "../src/shared/schemas";
import { asJob, deletedApplications, rememberJob } from "../src/shared/application-history";
import { effectiveStatus } from "../src/shared/tracker";
import { listJobFolders } from "./job-folders";
import { readJson, writeJsonAtomic } from "./persistence";
import { withWriteLock } from "./write-lock";

const LOCK = "application-history";
const historyPath = (workspace: string) => join(workspace, ".sensei", "application-history.json");

/** The saved entries. A file, or an entry, that can't be read is kept beside the new one instead of being written over. */
async function readHistory(workspace: string): Promise<RememberedApplication[]> {
  const file = historyPath(workspace);
  const saved = await readJson<{ applications?: unknown }>(file);
  const list = Array.isArray(saved?.applications) ? saved.applications : null;
  const parsed = (list ?? []).map((entry) => rememberedApplicationSchema.safeParse(entry));
  const good = parsed.flatMap((entry) => entry.success ? [entry.data] : []);
  if ((!list || good.length < parsed.length) && await stat(file).catch(() => null)) await rename(file, `${file.slice(0, -5)}.unreadable-${Date.now()}.json`);
  return good;
}

const save = (workspace: string, applications: RememberedApplication[]) => writeJsonAtomic(historyPath(workspace), { schemaVersion: 1, applications });

/** Updates the record from the jobs as they are now. A job moved back to Saved is no longer an application, so it leaves. */
export async function syncApplicationHistory(workspace: string, jobs: JobFolderSummary[]): Promise<RememberedApplication[]> {
  return withWriteLock(LOCK, async () => {
    const before = await readHistory(workspace);
    const next = [...jobs.filter((job) => effectiveStatus(job) !== "saved").map(rememberJob), ...deletedApplications(before, jobs)]
      .sort((a, b) => a.id < b.id ? -1 : 1);
    if (JSON.stringify(next) !== JSON.stringify(before)) await save(workspace, next);
    return next;
  });
}

/** The job folders, with the record brought up to date. A record that can't be saved never hides the jobs. */
export async function listJobs(workspace: string): Promise<JobFolderSummary[]> {
  const jobs = await listJobFolders(workspace);
  await syncApplicationHistory(workspace, jobs).catch(() => undefined);
  return jobs;
}

/** Applications whose job was deleted. */
export async function listDeletedApplications(workspace: string): Promise<RememberedApplication[]> {
  const jobs = await listJobFolders(workspace);
  return deletedApplications(await syncApplicationHistory(workspace, jobs), jobs);
}

/** Every job plus the deleted applications, for Job Search: a role already applied to is not offered again. */
export async function listJobsAndDeleted(workspace: string): Promise<JobFolderSummary[]> {
  const jobs = await listJobFolders(workspace);
  return [...jobs, ...(await listDeletedApplications(workspace).catch(() => [])).map(asJob)];
}

/** Forgets one deleted job's application for good. A job still in Jobs can't be forgotten: it would come straight back. */
export async function forgetApplication(workspace: string, jobId: string): Promise<void> {
  if ((await listJobFolders(workspace)).some((job) => job.id === jobId)) throw new Error("This job is still in Jobs. Delete it first.");
  await withWriteLock(LOCK, async () => save(workspace, (await readHistory(workspace)).filter((entry) => entry.id !== jobId)));
}
