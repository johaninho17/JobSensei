// What one interview or mock changes in the candidate's files (U203, U204), written by the app on its own: the Get
// better list (coaching, keep doing, questions asked), facts in the interview stories record (added, updated, or
// dropped), and stories in the story bank (added, or new details on one told again). The three files are copied before
// they change, so Undo puts them back exactly; Undo refuses when a later interview changed them since. Owner of the
// app's writes from transcripts; the list rules are in src/shared/get-better.ts.
import { localDay, parseDay } from "../src/shared/dates";
import { createHash } from "node:crypto";
import { readFile, rm, stat } from "node:fs/promises";
import { applyCoaching, emptyGetBetter, GET_BETTER_PATH, mergeQuestions, seedGetBetter, updateSummary, type CoachingReply, type GetBetter } from "../src/shared/get-better";
import { recordingFacts, type RecordingFacts } from "../src/shared/recording-facts";
import { namedTerms, previousFocus, questionSimilarity, type StoryProposal } from "../src/shared/mock-review";
import { parseInterviewVoice, parseStoryBank, type Story } from "../src/shared/story-bank";
import { writeRecordRow } from "./answer-filing";
import { getBetter } from "./get-better-read";
import { backupContentFile } from "./content-refresh";
import { readJson, readTextFile, writeJsonAtomic, writeTextAtomic } from "./persistence";
import { INTERVIEW_STORIES_RECORD, STORY_BANK_FILE, addCuesToStory, addStoryToBank, ensureInterviewStoriesRecord } from "./story-bank-write";
import { CAREER_LOCK, withWriteLock } from "./write-lock";
import { assertInsideWorkspace, workspaceFile } from "./workspace";

export const UPDATES = ".sensei/interview-updates.json";
const KEEP_UPDATES = 40;
export const FILES_LOCK = "interview-files";
/** The files one transcript may change (and Undo puts back). */
export const FILES = [GET_BETTER_PATH, STORY_BANK_FILE, INTERVIEW_STORIES_RECORD] as const;
/** Old interview files read once to start the list (never written again). */
const OLD_VOICE = "profile/interview_voice.md";
const OLD_MEMORY_INDEX = "debrief/interview-memory/role-index.json";

const file = (workspace: string, path: string) => assertInsideWorkspace(workspace, workspaceFile(workspace, path));
const read = (workspace: string, path: string) => readTextFile(file(workspace, path)).catch(() => null);
const sha = (value: string | null) => (value === null ? null : createHash("sha256").update(value).digest("hex"));
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").split("-").slice(0, 6).join("-");
const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export type InterviewUpdate = { id: string; source: string; at: string; summary: string; before: Record<string, string | null>; after: Record<string, string | null>; undone: boolean };

/** Starts the list from the old interview files and saves it (called by get-better-read.ts when there is none). */
export async function startGetBetter(workspace: string, now = new Date()): Promise<GetBetter> {
  // Once only: after the first transcript, a missing list means Undo took it back (or there was nothing to keep).
  if ((await readUpdates(workspace)).length) return emptyGetBetter(now);
  const seeded = await seedFromOldFiles(workspace, now);
  if (seeded.items.length || seeded.keepDoing.length || seeded.questions.length) await writeJsonAtomic(file(workspace, GET_BETTER_PATH), seeded);
  return seeded;
}

/** A prompt without a question mark still asks for an answer ("Tell me about yourself", "Walk me through…"). */
const PROMPT = /^(?:tell me|walk me|walk through|talk (?:me )?through|describe|explain|give (?:me )?an example|pick one|share)\b/i;
/** Question lines from an old role memory file: "- Why this company? (4 of 8). Lesson: …" → the question and its count. */
export function oldMemoryQuestions(markdown: string): Array<{ question: string; times: number }> {
  const out: Array<{ question: string; times: number }> = [];
  for (const line of markdown.replaceAll("\r\n", "\n").split("\n")) {
    if (!/^\s*[-*]\s+/.test(line)) continue;
    const text = line.replace(/^\s*[-*]\s+/, "").replace(/\s+/g, " ").trim();
    if (/^(?:logistics|lesson|tip|recruiter tip)\b/i.test(text) || !(text.includes("?") || PROMPT.test(text))) continue;
    const count = /\((\d+)\s+of\s+\d+\)/.exec(text);
    let question = text.replace(/\.?\s+(?:Lesson|Tip|Recruiter tip)\s*:.*$/i, "").replace(/\s*\((?:\d+\s+of\s+\d+|\d+\s+compan(?:y|ies)|[A-Z][^()]*)\)\.?/g, "").trim();
    const last = question.lastIndexOf("?");
    if (last > 0 && !PROMPT.test(question)) question = question.slice(0, last + 1);
    if (question.length >= 8) out.push({ question, times: count ? Number(count[1]) : 1 });
  }
  return out;
}

