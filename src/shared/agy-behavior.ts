import { z } from "zod";
import { AGY_TASKS, MODEL_ID, PANEL_TASKS, taskModelsSchema, type TaskModels } from "./agy-models";
import { DEFAULT_FIT_STRICTNESS, FIT_CLASSIFICATION_CREDIT, FIT_GATE, FIT_STRICTNESS, FIT_STRICTNESS_CREDIT, strictnessCredit } from "./fit-credit";

/**
 * How Agy behaves when it drafts, and one number for how lenient that is (owner of both). Each setting has a
 * default equal to the rule the app follows today, and maps to 0 (strict) … 10 (lenient); the settings score is
 * their average on 0–100. The snapshot stamps the score on every run, so each job keeps the score it was made under.
 *
 * A setting is read from the user's profile only once it is connected to Agy (`CONNECTED`). Until then the app's
 * fixed rule is used and shown, so the page never offers a control that changes nothing.
 */

export const FRAMING_STOPS = ["as-written", "reworded", "framed", "beyond"] as const;
export type FramingStop = (typeof FRAMING_STOPS)[number];
export const FRAMING_LABELS: Record<FramingStop, string> = {
  "as-written": "As written in your files",
  reworded: "Reworded, same strength",
  framed: "Framed at its strongest",
  beyond: "Beyond the evidence, with warnings",
};

/** The furthest stretch level (electron/stretch-score.ts: 0 as evidence, 1 reworded, 2 framed stronger, 3 unsupported)
 * each framing stop allows without a warning. */
export const FRAMING_MAX_LEVEL: Record<FramingStop, 0 | 1 | 2 | 3> = { "as-written": 0, reworded: 1, framed: 2, beyond: 3 };

/** What no framing setting ever allows: these stay exactly as the evidence states. */
export const FRAMING_FLOOR = "an employer, job title, degree, credential, date, number, or result";

/**
 * The framing rule Agy gets (owner of this rule; AGENTS.md and the skills point here). One sentence per stop.
 */
export function framingInstruction(stop: FramingStop): string {
  const floor = `At every setting, never invent ${FRAMING_FLOOR}: those stay exactly as the cited rows state.`;
  switch (stop) {
    case "as-written": return `Framing (the candidate's setting: as written): keep rewritten bullets close to the cited rows' own wording, and use no stronger verb, scope, or ownership than the rows. ${floor}`;
    case "reworded": return `Framing (the candidate's setting: reworded): reword rewritten bullets for this job at the same strength as the cited rows; plainer or more relevant words are fine, a stronger verb, scope, or ownership is not. ${floor}`;
    case "beyond": return `Framing (the candidate's setting: beyond the evidence): you may present partial experience as directly relevant and use stronger ownership and scope words than the rows state, but never name an \`adjacent\` or \`not_backed\` keyword; the app marks every such line so the candidate can keep or revert it. ${floor}`;
    default: return `Framing (the candidate's setting: framed at its strongest): frame rewritten bullets with the same confidence as the base resume: describe the kind of work clearly and strongly, but every rewritten claim must trace to evidenceRows. ${floor}`;
  }
}

