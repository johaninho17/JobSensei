// #558 (U203, U204): a recording in debrief/ is read and filed with no click, through the same reader the app runs
// (`createRecordingReader`), with a fake Agy reply. Fictional candidate (Alex Morgan) and company (Northstar Labs).
import { cp, mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRecordingReader } from "../electron/review-queue";
import { draftRunning } from "../electron/run-status";
import { readDebriefReview, undoRecording } from "../electron/debrief-review";
import { readGetBetter } from "../electron/get-better-read";
import { parseStoryBank } from "../src/shared/story-bank";

const made: string[] = [];
afterEach(async () => { await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });

const JOB = "northstar-labs-support-engineer";
// An older recording: its name and its file dates are from 2024, long before reading became automatic.
const RECORDING = `debrief/${JOB}-hiring-manager-2024-03-04.md`;
const STORY = ["Our webhook retries were failing silently for a week.", "I wrote SQL queries to find every failed retry and built a dashboard the team checked each morning.", "After that we caught failures within an hour."];
const PHRASE = "the way I think about it is I start with the logs";
const SMALL_TALK = Array.from({ length: 40 }, (_, index) => `Interviewer: Next question, number ${index + 1}, about how you work with the support team day to day.\nAlex: I keep notes for the team and share what I learn from each customer ticket so the next person starts ahead.`).join("\n");
const TRANSCRIPT = `Interviewer: Walk me through how you would debug a failing webhook integration.\nAlex: Honestly, ${PHRASE} and then reproduce it with the customer.\nInterviewer: Tell me about a problem you fixed for good.\nAlex: Sorry, that's a long story, sorry. ${STORY.join(" ")}\n${SMALL_TALK}\n`;
const NINE = Array.from({ length: 9 }, (_, index) => `## S${index + 1} · Story ${index + 1}\n- Themes: ownership\n- Evidence: context:work:s${index + 1}\n- Cues: cue ${index + 1}\n- Framing limit: as told\n`).join("\n");
const BANK = `# Story Bank\n\n${NINE}`;

const reply = {
  kind: "interview", kindReason: "Two speakers taking turns.", answers: [],
  overall: { verdict: "borderline", verdictReason: "Clear.", topFixes: ["State the result first"], etiquette: [] },
  evidenceProposals: [
    { id: "e1", kind: "skill", fact: "Wrote SQL queries to find failed webhook retries.", quote: "I wrote SQL queries to find every failed retry" },
    // Not in the file: never filed.
    { id: "e2", kind: "tool", fact: "Ran Kafka clusters in production.", quote: "I ran our Kafka clusters in production for two years" },
  ],
  storyProposals: [
    { id: "st-1", title: "Silent webhook failures", when: "2023", situation: STORY[0], did: STORY[1], result: "Failures were caught within an hour.", shows: "I find the cause, then make it visible to the team.", themes: ["ownership"], quotes: STORY },
    // Its quotes aren't in the file: never filed.
    { id: "st-2", title: "Migrated the billing system", when: "2022", situation: "Billing ran on an old server.", did: "I moved billing to a new platform over a weekend.", result: "No downtime.", shows: "I take on big moves.", themes: ["delivery"], quotes: ["I moved billing to a new platform over a weekend."] },
  ],
  coaching: {
    items: [
      { id: null, better: "Stop apologizing before a story", how: "Start with the problem.", quote: "Sorry, that's a long story, sorry.", status: "new" },
      // Its moment isn't in the file: never filed.
      { id: null, better: "Cut filler words", how: "Pause instead.", quote: "um, like, you know, basically", status: "new" },
    ],
    keepDoing: [{ line: PHRASE, phrase: true, quote: PHRASE }],
  },
  questions: ["Walk me through how you would debug a failing webhook integration.", "Tell me about a problem you fixed for good."],
  dropFacts: [],
};

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "sensei-auto-")); made.push(root);
  const write = async (path: string, content: string) => { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), content); };
  await write(RECORDING, TRANSCRIPT);
  const old = new Date("2024-03-04T18:00:00Z");
  await utimes(join(root, RECORDING), old, old);
  await write("profile/story_bank.md", BANK);
  // A draft running now (U131): started, not finalized, recent.
  await write(`jobs/${JOB}/.sensei/run_timing.json`, JSON.stringify({ startedAt: new Date().toISOString() }));
  return { root, write, read: (path: string) => readFile(join(root, path), "utf8") };
}

