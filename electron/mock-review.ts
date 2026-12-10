// Agy's review of a mock interview (#258). One background Agy call (rules: .agents/workflows/jobsensei-mock-review.md)
// reads the session, the posting's must-haves, the story bank, pacing the app computed, and what earlier reviews asked
// the candidate to work on; the app validates the reply, checks each evidence proposal, and saves the review next to
// the mock. Evidence reaches the career records only after the candidate accepts it, through answer filing.
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { MOCKS_DIR, mockSessionSchema } from "../src/shared/mock-interview";
import { checkEvidence, declineKey, MOCK_REVIEW_JSON_SCHEMA, mockReviewReplySchema, mockReviewSchema, mockScore, pacingFacts, previousFocus, type MockReview } from "../src/shared/mock-review";
import { questionBankSchema, QUESTION_BANK_JSON } from "../src/shared/question-bank";
import { queueAnswer, recordFiles } from "./answer-filing";
import { interviewContextData, normalizeInterviewStage, parseStoryBank, stageForRoundId, STORY_BANK_PATH } from "./interview-context";
import type { AgyRunner } from "./question-agent";
import { readJson, readTextFile, writeJsonAtomic } from "./persistence";
import { assertInsideWorkspace, workspaceFile } from "./workspace";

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

export async function reviewMock(workspace: string, mockFile: string, runner: AgyRunner, now = new Date()): Promise<MockReview> {
  const session = mockSessionSchema.parse(await readJson<unknown>(join(dir(workspace), safeName(mockFile))));
  const stage = stageForRoundId(session.roundId) ?? normalizeInterviewStage(session.roundId.replace(/^\d+-/, ""));
  const { context } = await interviewContextData(workspace, session.jobId, stage).catch(() => ({ context: null }));
  const earlier = (await readReviews(workspace)).filter((review) => review.mockFile !== mockFile);
  // The prep card behind each bank question: what the candidate planned to say, so the review can name what they left out.
  const bank = questionBankSchema.safeParse(await readJson<unknown>(workspaceFile(workspace, `jobs/${session.jobId}/interviews/${session.roundId}/${QUESTION_BANK_JSON}`)));
  const brief = {
    job: { company: session.company, title: session.title, round: session.roundLabel, mustHaves: context?.job.requiredItems ?? [], responsibilities: context?.job.responsibilities ?? [], gaps: context?.gaps.map((gap) => gap.requirement) ?? [] },
    // A mock with no company (#359) has no job context; the story bank still names the best story for each answer.
    storyBank: (context?.storyBank.stories ?? parseStoryBank(await readTextFile(workspaceFile(workspace, STORY_BANK_PATH)).catch(() => ""))).map((story) => ({ id: story.id, title: story.title, themes: story.themes, cues: story.cues })),
    prepCards: bank.success ? bank.data.primary.map((card) => ({ question: card.question, say: card.say, landOn: card.landOn })) : [],
    pacing: pacingFacts(session),
    previousFocus: previousFocus(earlier),
    candidateInstructions: session.instructions,
    transcript: session.turns.map((turn) => ({ speaker: turn.speaker, text: turn.text })),
  };
  const prompt = [`Follow ${WORKFLOW}. Read nothing else and run no commands; reply with JSON only.`, "", JSON.stringify(brief, null, 1)].join("\n");
  const reply = mockReviewReplySchema.parse(JSON.parse((await runner(prompt, { conversationId: null })).response.replace(/^```(?:json)?\s*|\s*```$/g, "")));
  const records = (await recordFiles(workspace)).flatMap((file) => file.rows);
  const { kept, dropped } = checkEvidence(reply.evidenceProposals, {
    candidateText: session.turns.filter((turn) => turn.speaker === "candidate").map((turn) => turn.text).join(" "),
    recordRows: records,
    declined: await declined(workspace),
  });
  const review = mockReviewSchema.parse({
    schemaVersion: 1, mockFile, reviewedAt: now.toISOString(), score: mockScore(reply.answers),
    answers: reply.answers, overall: reply.overall, progress: brief.previousFocus.length ? reply.progress : [],
    evidence: kept.map((item) => ({ ...item, status: "open" })), dropped,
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
 * The candidate's pick for one evidence proposal. Accept puts the fact in the answer-filing queue, where Agy updates the
 * career row that already covers it or adds one when none does (update first, fixed JSON; electron/answer-filing.ts).
 * Decline is remembered so the same fact is never proposed again.
 */
export async function decideEvidence(workspace: string, mockFile: string, id: string, accept: boolean, now = new Date()): Promise<{ queued: boolean }> {
  const review = await readReview(workspace, mockFile);
  const item = review?.evidence.find((candidate) => candidate.id === id && candidate.status === "open");
  if (!review || !item) throw new Error("That item was already decided.");
  if (accept) {
    // Filed like any answer, in the records' own row format; its source says which mock it came from.
    await queueAnswer(workspace, { subject: item.kind, question: `From your mock interview (${review.reviewedAt.slice(0, 10)}): is this true?`, answer: item.fact, source: `Mock interview ${review.reviewedAt.slice(0, 10)} (debrief/mocks/${mockFile.replace(/\.json$/, ".md")})` }, now);
  } else {
    const keys = await declined(workspace);
    keys.add(declineKey(item.fact));
    await writeJsonAtomic(join(dir(workspace), DECLINED), { keys: [...keys].sort() });
  }
  const next = { ...review, evidence: review.evidence.map((candidate) => candidate.id === id ? { ...candidate, status: accept ? "accepted" as const : "declined" as const } : candidate) };
  await writeJsonAtomic(join(dir(workspace), reviewName(mockFile)), next);
  return { queued: accept };
}

export async function mockFileExists(workspace: string, mockFile: string): Promise<boolean> {
  return Boolean(await stat(join(dir(workspace), safeName(mockFile))).catch(() => null));
}
