/** Applications remembered after their job is deleted (#648). The file is owned by `electron/application-history.ts`. */
import { postingKey } from "./posting-identity";
import { jobFolderSummarySchema, rememberedApplicationSchema, type JobFolderSummary, type RememberedApplication } from "./schemas";
import { effectiveAppliedAt, effectiveStatus } from "./tracker";

/** What is kept of a job: the facts the numbers count. The user's notes and tags stay with the job. */
export function rememberJob(job: JobFolderSummary): RememberedApplication {
  return rememberedApplicationSchema.parse({
    ...job,
    statusFrom: job.tracker ? "user" : "app",
    tracker: job.tracker && { ...job.tracker, notes: "", tags: [], interviews: job.tracker.interviews.map((event) => ({ ...event, note: "" })) },
  });
}

/** A remembered application as a job summary, so every count uses the same rules for it as for a job in Jobs. Its ID can't clash with a new job in the same folder. */
export function asJob(entry: RememberedApplication): JobFolderSummary {
  return jobFolderSummarySchema.parse({ ...entry, id: entry.deletedAt ? `${entry.id} (deleted ${entry.deletedAt})` : entry.id, relativePath: `jobs/${entry.id}`, name: entry.id, modifiedAt: entry.createdAt, artifactCount: 0 });
}

const sameRole = (a: { company: string | null; title: string | null }, b: { company: string | null; title: string | null }) => a.company === b.company && a.title === b.title;

/** The very same job folder, put back from the Trash or renamed: its posting was saved at the same moment. */
const sameFolder = (entry: RememberedApplication, job: JobFolderSummary) => entry.createdAt === job.createdAt && (entry.id === job.id || sameRole(entry, job));

/** The same application in another folder, such as one restored from a backup: the same role and posting, applied to on the same day. */
function sameApplication(entry: RememberedApplication, job: JobFolderSummary): boolean {
  return sameRole(entry, job) && postingKey(entry.role?.source) === postingKey(job.role?.source)
    && effectiveStatus(job) !== "saved" && effectiveAppliedAt(asJob(entry)) === effectiveAppliedAt(job);
}

/**
 * The record brought up to date with the jobs as they are now. An application still in Jobs follows its job, and leaves
 * when the job no longer counts as one. One whose folder is gone is marked deleted and then stands on its own: a new job
 * in a folder of the same name never replaces it.
 */
export function updatedHistory(before: RememberedApplication[], jobs: JobFolderSummary[], now: string): RememberedApplication[] {
  const ids = new Set(jobs.map((job) => job.id));
  const gone = before.filter((entry) => !entry.deletedAt && !ids.has(entry.id)).map((entry) => ({ ...entry, deletedAt: now }));
  // Restored from a copy and deleted once more: the same application is kept once.
  const earlier = before.filter((entry) => entry.deletedAt && !gone.some((later) => sameApplication(entry, asJob(later))));
  const deleted = [...earlier, ...gone].filter((entry) => !jobs.some((job) => sameFolder(entry, job)));
  return [...jobs.filter((job) => effectiveStatus(job) !== "saved").map(rememberJob), ...deleted]
    .sort((a, b) => `${a.id} ${a.deletedAt ?? ""}` < `${b.id} ${b.deletedAt ?? ""}` ? -1 : 1);
}

/** The deleted applications to count and list: not one that is back in Jobs, which counts there. */
export function deletedApplications(history: RememberedApplication[], jobs: JobFolderSummary[]): RememberedApplication[] {
  return history.filter((entry) => entry.deletedAt && !jobs.some((job) => sameApplication(entry, job)));
}
