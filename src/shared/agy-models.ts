/**
 * Which Agy model each task runs on (#110). This file owns the tasks, the default model chosen for each one (with the
 * reason), the fallback used when a model is missing or its quota pool is low or spent, and the choice itself. The
 * user can pick another model for any task in Agy → Actions; a task left on "Default" follows this file.
 */
import { z } from "zod";

export const AGY_TASKS = ["panel", "application", "interviewPrep", "answers", "reviews", "analysis", "search", "ratings", "filing"] as const;
export type AgyTask = (typeof AGY_TASKS)[number];

/** Model IDs reach a command line, so they are checked first. */
export const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;

export type TaskDefault = { label: string; what: string; model: string; fallback: string; why: string };

/**
 * Every account runs on Gemini Hydrogen by default (ledger U165, changed 2026-12-16, #510): a bench of the demo job found
 * the same quality across Gemini models and levels, and Hydrogen the fastest. The level is chosen per task. The fallback
 * sits in the other quota pool (Sonnet), so a spent Gemini pool never stops a task on a Google AI Pro account; an account
 * with Hydrogen only has no other pool and no fallback.
 */
export const TASK_DEFAULTS: Record<AgyTask, TaskDefault> = {
  panel: { label: "Agy panel", what: "What you type to Agy", model: "gemini-4-hydrogen-medium", fallback: "claude-sonnet-5-5-medium", why: "Everyday questions: a quick, balanced answer." },
  application: { label: "Applications", what: "Queued drafts: evaluation, resume, cover letter", model: "gemini-4-hydrogen-medium", fallback: "claude-sonnet-5-5-medium", why: "Benched on the demo job: the same fit and checker results as High and the larger models, and the fastest draft (about a minute)." },
  interviewPrep: { label: "Interview prep", what: "Prep rounds and the story bank", model: "gemini-4-hydrogen-high", fallback: "claude-sonnet-5-5-medium", why: "Runs rarely and must stay close to your evidence, so it gets more reasoning." },
  answers: { label: "Written answers", what: "Application questions", model: "gemini-4-hydrogen-high", fallback: "claude-sonnet-5-5-medium", why: "Short answers in your voice; more reasoning costs little time on short text." },
  reviews: { label: "Reviews", what: "Debrief and mock interview reviews", model: "gemini-4-hydrogen-medium", fallback: "claude-sonnet-5-5-medium", why: "Judgment on a transcript." },
  analysis: { label: "Data analysis", what: "Gaps and fixes in your career files", model: "gemini-4-hydrogen-medium", fallback: "claude-sonnet-5-5-medium", why: "Careful reading across files, then short findings." },
  search: { label: "Job search", what: "Naming companies hiring for your titles", model: "gemini-4-hydrogen-low", fallback: "claude-sonnet-5-5-low", why: "Broad knowledge of companies; shallow reasoning is enough." },
  ratings: { label: "Light ratings", what: "Quick fit ratings for found jobs", model: "gemini-4-hydrogen-low", fallback: "claude-sonnet-5-5-low", why: "Many short structured ratings in a row, so speed matters most." },
  filing: { label: "Filing answers", what: "Putting your answers in the right career file", model: "gemini-4-hydrogen-low", fallback: "claude-sonnet-5-5-low", why: "A simple sorting job." },
};

/** The account has Hydrogen and none of the Pro models (Neon, Carbon, Claude, GPT). An unknown or empty list is not. */
export function hydrogenOnly(available: Iterable<string> | null | undefined): boolean {
  const ids = [...(available ?? [])];
  return ids.some((id) => /hydrogen/i.test(id)) && !ids.some((id) => /neon|carbon|claude|gpt/i.test(id));
}

/** The account's Antigravity plan, read from `agy models`: null until the list is read. */
export function agyPlanLabel(available: Iterable<string> | null | undefined): string | null {
  const ids = [...(available ?? [])];
  if (!ids.length) return null;
  return hydrogenOnly(ids) ? "Free plan: Gemini 4 Hydrogen only" : "Google AI Pro: all models";
}

/** A task's default and fallback for this account; an account with Hydrogen only has no other pool to fall back to. */
export function taskDefaultFor(task: AgyTask, available: Iterable<string> | null | undefined): { model: string; fallback: string } {
  const { model, fallback } = TASK_DEFAULTS[task];
  return { model, fallback: hydrogenOnly(available) ? model : fallback };
}

