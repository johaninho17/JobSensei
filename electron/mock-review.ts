// Agy's review of a mock interview (#258). One background Agy call (rules: .agents/workflows/jobsensei-mock-review.md)
// reads the session, the posting's must-haves, the story bank, pacing the app computed, and the Get better list; it
// scores the answers and returns the list rewritten (U204). The app validates the reply, checks each fact, and saves
// the review next to the mock. The list and the facts that pass are written on their own (electron/get-better.ts,
// U203); facts only when the candidate counts practice as evidence. Undo puts the files back.
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { MOCKS_DIR, mockSessionSchema } from "../src/shared/mock-interview";
import { checkEvidence, declineKey, MOCK_REVIEW_JSON_SCHEMA, mockReviewReplySchema, mockReviewSchema, mockScore, pacingFacts, type MockReview } from "../src/shared/mock-review";
import { coachingForAgy } from "../src/shared/get-better";
import { questionBankSchema, QUESTION_BANK_JSON } from "../src/shared/question-bank";
import { queueAnswer, recordFiles } from "./answer-filing";
import { interviewContextData, normalizeInterviewStage, parseStoryBank, stageForRoundId, STORY_BANK_PATH } from "./interviews/interview-context";
import type { AgyRunner } from "./question-agent";
import { whenNoDraftRuns } from "./run-status";
import { readJson, readTextFile, writeJsonAtomic } from "./persistence";
import { INTERVIEW_STORIES_RECORD } from "./story-bank-write";
import { parseAgyJson } from "../src/shared/agy-json";
import { assertInsideWorkspace, workspaceFile } from "./workspace";
import { practiceCountsAsEvidence } from "../src/shared/practice-evidence";
import { readCandidateProfile } from "./candidate-profile";
import { applyTranscript, undoTranscript } from "./get-better";
import { getBetter } from "./get-better-read";
import { localDay } from "../src/shared/dates";

const GET_BETTER_WORKFLOW = ".agents/workflows/jobsensei-get-better.md";
const WORKFLOW = ".agents/workflows/jobsensei-mock-review.md";
const DECLINED = "declined.json";
export { MOCK_REVIEW_JSON_SCHEMA };

const dir = (workspace: string) => assertInsideWorkspace(workspace, workspaceFile(workspace, MOCKS_DIR));
const reviewName = (mockFile: string) => mockFile.replace(/\.json$/, "-review.json");
const safeName = (file: string) => { if (!/^mock-[a-z0-9-]+\.json$/.test(file)) throw new Error("Not a mock file."); return file; };

