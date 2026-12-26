// Writes a round's Markdown from the JSON Agy writes (#113, ledger I22), run by `interview:check`:
// `question_bank.json` → `question_bank.md`, `prep.json` → `prep.md`, and the job's `company_research.json` →
// `company_research.md`, and a round's `debrief_analysis.json` → `debrief_analysis.md` (#308). A Markdown file changed by hand since the app last wrote it is never replaced silently: the
// new version waits in `interviews/.sensei/pending/<file>` until the user picks Replace or Keep mine on the round page.
import { jobLock, withWriteLock } from "../write-lock";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { z } from "zod";
import { DEBRIEF_JSON, PREP_JSON, RESEARCH_JSON, debriefAnalysisSchema, prepSchema, renderDebrief, renderPrep, renderResearch, researchPostingProblems, researchSchema, type DebriefAnalysis, type InterviewDocData, type Prep, type Research } from "../../src/shared/interview-docs";
import { QUESTION_BANK_JSON, questionBankProblems, questionBankSchema, renderQuestionBank, type QuestionBank } from "../../src/shared/question-bank";
import { assertInsideWorkspace } from "../layout";
import { postingRecordFor } from "../posting-record";
import { readJson, replaceFile, writeJsonAtomic, writeTextAtomic } from "../persistence";

const RENDERED_FILE = "interviews/.sensei/rendered.json";
const PENDING_DIR = "interviews/.sensei/pending";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const SAFE_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

export type RenderResult =
  | { kind: "none" }
  | { kind: "invalid"; problems: string[] }
  | { kind: "written"; markdown: string }
  | { kind: "pending"; markdown: string };

/** The interview files the app writes from JSON. `key` is the Markdown path under `interviews/`. */
export type RenderedDoc = "question_bank" | "prep" | "research" | "debrief";
const DOCS: Record<RenderedDoc, { json: (roundId: string) => string; key: (roundId: string) => string; schema: z.ZodTypeAny; render: (value: never, title: string) => string }> = {
  question_bank: { json: (round) => `${round}/${QUESTION_BANK_JSON}`, key: (round) => `${round}/question_bank.md`, schema: questionBankSchema, render: renderQuestionBank as (value: never, title: string) => string },
  prep: { json: (round) => `${round}/${PREP_JSON}`, key: (round) => `${round}/prep.md`, schema: prepSchema, render: renderPrep as (value: never, title: string) => string },
  research: { json: () => RESEARCH_JSON, key: () => "company_research.md", schema: researchSchema, render: renderResearch as (value: never, title: string) => string },
  debrief: { json: (round) => `${round}/${DEBRIEF_JSON}`, key: (round) => `${round}/debrief_analysis.md`, schema: debriefAnalysisSchema, render: renderDebrief as (value: never, title: string) => string },
};
const ROUND_FILES = new Set(["question_bank.md", "prep.md", "debrief_analysis.md"]);

function jobFolder(workspacePath: string, jobId: string): string {
  if (!SAFE_ID.test(jobId)) throw new Error("The job ID is invalid.");
  return assertInsideWorkspace(workspacePath, join(resolve(workspacePath), "jobs", jobId));
}

/** Problems that depend on the job's posting, not the JSON alone (#553): research's requirement match. */
async function postingProblems(job: string, doc: RenderedDoc, value: unknown): Promise<string[]> {
  if (doc !== "research") return [];
  const posting = await readFile(join(job, "original_jd.md"), "utf8").catch(() => "");
  return researchPostingProblems(value as Research, posting.trim() ? postingRecordFor(posting).requiredItems : []);
}

/** A JSON file checked against its schema and the posting: the data, or why it fails. */
async function checkedDoc(job: string, doc: RenderedDoc, raw: string, file: string): Promise<{ data: unknown; problems: string[] }> {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return { data: null, problems: [`${file} is not valid JSON.`] }; }
  const parsed = DOCS[doc].schema.safeParse(value);
  if (!parsed.success) return { data: null, problems: questionBankProblems(parsed.error) };
  const problems = await postingProblems(job, doc, parsed.data);
  return problems.length ? { data: null, problems } : { data: parsed.data, problems: [] };
}

async function readRendered(job: string): Promise<Record<string, string>> {
  return await readJson<Record<string, string>>(join(job, RENDERED_FILE)) ?? {};
}