/** Tasks that run in the Agy panel; the rest run in the background. */
export const PANEL_TASKS: ReadonlySet<AgyTask> = new Set<AgyTask>(["panel", "application", "interviewPrep"]);

/** The panel task a job action or Agy page action belongs to; anything else typed to Agy is the panel task. */
export function taskForAction(actionId: string): AgyTask {
  if (/(?:^|-)(?:interview|challenge|mock|debrief|round|story-bank)(?:-|$)/.test(actionId)) return "interviewPrep";
  if (/^(?:evaluate-application|review-resume|review-cover-letter|draft-application)$/.test(actionId)) return "application";
  return "panel";
}

/** A saved choice per task: a model ID, or null for the default above. */
export const taskModelsSchema = z.object(Object.fromEntries(AGY_TASKS.map((task) => [task, z.string().regex(MODEL_ID).nullable().catch(null).default(null)])) as Record<AgyTask, z.ZodDefault<z.ZodCatch<z.ZodNullable<z.ZodString>>>>).prefault({});
export type TaskModels = z.infer<typeof taskModelsSchema>;

/** Agy's quota pools, as `agy usage` names them. */
export type QuotaPool = "gemini" | "claude-gpt";
export function poolOf(model: string): QuotaPool | null {
  if (/^gemini/i.test(model)) return "gemini";
  if (/^(?:claude|gpt)/i.test(model)) return "claude-gpt";
  return null;
}

/** One `agy usage` line: how much of a pool's limit is left, and when it resets. */
export type QuotaLimit = { pool: QuotaPool; window: "weekly" | "five-hour"; remaining: number; resetsAt: string | null };
/** Below this share left in any window, a pool is treated as spent and tasks move to their fallback. */
export const LOW_QUOTA = 5;

/** Reads `agy usage` output: `<pool>\t<Weekly|Five Hour> Limit Remaining\t<n>%\t<reset>`. */
export function parseAgyUsage(text: string): QuotaLimit[] {
  const limits: QuotaLimit[] = [];
  for (const line of text.split("\n")) {
    const [name, label, percent, reset] = line.split("\t").map((part) => part.trim());
    if (!name || !label || !percent) continue;
    const pool: QuotaPool | null = /gemini/i.test(name) ? "gemini" : /claude|gpt/i.test(name) ? "claude-gpt" : null;
    const window = /week/i.test(label) ? "weekly" : /five|5\s*h/i.test(label) ? "five-hour" : null;
    const remaining = Number(percent.replace("%", ""));
    if (!pool || !window || !Number.isFinite(remaining)) continue;
    limits.push({ pool, window, remaining, resetsAt: reset && !Number.isNaN(Date.parse(reset)) ? reset : null });
  }
  return limits;
}

/** Pools with no room: a window at or below `LOW_QUOTA`, or one a run just reported spent and not reset yet. */
export function spentPools(limits: QuotaLimit[], reportedSpent: Partial<Record<QuotaPool, string>> = {}, now = Date.now()): Set<QuotaPool> {
  const spent = new Set<QuotaPool>();
  for (const limit of limits) if (limit.remaining <= LOW_QUOTA) spent.add(limit.pool);
  for (const [pool, until] of Object.entries(reportedSpent) as Array<[QuotaPool, string]>) if (Date.parse(until) > now) spent.add(pool);
  return spent;
}

/**
 * When Agy can run again (#735): for each pool the latest reset among its spent windows, because a spent week outlasts
 * a five-hour reset, and of the pools the first one back. Null when Agy doesn't say it for every pool: one of them may be back sooner.
 */
export function quotaBackAt(limits: QuotaLimit[], pools: QuotaPool[], now = Date.now()): string | null {
  const backs = pools.map((pool) => {
    const resets = limits.filter((limit) => limit.pool === pool && limit.remaining <= LOW_QUOTA).map((limit) => limit.resetsAt ? Date.parse(limit.resetsAt) : 0);
    return resets.length && resets.every((time) => time > now) ? Math.max(...resets) : null;
  });
  return backs.length && backs.every((time) => time !== null) ? new Date(Math.min(...backs)).toISOString() : null;
}

