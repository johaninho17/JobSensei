// Rename a job's folder and files to match its details (#115). Editing details (#114) changes what the app shows at
// once without moving anything; this is the explicit "Rename folder to match" action. Everything that stores the job's
// ID is rewritten first, the folder is moved last, and a job that is queued or running is never touched.
import { appendFile, mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import { join } from "node:path";
import { RECORDINGS_LEDGER } from "../src/shared/recordings";
import { suggestJobId } from "./jd-fetch";
import { readJobQueue } from "./job-queue";
import { withIdentityOverrides } from "./job-overrides";
import { latestRun } from "./run-status";
import { readCandidateProfile } from "./candidate-profile";
import { workspaceFile } from "./workspace";

export type JobRenameResult = { oldId: string; newId: string; renamedFiles: Array<{ from: string; to: string }> };

const JOB_ID = /^[a-z0-9][a-z0-9-]*$/;
const TEXT_FILE = /\.(json|jsonl|md|txt)$/i;
/** Workspace stores outside the job folder that record job IDs. */
const SHARED_STORES = [RECORDINGS_LEDGER, ".sensei/job_queue.json", ".sensei/proven_lines.json", "profile/answer_bank.json"];
const SHARED_FOLDERS = [".sensei/staged-jds", "debrief"];
export const ACTIVITY_FILE = ".sensei/activity.jsonl";

const exists = (path: string) => stat(path).then(() => true, () => false);
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const companyToken = (company: string | null | undefined) => (company ?? "Company").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "Company";

/** The ID the job's current details point to, made unique among the other jobs (`-2`, `-3`, …). */
export async function targetJobId(workspace: string, jobId: string): Promise<string | null> {
  const jobPath = workspaceFile(workspace, `jobs/${jobId}`);
  const saved = JSON.parse(await readFile(join(jobPath, ".sensei", "job.json"), "utf8").catch(() => "{}")) as { company?: string | null; title?: string | null };
  const shown = await withIdentityOverrides(jobPath, saved);
  const base = suggestJobId(shown.company ?? null, shown.title ?? null);
  if (!base) return null;
  if (base === jobId) return jobId;
  let candidate = base;
  for (let n = 2; await exists(workspaceFile(workspace, `jobs/${candidate}`)); n += 1) candidate = `${base}-${n}`;
  return candidate;
}

/** Why a job can't be renamed right now, or null. */
export async function renameBlocker(workspace: string, jobId: string): Promise<string | null> {
  const queue = await readJobQueue(workspace).catch(() => null);
  if (queue?.items.some((item) => item.jobId === jobId && (item.status === "queued" || item.status === "running"))) return "This job is in the queue. Rename it after it finishes.";
  const run = await latestRun(workspace).catch(() => null);
  if (run?.jobId === jobId && run.state === "running") return "Agy is working on this job. Rename it after the run finishes.";
  return null;
}

/** Rewrites a job ID inside one text: paths, evidence IDs (`job:<id>:`), and exact JSON values. */
export function rewriteJobId(text: string, oldId: string, newId: string, files: Array<{ from: string; to: string }> = []): string {
  let next = text
    .replace(new RegExp(`(jobs[/\\\\])${escape(oldId)}(?=[/\\\\"'\\s)]|$)`, "g"), `$1${newId}`)
    .replace(new RegExp(`\\bjob:${escape(oldId)}:`, "g"), `job:${newId}:`)
    .replace(new RegExp(`"${escape(oldId)}"`, "g"), `"${newId}"`);
  for (const file of files) next = next.split(file.from).join(file.to);
  return next;
}

type Undo = Array<() => Promise<void>>;

async function rewriteFile(path: string, oldId: string, newId: string, files: Array<{ from: string; to: string }>, undo: Undo): Promise<void> {
  const raw = await readFile(path);
  const gzipped = raw[0] === 0x1f && raw[1] === 0x8b;
  const text = (gzipped ? gunzipSync(raw) : raw).toString("utf8");
  const next = rewriteJobId(text, oldId, newId, files);
  if (next === text) return;
  undo.push(() => writeFile(path, raw));
  await writeFile(path, gzipped ? gzipSync(Buffer.from(next, "utf8")) : next);
}

async function textFiles(root: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) out.push(...await textFiles(path));
    else if (entry.isFile() && TEXT_FILE.test(entry.name)) out.push(path);
  }
  return out;
}

