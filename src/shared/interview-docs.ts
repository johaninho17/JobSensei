// A round's prep notes and the job's company research as data (#113 part 2, ledger I22). Agy writes
// `interviews/<round>/prep.json` and `interviews/company_research.json`; the app checks them and writes `prep.md` and
// `company_research.md` from them, so the layout is the same every run. The interview pipeline skill and its
// `references/research.md` own what goes in each field; `electron/interviews/interview-check.ts` owns the quality checks, which
// read the rendered Markdown like any other prep or research file.
import { z } from "zod";
import { FILLER } from "./field-edits";

export const PREP_JSON = "prep.json";
export const RESEARCH_JSON = "company_research.json";
export const DEBRIEF_JSON = "debrief_analysis.json";

/** One line of text: newlines and runs of spaces become one space, so a field can't break the layout. */
const line = z.string().transform((value) => value.replace(/\s+/g, " ").trim()).pipe(z.string().min(1));
const optionalLine = z.string().transform((value) => value.replace(/\s+/g, " ").trim() || undefined).optional()
  .refine((value) => value === undefined || !FILLER.test(value), "Leave a line you can't support out, not filler.");
/** A line Agy may not be able to support: null, never filler (#308, ledger U140). */
const nullableLine = z.string().transform((value) => value.replace(/\s+/g, " ").trim()).nullable().default(null)
  .refine((value) => value === null || (value.length > 0 && !FILLER.test(value)), "Leave a line you can't support as null, not filler.");
const cell = z.string().transform((value) => value.replace(/\s+/g, " ").replace(/\|/g, "/").trim());

const table = z.object({
  title: optionalLine,
  columns: z.array(cell).min(1),
  rows: z.array(z.array(cell)).min(1),
}).refine((value) => value.rows.every((row) => row.length === value.columns.length), { message: "every row needs one cell per column" });

const prepSection = z.object({
  heading: line,
  points: z.array(line).default([]),
  tables: z.array(table).default([]),
}).refine((value) => value.points.length > 0 || value.tables.length > 0, { message: "a section needs points or a table" });

export const prepSchema = z.object({
  schemaVersion: z.literal(1),
  /** The three points this interviewer should remember; IDs go in `ids`, never in the text. */
  keyPoints: z.array(z.object({ text: line, ids: z.array(line).default([]) })).length(3),
  beforeYouStart: z.array(line).max(3).default([]),
  learnBeforeInterview: z.array(line).min(1),
  /** The stage reference's sections, in its order. */
  sections: z.array(prepSection).default([]),
  /** Kind of question → the story to use. */
  storyMap: z.array(z.object({ question: line, story: line })).min(1),
});
export type Prep = z.infer<typeof prepSchema>;
export type PrepInput = z.input<typeof prepSchema>;

/** A research fact: a specific source (URL or `original_jd.md`) with its access date, or marked inferred. */
const fact = z.object({
  text: line,
  date: optionalLine,
  source: optionalLine,
  accessed: optionalLine,
  inferred: z.boolean().default(false),
}).refine((value) => Boolean(value.source) || value.inferred, { message: "a fact needs a source or \"inferred\": true" });

export const researchSchema = z.object({
  schemaVersion: z.literal(1),
  roleDecoded: z.array(fact).min(1).max(5),
  requirementMatch: z.array(z.object({
    requirement: line,
    fit: z.enum(["met", "learnable", "gap"]),
    evidence: optionalLine,
    cue: line,
  }).refine((value) => value.fit !== "met" || Boolean(value.evidence), { message: "\"met\" needs a story or evidence ID" })),
  wordsToKnow: z.array(z.object({ term: line, definition: line, link: optionalLine })).max(10).default([]),
  /** The posted range word for word, or "Not posted". */
  pay: line,
  whatTheySell: z.array(fact).default([]),
  recentNews: z.array(fact).max(3).default([]),
  competitors: optionalLine,
  interviewProcess: z.array(fact).default([]),
});
export type Research = z.infer<typeof researchSchema>;
export type ResearchInput = z.input<typeof researchSchema>;

/** A round's files as data for the round page (#307), plus why the job's research fails its check, when it does (#553). */
export type InterviewDocData = {
  prep: Prep | null;
  research: Research | null;
  bank: import("./question-bank").QuestionBank | null;
  debrief: DebriefAnalysis | null;
  researchProblems: string[];
};

/** Said in place of the requirement table when the posting lists no required items (#553). */
export const NO_REQUIREMENTS_LINE = "This posting lists no requirements.";

/**
 * Research problems the schema can't see because they depend on the posting (#553, ledger U140): `requirementMatch`
 * may be empty only when the posting lists no required items. The check and the page data both call this.
 */
export function researchPostingProblems(research: Pick<Research, "requirementMatch">, requiredItems: readonly string[]): string[] {
  if (research.requirementMatch.length || !requiredItems.length) return [];
  return [`requirementMatch is empty, but the posting lists ${requiredItems.length} required item(s); add one row for each`];
}

const withIds = (text: string, ids: string[]) => ids.length ? `${text} (${ids.join(", ")})` : text;

function renderTable(out: string[], value: z.infer<typeof table>) {
  if (value.title) out.push(`**${value.title}**`, "");
  out.push(`| ${value.columns.join(" | ")} |`, `| ${value.columns.map(() => "---").join(" | ")} |`, ...value.rows.map((row) => `| ${row.join(" | ")} |`), "");
}