/** Renders one JSON file, if there is one. Returns what the check should read and whether it was written. */
export async function renderInterviewDoc(workspacePath: string, jobId: string, roundId: string, doc: RenderedDoc, title: string): Promise<RenderResult> {
  return withWriteLock(jobLock(jobId), async () => {
    if (!SAFE_ID.test(roundId)) throw new Error("The round ID is invalid.");
    const job = jobFolder(workspacePath, jobId);
    const spec = DOCS[doc];
    const raw = await readFile(join(job, "interviews", spec.json(roundId)), "utf8").catch(() => null);
    if (raw === null) return { kind: "none" };
    const checked = await checkedDoc(job, doc, raw, spec.json(roundId).split("/").pop()!);
    if (checked.problems.length) return { kind: "invalid", problems: checked.problems };
    const markdown = spec.render(checked.data as never, title);
    const key = spec.key(roundId);
    const target = join(job, "interviews", key);
    const current = await readFile(target, "utf8").catch(() => null);
    const rendered = await readRendered(job);
    const untouched = current === null || current === markdown || rendered[key] === sha(current);
    const pending = join(job, PENDING_DIR, key);
    if (!untouched) {
      await mkdir(dirname(pending), { recursive: true });
      await writeTextAtomic(pending, markdown);
      return { kind: "pending", markdown };
    }
    await mkdir(dirname(target), { recursive: true });
    await writeTextAtomic(target, markdown);
    await writeJsonAtomic(join(job, RENDERED_FILE), { ...rendered, [key]: sha(markdown) });
    await rm(pending, { force: true });
    return { kind: "written", markdown };
  });
}

/**
 * A round's prep, the job's research, and the round's questions as data, for the round page to draw (#307, U140).
 * A file comes back only when its Markdown is still the one the app wrote from that JSON (or there is none) and no new
 * version waits; a file the user edited by hand returns null, so the page keeps showing their Markdown.
 * `researchProblems` says why the job's research JSON fails its check (#553), so the page can say so instead of nothing.
 */
export async function interviewDocData(workspacePath: string, jobId: string, roundId: string): Promise<InterviewDocData> {
  if (!SAFE_ID.test(roundId)) throw new Error("The round ID is invalid.");
  const job = jobFolder(workspacePath, jobId);
  const rendered = await readRendered(job);
  const load = async (doc: RenderedDoc): Promise<{ data: unknown; problems: string[] }> => {
    const spec = DOCS[doc];
    const key = spec.key(roundId);
    const raw = await readFile(join(job, "interviews", spec.json(roundId)), "utf8").catch(() => null);
    if (raw === null) return { data: null, problems: [] };
    if (await readFile(join(job, PENDING_DIR, key), "utf8").then(() => true, () => false)) return { data: null, problems: [] };
    const current = await readFile(join(job, "interviews", key), "utf8").catch(() => null);
    if (current !== null && rendered[key] !== sha(current)) return { data: null, problems: [] };
    return checkedDoc(job, doc, raw, spec.json(roundId).split("/").pop()!);
  };
  const [prep, research, bank, debrief] = await Promise.all([load("prep"), load("research"), load("question_bank"), load("debrief")]);
  return { prep: prep.data as Prep | null, research: research.data as Research | null, bank: bank.data as QuestionBank | null, debrief: debrief.data as DebriefAnalysis | null, researchProblems: research.problems };
}

/** The files with a new version waiting for the user's choice on this round (keys under `interviews/`). */
export async function pendingInterviewDocs(workspacePath: string, jobId: string, roundId: string): Promise<string[]> {
  if (!SAFE_ID.test(roundId)) throw new Error("The round ID is invalid.");
  const job = jobFolder(workspacePath, jobId);
  const round = await readdir(join(job, PENDING_DIR, roundId)).catch(() => [] as string[]);
  const research = await readFile(join(job, PENDING_DIR, "company_research.md"), "utf8").then(() => ["company_research.md"], () => []);
  return [...round.filter((name) => ROUND_FILES.has(name)).sort().map((name) => `${roundId}/${name}`), ...research];
}

/** Replace: the new version becomes the file. Keep mine: the new version is dropped. */
export async function resolvePendingInterviewDoc(workspacePath: string, jobId: string, key: string, choice: "replace" | "keep"): Promise<void> {
  return withWriteLock(jobLock(jobId), async () => {
    const [first, second, extra] = key.split("/");
    const valid = extra === undefined && (second === undefined ? first === "company_research.md" : SAFE_ID.test(first ?? "") && ROUND_FILES.has(second));
    if (!valid) throw new Error("That file can't be resolved here.");
    const job = jobFolder(workspacePath, jobId);
    const pending = join(job, PENDING_DIR, key);
    if (choice === "keep") { await rm(pending, { force: true }); return; }
    const markdown = await readFile(pending, "utf8").catch(() => null);
    if (markdown === null) throw new Error("There is no new version of this file waiting.");
    await replaceFile(pending, join(job, "interviews", key));
    await writeJsonAtomic(join(job, RENDERED_FILE), { ...await readRendered(job), [key]: sha(markdown) });
  });
}