/**
 * Renames `jobs/<old>` to the ID its details point to: renames the tailored resume and its PDF to the new company,
 * rewrites every stored reference (inside the job and in the workspace's shared stores), moves the folder, and logs a
 * `job_renamed` event. When a step fails, the steps done are taken back. Returns null when the folder already matches.
 */
export async function renameJobFolder(workspace: string, oldId: string): Promise<JobRenameResult | null> {
  if (!JOB_ID.test(oldId)) throw new Error("The job ID is invalid.");
  const oldPath = workspaceFile(workspace, `jobs/${oldId}`);
  if (!await exists(oldPath)) throw new Error("The job could not be found.");
  const blocker = await renameBlocker(workspace, oldId);
  if (blocker) throw new Error(blocker);
  const newId = await targetJobId(workspace, oldId);
  if (!newId) throw new Error("The job has no company or title to name its folder after.");
  if (newId === oldId) return null;

  // A file named after a company (the tailored resume, and any PDF named the same way) follows the job's company.
  const saved = JSON.parse(await readFile(join(oldPath, ".sensei", "job.json"), "utf8").catch(() => "{}")) as { company?: string | null };
  const shown = await withIdentityOverrides(oldPath, saved);
  const prefix = (await readCandidateProfile(workspace).catch(() => null))?.identity.artifactPrefix ?? null;
  const renamedFiles: Array<{ from: string; to: string }> = [];
  const newToken = companyToken(shown.company);
  const undo: Undo = [];
  try {
    if (prefix) {
      const named = new RegExp(`^${escape(prefix)}_(.+)_(Resume\\.(?:md|pdf))$`);
      for (const folder of ["", "pdfs"]) {
        for (const entry of await readdir(join(oldPath, folder), { withFileTypes: true }).catch(() => [])) {
          const match = entry.isFile() ? named.exec(entry.name) : null;
          if (!match || match[1] === newToken) continue;
          const to = `${prefix}_${newToken}_${match[2]}`;
          if (await exists(join(oldPath, folder, to))) continue;
          await rename(join(oldPath, folder, entry.name), join(oldPath, folder, to));
          undo.push(() => rename(join(oldPath, folder, to), join(oldPath, folder, entry.name)));
          renamedFiles.push({ from: entry.name, to });
        }
      }
    }

    for (const file of await textFiles(oldPath)) await rewriteFile(file, oldId, newId, renamedFiles, undo);
    for (const store of SHARED_STORES) {
      const path = workspaceFile(workspace, store);
      if (await exists(path)) await rewriteFile(path, oldId, newId, [], undo);
    }
    for (const folder of SHARED_FOLDERS) {
      for (const file of await textFiles(workspaceFile(workspace, folder))) await rewriteFile(file, oldId, newId, [], undo);
    }

    const newPath = workspaceFile(workspace, `jobs/${newId}`);
    if (await exists(newPath)) throw new Error(`A job named ${newId} already exists.`);
    await rename(oldPath, newPath);
    undo.push(() => rename(newPath, oldPath));
    await mkdir(workspaceFile(workspace, ".sensei"), { recursive: true });
    await appendFile(workspaceFile(workspace, ACTIVITY_FILE), `${JSON.stringify({ type: "job_renamed", oldId, newId, at: new Date().toISOString() })}\n`);
    return { oldId, newId, renamedFiles };
  } catch (error) {
    // Newest first: the folder goes back before the files inside it do.
    for (const step of undo.reverse()) await step().catch((failed) => console.error("Couldn't take back a rename step:", failed));
    throw error;
  }
}
