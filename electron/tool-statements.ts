// What the person answered when a job named a tool (#733, ledger U232): one answer per tool, for every job. This file owns
// the store and what a draft reads from it. The questions themselves are in electron/tool-answers.ts.
import { z } from "zod";
import { namesTool } from "../src/shared/tool-names";
import type { EvidenceSnapshotRow } from "../src/shared/schemas";
import { recency } from "./candidate-evidence";
import { readJson, writeJsonAtomic } from "./persistence";
import { workspaceFile } from "./workspace";
import { withWriteLock } from "./write-lock";

export const TOOL_ANSWERS_FILE = ".sensei/tool-answers.json";

const toolAnswerSchema = z.object({
  /** The tool by its first spelling (src/shared/tool-names.ts), so every spelling has one answer. */
  name: z.string(),
  answer: z.enum(["yes", "no", "skip"]),
  /** Where they used it, in their words. Only a Yes has it. */
  where: z.string().default(""),
  answeredAt: z.string(),
  /** The job it was asked on, which counts for the three questions of that job. The answer holds for every job. */
  jobId: z.string(),
  /** The same words waiting for, or put in, a career record (electron/answer-filing.ts). */
  filingId: z.string().nullable().default(null),
});
export type StoredToolAnswer = z.infer<typeof toolAnswerSchema>;
const storeSchema = z.object({ answers: z.array(toolAnswerSchema).default([]) });

export async function readToolAnswers(workspace: string): Promise<StoredToolAnswer[]> {
  const parsed = storeSchema.safeParse(await readJson<unknown>(workspaceFile(workspace, TOOL_ANSWERS_FILE)));
  return parsed.success ? parsed.data.answers : [];
}
/** Puts one answer in the place of the earlier one about that tool; null takes it away. */
export const saveToolAnswer = (workspace: string, name: string, next: StoredToolAnswer | null): Promise<void> => withWriteLock(TOOL_ANSWERS_FILE, async () => {
  const others = (await readToolAnswers(workspace)).filter((answer) => answer.name !== name);
  await writeJsonAtomic(workspaceFile(workspace, TOOL_ANSWERS_FILE), { answers: next ? [...others, next] : others });
});

/** Words that speak of learning a tool. Such an answer is no evidence of work until it stands in a record with its limit. */
const LEARNED = /\b(?:course(?:s|work)?|class(?:es)?|school|college|university|stud(?:y|ied|ying|ent)|learn(?:ed|ing|t)?|train(?:ed|ing)|tutorials?|boot ?camp|degree|thesis|certificat\w+|workshops?|webinars?|self-taught)\b/i;

/** A Yes no record carries yet, as a row a draft may read: their own words, no employer, and never more than they say. */
export function toolStatementRows(answers: StoredToolAnswer[], rows: EvidenceSnapshotRow[]): EvidenceSnapshotRow[] {
  const theirs = rows.filter((row) => !row.evidenceId.startsWith("job:"));
  return answers.filter(({ name, answer, where }) => answer === "yes" && where && !theirs.some((row) => namesTool(row.claim, name) === "yes")).map(({ name, where }) => {
    const learned = LEARNED.test(where);
    return {
      evidenceId: `said:${name.toLowerCase().replace(/\+/g, "p").replace(/#/g, "sharp").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`,
      year: "", ...recency(""), project: name, employer: null,
      claim: `${name}: ${where}`,
      scope: learned ? "The candidate's own words. They speak of learning it, so it is studied, not used at work." : "The candidate's own words when asked whether they have used it; usable as written, without adding to it.",
      sourcePath: TOOL_ANSWERS_FILE, sourceFamily: null, sourceLocator: "Asked on a job page", confidence: "candidate-stated",
      classification: learned ? "corroboration-required" : "verified", eligibility: learned ? "corroboration-required" : "eligible",
    };
  });
}
