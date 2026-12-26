/**
 * Agy usage (#110): the models on the account (`agy models`), the quota left in each pool (`agy usage`), and one row
 * per run in `.sensei/usage.jsonl`, so the app picks a model that can run and the Agy page can show what was used.
 */
import { execFile } from "node:child_process";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { AGY_TASKS, MODEL_ID, chooseModel, parseAgyUsage, poolOf, quotaBackAt, spentPools, type AgyTask, type ModelPick, type QuotaLimit, type QuotaPool } from "../src/shared/agy-models";
import { effectiveBehavior } from "../src/shared/agy-behavior";
import { readCandidateProfile } from "./candidate-profile";

export const USAGE_LOG = ".sensei/usage.jsonl";
const QUOTA_TTL_MS = 5 * 60_000;
/** When a run reports a spent pool and `agy usage` gives no reset time, the pool rests this long. */
const SPENT_REST_MS = 60 * 60_000;

type Runner = (agyPath: string, args: string[], home: string | null) => Promise<string>;
const runAgy: Runner = (agyPath, args, home) => new Promise((resolve) => {
  const env = home ? { ...process.env, HOME: home, ...(process.platform === "win32" ? { USERPROFILE: home } : {}) } : process.env;
  execFile(agyPath, args, { timeout: 15_000, env }, (error, stdout) => resolve(error ? "" : stdout));
});

const modelLists = new Map<string, Promise<Array<{ id: string; name: string }>>>();
/** The models on the account, read once per app run (a failed read is retried next time). */
export function listAgyModels(agyPath: string, home: string | null = null, run: Runner = runAgy): Promise<Array<{ id: string; name: string }>> {
  const key = `${agyPath}|${home ?? ""}`;
  let list = modelLists.get(key);
  if (!list) {
    list = run(agyPath, ["models"], home).then((stdout) => stdout.split("\n").map((line) => line.split("\t"))
      .filter((parts) => parts.length >= 2 && MODEL_ID.test(parts[0]!.trim()))
      .map(([id, name]) => ({ id: id!.trim(), name: (name ?? id!).trim() })));
    modelLists.set(key, list);
    void list.then((models) => { if (!models.length) modelLists.delete(key); });
  }
  return list;
}

const quotas = new Map<string, { at: number; limits: QuotaLimit[]; /** Read again next time; kept in case that fails. */ old?: boolean }>();
/** A saved reading without the windows that reset since it was read. */
const stillTrue = (reading: { at: number; limits: QuotaLimit[] }, now: number) => reading.limits.filter((limit) => {
  const reset = limit.resetsAt ? Date.parse(limit.resetsAt) : 0;
  return !(reset > reading.at && reset <= now);
});
const reported = new Map<string, Partial<Record<QuotaPool, string>>>();

/** The quota left in each pool, cached for a few minutes; `fresh` reads it again (the Agy page's Refresh). */
export async function readQuota(agyPath: string, home: string | null, options: { fresh?: boolean; maxAgeMs?: number; now?: number; run?: Runner } = {}): Promise<QuotaLimit[]> {
  const key = home ?? "";
  const now = options.now ?? Date.now();
  const cached = quotas.get(key);
  if (cached && !cached.old && !options.fresh && now >= cached.at && now - cached.at < (options.maxAgeMs ?? QUOTA_TTL_MS)) return stillTrue(cached, now);
  const limits = parseAgyUsage(await (options.run ?? runAgy)(agyPath, ["usage"], home));
  if (limits.length) quotas.set(key, { at: now, limits });
  return limits.length ? limits : cached ? stillTrue(cached, now) : [];
}

/** A run said its pool is spent: rest it until its spent limits have all reset (or an hour) and read the quota again next time. */
export function markSpent(home: string | null, model: string, now = Date.now()): void {
  const pool = poolOf(model);
  if (!pool) return;
  const key = home ?? "";
  const reading = quotas.get(key);
  const until = quotaBackAt(reading?.limits ?? [], [pool], now) ?? new Date(now + SPENT_REST_MS).toISOString();
  reported.set(key, { ...reported.get(key), [pool]: until });
  if (reading) quotas.set(key, { ...reading, old: true });
}

/** The user asked to try now (#735): only a fresh reading decides, not what an earlier run reported. */
export function forgetSpent(home: string | null): void { reported.delete(home ?? ""); }

/** Pools a run reported spent and not reset yet. */
export function reportedSpent(home: string | null): Partial<Record<QuotaPool, string>> { return reported.get(home ?? "") ?? {}; }

/** For tests: forget cached lists, quota, and spent pools. */
export function resetUsageState(): void { modelLists.clear(); quotas.clear(); reported.clear(); }