const settle = async (until: () => Promise<boolean>) => { for (let wait = 0; wait < 200 && !await until(); wait += 1) await new Promise((resolve) => setTimeout(resolve, 5)); };
// Every file under the workspace except the recording and the draft's own timing file, with its content.
async function snapshot(root: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name).slice(root.length + 1);
    if (path.endsWith("run_timing.json")) continue;
    out[path] = await readFile(join(root, path), "utf8");
  }
  return out;
}

describe("recordings are read and filed with no click (#558)", () => {
  it("waits for a draft, then reads an older recording, files only what the file says, and Undo restores every file", async () => {
    const { root, write, read } = await workspace();
    const prompts: string[] = [];
    const reader = createRecordingReader({
      workspace: () => root,
      jobNames: async () => ({ [JOB]: "Support Engineer" }),
      runner: async () => async (prompt: string) => { prompts.push(prompt); return { response: JSON.stringify(reply) } as never; },
      draftRunning: (workspace) => draftRunning(workspace),
      failure: (error) => String(error),
      waitMs: 5,
    });
    const before = await snapshot(root);

    // The sweep the app runs on start, on add, and on a change in debrief/: no click.
    await reader.sweep();
    await new Promise((resolve) => setTimeout(resolve, 30));
    // Waiting: queued, or claimed while the queue looks again whether the draft is still running.
    expect(["queued", "reviewing"]).toContain(reader.queue.state(RECORDING));
    expect(prompts).toEqual([]);
    // Nothing is written during a draft (the scan's own ledger aside, which records only what files exist).
    const during = await snapshot(root);
    delete during[".sensei/content-sources.json"];
    expect(during).toEqual(before);

    // The draft finishes: the queue goes on by itself.
    await write(`jobs/${JOB}/.sensei/run_timing.json`, JSON.stringify({ startedAt: new Date(Date.now() - 60_000).toISOString(), finalizedAt: new Date().toISOString() }));
    await settle(async () => (await readDebriefReview(root, RECORDING)) !== null);
    expect(prompts).toHaveLength(1);
    expect(reader.queue.state(RECORDING)).toBeNull();

    // Story bank: the told story joins as S10; the story whose quotes aren't in the file doesn't.
    const bank = parseStoryBank(await read("profile/story_bank.md"));
    expect(bank.map((story) => story.title)).toContain("Silent webhook failures");
    expect(bank.map((story) => story.title)).not.toContain("Migrated the billing system");
    expect(bank.find((story) => story.title === "Silent webhook failures")!.id).toBe("S10");
    // Interview facts (what role memory used to hold): the quoted fact is filed, the unquoted one isn't.
    const facts = await read("context/structured/interview-stories.md");
    expect(facts).toContain("Wrote SQL queries to find failed webhook retries.");
    expect(facts).not.toContain("Kafka");
    // Get better: the questions asked, the habit with its moment, and the candidate's own phrase (the interview voice).
    const list = (await readGetBetter(root))!;
    expect(list.questions.map((entry) => entry.question).sort()).toEqual([...reply.questions].sort());
    expect(list.items.map((entry) => entry.better)).toEqual(["Stop apologizing before a story"]);
    expect(list.items[0]!.moment).toMatchObject({ quote: "Sorry, that's a long story, sorry.", date: "2024-03-04" });
    expect(list.keepDoing).toEqual([{ line: PHRASE, phrase: true }]);
    const review = (await readDebriefReview(root, RECORDING))!;
    expect(review.dropped.length).toBeGreaterThanOrEqual(3);

    // A second sweep doesn't read it again.
    await reader.sweep();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(prompts).toHaveLength(1);

    // Undo puts back what this one recording changed: the story bank exactly, and no list or facts file left.
    await undoRecording(root, RECORDING);
    expect(await read("profile/story_bank.md")).toBe(BANK);
    expect(await readGetBetter(root)).toBeNull();
    await expect(read("context/structured/interview-stories.md")).rejects.toThrow();
    // The undone recording isn't read again on its own.
    await reader.sweep();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(prompts).toHaveLength(1);
  });

  // #575: the check before a reading starts isn't enough; a reading takes over a minute, so a draft can start meanwhile.
  function midRead(root: string, write: (path: string, content: string) => Promise<void>, during: () => Promise<void> = async () => undefined) {
    const prompts: string[] = [];
    const reader = createRecordingReader({
      workspace: () => root,
      jobNames: async () => ({ [JOB]: "Support Engineer" }),
      runner: async () => async (prompt: string) => {
        prompts.push(prompt);
        await write(TIMING, JSON.stringify({ startedAt: new Date().toISOString() }));
        await during();
        return { response: JSON.stringify(reply) } as never;
      },
      draftRunning: (workspace) => draftRunning(workspace),
      failure: (error) => String(error),
      waitMs: 5,
    });
    return { reader, prompts };
  }
  const TIMING = `jobs/${JOB}/.sensei/run_timing.json`;
  const pause = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
  const finished = () => JSON.stringify({ startedAt: new Date(Date.now() - 60_000).toISOString(), finalizedAt: new Date().toISOString() });

  it("a reading that finishes during a draft writes nothing until the draft is done, then files on top of what changed meanwhile", async () => {
    const { root, write, read } = await workspace();
    await write(TIMING, finished());
    const { reader, prompts } = midRead(root, write);
    await reader.sweep();
    await settle(async () => prompts.length === 1);
    await pause();
    expect(await readDebriefReview(root, RECORDING)).toBeNull();
    expect(await read("profile/story_bank.md")).toBe(BANK);
    await expect(read("context/structured/interview-stories.md")).rejects.toThrow();
    // The user adds the same story by hand while the reading waits: it is checked against the bank as it is now.
    await write("profile/story_bank.md", BANK.replace("S9", "S12"));
    await write(TIMING, finished());
    await settle(async () => (await readDebriefReview(root, RECORDING)) !== null);
    expect(prompts).toHaveLength(1);
    expect(await read("context/structured/interview-stories.md")).toContain("Wrote SQL queries to find failed webhook retries.");
    expect(parseStoryBank(await read("profile/story_bank.md")).find((story) => story.title === "Silent webhook failures")!.id).toBe("S13");
  });

  it("a draft that hangs holds the write only until it stops counting as running", async () => {
    const { root, write } = await workspace();
    await write(TIMING, finished());
    // Started almost half an hour ago and never finished: it stops counting as running in a moment.
    const { reader } = midRead(root, write, () => write(TIMING, JSON.stringify({ startedAt: new Date(Date.now() - 30 * 60_000 + 150).toISOString() })));
    await reader.sweep();
    await settle(async () => (await readDebriefReview(root, RECORDING)) !== null);
    expect(await readDebriefReview(root, RECORDING)).not.toBeNull();
  });

  it("closing the app while a write waits loses nothing: the recording is still unread, so the next start reads it", async () => {
    const { root, write } = await workspace();
    await write(TIMING, finished());
    const closed = midRead(root, write);
    await closed.reader.sweep();
    await settle(async () => closed.prompts.length === 1);
    // The next start, with the draft over: a new reader finds the recording by itself.
    const copy = await mkdtemp(join(tmpdir(), "sensei-auto-")); made.push(copy);
    await cp(root, copy, { recursive: true });
    await writeFile(join(copy, TIMING), finished());
    const next = createRecordingReader({ workspace: () => copy, jobNames: async () => ({ [JOB]: "Support Engineer" }), runner: async () => async () => ({ response: JSON.stringify(reply) }) as never, draftRunning: (workspace) => draftRunning(workspace), failure: (error) => String(error), waitMs: 5 });
    await next.sweep();
    await settle(async () => (await readDebriefReview(copy, RECORDING)) !== null);
    expect(await readDebriefReview(copy, RECORDING)).not.toBeNull();
    // Let the first one finish so the test leaves nothing waiting.
    await write(TIMING, finished());
    await settle(async () => (await readDebriefReview(root, RECORDING)) !== null);
  });

  it("a recording deleted while its reading waits files nothing", async () => {
    const { root, write, read } = await workspace();
    await write(TIMING, finished());
    const { reader, prompts } = midRead(root, write);
    await reader.sweep();
    await settle(async () => prompts.length === 1);
    await rm(join(root, RECORDING));
    await write(TIMING, finished());
    await settle(async () => reader.queue.state(RECORDING) === "failed");
    expect(await read("profile/story_bank.md")).toBe(BANK);
  });
});
