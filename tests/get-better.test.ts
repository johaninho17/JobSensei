// U204: every recorded interview and mock feeds one Get better list (what to do better, how, the moment that shows
// it), the questions interviewers ask, and the candidate's interview facts; Undo puts a whole transcript back.
// Fictional candidate (Alex Morgan) and company (Northstar Labs).
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyTranscript, undoTranscript, type TranscriptChanges } from "../electron/get-better";
import { getBetter, readGetBetter } from "../electron/get-better-read";
import { readDebriefReview, reviewDebrief, undoRecording } from "../electron/debrief-review";
import { applyCoaching, emptyGetBetter, mergeQuestions, seedGetBetter, spokenPhrases, type GetBetter } from "../src/shared/get-better";

const made: string[] = [];
afterEach(async () => { await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });

const SAID = "Honestly, the way I think about it is I start with the logs and then reproduce it with the customer.";
const TRANSCRIPT = `Interviewer: Walk me through how you would debug a failing webhook integration.\nAlex: ${SAID}\nInterviewer: Tell me about a time you pushed back on a customer.\nAlex: Sorry, that's a long story, sorry. I wrote SQL queries to find failed webhook retries.\n`;
const STORIES_RECORD = "context/structured/interview-stories.md";

async function workspace(files: Record<string, string> = {}) {
  const root = await mkdtemp(join(tmpdir(), "sensei-better-")); made.push(root);
  const write = async (path: string, content: string) => { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), content); };
  await write("debrief/northstar-hiring-manager.md", TRANSCRIPT);
  for (const [path, content] of Object.entries(files)) await write(path, content);
  return { root, write, read: (path: string) => readFile(join(root, path), "utf8") };
}

const listWith = (items: GetBetter["items"]): GetBetter => ({ ...emptyGetBetter(new Date("2026-12-01T00:00:00Z")), items });
const item = (id: string, better: string, status: "new" | "improving" | "done" = "new") => ({ id, better, how: "One line.", moment: null, status, firstSeen: "2026-11-01", lastSeen: "2026-11-01" });

describe("the coaching list (applyCoaching)", () => {
  const source = { text: TRANSCRIPT, from: "Northstar · Hiring manager", date: "2026-12-17" };

  it("keeps an item's ID and first-seen date, drops one Agy left out, and keeps one added since it read the list", () => {
    const file = listWith([item("c1", "Lead with the result"), item("c2", "Slow down"), item("c3", "Name the customer's goal")]);
    const reply = { items: [{ id: "c1", better: "Lead with the result, then the steps", how: "Say the outcome first.", quote: "I start with the logs", status: "improving" as const }], keepDoing: [] };
    const result = applyCoaching(file, reply, { ...source, shown: ["c1", "c2"] });
    expect(result.file.items.map((entry) => entry.id)).toEqual(["c1", "c3"]);
    expect(result.file.items[0]).toMatchObject({ better: "Lead with the result, then the steps", status: "improving", firstSeen: "2026-11-01", lastSeen: "2026-12-17", moment: { quote: "I start with the logs", from: "Northstar · Hiring manager", date: "2026-12-17" } });
    expect(result.dropped).toBe(1);
  });

  it("refuses a new item whose quote isn't in the transcript (T1), and takes one whose quote is", () => {
    const reply = { items: [
      { id: null, better: "Stop apologizing", how: "End on the result.", quote: "Sorry, that's a long story, sorry.", status: "new" as const },
      { id: null, better: "Cut filler", how: "Pause instead.", quote: "um, like, you know, basically", status: "new" as const },
    ], keepDoing: [] };
    const result = applyCoaching(emptyGetBetter(), reply, source);
    expect(result.file.items.map((entry) => entry.better)).toEqual(["Stop apologizing"]);
    expect(result.refused).toHaveLength(1);
  });

  it("keeps a phrase only when the candidate said it, and letters read the phrases", () => {
    const reply = { items: [], keepDoing: [
      { line: "the way I think about it is", phrase: true, quote: SAID },
      { line: "to be perfectly candid", phrase: true, quote: "to be perfectly candid" },
      { line: "Starts from the logs", phrase: false, quote: "" },
    ] };
    const result = applyCoaching(emptyGetBetter(), reply, source);
    expect(spokenPhrases(result.file)).toEqual(["the way I think about it is"]);
    expect(result.file.keepDoing.map((entry) => entry.line)).toContain("Starts from the logs");
  });
});

