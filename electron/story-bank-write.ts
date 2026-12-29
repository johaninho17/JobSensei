// Stories accepted from an interview review join the story bank (U174): the app writes the section (`formatStory`, the
// one writer) with the next free S number, after a content backup, and files a matching row in the interview-stories
// record so the story has evidence. Undo takes both out again. Owner of story-bank writes from the app.
import { stat } from "node:fs/promises";
import { editStory, formatStory, nextStoryId, parseStoryBank, type Story, type StoryEdit } from "../src/shared/story-bank";
import { questionSimilarity, type StoryProposal } from "../src/shared/mock-review";
import { RECORD_TABLE_HEADER, writeRecordRow } from "./answer-filing";
import { backupContentFile } from "./content-refresh";
import { readTextFile, writeTextAtomic } from "./persistence";
import { CAREER_LOCK, withWriteLock } from "./write-lock";
import { workspaceFile } from "./workspace";

export const STORY_BANK_FILE = "profile/story_bank.md";
export const INTERVIEW_STORIES_RECORD = "context/structured/interview-stories.md";

const read = (workspace: string, file: string) => readTextFile(workspaceFile(workspace, file)).catch(() => "");
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").split("-").slice(0, 6).join("-") || "story";

/** The interview-stories record, created with the standard table when the candidate has none yet. */
export async function ensureInterviewStoriesRecord(workspace: string): Promise<void> {
  if (await stat(workspaceFile(workspace, INTERVIEW_STORIES_RECORD)).catch(() => null)) return;
  await withWriteLock(CAREER_LOCK, () => writeTextAtomic(workspaceFile(workspace, INTERVIEW_STORIES_RECORD), [
    "# Evidence: Work stories I told in interviews",
    "",
    "- source_role: candidate-statement-in-interview",
    "- source_locator: Stories the candidate accepted from interview reviews",
    "",
    "## Evidence Inventory",
    "",
    ...RECORD_TABLE_HEADER,
    "",
  ].join("\n")));
}

/** The story-bank entry for an accepted proposal (before it has its ID and evidence). */
export function storyFromProposal(proposal: StoryProposal, id: string, evidenceId: string, date: string): Story {
  return {
    id, title: proposal.title, themes: proposal.themes, evidenceIds: [evidenceId],
    cues: [proposal.situation, proposal.did, ...(proposal.result ? [proposal.result] : [])],
    framingLimit: `As told in an interview (${date}); keep to what was said${proposal.result ? "" : "; no result stated"}.`,
    ...(proposal.when ? { when: proposal.when } : {}), shows: proposal.shows,
  };
}

/** Adds an accepted story: an evidence row, then the story-bank section with the next free ID. Returns that ID and the row's ID. */
export async function addStoryToBank(workspace: string, proposal: StoryProposal, source: { path: string; date: string }, now = new Date()): Promise<{ storyId: string; evidenceId: string }> {
  await ensureInterviewStoriesRecord(workspace);
  const year = /\b(?:19|20)\d{2}\b/.exec(proposal.when)?.[0] ?? String(now.getUTCFullYear());
  const evidenceId = await writeRecordRow(workspace, INTERVIEW_STORIES_RECORD, "add", {
    evidenceId: `context:interview-stories:${slug(proposal.title)}`, year, project: proposal.title,
    claim: [proposal.did, proposal.result].filter(Boolean).join(" "), scope: `As told in an interview: ${proposal.situation}`,
    locator: `Interview debrief ${source.date} (${source.path})`, publicUse: "eligible",
  }, now);
  if (!evidenceId) throw new Error("Couldn't file the story's evidence row.");
  return withWriteLock(CAREER_LOCK, async () => {
    const bank = await read(workspace, STORY_BANK_FILE);
    await backupContentFile(workspace, STORY_BANK_FILE, now);
    const storyId = nextStoryId(parseStoryBank(bank));
    const head = bank.trim() ? bank.replace(/\s*$/, "") : "# Story Bank";
    await writeTextAtomic(workspaceFile(workspace, STORY_BANK_FILE), `${head}\n\n${formatStory(storyFromProposal(proposal, storyId, evidenceId, source.date))}\n`);
    return { storyId, evidenceId };
  });
}

