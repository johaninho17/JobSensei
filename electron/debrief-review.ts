// Agy's review of one real interview debrief (#288, decision U134), like a mock review (electron/mock-review.ts): one
// background Agy call (rules: .agents/workflows/jobsensei-debrief-review.md) reads the transcript or notes, the job's
// must-haves and the story bank when the recording names a job, and what earlier reviews asked the candidate to work
// on. The app keeps only what the file's kind allows, checks each evidence and story proposal (U174), and saves the review in
// .sensei/debrief-reviews/ (never beside the recording, so the recordings folder stays the user's).
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { debriefReviewReplySchema, debriefReviewSchema, reviewableDebrief, settleDebriefReview, type DebriefReview } from "../src/shared/debrief-review";
import { checkEvidence, checkStories, declineKey, mockScore, previousFocus, storyDeclineKey } from "../src/shared/mock-review";
import { parseStoryBank } from "../src/shared/story-bank";
import { addStoryToBank, removeStoryFromBank, STORY_BANK_FILE } from "./story-bank-write";
import { RECORDING_TEXT, isRecordingPath, stageOf } from "../src/shared/recordings";
import { queueAnswer, recordFiles } from "./answer-filing";
import { matchJob } from "./content-refresh";
import { interviewContextData, normalizeInterviewStage } from "./interview-context";
import { readJson, readTextFile, writeJsonAtomic } from "./persistence";
import type { AgyRunner } from "./question-agent";
import { assertInsideWorkspace, workspaceFile } from "./workspace";

const WORKFLOW = ".agents/workflows/jobsensei-debrief-review.md";
export const DEBRIEF_REVIEWS_DIR = ".sensei/debrief-reviews";
const SETTINGS = "settings.json";
const DECLINED = "declined.json";
/** A transcript longer than this is cut for the review (about 15,000 words). */
const MAX_CHARS = 90_000;

const dir = (workspace: string) => assertInsideWorkspace(workspace, workspaceFile(workspace, DEBRIEF_REVIEWS_DIR));
const reviewName = (path: string) => `${path.replace(/^debrief\//, "").replace(/[\\/]/g, "__")}.json`;
const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
function safePath(path: string): string {
  if (!isRecordingPath(path) || path.split("/").includes("..") || !RECORDING_TEXT.test(path)) throw new Error("Not a recording.");
  return path;
}

export async function readDebriefReview(workspace: string, path: string): Promise<DebriefReview | null> {
  const parsed = debriefReviewSchema.safeParse(await readJson<unknown>(join(dir(workspace), reviewName(safePath(path)))));
  return parsed.success ? parsed.data : null;
}