export const agyBehaviorSchema = z.object({
  /** How far a tailored line may reach past its evidence (#36). */
  framing: z.enum(FRAMING_STOPS).default("framed"),
  /** Fit credit per match level and the score a job needs to be worth applying to (#37). */
  fit: z.preprocess((value) => {
    // Before #422 the credit was three numbers. Saved numbers equal to that era's defaults were never a choice, so they
    // move to the new default; any other numbers were typed by the user and stay as Custom.
    if (!value || typeof value !== "object" || "strictness" in value) return value;
    const fit = value as Record<string, unknown>;
    const old = FIT_STRICTNESS_CREDIT.strict;
    const typed = ["strong", "adjacent", "unclear"].some((key) => fit[key] !== undefined && fit[key] !== old[key as keyof typeof old]);
    return { ...fit, strictness: typed ? "custom" : DEFAULT_FIT_STRICTNESS };
  }, z.object({
    /** How much partial matches count (#422); Custom uses the three numbers below. */
    strictness: z.enum(FIT_STRICTNESS).default(DEFAULT_FIT_STRICTNESS),
    strong: z.number().min(0).max(1).default(FIT_CLASSIFICATION_CREDIT.strong_transferable),
    adjacent: z.number().min(0).max(1).default(FIT_CLASSIFICATION_CREDIT.adjacent_transferable),
    unclear: z.number().min(0).max(1).default(FIT_CLASSIFICATION_CREDIT.unclear),
    gate: z.number().min(1).max(5).default(FIT_GATE),
    /** Each requirement category's share of the fit score; they add up to 100 (#92). Not part of the settings score. */
    weights: z.object({
      core: z.number().int().min(1).max(100).default(40),
      technical: z.number().int().min(0).max(100).default(25),
      scope: z.number().int().min(0).max(100).default(15),
      outcomes: z.number().int().min(0).max(100).default(10),
      domain: z.number().int().min(0).max(100).default(5),
      learning: z.number().int().min(0).max(100).default(5),
    }).prefault({}).refine((weights) => Object.values(weights).reduce((sum, value) => sum + value, 0) === 100, { message: "The category weights must add up to 100." }),
  }).prefault({})),
  /** Most bullets reworked per resume, all roles together (#38, #574). */
  linesReworked: z.number().int().min(0).max(12).default(4),
  /**
   * How Job Search orders matches (#39), in fit points: fit multiplier, points for a posting from today (none at 30
   * days), points for pay ($250K a year or more = all of them), points for a job like one that got an interview. The
   * defaults are the ranking before #39. Not part of the settings score: it changes order, not what Agy writes.
   */
  search: z.object({
    fit: z.number().min(0).max(2).default(1),
    freshness: z.number().min(0).max(1).default(0),
    pay: z.number().min(0).max(1).default(0),
    likeInterviewed: z.number().min(0).max(1).default(0.25),
  }).prefault({}),
  /** The model each task runs on; null = the default chosen for it in `agy-models.ts` (#110). Not part of the settings score. */
  taskModels: taskModelsSchema,
  /**
   * Queued jobs share one Agy conversation (#373, corrects #112): on by default, so the conversation continues and is
   * cleared every `CONTINUE_LIMIT` jobs; off, each job after the first starts clean. Not part of the settings score.
   */
  continueAcrossJobs: z.boolean().default(true),
});
/** With continuing on, the conversation is still cleared after this many jobs so it never grows without end. */
export const CONTINUE_LIMIT = 5;
/** Whether the queue starts the next job in a clean conversation (`/clear`), given how many jobs this one already held. */
export function clearBeforeJob(behavior: Pick<AgyBehavior, "continueAcrossJobs">, jobsInConversation: number): boolean {
  if (jobsInConversation === 0) return false;
  return !behavior.continueAcrossJobs || jobsInConversation >= CONTINUE_LIMIT;
}
export type AgyBehavior = z.infer<typeof agyBehaviorSchema>;
export const DEFAULT_AGY_BEHAVIOR: AgyBehavior = agyBehaviorSchema.parse({});

export type BehaviorSetting = "framing" | "fit-credit" | "fit-gate" | "lines-reworked";
/** Settings whose profile value already reaches Agy. Each issue that connects one adds it here. */
export const CONNECTED: ReadonlySet<BehaviorSetting> = new Set<BehaviorSetting>(["framing", "fit-credit", "fit-gate", "lines-reworked"]);

/** What the app does now: the profile's value for connected settings, the fixed rule for the rest. */
export function effectiveBehavior(saved?: unknown): AgyBehavior {
  const parsed = agyBehaviorSchema.safeParse(saved ?? {});
  const chosen = parsed.success ? parsed.data : DEFAULT_AGY_BEHAVIOR;
  return {
    framing: CONNECTED.has("framing") ? chosen.framing : DEFAULT_AGY_BEHAVIOR.framing,
    fit: {
      ...(CONNECTED.has("fit-credit")
        ? { strictness: chosen.fit.strictness, ...strictnessCredit(chosen.fit.strictness, chosen.fit) }
        : { strictness: DEFAULT_AGY_BEHAVIOR.fit.strictness, strong: DEFAULT_AGY_BEHAVIOR.fit.strong, adjacent: DEFAULT_AGY_BEHAVIOR.fit.adjacent, unclear: DEFAULT_AGY_BEHAVIOR.fit.unclear }),
      gate: CONNECTED.has("fit-gate") ? chosen.fit.gate : DEFAULT_AGY_BEHAVIOR.fit.gate,
      weights: chosen.fit.weights,
    },
    linesReworked: CONNECTED.has("lines-reworked") ? chosen.linesReworked : DEFAULT_AGY_BEHAVIOR.linesReworked,
    search: chosen.search,
    taskModels: { ...legacyTaskModels(saved), ...Object.fromEntries(Object.entries(chosen.taskModels).filter(([, model]) => model !== null)) } as TaskModels,
    continueAcrossJobs: chosen.continueAcrossJobs,
  };
}