describe("questions you get asked (mergeQuestions)", () => {
  it("counts a question asked again in other words, and sorts the most asked first", () => {
    const first = mergeQuestions([], ["Why are you leaving your current job?", "Walk me through your resume."], "2026-12-01");
    const second = mergeQuestions(first.questions, ["Why are you leaving your current role?"], "2026-12-17");
    expect(second).toMatchObject({ added: 0, again: 1 });
    expect(second.questions[0]).toMatchObject({ times: 2, lastAsked: "2026-12-17" });
    expect(second.questions).toHaveLength(2);
  });
});

const changes = (overrides: Partial<TranscriptChanges> = {}): TranscriptChanges => ({
  text: TRANSCRIPT,
  source: { path: "debrief/northstar-hiring-manager.md", label: "Northstar · Hiring manager", date: "2026-12-17", what: "Interview debrief" },
  coaching: { items: [{ id: null, better: "Stop apologizing", how: "End on the result.", quote: "Sorry, that's a long story", status: "new" }], keepDoing: [] },
  shown: [],
  questions: ["Walk me through how you would debug a failing webhook integration."],
  facts: [{ kind: "skill", fact: "Wrote SQL queries to find failed webhook retries.", quote: "I wrote SQL queries to find failed webhook retries." }],
  dropFacts: [],
  stories: [],
  storyUpdates: [],
  ...overrides,
});

describe("one transcript's changes (applyTranscript, undoTranscript)", () => {
  it("writes the list, the questions, and the fact; Undo puts every file back exactly", async () => {
    const { root, read } = await workspace();
    const applied = await applyTranscript(root, changes(), new Date("2026-12-17T10:00:00Z"));
    expect(applied.summary).toBe("Get better: 1 new · Facts: 1 added · Questions: 1 new");
    const list = (await readGetBetter(root))!;
    expect(list.items.map((entry) => entry.better)).toEqual(["Stop apologizing"]);
    expect(list.questions.map((entry) => entry.question)).toEqual(["Walk me through how you would debug a failing webhook integration."]);
    expect(await read(STORIES_RECORD)).toContain("Wrote SQL queries to find failed webhook retries.");
    await undoTranscript(root, applied.id);
    expect(await readGetBetter(root)).toBeNull();
    await expect(read(STORIES_RECORD)).rejects.toThrow();
  });

  it("refuses Undo after a later transcript changed the same files, and allows it once that one is undone", async () => {
    const { root } = await workspace();
    const first = await applyTranscript(root, changes(), new Date("2026-12-17T10:00:00Z"));
    const second = await applyTranscript(root, changes({ source: { path: "debrief/mocks/mock-1.md", label: "Mock · Recruiter", date: "2026-12-18", what: "Mock interview" }, questions: [], facts: [], coaching: { items: [{ id: "c1", better: "Stop apologizing", how: "End on the result.", quote: "", status: "improving" }], keepDoing: [] }, shown: ["c1"] }), new Date("2026-12-18T10:00:00Z"));
    // A recording and a mock feed the same list.
    expect((await readGetBetter(root))!.items).toMatchObject([{ id: "c1", status: "improving" }]);
    await expect(undoTranscript(root, first.id)).rejects.toThrow("Undo that one first");
    await undoTranscript(root, second.id);
    await undoTranscript(root, first.id);
    expect(await readGetBetter(root)).toBeNull();
  });

  it("drops an interview fact Agy names, but never one a story in the bank stands on", async () => {
    const { root, read } = await workspace();
    const facts = [
      { kind: "skill", fact: "Wrote SQL queries to find failed webhook retries.", quote: "I wrote SQL queries to find failed webhook retries." },
      { kind: "skill", fact: "Starts debugging from the logs, then reproduces it with the customer.", quote: "I start with the logs and then reproduce it with the customer." },
    ];
    await applyTranscript(root, changes({ facts, coaching: null, questions: [] }));
    const rows = [...(await read(STORIES_RECORD)).matchAll(/\| (context:interview-stories:[a-z0-9-]+) \|/g)].map((match) => match[1]!);
    expect(rows).toHaveLength(2);
    const [kept, dropped] = rows;
    await mkdir(join(root, "profile"), { recursive: true });
    await writeFile(join(root, "profile/story_bank.md"), `# Story bank\n\n## S1 · Retries\n- Themes: depth\n- Evidence: ${kept}\n- Cues: logs first\n- Framing limit: as told\n`);
    await applyTranscript(root, changes({ facts: [], coaching: null, questions: [], dropFacts: [kept!, dropped!] }));
    const after = await read(STORIES_RECORD);
    expect(after).toContain(kept);
    expect(after).not.toContain(dropped);
  });
});

