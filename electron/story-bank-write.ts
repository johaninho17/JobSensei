// Stories accepted from an interview review join the story bank (U174): the app writes the section (`formatStory`, the
// one writer) with the next free S number, after a content backup, and files a matching row in the interview-stories
// record so the story has evidence. Undo takes both out again. Owner of story-bank writes from the app.
import { stat } from "node:fs/promises";
import { formatStory, nextStoryId, parseStoryBank, type Story } from "../src/shared/story-bank";
import type { StoryProposal } from "../src/shared/mock-review";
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
async function ensureRecord(workspace: string): Promise<void> {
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
  await ensureRecord(workspace);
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