export async function readReviews(workspace: string): Promise<MockReview[]> {
  const out: MockReview[] = [];
  for (const name of (await readdir(dir(workspace)).catch(() => [] as string[])).filter((entry) => entry.endsWith("-review.json"))) {
    const parsed = mockReviewSchema.safeParse(await readJson<unknown>(join(dir(workspace), name)));
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

export async function readReview(workspace: string, mockFile: string): Promise<MockReview | null> {
  const parsed = mockReviewSchema.safeParse(await readJson<unknown>(join(dir(workspace), reviewName(safeName(mockFile)))));
  return parsed.success ? parsed.data : null;
}

async function declined(workspace: string): Promise<Set<string>> {
  const value = await readJson<{ keys?: unknown }>(join(dir(workspace), DECLINED));
  return new Set(Array.isArray(value?.keys) ? value.keys.filter((key): key is string => typeof key === "string") : []);
}

export async function reviewMock(workspace: string, mockFile: string, runner: AgyRunner, now = new Date(), holdCheckMs?: number): Promise<MockReview> {
  const session = mockSessionSchema.parse(await readJson<unknown>(join(dir(workspace), safeName(mockFile))));
  const stage = stageForRoundId(session.roundId) ?? normalizeInterviewStage(session.roundId.replace(/^\d+-/, ""));
  const { context } = await interviewContextData(workspace, session.jobId, stage).catch(() => ({ context: null }));
  // The prep card behind each bank question: what the candidate planned to say, so the review can name what they left out.
  const list = await getBetter(workspace, now);
  const bank = questionBankSchema.safeParse(await readJson<unknown>(workspaceFile(workspace, `jobs/${session.jobId}/interviews/${session.roundId}/${QUESTION_BANK_JSON}`)));
  const brief = {
    job: { company: session.company, title: session.title, round: session.roundLabel, mustHaves: context?.job.requiredItems ?? [], responsibilities: context?.job.responsibilities ?? [], gaps: context?.gaps.map((gap) => gap.requirement) ?? [] },
    // A mock with no company (#359) has no job context; the story bank still names the best story for each answer.
    storyBank: (context?.storyBank.stories ?? parseStoryBank(await readTextFile(workspaceFile(workspace, STORY_BANK_PATH)).catch(() => ""))).map((story) => ({ id: story.id, title: story.title, themes: story.themes, cues: story.cues })),
    prepCards: bank.success ? bank.data.primary.map((card) => ({ question: card.question, say: card.say, landOn: card.landOn })) : [],
    pacing: pacingFacts(session),
    /** The Get better list as it is now (U204): Agy returns it rewritten after this mock. */
    getBetter: coachingForAgy(list),
    candidateInstructions: session.instructions,
    transcript: session.turns.map((turn) => ({ speaker: turn.speaker, text: turn.text })),
  };
  const prompt = [`Follow ${WORKFLOW} and ${GET_BETTER_WORKFLOW}. Read nothing else and run no commands; reply with JSON only.`, "", JSON.stringify(brief, null, 1)].join("\n");
  const reply = mockReviewReplySchema.parse(parseAgyJson((await runner(prompt, { conversationId: null })).response));
  // A draft may have started while Agy read; the reply is held until it is done (#575). A mock deleted meanwhile files nothing.
  await whenNoDraftRuns(workspace, holdCheckMs);
  if (!(await mockFileExists(workspace, mockFile))) throw new Error("The mock was deleted before its review was saved.");
  // The interview stories record is left out: a fact it already has updates its row there (fileFacts, U203).
  const records = (await recordFiles(workspace)).filter((file) => file.path !== INTERVIEW_STORIES_RECORD).flatMap((file) => file.rows);
  const candidateText = session.turns.filter((turn) => turn.speaker === "candidate").map((turn) => turn.text).join(" ");
  const { kept, dropped } = checkEvidence(reply.evidenceProposals, { candidateText, recordRows: records, declined: await declined(workspace) });
  const counts = practiceCountsAsEvidence(await readCandidateProfile(workspace).catch(() => null));
  const facts = counts ? kept : [];
  const date = localDay(now);
  const applied = await applyTranscript(workspace, {
    text: candidateText, source: { path: `${MOCKS_DIR}/${mockFile.replace(/\.json$/, ".md")}`, label: `Mock · ${session.roundLabel}`, date, what: "Mock interview" },
    coaching: reply.coaching, shown: list.items.map((item) => item.id), questions: [], facts, dropFacts: [], stories: [], storyUpdates: [],
  }, now);
  const review = mockReviewSchema.parse({
    schemaVersion: 1, mockFile, reviewedAt: now.toISOString(), score: mockScore(reply.answers),
    answers: reply.answers, overall: reply.overall,
    evidence: facts.map((item) => ({ ...item, status: "accepted" })), dropped: [...dropped, ...applied.refused.map((reason, index) => ({ id: `coaching-${index + 1}`, reason }))],
    update: { id: applied.id, summary: applied.summary },
  });
  await writeJsonAtomic(join(dir(workspace), reviewName(mockFile)), review);
  return review;
}

/** Mocks saved without a review yet (a review that failed is retried the next time the page asks). */
export async function unreviewedMocks(workspace: string): Promise<string[]> {
  const names = await readdir(dir(workspace)).catch(() => [] as string[]);
  return names.filter((name) => /^mock-[a-z0-9-]+\.json$/.test(name) && !name.endsWith("-review.json") && !names.includes(reviewName(name)));
}

/**
 * For reviews made before U203, whose facts still wait: the candidate's pick for one evidence proposal. Accept puts the fact in the answer-filing queue, where Agy updates the
 * career row that already covers it or adds one when none does (update first, fixed JSON; electron/answer-filing.ts).
 * Decline is remembered so the same fact is never proposed again.
 */
export async function decideEvidence(workspace: string, mockFile: string, id: string, accept: boolean, now = new Date()): Promise<{ queued: boolean }> {
  const review = await readReview(workspace, mockFile);
  const item = review?.evidence.find((candidate) => candidate.id === id && candidate.status === "open");
  if (!review || !item) throw new Error("That item was already decided.");
  if (accept) {
    // Filed like any answer, in the records' own row format; its source says which mock it came from.
    await queueAnswer(workspace, { subject: item.kind, question: `From your mock interview (${localDay(new Date(review.reviewedAt))}): is this true?`, answer: item.fact, source: `Mock interview ${localDay(new Date(review.reviewedAt))} (debrief/mocks/${mockFile.replace(/\.json$/, ".md")})` }, now);
  } else {
    const keys = await declined(workspace);
    keys.add(declineKey(item.fact));
    await writeJsonAtomic(join(dir(workspace), DECLINED), { keys: [...keys].sort() });
  }
  const next = { ...review, evidence: review.evidence.map((candidate) => candidate.id === id ? { ...candidate, status: accept ? "accepted" as const : "declined" as const } : candidate) };
  await writeJsonAtomic(join(dir(workspace), reviewName(mockFile)), next);
  return { queued: accept };
}

/** Undo: puts back what one mock's review changed. */
export async function undoMock(workspace: string, mockFile: string, now = new Date()): Promise<void> {
  const review = await readReview(workspace, mockFile);
  if (!review?.update || review.update.undone) throw new Error("That mock changed nothing to undo.");
  await undoTranscript(workspace, review.update.id, now);
  await writeJsonAtomic(join(dir(workspace), reviewName(mockFile)), { ...review, update: { ...review.update, undone: true } });
}

export async function mockFileExists(workspace: string, mockFile: string): Promise<boolean> {
  return Boolean(await stat(join(dir(workspace), safeName(mockFile))).catch(() => null));
}