describe("a recording read by Agy (reviewDebrief)", () => {
  const overall = { verdict: "borderline", verdictReason: "Clear.", topFixes: ["State the result"], etiquette: [] };
  const reply = {
    kind: "interview", kindReason: "Turns.", answers: [], overall, evidenceProposals: [], storyProposals: [], dropFacts: [],
    coaching: { items: [{ id: null, better: "Stop apologizing", how: "End on the result.", quote: "Sorry, that's a long story", status: "new" }], keepDoing: [] },
    questions: ["Tell me about a time you pushed back on a customer."],
  };
  const runner = (seen: string[]) => async (prompt: string) => { seen.push(prompt); return { response: JSON.stringify(reply) }; };

  it("shows Agy the list with item IDs, writes no role memory or interview voice, and Undo takes it back", async () => {
    const { root } = await workspace();
    const prompts: string[] = [];
    const review = await reviewDebrief(root, "debrief/northstar-hiring-manager.md", {}, runner(prompts) as never, new Date("2026-12-17T10:00:00Z"));
    expect(prompts[0]).toContain("jobsensei-get-better.md");
    expect(prompts[0]).toContain("\"getBetter\"");
    expect(review.update?.summary).toBeTruthy();
    expect((await getBetter(root)).questions.map((entry) => entry.question)).toEqual(["Tell me about a time you pushed back on a customer."]);
    await expect(readFile(join(root, "profile/interview_voice.md"), "utf8")).rejects.toThrow();
    await expect(readFile(join(root, "debrief/interview-memory/role-index.json"), "utf8")).rejects.toThrow();
    await undoRecording(root, "debrief/northstar-hiring-manager.md");
    expect(await readGetBetter(root)).toBeNull();
    // The undone review's fixes don't come back through the start-from-older-files step.
    expect((await getBetter(root)).items).toEqual([]);
    expect((await readDebriefReview(root, "debrief/northstar-hiring-manager.md"))!.update!.undone).toBe(true);
    await expect(undoRecording(root, "debrief/northstar-hiring-manager.md")).rejects.toThrow();
  });
});

describe("starting the list from older files (no Agy)", () => {
  it("turns the old voice file's fixes and phrases, and role memory questions, into the list", async () => {
    const { root } = await workspace({
      "profile/interview_voice.md": "# Interview voice\n\n## Phrases I use\n- the short version is\n\n## How I structure answers\n- Context, then what I owned\n\n## Delivery fixes\n- Shorter openers — Now: long setup — Aim: one sentence\n",
      "debrief/interview-memory/role-index.json": JSON.stringify({ roles: [{ family: "solutions engineer", path: "debrief/interview-memory/se.md" }] }),
      "debrief/interview-memory/se.md": "# Solutions engineer\n\n## Recruiter screen\n- Why are you leaving your current job? (Northstar, 2026-11-02)\n",
    });
    const list = await getBetter(root, new Date("2026-12-17T10:00:00Z"));
    expect(list.items.map((entry) => entry.better)).toEqual(["Shorter openers"]);
    expect(spokenPhrases(list)).toEqual(["the short version is"]);
    expect(list.keepDoing.map((entry) => entry.line)).toContain("Context, then what I owned");
    expect(list.questions.map((entry) => entry.question)).toEqual(["Why are you leaving your current job?"]);
    // Saved once, so the next read doesn't start it again.
    expect(await readGetBetter(root)).toEqual(list);
    // A transcript read after it, then undone, leaves the started list as it was.
    const applied = await applyTranscript(root, changes(), new Date("2026-12-18T10:00:00Z"));
    expect((await readGetBetter(root))!.items).toHaveLength(2);
    await undoTranscript(root, applied.id);
    expect(await readGetBetter(root)).toEqual(list);
  });
});

describe("older fixes read as what to do better and how", () => {
  it("splits a long fix at its dash, keeps a number range whole, takes an old delivery fix's aim, and merges near-duplicates", () => {
    const list = seedGetBetter({
      fixes: [
        "Cut self-undermining framing—never say the project went badly because you didn't try.",
        "Cut self-undermining asides: stop saying you moved away from hands-on work.",
        "Answer the exact question in under 60–90 seconds and cover both parts—don't drop the second one.",
      ],
      deliveryFixes: ["Shorter openers — Now: long setup — Aim: one sentence, then the example — Status (2026-10-24): not started"],
      phrases: [], structure: [], questions: [],
    });
    expect(list.items.map(({ better, how }) => ({ better, how }))).toEqual([
      { better: "Cut self-undermining framing", how: "Never say the project went badly because you didn't try." },
      { better: "Answer the exact question in under 60–90 seconds and cover both parts", how: "Don't drop the second one." },
      { better: "Shorter openers", how: "One sentence, then the example" },
    ]);
  });
});