/** The model a task runs on now: the user's pick or the default, moved to the fallback when it can't run. */
export async function pickModel(task: AgyTask, context: { workspace: string; agyPath: string; agyHome: string | null; run?: Runner; now?: number; quotaMaxAgeMs?: number }): Promise<ModelPick & { /** Set when nothing has quota: when Agy is back, null when it doesn't say. */ quota?: { backAt: string | null } }> {
  const behavior = effectiveBehavior((await readCandidateProfile(context.workspace).catch(() => null))?.preferences.agy);
  const models = await listAgyModels(context.agyPath, context.agyHome, context.run).catch(() => []);
  const limits = await readQuota(context.agyPath, context.agyHome, { run: context.run, now: context.now, maxAgeMs: context.quotaMaxAgeMs }).catch(() => []);
  const pick = chooseModel(task, behavior.taskModels, {
    available: models.length ? new Set(models.map((model) => model.id)) : null,
    spent: spentPools(limits, reportedSpent(context.agyHome), context.now),
  });
  return pick.noQuota ? { ...pick, quota: { backAt: quotaBackAt(limits, pick.noQuota.pools, context.now) } } : pick;
}

/** Whether a background task has no model with quota now: the same reading the queue waits on (#735, #750). */
export const quotaSpent = async (task: AgyTask, context: Parameters<typeof pickModel>[1]): Promise<boolean> => Boolean((await pickModel(task, context)).quota);

/** Runs background work once there is quota, and again when the quota ends in the middle of it. It waits quietly (#750). */
export async function whenQuota<T>(spent: () => Promise<boolean>, run: () => Promise<T>, options: { waitMs?: number; waiting?: (on: boolean) => void } = {}): Promise<T> {
  for (;;) {
    while (await spent()) { options.waiting?.(true); await new Promise((resolve) => setTimeout(resolve, options.waitMs ?? 60_000)); }
    options.waiting?.(false);
    try { return await run(); } catch (error) { if (!await spent()) throw error; }
  }
}

export type UsageRow = {
  at: string; task: AgyTask; model: string | null; source: ModelPick["source"]; status: "ok" | "failed" | "quota" | "stopped";
  seconds: number | null; inputTokens: number | null; outputTokens: number | null; thinkingTokens: number | null; totalTokens: number | null;
};

export async function recordUsage(workspace: string, row: UsageRow): Promise<void> {
  const file = join(workspace, USAGE_LOG);
  await mkdir(dirname(file), { recursive: true });
  await appendFile(file, `${JSON.stringify(row)}\n`, "utf8");
}

export type TaskUsage = { task: AgyTask; runs: number; failed: number; fallbacks: number; totalTokens: number; /** The middle run. A run left open while the computer slept counts a day, which would ruin an average. */ typicalSeconds: number | null; lastModel: string | null; lastAt: string | null };

/** Runs, tokens, usual time, fallbacks, and the last model per task over the last `days` days. */
export async function usageSummary(workspace: string, days = 7, now = Date.now()): Promise<TaskUsage[]> {
  const text = await readFile(join(workspace, USAGE_LOG), "utf8").catch(() => "");
  const since = now - days * 86_400_000;
  const byTask = new Map<AgyTask, TaskUsage>(AGY_TASKS.map((task) => [task, { task, runs: 0, failed: 0, fallbacks: 0, totalTokens: 0, typicalSeconds: null, lastModel: null, lastAt: null }]));
  const times = new Map<AgyTask, number[]>();
  for (const line of text.split("\n")) {
    let row: UsageRow;
    try { row = JSON.parse(line) as UsageRow; } catch { continue; }
    const entry = byTask.get(row.task);
    if (!entry || Number.isNaN(Date.parse(row.at)) || Date.parse(row.at) < since) continue;
    entry.runs += 1;
    if (row.status !== "ok" && row.status !== "stopped") entry.failed += 1;
    if (row.source === "fallback" || row.source === "agy-default") entry.fallbacks += 1;
    entry.totalTokens += row.totalTokens ?? 0;
    if (row.seconds !== null && row.seconds !== undefined) times.set(row.task, [...times.get(row.task) ?? [], row.seconds]);
    if (!entry.lastAt || row.at >= entry.lastAt) { entry.lastAt = row.at; entry.lastModel = row.model; }
  }
  for (const [task, seconds] of times) byTask.get(task)!.typicalSeconds = seconds.sort((a, b) => a - b)[Math.floor((seconds.length - 1) / 2)]!;
  return [...byTask.values()];
}

/** The Agy page's Models and Usage view: quota per pool, runs per task, and each task's model now. */
export async function agyUsageView(workspace: string, agyPath: string | null, agyHome: string | null, fresh = false, now = Date.now()): Promise<{ limits: QuotaLimit[]; tasks: TaskUsage[]; picks: Record<AgyTask, ModelPick>; readAt: string }> {
  const limits = agyPath ? await readQuota(agyPath, agyHome, { fresh, now }).catch(() => []) : [];
  const picks = Object.fromEntries(await Promise.all(AGY_TASKS.map(async (task) => [task, agyPath ? await pickModel(task, { workspace, agyPath, agyHome, now }) : { model: null, source: "agy-default", note: "Agy isn't installed." }]))) as Record<AgyTask, ModelPick>;
  return { limits, tasks: await usageSummary(workspace, 7, now), picks, readAt: new Date(now).toISOString() };
}