async function seedFromOldFiles(workspace: string, now: Date): Promise<GetBetter> {
  const voice = parseInterviewVoice((await read(workspace, OLD_VOICE)) ?? "");
  const index = await readJson<{ roles?: Array<{ path?: string }> }>(file(workspace, OLD_MEMORY_INDEX)).catch(() => null);
  const memory = await Promise.all((index?.roles ?? []).flatMap((role) => (typeof role.path === "string" && role.path.startsWith("debrief/interview-memory/") ? [read(workspace, role.path)] : [])));
  // Loaded on demand: the reviews belong to features an edition may not have (src/shared/edition.ts).
  const { allDebriefReviews } = await import("./debrief-review.js");
  const { readReviews } = await import("./mock-review.js");
  // Only reviews from before Get better: a newer one already fed the list, and one undone must not come back.
  const debriefs = (await allDebriefReviews(workspace)).flatMap((review) => (review.overall && !review.update ? [{ ...review, overall: review.overall }] : []));
  const reviews = [
    ...(await readReviews(workspace)).flatMap((review) => (review.update ? [] : [{ overall: review.overall, answers: review.answers, reviewedAt: review.reviewedAt, day: localDay(parseDay(review.reviewedAt)) }])),
    // Asked on the day of the interview, not the day it was read (#730).
    ...await Promise.all(debriefs.map(async (review) => ({ overall: review.overall, answers: review.answers, reviewedAt: review.reviewedAt, day: await recordingDate(workspace, review.path, review.reviewedAt) }))),
  ];
  const asked = [
    ...memory.flatMap((text) => oldMemoryQuestions(text ?? "").map((entry) => ({ ...entry, lastAsked: null }))),
    ...reviews.flatMap((review) => review.answers.map((answer) => ({ question: answer.question, times: 1, lastAsked: review.day }))),
  ];
  if (!voice.phrases.length && !voice.deliveryFixes.length && !reviews.length && !asked.length) return emptyGetBetter(now);
  return seedGetBetter({ fixes: previousFocus(reviews), deliveryFixes: voice.deliveryFixes, phrases: voice.phrases, structure: voice.structure, questions: asked }, now);
}

/** A row of the interview stories record, with its table line as written. */
function interviewRows(markdown: string) {
  return markdown.split("\n").filter((line) => /^\|\s*context:/.test(line)).map((raw) => {
    const cells = raw.split("|").map((cell) => cell.trim());
    return { raw, id: cells[1]!, year: cells[2]!, project: cells[3]!, claim: cells[4]!, scope: cells[5]!, publicUse: cells[8] || "eligible" };
  });
}
/** The interview stories record's rows, for Agy to update or drop. */
export async function interviewFacts(workspace: string): Promise<Array<{ id: string; claim: string }>> {
  return interviewRows((await read(workspace, INTERVIEW_STORIES_RECORD)) ?? "").map((row) => ({ id: row.id, claim: row.claim }));
}
/** Two facts this alike are the same fact. */
const SAME_FACT_AT = 0.5;

/**
 * Facts said in an interview or a mock, in the candidate's words. A fact the record already has updates that row (a
 * fuller claim, the new quote in its scope); one that adds nothing changes nothing; a new one is added.
 */