/** Profiles saved before #110 held one panel and one background model; each becomes the pick for its tasks. */
function legacyTaskModels(saved: unknown): TaskModels {
  const models = (saved as { models?: { panel?: { model?: unknown }; background?: { model?: unknown } } } | null)?.models;
  const valid = (value: unknown) => (typeof value === "string" && MODEL_ID.test(value) ? value : null);
  const panel = valid(models?.panel?.model);
  const background = valid(models?.background?.model);
  return Object.fromEntries(AGY_TASKS.map((task) => [task, PANEL_TASKS.has(task) ? panel : background])) as TaskModels;
}

const clamp = (value: number) => Math.min(10, Math.max(0, Math.round(value * 10) / 10));
const FRAMING_LENIENCY: Record<FramingStop, number> = { "as-written": 0, reworded: 3, framed: 6, beyond: 10 };
const DEFAULT_CREDIT = (DEFAULT_AGY_BEHAVIOR.fit.strong + DEFAULT_AGY_BEHAVIOR.fit.adjacent + DEFAULT_AGY_BEHAVIOR.fit.unclear) / 3;

/** Each setting on 0 (strict) … 10 (lenient). Today's rules sit near the middle. */
export function leniencyParts(behavior: AgyBehavior): Record<BehaviorSetting, number> {
  const credit = (behavior.fit.strong + behavior.fit.adjacent + behavior.fit.unclear) / 3;
  return {
    framing: FRAMING_LENIENCY[behavior.framing],
    // Today's average partial credit is 5; full credit for every partial match is 10; none is 0.
    "fit-credit": clamp(credit <= DEFAULT_CREDIT ? (credit / DEFAULT_CREDIT) * 5 : 5 + ((credit - DEFAULT_CREDIT) / (1 - DEFAULT_CREDIT)) * 5),
    // Today's gate (3.2) is 5; each point lower is 5 more lenient.
    "fit-gate": clamp(5 + (DEFAULT_AGY_BEHAVIOR.fit.gate - behavior.fit.gate) * 5),
    // Reworking none is 0; today's 4 lines is 5; 8 or more is 10.
    "lines-reworked": clamp(behavior.linesReworked * 1.25),
  };
}

export const SETTINGS_BANDS = [
  { band: "strict", label: "Strict", min: 0 },
  { band: "careful", label: "Careful", min: 25 },
  { band: "balanced", label: "Balanced", min: 50 },
  { band: "bold", label: "Bold", min: 75 },
] as const;
export type SettingsBand = (typeof SETTINGS_BANDS)[number]["band"];

export const settingsScoreSchema = z.object({
  score: z.number().int().min(0).max(100),
  band: z.enum(["strict", "careful", "balanced", "bold"]),
  parts: z.record(z.string(), z.number()),
  behavior: agyBehaviorSchema,
});
export type SettingsScore = z.infer<typeof settingsScoreSchema>;

export function bandFor(score: number): (typeof SETTINGS_BANDS)[number] {
  return [...SETTINGS_BANDS].reverse().find((band) => score >= band.min) ?? SETTINGS_BANDS[0];
}

/** One number (0–100) for how lenient Agy's settings are, with its band. */
export function settingScore(behavior: AgyBehavior): SettingsScore {
  const parts = leniencyParts(behavior);
  const values = Object.values(parts);
  const score = Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10);
  return { score, band: bandFor(score).band, parts, behavior };
}

/** The score a job was made under; jobs from before the score existed were made under today's rules. */
export function jobSettingsScore(stamped: unknown): SettingsScore {
  const parsed = settingsScoreSchema.safeParse(stamped);
  return parsed.success ? parsed.data : settingScore(DEFAULT_AGY_BEHAVIOR);
}

export function settingsScoreLabel(score: SettingsScore): string {
  return `${score.score} ${bandFor(score.score).label}`;
}
