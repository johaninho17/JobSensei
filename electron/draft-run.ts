// Builder tool core for `npm run redraft` and `npm run agy:bench` (scripts/redraft.mjs, scripts/agy-bench.mjs).
// A draft always runs on a copy of the workspace holding only the named job, never in the user's own job folder,
// with its own Agy home, so nothing needs backing up or restoring and the app's Agy home is never rewritten.
import { spawn } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { delimiter, join, relative, resolve, sep } from "node:path";
import { contextManifestPath } from "./context";
import { isQuotaError, modelFlag } from "../src/shared/agy-models";
import { agyCompactEnv, prepareAgyHome, writeSenseiLauncher } from "./agy-home";
import { syncWorkspaceAgentFiles } from "./workspace-init";

/** Workspace `.sensei` folders a draft never reads: caches, backups, and other features' state. */
const SKIPPED_STATE = new Set(["npm-cache", "backups", "content-backups", "redraft-backups", "regeneration-backups", "staged-jds", "job-search", "debrief-reviews", "job-list-cache.json", "tailor-run"]);
/** Recordings can be gigabytes and no draft reads them; the rest of the workspace is small. */
const RECORDING = /\.(m4a|mp3|mp4|wav|mov|webm)$/i;
/** Folders no draft reads. */
const SKIPPED_FOLDERS = new Set(["jobs", "archive", "ready-to-send"]);
/** What a job keeps in the copy: its posting and identity, so it drafts as a fresh, open job. */
const KEPT_JOB_STATE = new Set(["job.json", "job_record.json", "posting.json", "job-overrides.json", "application_form.md"]);

/** The validator's verdict on a draft (`.sensei/validation_report.json`). */
export interface DraftVerdict {
  status: string | null;
  fitScore: number | null;
  gateStatus: string | null;
  /** The ATS text check's status (`ats.status`). */
  ats: string | null;
  /** `settingsScore.score`. */
  settingsScore: number | null;
  /** How many issues the validator listed. */
  issues: number | null;
}

export interface DraftUsage { inputTokens: number | null; outputTokens: number | null; thinkingTokens: number | null; totalTokens: number | null }

export interface DraftRun {
  jobId: string;
  model: string | null;
  status: "ok" | "quota" | "failed";
  seconds: number;
  usage: DraftUsage | null;
  error: string | null;
  verdict: DraftVerdict | null;
  /** Files the run wrote in its copy of the job folder. */
  files: string[];
  /** Agy's own reply, so a run that stops without drafting says why (#509). */
  reply: string | null;
  conversationId: string | null;
}

/** The prompt the app's "Draft application" action sends (src/renderer/job-actions.ts). */
export function draftPrompt(jobId: string, company: string | null, title: string | null): string {
  const named = company ? (title ? `${company} ${title}` : company) : (title ?? jobId);
  return `Draft the application for ${named} (job: ${jobId})`;
}

/**
 * Copies the workspace into `dest` with only `jobId` in `jobs/`, trimmed to its posting and identity, then syncs the
 * current Agy runtime (AGENTS.md, .agents) into the copy so the run uses this checkout's skills.
 */
export async function prepareDraftCopy(workspace: string, jobId: string, dest: string): Promise<string> {
  await rm(dest, { recursive: true, force: true });
  await mkdir(join(dest, "jobs", jobId, ".sensei"), { recursive: true });
  for (const entry of await readdir(workspace, { withFileTypes: true })) {
    if (SKIPPED_FOLDERS.has(entry.name)) continue;
    if (entry.name === ".sensei" && entry.isDirectory()) {
      for (const state of await readdir(join(workspace, ".sensei"), { withFileTypes: true })) {
        if (!SKIPPED_STATE.has(state.name)) await cp(join(workspace, ".sensei", state.name), join(dest, ".sensei", state.name), { recursive: true });
      }
      continue;
    }
    await cp(join(workspace, entry.name), join(dest, entry.name), { recursive: true, filter: (source) => !RECORDING.test(source) });
  }
  const job = join(workspace, "jobs", jobId);
  for (const name of ["original_jd.md", "original_jd.txt"]) await cp(join(job, name), join(dest, "jobs", jobId, name)).catch(() => undefined);
  for (const name of KEPT_JOB_STATE) await cp(join(job, ".sensei", name), join(dest, "jobs", jobId, ".sensei", name)).catch(() => undefined);
  // The copied context manifest names the user's workspace; the snapshot refuses a manifest from another workspace,
  // so it is pointed at the copy, keeping the user's chosen career files (#509).
  const manifestPath = contextManifestPath(dest);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8").catch(() => "null")) as Record<string, unknown> | null;
  if (manifest && typeof manifest === "object") await writeFile(manifestPath, `${JSON.stringify({ ...manifest, workspacePath: resolve(dest) }, null, 2)}\n`, "utf8");
  await syncWorkspaceAgentFiles(dest);
  return join(dest, "jobs", jobId);
}