export async function fileFacts(workspace: string, facts: Array<{ kind: string; fact: string; quote: string }>, source: { path: string; date: string; what: string }, now = new Date()): Promise<{ added: number; updated: number }> {
  let added = 0;
  let updated = 0;
  if (!facts.length) return { added, updated };
  await ensureInterviewStoriesRecord(workspace);
  const locator = `${source.what} ${source.date} (${source.path})`;
  for (const fact of facts) {
    const twin = interviewRows((await read(workspace, INTERVIEW_STORIES_RECORD)) ?? "").find((row) => questionSimilarity(row.claim, fact.fact) >= SAME_FACT_AT);
    if (twin) {
      const known = plain(`${twin.claim} ${twin.scope}`);
      const fuller = fact.fact.length > twin.claim.length;
      if (!fuller && !namedTerms(fact.fact).some((term) => !known.includes(plain(term)))) continue;
      if (await writeRecordRow(workspace, INTERVIEW_STORIES_RECORD, "update", { evidenceId: twin.id, year: twin.year, project: twin.project, claim: fuller ? fact.fact : twin.claim, scope: `${twin.scope}; also said: "${fact.quote}"`, locator, publicUse: twin.publicUse }, now)) updated += 1;
      continue;
    }
    const year = /\b(?:19|20)\d{2}\b/.exec(fact.quote)?.[0] ?? source.date.slice(0, 4);
    if (await writeRecordRow(workspace, INTERVIEW_STORIES_RECORD, "add", { evidenceId: `context:interview-stories:${slug(fact.fact) || "fact"}`, year, project: fact.kind, claim: fact.fact, scope: `As said in an interview: "${fact.quote}"`, locator, publicUse: "eligible" }, now)) added += 1;
  }
  return { added, updated };
}

/** What a recording says about itself, its day included (#730: src/shared/recording-facts.ts), with its text and the day
 * the app gave it before it read that: the one in its name, else the day it was added. Null when the file is gone. */
export async function factsOfRecording(workspace: string, path: string): Promise<(RecordingFacts & { text: string; dayBefore: string }) | null> {
  const full = file(workspace, path);
  const [text, info] = await Promise.all([readFile(full, "utf8").catch(() => null), stat(full).catch(() => null)]);
  if (text === null || !info) return null;
  const added = new Date(info.birthtimeMs > 0 ? Math.min(info.birthtimeMs, info.mtimeMs) : info.mtimeMs);
  const { company: _company, ...facts } = recordingFacts({ path, text, added, latest: new Date(Math.max(info.birthtimeMs, info.mtimeMs)) });
  const dayBefore = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(path.split("/").pop() ?? "")?.[1] ?? localDay(info.birthtimeMs > 0 ? info.birthtime : info.mtime);
  return { ...facts, text, dayBefore };
}
/** When a recording was made: the day its text or its name says, else when the file was added, else the fallback. */
export async function recordingDate(workspace: string, path: string, fallback: string): Promise<string> {
  return (await factsOfRecording(workspace, path))?.date ?? recordingFacts({ path, text: "", added: parseDay(fallback) }).date;
}

export type TranscriptChanges = {
  /** The transcript or notes, for the checks (a new moment or phrase must be its words). */
  text: string;
  source: { path: string; label: string; date: string; what: "Interview debrief" | "Mock interview" };
  coaching: CoachingReply | null;
  /** The coaching item IDs Agy was shown (items added since by another review are kept). */
  shown: string[];
  questions: string[];
  facts: Array<{ kind: string; fact: string; quote: string }>;
  /** Interview stories rows Agy says are wrong or no longer worth keeping. Rows a story stands on are kept. */
  dropFacts: string[];
  stories: StoryProposal[];
  storyUpdates: Array<{ story: Pick<Story, "id">; proposal: StoryProposal }>;
};

export async function readUpdates(workspace: string): Promise<InterviewUpdate[]> {
  const value = await readJson<{ updates?: InterviewUpdate[] }>(file(workspace, UPDATES)).catch(() => null);
  return Array.isArray(value?.updates) ? value.updates : [];
}