/** Undo: takes the story's section out of the bank (after a backup) and its evidence row out of the record. */
export async function removeStoryFromBank(workspace: string, storyId: string, evidenceId: string | null, now = new Date()): Promise<void> {
  await withWriteLock(CAREER_LOCK, async () => {
    const bank = await read(workspace, STORY_BANK_FILE);
    const blocks = bank.replaceAll("\r\n", "\n").split(/\n(?=##\s+S\d+\b)/);
    const kept = blocks.filter((block) => !new RegExp(`^##\\s+${storyId}\\b`).test(block));
    if (kept.length === blocks.length) return;
    await backupContentFile(workspace, STORY_BANK_FILE, now);
    await writeTextAtomic(workspaceFile(workspace, STORY_BANK_FILE), `${kept.map((block) => block.replace(/\s*$/, "")).join("\n\n")}\n`);
  });
  if (evidenceId) await writeRecordRow(workspace, INTERVIEW_STORIES_RECORD, "remove", { evidenceId, year: "", project: "", claim: "", scope: "", locator: "", publicUse: "" }, now).catch(() => null);
}

/** The story bank as it is on disk; empty when there is none yet. */
export const readStoryBank = read;

/**
 * One story changed by the person on the Story bank page. `expected` is the file they were shown: when it changed since
 * (a recording was read, another editor saved), nothing is written.
 */
export async function saveStoryEdit(workspace: string, storyId: string, edit: StoryEdit, expected: string, now = new Date()): Promise<string> {
  return withWriteLock(CAREER_LOCK, async () => {
    const bank = await readTextFile(workspaceFile(workspace, STORY_BANK_FILE)).catch(() => null);
    if (bank === null) throw new Error("The story bank file isn't there any more. Nothing was saved.");
    if (bank !== expected) throw new Error("The story bank changed on disk since you opened it. Nothing was saved.");
    const next = editStory(bank, storyId, edit);
    if (next === bank) return bank;
    await backupContentFile(workspace, STORY_BANK_FILE, now);
    await writeTextAtomic(workspaceFile(workspace, STORY_BANK_FILE), next);
    return next;
  });
}

/** Most cues a story keeps: a story told again adds what is new until then (U203). */
export const STORY_CUE_CAP = 6;

/**
 * A story told again (U203): the cues this telling adds that the story doesn't have yet join its Cues line, in place, so
 * nothing else the candidate wrote in the story changes. Returns the old and new Cues line for Undo, or null when the
 * telling added nothing.
 */
export async function addCuesToStory(workspace: string, storyId: string, cues: string[], now = new Date()): Promise<{ before: string; after: string } | null> {
  return withWriteLock(CAREER_LOCK, async () => {
    const bank = await read(workspace, STORY_BANK_FILE);
    const story = parseStoryBank(bank).find((item) => item.id === storyId);
    if (!story) return null;
    const fresh = cues.map((cue) => cue.replace(/\s+/g, " ").trim()).filter((cue) => cue && !story.cues.some((old) => questionSimilarity(old, cue) >= 0.5));
    const room = STORY_CUE_CAP - story.cues.length;
    if (!fresh.length || room <= 0) return null;
    const lines = bank.replaceAll("\r\n", "\n").split("\n");
    const start = lines.findIndex((line) => new RegExp(`^##\\s+${storyId}\\b`).test(line));
    const end = lines.findIndex((line, index) => index > start && /^##\s/.test(line));
    const at = lines.findIndex((line, index) => index > start && (end < 0 || index < end) && /^\s*[-*]\s+\*{0,2}Cues\*{0,2}\s*:/i.test(line));
    if (at < 0) return null;
    const before = lines[at]!;
    const after = `${before.replace(/\s*$/, "")} · ${fresh.slice(0, room).join(" · ")}`;
    lines[at] = after;
    await backupContentFile(workspace, STORY_BANK_FILE, now);
    await writeTextAtomic(workspaceFile(workspace, STORY_BANK_FILE), lines.join("\n"));
    return { before, after };
  });
}

/** Undo for `addCuesToStory`: the story's Cues line back as it was. */
export async function restoreStoryCues(workspace: string, after: string, before: string, now = new Date()): Promise<void> {
  await withWriteLock(CAREER_LOCK, async () => {
    const bank = await read(workspace, STORY_BANK_FILE);
    if (!bank.includes(after)) return;
    await backupContentFile(workspace, STORY_BANK_FILE, now);
    await writeTextAtomic(workspaceFile(workspace, STORY_BANK_FILE), bank.replace(after, before));
  });
}

