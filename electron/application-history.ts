/**
 * The record of every application (#648): `.sensei/application-history.json`, outside the job folders, so an
 * application is still counted and named after its job is deleted. `listJobs` brings it up to date from the job
 * folders each time the app reads them; a folder that is gone (Trash, Finder) is marked deleted and kept
 * until the user forgets it. It holds what the numbers count (`rememberedApplicationSchema`), never documents or notes.
 */
import { readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { rememberedApplicationSchema, type JobFolderSummary, type RememberedApplication } from "../src/shared/schemas";
import { asJob, deletedApplications, updatedHistory } from "../src/shared/application-history";
import { listJobFolders } from "./job-folders";
import { writeJsonAtomic } from "./persistence";
import { withWriteLock } from "./write-lock";

const LOCK = "application-history";
const historyPath = (workspace: string) => join(workspace, ".sensei", "application-history.json");

/** The saved entries. A file, or an entry, that can't be read is kept beside the new one instead of being written over. */
async function readHistory(workspace: string): Promise<{ entries: RememberedApplication[]; /** The file was put aside, so it must be written again. */ aside: boolean }> {
  const file = historyPath(workspace);
  // Only a file whose contents are wrong is put aside; one that can't be opened just now is left alone, and the error stops the update.
  const text = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return null; throw error; });
  if (text === null) return { entries: [], aside: false };
  const list = (() => { try { const saved = JSON.parse(text) as { applications?: unknown } | null; return Array.isArray(saved?.applications) ? saved.applications as unknown[] : null; } catch { return null; } })();
  const parsed = (list ?? []).map((entry) => rememberedApplicationSchema.safeParse(entry));
  const good = parsed.flatMap((entry) => entry.success ? [entry.data] : []);
  const aside = !list || good.length < parsed.length;
  if (aside) await rename(file, `${file.slice(0, -5)}.unreadable-${Date.now()}.json`);
  return { entries: good, aside };
}

const save = (workspace: string, applications: RememberedApplication[]) => writeJsonAtomic(historyPath(workspace), { schemaVersion: 1, applications });

/** Updates the record from the jobs as they are now (`updatedHistory` owns the rules). */
export async function syncApplicationHistory(workspace: string, jobs: JobFolderSummary[]): Promise<RememberedApplication[]> {
  return withWriteLock(LOCK, async () => {
    const { entries, aside } = await readHistory(workspace);
    const next = updatedHistory(entries, jobs, new Date().toISOString());
    if (aside || JSON.stringify(next) !== JSON.stringify(entries)) await save(workspace, next);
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

/** Forgets one deleted application for good. One whose job is still in Jobs can't be forgotten: it would come straight back. */
export async function forgetApplication(workspace: string, jobId: string, deletedAt: string): Promise<void> {
  await withWriteLock(LOCK, async () => save(workspace, (await readHistory(workspace)).entries.filter((entry) => !(entry.id === jobId && entry.deletedAt === deletedAt))));
}