/** Writes what one transcript changes, after copying the files it may change. Returns the update's ID and summary. */
export async function applyTranscript(workspace: string, changes: TranscriptChanges, now = new Date()): Promise<{ id: string; summary: string; refused: string[] }> {
  // One transcript at a time: a mock and a recording read together never write over each other.
  return withWriteLock(FILES_LOCK, () => apply(workspace, changes, now));
}
async function apply(workspace: string, changes: TranscriptChanges, now: Date): Promise<{ id: string; summary: string; refused: string[] }> {
  // The list (coaching, keep doing, questions), started from older files first, so Undo never takes that start back.
  const current = await getBetter(workspace, now);
  const before = Object.fromEntries(await Promise.all(FILES.map(async (path) => [path, await read(workspace, path)] as const)));
  const coached = applyCoaching(current, changes.coaching, { text: changes.text, from: changes.source.label, date: changes.source.date, shown: changes.shown });
  const asked = mergeQuestions(coached.file.questions, changes.questions, changes.source.date);
  const list: GetBetter = { ...coached.file, questions: asked.questions, updatedAt: now.toISOString() };
  if (JSON.stringify({ ...list, updatedAt: "" }) !== JSON.stringify({ ...current, updatedAt: "" })) await writeJsonAtomic(file(workspace, GET_BETTER_PATH), list);
  // Stories: new ones join the bank; one told again gets what this telling adds.
  let storiesAdded = 0;
  let storiesUpdated = 0;
  for (const story of changes.stories) { await addStoryToBank(workspace, story, { path: changes.source.path, date: changes.source.date }, now); storiesAdded += 1; }
  for (const { story, proposal } of changes.storyUpdates) if (await addCuesToStory(workspace, story.id, [proposal.situation, proposal.did, ...(proposal.result ? [proposal.result] : [])], now)) storiesUpdated += 1;
  // Facts: added or updated, then the ones Agy dropped (never a row a story stands on).
  const facts = await fileFacts(workspace, changes.facts, { path: changes.source.path, date: changes.source.date, what: changes.source.what }, now);
  const backing = new Set(parseStoryBank((await read(workspace, STORY_BANK_FILE)) ?? "").flatMap((story) => story.evidenceIds.map((id) => id.toLowerCase())));
  const rows = new Set(interviewRows((await read(workspace, INTERVIEW_STORIES_RECORD)) ?? "").map((row) => row.id.toLowerCase()));
  let factsDropped = 0;
  for (const id of changes.dropFacts) {
    if (!rows.has(id.toLowerCase()) || backing.has(id.toLowerCase())) continue;
    if (await writeRecordRow(workspace, INTERVIEW_STORIES_RECORD, "remove", { evidenceId: id, year: "", project: "", claim: "", scope: "", locator: "", publicUse: "" }, now).catch(() => null)) factsDropped += 1;
  }
  const summary = updateSummary({
    coaching: coached, facts: { ...facts, dropped: factsDropped }, stories: { added: storiesAdded, updated: storiesUpdated }, questions: { added: asked.added, again: asked.again },
  });
  const after = Object.fromEntries(await Promise.all(FILES.map(async (path) => [path, sha(await read(workspace, path))] as const)));
  const update: InterviewUpdate = { id: `${now.getTime().toString(36)}-${slug(changes.source.path.split("/").pop() ?? "")}`, source: changes.source.path, at: now.toISOString(), summary, before, after, undone: false };
  await writeJsonAtomic(file(workspace, UPDATES), { updates: [update, ...(await readUpdates(workspace))].slice(0, KEEP_UPDATES) });
  return { id: update.id, summary, refused: coached.refused };
}

/** Undo: the files back as they were before that transcript, unless a later one changed them since. */
export async function undoTranscript(workspace: string, id: string, now = new Date()): Promise<void> {
  return withWriteLock(FILES_LOCK, () => undo(workspace, id, now));
}
async function undo(workspace: string, id: string, now: Date): Promise<void> {
  const updates = await readUpdates(workspace);
  const update = updates.find((entry) => entry.id === id);
  if (!update || update.undone) throw new Error("That was already undone.");
  for (const path of FILES) {
    if (sha(await read(workspace, path)) !== update.after[path]) throw new Error("A later interview changed these files since. Undo that one first.");
  }
  await withWriteLock(CAREER_LOCK, async () => {
    for (const path of FILES) {
      const was = update.before[path] ?? null;
      if (was === (await read(workspace, path))) continue;
      await backupContentFile(workspace, path, now);
      if (was === null) await rm(file(workspace, path), { force: true });
      else await writeTextAtomic(file(workspace, path), was);
    }
  });
  await writeJsonAtomic(file(workspace, UPDATES), { updates: updates.map((entry) => (entry.id === id ? { ...entry, undone: true } : entry)) });
}

/** Whether Undo can still take a transcript's changes back (nothing since changed the same files). */
export async function canUndo(workspace: string, id: string): Promise<boolean> {
  const update = (await readUpdates(workspace)).find((entry) => entry.id === id);
  if (!update || update.undone) return false;
  for (const path of FILES) if (sha(await read(workspace, path)) !== update.after[path]) return false;
  return true;
}