/** The Markdown the app writes from checked prep notes: the layout the app and its checks read. */
export function renderPrep(prep: Prep, title: string): string {
  const out: string[] = [`# ${title}: prep notes`, "", "## 3 things to get across", ""];
  prep.keyPoints.forEach((point, index) => out.push(`${index + 1}. ${withIds(point.text, point.ids)}`));
  out.push("");
  if (prep.beforeYouStart.length) out.push("## Before you start", "", ...prep.beforeYouStart.map((fix) => `- ${fix}`), "");
  out.push("## Learn before the interview", "", ...prep.learnBeforeInterview.map((item) => `- ${item}`), "");
  for (const section of prep.sections) {
    out.push(`## ${section.heading}`, "");
    if (section.points.length) out.push(...section.points.map((point) => `- ${point}`), "");
    for (const value of section.tables) renderTable(out, value);
  }
  out.push("## Story map", "", ...prep.storyMap.map((entry) => `- ${entry.question} → ${entry.story}`), "");
  return out.join("\n");
}

function factLine(value: z.infer<typeof fact>): string {
  const text = value.date ? `${value.date}: ${value.text}` : value.text;
  if (!value.source) return `- ${text} (inferred)`;
  return `- ${text} (${value.source}${value.accessed ? ` · ${value.accessed}` : ""}${value.inferred ? " · inferred" : ""})`;
}

/** The Markdown the app writes from checked company research, in the research reference's section order. */
export function renderResearch(research: Research, company: string): string {
  const out: string[] = [`# ${company}: company research`, ""];
  out.push("## The role decoded", "", ...research.roleDecoded.map(factLine), "");
  out.push("## Requirement match", "");
  if (!research.requirementMatch.length) out.push(NO_REQUIREMENTS_LINE);
  else {
    out.push("| Requirement | Match | Your evidence | How to say it |", "| --- | --- | --- | --- |");
    for (const row of research.requirementMatch) out.push(`| ${[row.requirement, row.fit, row.evidence ?? "", row.cue].map((value) => value.replace(/\|/g, "/")).join(" | ")} |`);
  }
  out.push("");
  if (research.wordsToKnow.length) out.push("## Words to know", "", ...research.wordsToKnow.map((word) => `- **${word.term}**: ${word.definition}${word.link ? ` (${word.link})` : ""}`), "");
  out.push("## Pay", "", research.pay, "");
  if (research.whatTheySell.length) out.push("## What they sell and who buys it", "", ...research.whatTheySell.map(factLine), "");
  if (research.recentNews.length) out.push("## Recent news", "", ...research.recentNews.map(factLine), "");
  if (research.competitors) out.push("## Competitors", "", research.competitors, "");
  if (research.interviewProcess.length) out.push("## Interview process", "", ...research.interviewProcess.map(factLine), "");
  return out.join("\n");
}

/**
 * A round's debrief (#308): only what a recording's review (src/shared/debrief-review.ts, U134) doesn't already hold.
 * The review owns answer scores, what worked, delivery, and stories to add; this owns the round: what was asked,
 * what the prep missed, what the interviewer signalled, and what changes for the next round.
 */
export const debriefAnalysisSchema = z.object({
  schemaVersion: z.literal(1),
  /** The recordings under `debrief/` this was written from. */
  sources: z.array(line).min(1),
  questionsAsked: z.array(z.object({ question: line, followUps: z.array(line).default([]), inPrep: z.boolean() })).default([]),
  /** What the interviewer said or showed, never a pass/fail guess. */
  interviewerSignals: z.array(line).max(6).default([]),
  /** Next steps as the interviewer said them; null when they didn't. */
  nextSteps: nullableLine,
  /** Later rounds the interviewer named; the app adds them to the job's known process. */
  reportedRounds: z.array(z.object({ label: line, interviewer: nullableLine, format: nullableLine })).default([]),
  nextRoundChanges: z.array(line).max(5).default([]),
});
export type DebriefAnalysis = z.infer<typeof debriefAnalysisSchema>;
export type DebriefAnalysisInput = z.input<typeof debriefAnalysisSchema>;

/** The Markdown the app writes from a checked debrief, for export and older pages. */
export function renderDebrief(debrief: DebriefAnalysis, title: string): string {
  const out: string[] = [`# ${title}: debrief`, "", `Sources: ${debrief.sources.join(", ")}`, ""];
  if (debrief.questionsAsked.length) {
    out.push("## Questions asked", "");
    for (const asked of debrief.questionsAsked) {
      out.push(`- ${asked.question}${asked.inPrep ? "" : " (not in prep)"}`, ...asked.followUps.map((followUp) => `  - ${followUp}`));
    }
    out.push("");
  }
  if (debrief.interviewerSignals.length) out.push("## Interviewer signals", "", ...debrief.interviewerSignals.map((signal) => `- ${signal}`), "");
  if (debrief.nextSteps || debrief.reportedRounds.length) {
    out.push("## Process and next steps", "");
    if (debrief.nextSteps) out.push(debrief.nextSteps, "");
    if (debrief.reportedRounds.length) out.push(...debrief.reportedRounds.map((round) => `- ${[round.label, round.interviewer, round.format].filter(Boolean).join(" · ")}`), "");
  }
  if (debrief.nextRoundChanges.length) out.push("## For the next round", "", ...debrief.nextRoundChanges.map((change) => `- ${change}`), "");
  return out.join("\n");
}