export async function allDebriefReviews(workspace: string): Promise<DebriefReview[]> {
  const out: DebriefReview[] = [];
  for (const name of (await readdir(dir(workspace)).catch(() => [] as string[])).filter((entry) => entry.endsWith(".json") && entry !== SETTINGS && entry !== DECLINED)) {
    const parsed = debriefReviewSchema.safeParse(await readJson<unknown>(join(dir(workspace), name)));
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

/**
 * When automatic reviews started (U134): recordings added after it are reviewed on their own; older ones wait for the
 * user's Review click, so turning this on never spends a backlog of Agy runs at once.
 */
export async function autoReviewFrom(workspace: string, now = new Date()): Promise<string> {
  const file = join(dir(workspace), SETTINGS);
  const saved = await readJson<{ autoFrom?: unknown }>(file);
  if (typeof saved?.autoFrom === "string") return saved.autoFrom;
  await writeJsonAtomic(file, { autoFrom: now.toISOString() });
  return now.toISOString();
}

async function declined(workspace: string): Promise<Set<string>> {
  const value = await readJson<{ keys?: unknown }>(join(dir(workspace), DECLINED));
  return new Set(Array.isArray(value?.keys) ? value.keys.filter((key): key is string => typeof key === "string") : []);
}

export async function reviewDebrief(workspace: string, path: string, jobIds: string[], runner: AgyRunner, now = new Date()): Promise<DebriefReview> {
  const data = await readFile(workspaceFile(workspace, safePath(path)));
  const text = data.toString("utf8");
  const jobId = matchJob(path, jobIds);
  const stage = stageOf(path.split("/").pop() ?? "");
  const { context } = jobId ? await interviewContextData(workspace, jobId, normalizeInterviewStage(stage ?? "recruiter")).catch(() => ({ context: null })) : { context: null };
  const earlier = (await allDebriefReviews(workspace)).filter((review) => review.path !== path && review.overall);
  // The whole story bank, with or without a job (U174): Agy names the best story and proposes only stories it lacks.
  const stories = parseStoryBank(await readTextFile(workspaceFile(workspace, STORY_BANK_FILE)).catch(() => ""));
  const brief = {
    file: path.split("/").pop(),
    job: context ? { company: context.job.company, title: context.job.title, round: stage, mustHaves: context.job.requiredItems, responsibilities: context.job.responsibilities, gaps: context.gaps.map((gap) => gap.requirement) } : null,
    storyBank: stories.map((story) => ({ id: story.id, title: story.title, ...(story.when ? { when: story.when } : {}), themes: story.themes, cues: story.cues, ...(story.shows ? { shows: story.shows } : {}) })),
    previousFocus: previousFocus(earlier.map((review) => ({ overall: review.overall!, answers: review.answers, reviewedAt: review.reviewedAt }))),
    transcript: text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS)}\n[cut: the rest of the file is not shown]` : text,
  };
  const prompt = [`Follow ${WORKFLOW}. Read nothing else and run no commands; reply with JSON only.`, "", JSON.stringify(brief, null, 1)].join("\n");
  const reply = settleDebriefReview(debriefReviewReplySchema.parse(JSON.parse((await runner(prompt, { conversationId: null })).response.replace(/^```(?:json)?\s*|\s*```$/g, ""))));
  const records = (await recordFiles(workspace)).flatMap((file) => file.rows);
  // A debrief has no reliable speaker split, so a quote must at least be in the file, word for word (T1 checks still apply).
  const declinedKeys = await declined(workspace);
  const { kept, dropped } = checkEvidence(reply.evidenceProposals, { candidateText: text, recordRows: records, declined: declinedKeys });
  const storyCheck = checkStories(reply.storyProposals, { candidateText: text, stories, declined: declinedKeys });
  const review = debriefReviewSchema.parse({
    schemaVersion: 1, path, hash: sha(data), reviewedAt: now.toISOString(), kind: reply.kind, kindReason: reply.kindReason,
    score: mockScore(reply.answers), answers: reply.answers, overall: reply.overall,
    evidence: kept.map((item) => ({ ...item, status: "open" })), stories: storyCheck.kept.map((item) => ({ ...item, status: "open", addedAs: null })), dropped: [...dropped, ...storyCheck.dropped],
  });
  await writeJsonAtomic(join(dir(workspace), reviewName(path)), review);
  return review;
}

/** Whether a recording's saved review is for the file as it is now (a changed file is reviewed again). */
export async function reviewIsCurrent(workspace: string, path: string): Promise<boolean> {
  const review = await readDebriefReview(workspace, path);
  if (!review) return false;
  const data = await readFile(workspaceFile(workspace, safePath(path))).catch(() => null);
  return Boolean(data && sha(data) === review.hash);
}

/** Accept files the fact through answer filing (update the row that covers it first); Decline is remembered. */
export async function decideDebriefEvidence(workspace: string, path: string, id: string, accept: boolean, now = new Date()): Promise<{ queued: boolean }> {
  const review = await readDebriefReview(workspace, path);
  const item = review?.evidence.find((candidate) => candidate.id === id && candidate.status === "open");
  if (!review || !item) throw new Error("That item was already decided.");
  if (accept) {
    await queueAnswer(workspace, { subject: item.kind, question: `From your interview (${path.split("/").pop()}): is this true?`, answer: item.fact, source: `Interview debrief ${review.reviewedAt.slice(0, 10)} (${path})` }, now);
  } else {
    const keys = await declined(workspace);
    keys.add(declineKey(item.fact));
    await writeJsonAtomic(join(dir(workspace), DECLINED), { keys: [...keys].sort() });
  }
  await writeJsonAtomic(join(dir(workspace), reviewName(path)), { ...review, evidence: review.evidence.map((candidate) => candidate.id === id ? { ...candidate, status: accept ? "accepted" : "declined" } : candidate) });
  return { queued: accept };
}

const saveReview = (workspace: string, review: DebriefReview) => writeJsonAtomic(join(dir(workspace), reviewName(review.path)), review);
const remember = async (workspace: string, key: string) => {
  const keys = await declined(workspace);
  keys.add(key);
  await writeJsonAtomic(join(dir(workspace), DECLINED), { keys: [...keys].sort() });
};

/** Add to story bank (the next S number, with an evidence row) or Not this, remembered (U174). */
export async function decideDebriefStory(workspace: string, path: string, id: string, accept: boolean, now = new Date()): Promise<{ storyId: string | null }> {
  const review = await readDebriefReview(workspace, path);
  const item = review?.stories.find((candidate) => candidate.id === id && candidate.status === "open");
  if (!review || !item) throw new Error("That story was already decided.");
  let storyId: string | null = null;
  if (accept) storyId = (await addStoryToBank(workspace, item, { path, date: review.reviewedAt.slice(0, 10) }, now)).storyId;
  else await remember(workspace, storyDeclineKey(item.title));
  const fresh = (await readDebriefReview(workspace, path)) ?? review;
  await saveReview(workspace, { ...fresh, stories: fresh.stories.map((candidate) => candidate.id === id ? { ...candidate, status: accept ? "accepted" : "declined", addedAs: storyId } : candidate) });
  return { storyId };
}

/** Undo an added story: its section and evidence row come out, and it is open again. */
export async function undoDebriefStory(workspace: string, path: string, id: string, now = new Date()): Promise<void> {
  const review = await readDebriefReview(workspace, path);
  const item = review?.stories.find((candidate) => candidate.id === id && candidate.status === "accepted" && candidate.addedAs);
  if (!review || !item) throw new Error("That story isn't in your story bank.");
  const bank = parseStoryBank(await readTextFile(workspaceFile(workspace, STORY_BANK_FILE)).catch(() => ""));
  await removeStoryFromBank(workspace, item.addedAs!, bank.find((story) => story.id === item.addedAs)?.evidenceIds[0] ?? null, now);
  await saveReview(workspace, { ...review, stories: review.stories.map((candidate) => candidate.id === id ? { ...candidate, status: "open", addedAs: null } : candidate) });
}

/** Accept all / Decline all on one recording: every open fact and story, in order. */
export async function decideAllDebrief(workspace: string, path: string, accept: boolean, now = new Date()): Promise<{ facts: number; stories: number }> {
  const review = await readDebriefReview(workspace, path);
  if (!review) throw new Error("That recording has no review.");
  const facts = review.evidence.filter((item) => item.status === "open");
  const stories = review.stories.filter((item) => item.status === "open");
  for (const item of facts) await decideDebriefEvidence(workspace, path, item.id, accept, now);
  for (const item of stories) await decideDebriefStory(workspace, path, item.id, accept, now);
  return { facts: facts.length, stories: stories.length };
}

/**
 * The catch-up (U174): every reviewable recording without a review of the file as it is now, oldest first. Only the
 * user's "Review all not-yet-reviewed recordings" asks for it; nothing runs it on its own (U169).
 */
export async function notYetReviewed(workspace: string, recordings: Array<{ path: string; kind: "interview" | "practice" | "notes"; words: number; state: string; addedAt?: string }>, minWords: number): Promise<string[]> {
  const out: Array<{ path: string; addedAt: string }> = [];
  for (const recording of recordings) {
    if (reviewableDebrief(recording, minWords) && !await reviewIsCurrent(workspace, recording.path)) out.push({ path: recording.path, addedAt: recording.addedAt ?? "" });
  }
  return out.sort((a, b) => a.addedAt.localeCompare(b.addedAt)).map((entry) => entry.path);
}