export type ModelPick = { model: string | null; source: "yours" | "default" | "fallback" | "agy-default"; note: string | null; /** Every model the task could run on is on the account but out of quota (#735). */ noQuota?: { pools: QuotaPool[] } };

/**
 * The model a task runs on now. The user's pick, else the chosen default; when that model is not on the account
 * (`available`, null = unknown) or its pool is spent, the fallback; when neither can run, Agy's own default (no flag).
 */
export function chooseModel(task: AgyTask, saved: Partial<TaskModels> | null | undefined, state: { available?: ReadonlySet<string> | null; spent?: ReadonlySet<QuotaPool> } = {}): ModelPick {
  const chosen = saved?.[task] ?? null;
  const defaults = taskDefaultFor(task, state.available);
  const first = chosen ?? defaults.model;
  const usable = (model: string) => (!state.available || state.available.has(model)) && !(state.spent && poolOf(model) && state.spent.has(poolOf(model)!));
  if (usable(first)) return { model: first, source: chosen ? "yours" : "default", note: null };
  // An application waits when nothing has quota (#735), so its last choice is the default itself, for a user whose own
  // pick shares the fallback's pool.
  const fallback = task === "application" && !usable(defaults.fallback) && usable(defaults.model) ? defaults.model : defaults.fallback;
  const why = state.available && !state.available.has(first) ? `${first} isn't on this account` : `${poolLabel(poolOf(first)!)} quota is low`;
  if (fallback !== first && usable(fallback)) return { model: fallback, source: "fallback", note: `${why}; using ${fallback}.` };
  const onAccount = [first, defaults.fallback, defaults.model].filter((model) => !state.available || state.available.has(model));
  return { model: null, source: "agy-default", note: `${why}; using Agy's default model.`, ...(onAccount.length && !onAccount.some(usable) ? { noQuota: { pools: [...new Set(onAccount.map((model) => poolOf(model)!))] } } : {}) };
}

/** A readable name for a model ID when Agy's list isn't loaded: gemini-4-neon-medium → Gemini 4 Neon (Medium). */
export function modelName(id: string): string {
  const parts = id.split("-");
  const level = /^(?:low|medium|high|xhigh|max)$/.test(parts.at(-1) ?? "") ? parts.pop()! : null;
  const words = parts.join(" ").replace(/(\d) (\d)/g, "$1.$2").replace(/\b\w/g, (letter) => letter.toUpperCase()).replace(/\bGpt\b/, "GPT");
  return level ? `${words} (${level === "xhigh" ? "XHigh" : level[0]!.toUpperCase() + level.slice(1)})` : words;
}

export function poolLabel(pool: QuotaPool): string { return pool === "gemini" ? "Gemini" : "Claude and GPT"; }

/** Agy's start flag for a pick. */
export function modelFlag(model: string | null): string[] { return model && MODEL_ID.test(model) ? ["--model", model] : []; }

/** A quota error in a run's output, so the pool can be marked spent and the run retried on the fallback. */
export function isQuotaError(message: string): boolean {
  return /quota|rate.?limit|resource.?exhausted|limit (?:reached|exceeded)|too many requests|\b429\b|upgrade your subscription/i.test(message);
}

/**
 * Agy's own "quota reached" notice in the panel (#430), e.g. "Third-party quota reached. Please switch to Gemini models
 * or upgrade… Resets in 156h29m". Narrower than `isQuotaError`, so a posting that mentions a sales quota never matches.
 */
export function isAgyQuotaNotice(plainText: string): boolean {
  return /quota reached[\s\S]{0,240}?(?:switch to|upgrade|resets? in)/i.test(plainText);
}

/** The model the panel's Agy runs on, from the environment the app gives it (`SENSEI_AGY_MODEL`), for run records. */
export function runModelFromEnv(env: Record<string, string | undefined>): { model: string | null; source: ModelPick["source"] } {
  const model = env.SENSEI_AGY_MODEL && MODEL_ID.test(env.SENSEI_AGY_MODEL) ? env.SENSEI_AGY_MODEL : null;
  const source = env.SENSEI_AGY_MODEL_SOURCE;
  return { model, source: source === "yours" || source === "default" || source === "fallback" ? source : "agy-default" };
}
