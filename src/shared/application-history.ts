/** Applications remembered after their job is deleted (#648). The file is owned by `electron/application-history.ts`. */
import { postingKey } from "./posting-identity";
import { jobFolderSummarySchema, rememberedApplicationSchema, type JobFolderSummary, type RememberedApplication } from "./schemas";
import { effectiveAppliedAt } from "./tracker";

/** What is kept of a job: the facts the numbers count. The user's notes and tags stay with the job. */
export function rememberJob(job: JobFolderSummary): RememberedApplication {
  return rememberedApplicationSchema.parse({
    ...job,
    statusFrom: job.tracker ? "user" : "app",
    tracker: job.tracker && { ...job.tracker, notes: "", tags: [], interviews: job.tracker.interviews.map((event) => ({ ...event, note: "" })) },
  });
}

/** A remembered application as a job summary, so every count uses the same rules for it as for a job in Jobs. */
export function asJob(entry: RememberedApplication): JobFolderSummary {
  return jobFolderSummarySchema.parse({ ...entry, relativePath: `jobs/${entry.id}`, name: entry.id, modifiedAt: entry.createdAt, artifactCount: 0 });
}

/** The same application under another folder name: a renamed folder, which must not count twice. */
function sameApplication(entry: RememberedApplication, job: JobFolderSummary): boolean {
  if (entry.company !== job.company || entry.title !== job.title) return false;
  if (postingKey(entry.role?.source) !== postingKey(job.role?.source)) return false;
  return entry.createdAt === job.createdAt && effectiveAppliedAt(asJob(entry)) === effectiveAppliedAt(job);
}

/** The remembered applications whose job is no longer in Jobs. */
export function deletedApplications(history: RememberedApplication[], jobs: JobFolderSummary[]): RememberedApplication[] {
  const ids = new Set(jobs.map((job) => job.id));
  return history.filter((entry) => !ids.has(entry.id) && !jobs.some((job) => sameApplication(entry, job)));
}
