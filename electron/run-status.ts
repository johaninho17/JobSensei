import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { shownToPerson } from "../src/shared/check-wording";
import { RUN_STOPPED } from "../src/shared/job-queue";
import type { RunStatus } from "../src/shared/schemas";
import { assertInsideWorkspace } from "./workspace";
import { writeTextAtomic } from "./persistence";

type Candidate = { at: number; kind: RunStatus["kind"]; load: () => Promise<RunStatus | null> };
/** A draft may run 25 minutes (`--print-timeout 1500s`); past this with no result it stopped without saying so. */
export const RUNNING_WINDOW_MS = 30 * 60_000;
/** A run that started and never finished: shown as stopped, never with an earlier run's result (#484). */
const STOPPED_ISSUE = { severity: "error", code: RUN_STOPPED, message: "This run stopped before it finished. Run it again." };

async function json<T>(path: string): Promise<T | null> {
  return readFile(path, "utf8").then((raw) => JSON.parse(raw) as T).catch(() => null);
}
async function mtime(path: string): Promise<number> {
  return (await stat(path).catch(() => null))?.mtimeMs ?? 0;
}
function issueState(status: string | undefined, issues: Array<{ severity?: string }>): RunStatus["state"] {
  if (status === "failed" || status === "not_ready") return "failed";
  return issues.some((issue) => issue.severity === "warning") || status === "passed_with_warnings" ? "warnings" : "passed";
}
function topIssues(issues: Array<{ severity?: string; code?: string; message?: string }>): RunStatus["issues"] {
  return [...issues].sort((a, b) => Number(b.severity === "error") - Number(a.severity === "error")).slice(0, 3)
    .map((issue) => ({ severity: issue.severity === "error" ? "error" : "warning", code: issue.code ?? "", message: issue.message ?? "" }));
}

