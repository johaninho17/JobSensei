import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { RunStatus } from "../src/shared/schemas";
import { assertInsideWorkspace } from "./workspace";
import { writeTextAtomic } from "./persistence";

type Candidate = { at: number; load: () => Promise<RunStatus | null> };
/** A draft may run 25 minutes (`--print-timeout 1500s`); past this with no result it stopped without saying so. */
const RUNNING_WINDOW_MS = 30 * 60_000;
/** A run that started and never finished: shown as stopped, never with an earlier run's result (#484). */
const STOPPED_ISSUE = { severity: "error", code: "RUN_STOPPED", message: "This run stopped before it finished. Run it again." };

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
export async function latestRun(workspacePath: string, now = Date.now()): Promise<RunStatus | null> {
  const jobsRoot = assertInsideWorkspace(workspacePath, join(workspacePath, "jobs"));
  const candidates: Candidate[] = [];
  const fetchedPath = join(workspacePath, ".sensei", "fetched_jd.json");
  const fetchedAt = await mtime(fetchedPath);
  if (fetchedAt) candidates.push({ at: fetchedAt, load: async () => {
    const meta = await json<{ fetchedAt?: string; company?: string | null; title?: string | null; suggestedJobId?: string | null }>(fetchedPath);
    return { kind: "fetch", jobId: meta?.suggestedJobId ?? null, roundId: null, label: [meta?.company, meta?.title].filter(Boolean).join(", ") || "Job posting", at: new Date(fetchedAt).toISOString(), durationSeconds: null, state: "passed", fitScore: null, gate: null, issues: [] };
  } });
  for (const entry of await readdir(jobsRoot, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue;
    const jobId = entry.name;
    const state = join(jobsRoot, jobId, ".sensei");
    const timingAt = await mtime(join(state, "run_timing.json"));
    if (timingAt) candidates.push({ at: timingAt, load: async () => {
      const [timing, report, job] = await Promise.all([
        json<{ startedAt?: string; finalizedAt?: string; stoppedAt?: string; durationSeconds?: number; model?: string | null }>(join(state, "run_timing.json")),
        json<{ status?: string; fitScore?: number | null; gateStatus?: string | null; issues?: Array<{ severity?: string; code?: string; message?: string }> }>(join(state, "validation_report.json")),
        json<{ company?: string; title?: string }>(join(state, "job.json")),
      ]);
      const unfinished = !timing?.finalizedAt && Boolean(timing?.startedAt);
      const running = unfinished && !timing?.stoppedAt && now - Date.parse(timing!.startedAt!) < RUNNING_WINDOW_MS;
      const stopped = unfinished && !running;
      const issues = stopped ? [STOPPED_ISSUE] : report?.issues ?? [];
      return { kind: "application", jobId, roundId: null, label: [job?.company, job?.title].filter(Boolean).join(", ") || jobId, at: timing?.finalizedAt ?? timing?.startedAt ?? new Date(timingAt).toISOString(), durationSeconds: timing?.durationSeconds ?? null, state: running ? "running" : stopped ? "failed" : issueState(report?.status, issues), fitScore: stopped ? null : report?.fitScore ?? null, gate: stopped ? null : report?.gateStatus ?? null, issues: running ? [] : topIssues(issues), model: timing?.model ?? null };
    } });
    const interviewState = join(jobsRoot, jobId, "interviews", ".sensei");
    for (const file of await readdir(interviewState).catch(() => [] as string[])) {
      const match = /^(check|run_timing)_(.+)\.json$/.exec(file);
      if (!match) continue;
      const at = await mtime(join(interviewState, file));
      candidates.push({ at, load: async () => {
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
  const newest = candidates.sort((a, b) => b.at - a.at)[0];
  return newest ? newest.load() : null;
}

/** Whether an application draft is running (started, not finalized, recent; `latestRun` owns the rule). */
export async function draftRunning(workspace: string, now = Date.now()): Promise<boolean> {
  const run = await latestRun(workspace, now).catch(() => null);
  return run?.kind === "application" && run.state === "running";
}

/**
 * Agy stopped mid-draft (its quota ran out, #430): mark the running draft stopped so it no longer counts as running
 * and the queue can send the job again. A new snapshot rewrites run_timing.json without the mark.
 */
export async function stopRunningDraft(workspace: string, now = Date.now()): Promise<string | null> {
  const run = await latestRun(workspace, now).catch(() => null);
  if (run?.kind !== "application" || run.state !== "running" || !run.jobId) return null;
  const path = assertInsideWorkspace(workspace, join(workspace, "jobs", run.jobId, ".sensei", "run_timing.json"));
  const timing = await json<Record<string, unknown>>(path);
  if (!timing) return null;
  await writeTextAtomic(path, `${JSON.stringify({ ...timing, stoppedAt: new Date(now).toISOString() }, null, 2)}\n`);
  return run.jobId;
}
