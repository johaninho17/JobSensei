// Agy's review of one real interview debrief (#288, decision U134), like a mock review (electron/mock-review.ts): one
// background Agy call (rules: .agents/workflows/jobsensei-debrief-review.md) reads the transcript or notes, the job's
// must-haves, the story bank, the interview stories record, and the Get better list. It scores the answers and returns
// the list rewritten, the questions asked, and the facts and stories to add, update, or drop. The app keeps only what
// the file's kind allows, checks every fact and story (U174, T1), saves the review in .sensei/debrief-reviews/ (never
// beside the recording, so the recordings folder stays the user's), and writes the changes on its own
// (electron/get-better.ts, U203, U204). Undo puts the files back.
import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { debriefReviewReplySchema, debriefReviewSchema, reviewableDebrief, settleDebriefReview, type DebriefReview, type DebriefReviewReply } from "../src/shared/debrief-review";
import { coachingForAgy } from "../src/shared/get-better";
import { checkEvidence, checkStories, mockScore } from "../src/shared/mock-review";
import { practiceCountsAsEvidence } from "../src/shared/practice-evidence";
import { parseStoryBank, type Story } from "../src/shared/story-bank";
import { RECORDING_TEXT, isPracticeRecording, isRecordingPath, stageOf } from "../src/shared/recordings";
import { parseAgyJson } from "../src/shared/agy-json";
import { recordFiles } from "./answer-filing";
import { readCandidateProfile } from "./candidate-profile";
import { matchJob } from "./content-refresh";
import { applyTranscript, interviewFacts, recordingDate, undoTranscript } from "./get-better";
import { getBetter } from "./get-better-read";
import { interviewContextData, normalizeInterviewStage } from "./interview-context";
import { readJson, readTextFile, writeJsonAtomic } from "./persistence";
import type { AgyRunner } from "./question-agent";
import { whenNoDraftRuns } from "./run-status";
import { INTERVIEW_STORIES_RECORD, STORY_BANK_FILE } from "./story-bank-write";
import { assertInsideWorkspace, workspaceFile } from "./workspace";

const GET_BETTER_WORKFLOW = ".agents/workflows/jobsensei-get-better.md";
const WORKFLOW = ".agents/workflows/jobsensei-debrief-review.md";
export const DEBRIEF_REVIEWS_DIR = ".sensei/debrief-reviews";
/** A transcript longer than this is cut for the review (about 15,000 words). */
const MAX_CHARS = 90_000;