/** A builder-only Agy home (never the app's), prepared for this copy, with the `sensei` launcher on this checkout. */
export async function prepareBuilderHome(builderData: string, copy: string, appRoot: string): Promise<string> {
  const home = await prepareAgyHome(builderData, copy, [], { appRoot, runtimePath: process.execPath });
  await writeSenseiLauncher(home, { appRoot, packaged: false, runtimePath: process.execPath });
  return home;
}

export async function readVerdict(jobPath: string): Promise<DraftVerdict | null> {
  try {
    const report = JSON.parse(await readFile(join(jobPath, ".sensei", "validation_report.json"), "utf8")) as Record<string, unknown>;
    const num = (value: unknown) => (typeof value === "number" ? value : null);
    const str = (value: unknown) => (typeof value === "string" ? value : null);
    const field = (value: unknown, key: string) => (value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined);
    return {
      status: str(report.status), fitScore: num(report.fitScore), gateStatus: str(report.gateStatus),
      ats: str(field(report.ats, "status")), settingsScore: num(field(report.settingsScore, "score")),
      issues: Array.isArray(report.issues) ? report.issues.length : null,
    };
  } catch {
    return null;
  }
}

/** The job's company and title as the saved posting record reads them. */
export async function jobNames(jobPath: string): Promise<{ company: string | null; title: string | null }> {
  const record = JSON.parse(await readFile(join(jobPath, ".sensei", "posting.json"), "utf8").catch(() => "{}")) as { company?: unknown; title?: unknown };
  return { company: typeof record.company === "string" ? record.company : null, title: typeof record.title === "string" ? record.title : null };
}

export type Spawn = typeof spawn;

/** Runs one headless draft in the copy. A quota notice is its own status, so callers stop instead of burning the next job. */
export async function runDraft(options: { agyPath: string; agyHome: string; copy: string; jobId: string; model: string | null; timeoutSeconds?: number; spawnFn?: Spawn; clock?: () => number }): Promise<DraftRun> {
  const clock = options.clock ?? Date.now;
  const jobPath = join(options.copy, "jobs", options.jobId);
  const names = await jobNames(jobPath);
  const before = new Set(await listFiles(jobPath));
  const started = clock();
  const args = ["-p", draftPrompt(options.jobId, names.company, names.title), ...modelFlag(options.model), "--output-format", "json", "--print-timeout", `${options.timeoutSeconds ?? 1800}s`];
  const env = {
    ...process.env, ...agyCompactEnv(), HOME: options.agyHome, ...(process.platform === "win32" ? { USERPROFILE: options.agyHome } : {}),
    PATH: `${join(options.agyHome, "bin")}${delimiter}${process.env.PATH ?? ""}`,
    SENSEI_WORKSPACE: options.copy, SENSEI_AGY_MODEL: options.model ?? "", SENSEI_AGY_MODEL_SOURCE: options.model ? "builder" : "",
  };
  const { code, stdout, stderr } = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = (options.spawnFn ?? spawn)(options.agyPath, args, { cwd: options.copy, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout?.on("data", (chunk: Buffer) => { out += chunk.toString(); });
    child.stderr?.on("data", (chunk: Buffer) => { err += chunk.toString(); });
    child.on("error", (error) => resolve({ code: -1, stdout: out, stderr: `${err}${error.message}` }));
    child.on("close", (exit) => resolve({ code: exit, stdout: out, stderr: err }));
  });
  let parsed: { status?: string; error?: string; response?: string; conversation_id?: string; usage?: { input_tokens?: number; output_tokens?: number; thinking_tokens?: number; total_tokens?: number }; duration_seconds?: number } = {};
  try { parsed = JSON.parse(stdout) as typeof parsed; } catch { /* not JSON: judged by exit code and text */ }
  const message = [parsed.error, stderr, code === 0 ? "" : stdout].filter(Boolean).join("\n").trim();
  const failed = code !== 0 || parsed.status === "error";
  const usage = parsed.usage
    ? { inputTokens: parsed.usage.input_tokens ?? null, outputTokens: parsed.usage.output_tokens ?? null, thinkingTokens: parsed.usage.thinking_tokens ?? null, totalTokens: parsed.usage.total_tokens ?? null }
    : null;
  return {
    jobId: options.jobId,
    model: options.model,
    status: failed ? (isQuotaError(message) ? "quota" : "failed") : "ok",
    seconds: Math.round((typeof parsed.duration_seconds === "number" ? parsed.duration_seconds : (clock() - started) / 1000) * 10) / 10,
    usage,
    error: failed ? message.slice(0, 500) || `agy exited with ${code}` : null,
    verdict: await readVerdict(jobPath),
    files: (await listFiles(jobPath)).filter((file) => !before.has(file)),
    reply: typeof parsed.response === "string" ? parsed.response.trim().slice(0, 2000) : null,
    conversationId: parsed.conversation_id ?? null,
  };
}

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => []);
  // Forward slashes on every platform, so reports and comparisons read the same on Windows.
  return entries.filter((entry) => entry.isFile()).map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/")).sort();
}