/** The most recent pipeline run in the workspace (JD fetch, application, or interview round), read from the files the commands already write. */
export async function latestRun(workspacePath: string, now = Date.now(), only?: RunStatus["kind"]): Promise<RunStatus | null> {
  const jobsRoot = assertInsideWorkspace(workspacePath, join(workspacePath, "jobs"));
  const candidates: Candidate[] = [];
  const fetchedPath = join(workspacePath, ".sensei", "fetched_jd.json");
  const fetchedAt = await mtime(fetchedPath);
  if (fetchedAt) candidates.push({ at: fetchedAt, kind: "fetch", load: async () => {
    const meta = await json<{ fetchedAt?: string; company?: string | null; title?: string | null; suggestedJobId?: string | null }>(fetchedPath);
    return { kind: "fetch", jobId: meta?.suggestedJobId ?? null, roundId: null, label: [meta?.company, meta?.title].filter(Boolean).join(", ") || "Job posting", at: new Date(fetchedAt).toISOString(), durationSeconds: null, state: "passed", fitScore: null, gate: null, issues: [] };
  } });
  for (const entry of await readdir(jobsRoot, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue;
    const jobId = entry.name;
    const state = join(jobsRoot, jobId, ".sensei");
    const timingAt = await mtime(join(state, "run_timing.json"));
    if (timingAt) candidates.push({ at: timingAt, kind: "application", load: async () => {
      const [timing, report, job] = await Promise.all([
        json<{ startedAt?: string; finalizedAt?: string; stoppedAt?: string; durationSeconds?: number; model?: string | null }>(join(state, "run_timing.json")),
        json<{ status?: string; fitScore?: number | null; gateStatus?: string | null; issues?: Array<{ severity?: string; code?: string; field?: string | null; message?: string }> }>(join(state, "validation_report.json")),
        json<{ company?: string; title?: string }>(join(state, "job.json")),
      ]);
      const unfinished = !timing?.finalizedAt && Boolean(timing?.startedAt);
      const running = unfinished && !timing?.stoppedAt && now - Date.parse(timing!.startedAt!) < RUNNING_WINDOW_MS;
      const stopped = unfinished && !running;
      // A report saved before #515 still lists what only Agy reads.
      const issues = stopped ? [STOPPED_ISSUE] : (report?.issues ?? []).filter(shownToPerson);
      return { kind: "application", jobId, roundId: null, label: [job?.company, job?.title].filter(Boolean).join(", ") || jobId, at: timing?.finalizedAt ?? timing?.startedAt ?? new Date(timingAt).toISOString(), durationSeconds: timing?.durationSeconds ?? null, state: running ? "running" : stopped ? "failed" : issueState(report?.status, issues), fitScore: stopped ? null : report?.fitScore ?? null, gate: stopped ? null : report?.gateStatus ?? null, issues: running ? [] : topIssues(issues), model: timing?.model ?? null };
    } });
    const interviewState = join(jobsRoot, jobId, "interviews", ".sensei");
    for (const file of await readdir(interviewState).catch(() => [] as string[])) {
      const match = /^(check|run_timing)_(.+)\.json$/.exec(file);
      if (!match) continue;
      const at = await mtime(join(interviewState, file));
      candidates.push({ at, kind: "interview", load: async () => {
        const roundId = match[2]!;
        const [check, timing, job] = await Promise.all([
          json<{ status?: string; issues?: Array<{ severity?: string; code?: string; message?: string }>; durationSeconds?: number | null; model?: string | null }>(join(interviewState, `check_${roundId}.json`)),
          json<{ startedAt?: string; checkedAt?: string }>(join(interviewState, `run_timing_${roundId}.json`)),
          json<{ company?: string; title?: string }>(join(state, "job.json")),
        ]);
        const unfinished = match[1] === "run_timing" && !timing?.checkedAt && Boolean(timing?.startedAt);
        const running = unfinished && now - Date.parse(timing!.startedAt!) < RUNNING_WINDOW_MS;
        const stopped = unfinished && !running;
        const issues = stopped ? [STOPPED_ISSUE] : check?.issues ?? [];
        // A running round counts from when it started, not from the last write to its timing file (#484).
        return { kind: "interview", jobId, roundId, label: [job?.company, job?.title].filter(Boolean).join(", ") || jobId, at: running ? timing!.startedAt! : new Date(at).toISOString(), durationSeconds: check?.durationSeconds ?? null, state: running ? "running" : stopped ? "failed" : issueState(check?.status, issues), fitScore: null, gate: null, issues: running ? [] : topIssues(issues), model: check?.model ?? null };
      } });
    }
  }
  const newest = candidates.filter((candidate) => !only || candidate.kind === only).sort((a, b) => b.at - a.at)[0];
  return newest ? newest.load() : null;
}

/**
 * Whether an application draft is running (started, not finalized, recent; `latestRun` owns the rule). Only drafts are
 * looked at, so an interview prep run or a fetched posting written later never hides one.
 */
export async function draftRunning(workspace: string, now = Date.now()): Promise<boolean> {
  const run = await latestRun(workspace, now, "application").catch(() => null);
  return run?.state === "running";
}

/** How often a held write looks again: short, so it goes in between two queued drafts. */
const HOLD_CHECK_MS = 5_000;
/**
 * Every background write to the candidate's files waits here, after Agy's reply and right before writing (#575): the
 * check before the Agy call isn't enough, because a draft can start while Agy reads. A draft that hangs stops counting
 * as running after RUNNING_WINDOW_MS, so the wait ends. Nothing is lost when the app closes meanwhile: the recording,
 * mock, or answer is marked done only after its write, so the next start does it again.
 */
export async function whenNoDraftRuns(workspace: string, checkMs = HOLD_CHECK_MS): Promise<void> {
  while (await draftRunning(workspace)) await new Promise((resolve) => setTimeout(resolve, checkMs));
}

/**
 * Agy stopped mid-draft (its quota ran out, #430): mark the running draft stopped so it no longer counts as running
 * and the queue can send the job again. A new snapshot rewrites run_timing.json without the mark.
 */
export async function stopRunningDraft(workspace: string, now = Date.now()): Promise<string | null> {
  const run = await latestRun(workspace, now).catch(() => null);
  if (run?.kind !== "application" || run.state !== "running" || !run.jobId) return null;
  return await markDraftStopped(workspace, run.jobId, now) ? run.jobId : null;
}

/** Marks one job's unfinished draft stopped; false when it has none or it already ended. */
export async function markDraftStopped(workspace: string, jobId: string, now = Date.now()): Promise<boolean> {
  const path = assertInsideWorkspace(workspace, join(workspace, "jobs", jobId, ".sensei", "run_timing.json"));
  const timing = await json<Record<string, unknown>>(path);
  if (!timing || timing.finalizedAt || timing.stoppedAt) return false;
  await writeTextAtomic(path, `${JSON.stringify({ ...timing, stoppedAt: new Date(now).toISOString() }, null, 2)}\n`);
  return true;
}
