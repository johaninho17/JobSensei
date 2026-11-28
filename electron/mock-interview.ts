// Mock interviews (#257): the interviewer's brief and the saved sessions. No electron import, so it can be tested.
// The brief holds only what a real interviewer would have: never the candidate's prepared answers, career story,
// logistics, role memory, or evidence rows. Sessions are saved to debrief/mocks (data/debrief/mocks in the default
// layout) as JSON, with a Markdown transcript rendered from it for "Learn from new recordings".
import { mkdir, readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { MOCKS_DIR, mockFileBase, mockSessionSchema, renderMockMarkdown, type MockBrief, type MockSession } from "../src/shared/mock-interview";
import { questionBankSchema, QUESTION_BANK_JSON } from "../src/shared/question-bank";
import { researchSchema } from "../src/shared/interview-docs";
import { INTERVIEW_STAGES, interviewContextData, normalizeInterviewStage, stageForRoundId } from "./interview-context";
import { listInterviewRounds } from "./interviews";
import { readJson, writeJsonAtomic, writeTextAtomic } from "./persistence";
import { assertInsideWorkspace, workspaceFile } from "./workspace";

const readText = (path: string) => readFile(path, "utf8").catch(() => "");

/** The rounds a job has prepared, for the Mock Interview picker; the four standard rounds when none are prepared yet. */
export async function mockRounds(workspace: string, jobId: string): Promise<Array<{ id: string; label: string }>> {
  const prepared = (await listInterviewRounds(workspace, jobId).catch(() => [])).map((round) => ({ id: round.id, label: round.label }));
  return prepared.length ? prepared : Object.values(INTERVIEW_STAGES).map((stage) => ({ id: stage.roundId, label: stage.label }));
}

export async function buildMockBrief(workspace: string, jobId: string, roundId: string): Promise<MockBrief> {
  const stage = stageForRoundId(roundId) ?? normalizeInterviewStage(roundId.replace(/^\d+-/, ""));
  const { context } = await interviewContextData(workspace, jobId, stage);
  const round = (await mockRounds(workspace, jobId)).find((candidate) => candidate.id === roundId);
  const jobRoot = workspaceFile(workspace, `jobs/${jobId}`);

  // The round's questions as reference: the question, why they ask, and the likely follow-up only.
  const bank = questionBankSchema.safeParse(await readJson<unknown>(join(jobRoot, "interviews", roundId, QUESTION_BANK_JSON)));
  const questions = bank.success ? [
    ...bank.data.primary.map((card) => ({ question: card.question, whyTheyAsk: card.whyTheyAsk, followUp: card.followUp?.question ?? null })),
    ...bank.data.gaps.map((card) => ({ question: card.question, whyTheyAsk: "", followUp: null })),
  ] : [];

  // Company notes from the research: what the role is, what they sell, recent news, how they interview. Not the
  // requirement match, which holds the candidate's evidence and cues.
  const researchPath = context.companyResearch.path ?? context.companyResearch.reuseFrom;
  const research = researchPath?.endsWith(".json") ? researchSchema.safeParse(await readJson<unknown>(workspaceFile(workspace, researchPath))) : null;
  const companyNotes = research?.success ? [...research.data.roleDecoded, ...research.data.whatTheySell, ...research.data.recentNews, ...research.data.interviewProcess].map((fact) => fact.text).slice(0, 14) : [];

  // The resume sent for this job: the job's own resume document, else none.
  const files = await readdir(jobRoot).catch(() => [] as string[]);
  const resumeFile = files.find((name) => /_Resume\.md$/i.test(name));

  return {
    company: context.job.company,
    title: context.job.title,
    roundId,
    roundLabel: round?.label ?? INTERVIEW_STAGES[stage].label,
    companyNotes,
    requiredItems: context.job.requiredItems.slice(0, 15),
    responsibilities: context.job.responsibilities.slice(0, 12),
    gaps: context.gaps.map((gap) => gap.requirement).slice(0, 8),
    resume: resumeFile ? (await readText(join(jobRoot, resumeFile))).slice(0, 8000) : null,
    questions: questions.slice(0, 16),
  };
}

const mocksDir = (workspace: string) => assertInsideWorkspace(workspace, workspaceFile(workspace, MOCKS_DIR));

/** Saves a mock as JSON plus its transcript; a second mock the same day gets -2, -3. Returns the JSON's file name. */
export async function saveMock(workspace: string, input: unknown): Promise<string> {
  const session = mockSessionSchema.parse(input);
  const dir = mocksDir(workspace);
  await mkdir(dir, { recursive: true });
  const base = mockFileBase(session.company, session.roundId, session.startedAt);
  let name = base;
  for (let n = 2; await stat(join(dir, `${name}.json`)).catch(() => null); n += 1) name = `${base}-${n}`;
  await writeJsonAtomic(join(dir, `${name}.json`), session);
  await writeTextAtomic(join(dir, `${name}.md`), renderMockMarkdown(session));
  return `${name}.json`;
}

/** Saved mocks, newest first (reviews and other files in the folder are skipped). */
export async function listMocks(workspace: string): Promise<Array<{ file: string; session: MockSession }>> {
  const dir = mocksDir(workspace);
  const out: Array<{ file: string; session: MockSession }> = [];
  for (const name of (await readdir(dir).catch(() => [] as string[])).filter((entry) => /^mock-.*\.json$/.test(entry) && !entry.endsWith("-review.json"))) {
    const parsed = mockSessionSchema.safeParse(await readJson<unknown>(join(dir, name)));
    if (parsed.success) out.push({ file: name, session: parsed.data });
  }
  return out.sort((a, b) => b.session.startedAt.localeCompare(a.session.startedAt));
}
