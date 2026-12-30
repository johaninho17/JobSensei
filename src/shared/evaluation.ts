import { z } from "zod";
import { FILLER } from "./field-edits";

/**
 * The fit evaluation as data (#306, ledger U140). Owner of both shapes:
 * - `agyEvaluationSchema`: what Agy writes in the application bundle (`evaluation`). Agy rates; the app adds the
 *   posting's wording, weights, must-have checks, and the score.
 * - `evaluationViewSchema`: what the job page draws (part of the application status). The page never reads markdown.
 * `evaluation.md` is still written by the finalizer, for export and for older readers.
 */
export const FIT_CATEGORIES = ["core", "technical", "scope", "outcomes", "domain", "learning"] as const;
export const FIT_CLASSIFICATIONS = ["direct", "strong_transferable", "adjacent_transferable", "unclear", "gap"] as const;
export const MUST_HAVE_STATUSES = ["met", "learnable", "blocker"] as const;

/** The score's line in evaluation.md. New files say "Score"; files made before #827 say "Weighted Fit Score", older ones "Total / Final Score". */
export const scoreLine = (score: number) => `- **Score:** ${score.toFixed(2)} / 5`;
/** The score's name in a file of any age, never the end of another name such as "Canonical fit score". */
export const SCORE_NAME = /(?:Weighted Fit Score|Total\s*\/\s*Final Score|(?<!\w[ \t]*)Score)/i;

/** A short line Agy may leave out: unknown stays null (rule: unknown is empty, never filler). */
const optionalLine = z.string().trim().max(300).nullable().default(null)
  .refine((value) => value === null || !FILLER.test(value), "Leave a line you can't support as null, not filler.");

export const agyEvaluationSchema = z.object({
  /** One row per item in the context's `requirements`, in order (`id` = "req:N"); six own rows when that list is empty. */
  requirements: z.array(z.object({
    id: z.string().trim().min(1).max(200),
    category: z.enum(FIT_CATEGORIES),
    classification: z.enum(FIT_CLASSIFICATIONS),
    evidenceId: z.string().trim().min(1).nullable().default(null),
    blocker: z.boolean().default(false),
  }).strict()).min(1),
  /** Only when the context's `requirements` list is empty; otherwise the app writes the must-have table. */
  mustHaves: z.array(z.object({
    requirement: z.string().trim().min(1).max(300),
    status: z.enum(MUST_HAVE_STATUSES),
    evidenceId: z.string().trim().min(1).nullable().default(null),
    note: optionalLine,
  }).strict()).default([]),
  topStrength: optionalLine,
  mainGap: optionalLine,
  recommendation: optionalLine,
}).strict();
export type AgyEvaluation = z.infer<typeof agyEvaluationSchema>;

const cell = (value: string | null | undefined) => (value ?? "").replace(/\|/g, "/").replace(/\s+/g, " ").trim();

/** Agy's evaluation in the markdown table the scorer reads (the pipeline skill's former `evaluationMarkdown`). */
export function evaluationMarkdownFromAgy(evaluation: AgyEvaluation): string {
  const lines = [
    "# Application Evaluation",
    "",
    "### Requirement Scoring",
    "| Requirement | Category | Classification | Evidence | Blocker |",
    "| --- | --- | --- | --- | --- |",
    ...evaluation.requirements.map((row) => `| ${cell(row.id)} | ${row.category} | ${row.classification} | ${cell(row.evidenceId)} | ${row.blocker ? "yes" : ""} |`),
  ];
  if (evaluation.mustHaves.length) lines.push(
    "",
    "### Must-Have Requirements",
    "| Requirement | Status | Evidence | Note |",
    "| --- | --- | --- | --- |",
    ...evaluation.mustHaves.map((row) => `| ${cell(row.requirement)} | ${row.status} | ${cell(row.evidenceId)} | ${cell(row.note)} |`),
  );
  const notes = [["Top strength", evaluation.topStrength], ["Main gap", evaluation.mainGap], ["Recommendation", evaluation.recommendation]]
    .filter((entry): entry is [string, string] => Boolean(entry[1]));
  if (notes.length) lines.push("", "## Notes", ...notes.map(([label, text]) => `- **${label}:** ${text}`));
  return `${lines.join("\n")}\n`;
}

export const evaluationViewSchema = z.object({
  score: z.number(),
  confidence: z.enum(["high", "medium", "low"]),
  gateStatus: z.string(),
  learnablePenalty: z.number().default(0),
  requirements: z.array(z.object({
    requirement: z.string(),
    category: z.string(),
    weight: z.number(),
    classification: z.string(),
    hasEvidence: z.boolean(),
    /** The record that answers it, so the job page can pair it with its lines (U229); null when the draft named none. */
    evidenceId: z.string().nullable().default(null),
  })),
  mustHaves: z.array(z.object({ requirement: z.string(), status: z.enum(MUST_HAVE_STATUSES), note: z.string().nullable() })),
  /** Agy's three lines; null when Agy left one out or the run predates #306. */
  topStrength: z.string().nullable(),
  mainGap: z.string().nullable(),
  recommendation: z.string().nullable(),
});
export type EvaluationView = z.infer<typeof evaluationViewSchema>;

export const CATEGORY_LABELS: Record<string, string> = {
  core: "Core work", technical: "Skills and tools", scope: "Scope", outcomes: "Outcomes", domain: "Industry", learning: "Learning",
};
export const CLASSIFICATION_LABELS: Record<string, string> = {
  direct: "Direct", strong_transferable: "Strong transferable", adjacent_transferable: "Adjacent", unclear: "Unclear", gap: "Gap",
};

const sameAsked = (text: string) => text.toLowerCase().replace(/\*/g, "").replace(/\s+/g, " ").replace(/[.;:\s]+$/, "").trim();
/** Each asked thing once on the Evaluation page (#829): a must-have joins its rated row; the ones nothing rated stand apart. */
export function askedOnce(view: Pick<EvaluationView, "requirements" | "mustHaves">) {
  const musts = new Map(view.mustHaves.map((row) => [sameAsked(row.requirement), row]));
  const rated = view.requirements.map((row) => ({ ...row, must: musts.get(sameAsked(row.requirement)) ?? null }));
  const joined = new Set(rated.map((row) => sameAsked(row.requirement)));
  return { rated, unrated: view.mustHaves.filter((row) => !joined.has(sameAsked(row.requirement))) };
}
