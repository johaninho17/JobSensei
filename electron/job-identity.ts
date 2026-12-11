import { readdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { samePosting } from "../src/shared/posting-identity";
import { readJobTracker } from "./tracker";

/** Names the job that holds an earlier posting of the same role, written when the new job's folder is made. */
export const EARLIER_POSTING_FILE = ".sensei/earlier_posting.json";

/**
 * The folder a new posting goes into (#456; src/shared/posting-identity.ts owns what "same posting" means). The
 * same posting reuses its job while that job is still open (not applied, archived, or with PDFs); anything else
 * gets the next free `-2`, `-3`, … so an earlier application's documents are never drafted over. `earlierJobId` is
 * the job that holds an earlier posting of this role, if any.
 */
export async function jobIdFor(workspacePath: string, base: string | null, incoming: { url?: string | null; markdown: string }): Promise<{ jobId: string | null; earlierJobId: string | null }> {
  if (!base) return { jobId: null, earlierJobId: null };
  const jobs = join(resolve(workspacePath), "jobs");
  let earlierJobId: string | null = null;
  for (let n = 1; n < 100; n += 1) {
    const jobId = n === 1 ? base : `${base}-${n}`;
    const folder = join(jobs, jobId);
    if (!(await stat(folder).catch(() => null))) return { jobId, earlierJobId };
    const posting = await readFile(join(folder, "original_jd.md"), "utf8").catch(() => null);
    if (!posting) return { jobId, earlierJobId };
    if (samePosting(incoming, { markdown: posting }) && !(await closed(folder))) return { jobId, earlierJobId: null };
    earlierJobId ??= jobId;
  }
  throw new Error("Too many jobs with this company and title.");
}

/** A job whose application went out or ended: a status past Saved, or PDFs made. */
async function closed(folder: string): Promise<boolean> {
  const tracker = await readJobTracker(folder).catch(() => null);
  if (tracker && tracker.status !== "saved") return true;
  return (await readdir(join(folder, "pdfs")).catch(() => [] as string[])).some((file) => /\.pdf$/i.test(file));
}