const dir = (workspace: string) => assertInsideWorkspace(workspace, workspaceFile(workspace, DEBRIEF_REVIEWS_DIR));
const reviewName = (path: string) => `${path.replace(/^debrief\//, "").replace(/[\\/]/g, "__")}.json`;
const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const readText = (workspace: string, file: string) => readTextFile(workspaceFile(workspace, file)).catch(() => "");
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
  for (const name of (await readdir(dir(workspace)).catch(() => [] as string[])).filter((entry) => entry.endsWith(".json") && entry !== "declined.json" && entry !== "settings.json")) {
    const parsed = debriefReviewSchema.safeParse(await readJson<unknown>(join(dir(workspace), name)));
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

/** Reviews one recording, checks every proposal, and files what passed (U203). `jobs` maps job IDs to their titles. */
/** The round for the job context; a recording that names no known round ("interview") reads as a recruiter screen. */
const knownStage = (stage: string | null | undefined) => { try { return normalizeInterviewStage(stage ?? "recruiter"); } catch { return normalizeInterviewStage("recruiter"); } };

export async function reviewDebrief(workspace: string, path: string, jobs: Record<string, string>, runner: AgyRunner, now = new Date(), holdCheckMs?: number): Promise<DebriefReview> {
  const data = await readFile(workspaceFile(workspace, safePath(path)));
  const text = data.toString("utf8");
  const jobId = matchJob(path, Object.keys(jobs));
  const stage = stageOf(path.split("/").pop() ?? "");
  const { context } = jobId ? await interviewContextData(workspace, jobId, knownStage(stage)).catch(() => ({ context: null })) : { context: null };
  const jobTitle = context?.job.title ?? (jobId ? jobs[jobId] ?? null : null);
  // The whole story bank, with or without a job (U174): Agy names the best story and proposes only stories it lacks.
  const stories = parseStoryBank(await readText(workspace, STORY_BANK_FILE));
  const list = await getBetter(workspace, now);
  const brief = {
    file: path.split("/").pop(),
    job: context ? { company: context.job.company, title: context.job.title, round: stage, mustHaves: context.job.requiredItems, responsibilities: context.job.responsibilities, gaps: context.gaps.map((gap) => gap.requirement) } : null,
    storyBank: stories.map((story) => ({ id: story.id, title: story.title, ...(story.when ? { when: story.when } : {}), themes: story.themes, cues: story.cues, ...(story.shows ? { shows: story.shows } : {}) })),
    /** What interviews already said about the candidate's work (U204): update or drop these before adding. */
    interviewFacts: await interviewFacts(workspace),
    /** The Get better list as it is now (U204): Agy returns it rewritten. */
    getBetter: coachingForAgy(list),
    transcript: text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS)}\n[cut: the rest of the file is not shown]` : text,
  };
  const prompt = [`Follow ${WORKFLOW} and ${GET_BETTER_WORKFLOW}. Read nothing else and run no commands; reply with JSON only.`, "", JSON.stringify(brief, null, 1)].join("\n");
  const reply = settleDebriefReview(debriefReviewReplySchema.parse(parseAgyJson((await runner(prompt, { conversationId: null })).response)));
  // A draft may have started while Agy read; the reply is held until it is done (#575). What the user changed in the
  // meantime counts: a deleted recording files nothing, and stories are checked against the bank as it is now.
  await whenNoDraftRuns(workspace, holdCheckMs);
  if (!(await stat(workspaceFile(workspace, path)).catch(() => null))) throw new Error("The recording was deleted before it was filed.");
  const practiceIsEvidence = practiceCountsAsEvidence(await readCandidateProfile(workspace).catch(() => null));
  return saveAndFile(workspace, { path, data, jobTitle, company: context?.job.company ?? null, reply, stories: parseStoryBank(await readText(workspace, STORY_BANK_FILE)), now, practiceIsEvidence, shown: list.items.map((item) => item.id) });
}

/** The checks and the writing after Agy's reply (its own function so tests run it without Agy). */
export async function saveAndFile(workspace: string, input: { path: string; data: Buffer; jobTitle: string | null; company: string | null; reply: DebriefReviewReply; stories: Story[]; now: Date; practiceIsEvidence?: boolean; shown?: string[] }): Promise<DebriefReview> {
  const { path, data, now } = input;
  let reply = input.reply;
  const text = data.toString("utf8");
  // Practice (#18): a practice interviewer's questions aren't what real interviews ask, so none are kept; stories and
  // facts from practice only when the candidate counts practice as evidence (Settings → Truth and privacy).
  if (isPracticeRecording(path)) reply = { ...reply, questions: [], ...(input.practiceIsEvidence !== false ? {} : { evidenceProposals: [], storyProposals: [], dropFacts: [] }) };
  // The interview stories record is left out: a fact it already has updates its row there (fileFacts).
  const records = (await recordFiles(workspace)).filter((file) => file.path !== INTERVIEW_STORIES_RECORD).flatMap((file) => file.rows);
  // A debrief has no reliable speaker split, so a quote must at least be in the file, word for word (T1 checks still apply).
  const facts = checkEvidence(reply.evidenceProposals, { candidateText: text, recordRows: records, declined: new Set() });
  const storyCheck = checkStories(reply.storyProposals, { candidateText: text, stories: input.stories, declined: new Set() });
  const date = await recordingDate(workspace, path, now.toISOString());
  const stage = stageOf(path.split("/").pop() ?? "");
  // "hiring-manager-summary" reads "Hiring manager summary".
  const said = stage?.replace(/-/g, " ") ?? null;
  const label = [input.company, said && said[0]!.toUpperCase() + said.slice(1)].filter(Boolean).join(" · ") || path.split("/").pop()!.replace(/\.[a-z0-9]+$/i, "");
  const applied = await applyTranscript(workspace, {
    text, source: { path, label, date, what: "Interview debrief" }, coaching: reply.coaching, shown: input.shown ?? (await getBetter(workspace, now)).items.map((item) => item.id), questions: reply.questions,
    facts: facts.kept, dropFacts: reply.dropFacts, stories: storyCheck.kept, storyUpdates: storyCheck.updates,
  }, now);
  const review = debriefReviewSchema.parse({
    schemaVersion: 3, path, hash: sha(data), reviewedAt: now.toISOString(), kind: reply.kind, kindReason: reply.kindReason,
    score: mockScore(reply.answers), answers: reply.answers, overall: reply.overall,
    evidence: facts.kept.map((item) => ({ ...item, status: "accepted" })), stories: storyCheck.kept.map((item) => ({ ...item, status: "accepted", addedAs: null })),
    dropped: [...facts.dropped, ...storyCheck.dropped, ...applied.refused.map((reason, index) => ({ id: `coaching-${index + 1}`, reason }))],
    update: { id: applied.id, summary: applied.summary },
  });
  await saveReview(workspace, review);
  return review;
}

/** Whether a recording's saved review is for the file as it is now (a changed file is reviewed again). */
export async function reviewIsCurrent(workspace: string, path: string): Promise<boolean> {
  const review = await readDebriefReview(workspace, path);
  if (!review) return false;
  const data = await readFile(workspaceFile(workspace, safePath(path))).catch(() => null);
  return Boolean(data && sha(data) === review.hash);
}

const saveReview = (workspace: string, review: DebriefReview) => writeJsonAtomic(join(dir(workspace), reviewName(review.path)), review);

/** Undo: puts back what one recording changed. The review stays, so the recording isn't read again. */
export async function undoRecording(workspace: string, path: string, now = new Date()): Promise<void> {
  const review = await readDebriefReview(workspace, path);
  if (!review?.update || review.update.undone) throw new Error("That recording changed nothing to undo.");
  await undoTranscript(workspace, review.update.id, now);
  await saveReview(workspace, { ...review, update: { ...review.update, undone: true } });
}

/** Every reviewable recording with no review of the file as it is now, oldest first (U203: no date limit). */
export async function notYetReviewed(workspace: string, recordings: Array<{ path: string; kind: "interview" | "practice" | "notes"; words: number; state: string; addedAt?: string }>, minWords: number): Promise<string[]> {
  const out: Array<{ path: string; addedAt: string }> = [];
  for (const recording of recordings) {
    if (reviewableDebrief(recording, minWords) && !await reviewIsCurrent(workspace, recording.path)) out.push({ path: recording.path, addedAt: recording.addedAt ?? "" });
  }
  return out.sort((a, b) => a.addedAt.localeCompare(b.addedAt)).map((entry) => entry.path);
}