/** Share of the sent text's words the redraft doesn't keep (0 = same words, 100 = all different), by word counts. */
export function wordsChanged(sent: string, redraft: string): number {
  const words = (text: string) => text.toLowerCase().match(/[a-z0-9][a-z0-9'’+#.-]*/g) ?? [];
  const sentWords = words(sent);
  if (!sentWords.length) return redraft.trim() ? 100 : 0;
  const pool = new Map<string, number>();
  for (const word of words(redraft)) pool.set(word, (pool.get(word) ?? 0) + 1);
  let kept = 0;
  for (const word of sentWords) {
    const left = pool.get(word) ?? 0;
    if (left > 0) { kept += 1; pool.set(word, left - 1); }
  }
  return Math.round(((sentWords.length - kept) / sentWords.length) * 100);
}

/** The job's resume and letter (Markdown), by the names the pipeline gives them. */
export async function draftTexts(jobPath: string): Promise<{ resume: string | null; letter: string | null }> {
  const names = await readdir(jobPath).catch(() => [] as string[]);
  const resume = names.find((name) => /_Resume\.md$/i.test(name));
  const read = (name: string | undefined) => (name ? readFile(join(jobPath, name), "utf8").catch(() => null) : Promise.resolve(null));
  return { resume: await read(resume), letter: await read(names.includes("cover_letter.md") ? "cover_letter.md" : undefined) };
}

export interface RedraftComparison {
  jobId: string;
  sent: DraftVerdict | null;
  redraft: DraftVerdict | null;
  resumeChanged: number | null;
  letterChanged: number | null;
}

/** The redraft beside what was sent: the validator's verdict on each, and how much of each document's wording changed. */
export async function compareWithSent(sentJob: string, redraftJob: string, jobId: string): Promise<RedraftComparison> {
  const [sent, redraft] = await Promise.all([draftTexts(sentJob), draftTexts(redraftJob)]);
  return {
    jobId,
    sent: await readVerdict(sentJob),
    redraft: await readVerdict(redraftJob),
    resumeChanged: sent.resume !== null && redraft.resume !== null ? wordsChanged(sent.resume, redraft.resume) : null,
    letterChanged: sent.letter !== null && redraft.letter !== null ? wordsChanged(sent.letter, redraft.letter) : null,
  };
}

const show = (value: string | number | null | undefined) => (value === null || value === undefined ? "–" : String(value));

export function formatComparison(row: RedraftComparison, run: DraftRun): string {
  const verdict = (v: DraftVerdict | null) => (v ? `${show(v.status)}, fit ${show(v.fitScore)}, gate ${show(v.gateStatus)}, ATS ${show(v.ats)}, settings ${show(v.settingsScore)}, ${show(v.issues)} issues` : "no validation report");
  return [
    `${row.jobId}  (${run.status}, ${run.seconds}s${run.usage?.totalTokens ? `, ${run.usage.totalTokens} tokens` : ""}${run.model ? `, ${run.model}` : ""})`,
    `  sent     ${verdict(row.sent)}`,
    `  redraft  ${verdict(row.redraft)}`,
    `  wording changed: resume ${row.resumeChanged === null ? "–" : `${row.resumeChanged}%`}, letter ${row.letterChanged === null ? "–" : `${row.letterChanged}%`}`,
    ...(run.error ? [`  error: ${run.error.split("\n")[0]}`] : []),
    // No report from an "ok" run: Agy stopped on its own; its reply says why (#509).
    ...(!row.redraft && !run.error && run.reply ? [`  Agy: ${run.reply.replace(/\s+/g, " ").slice(0, 300)}`] : []),
  ].join("\n");
}

export function formatBench(runs: DraftRun[]): string {
  const head = ["model".padEnd(28), "status".padEnd(7), "seconds".padStart(8), "thinking".padStart(9), "total".padStart(8), "  validator"].join(" ");
  const rows = runs.map((run) => [
    show(run.model ?? "default").padEnd(28), run.status.padEnd(7), String(run.seconds).padStart(8),
    show(run.usage?.thinkingTokens).padStart(9), show(run.usage?.totalTokens).padStart(8),
    `  ${run.verdict ? `${show(run.verdict.status)}, fit ${show(run.verdict.fitScore)}, ${show(run.verdict.issues)} issues` : run.error?.split("\n")[0] ?? "no report"}`,
  ].join(" "));
  return [head, ...rows].join("\n");
}
