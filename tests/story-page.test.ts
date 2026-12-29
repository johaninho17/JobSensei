// Profile → Story bank (#800): a story is changed on its own, and the file keeps every other line. Made-up people only.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { readAnswerBank, updateSavedAnswer } from "../electron/answer-bank";
import { saveStoryEdit } from "../electron/story-bank-write";
import { storyUses } from "../electron/story-usage";
import { RowTable } from "../src/renderer/RowTable";
import { editStory, parseStoryBank, storyBankExtras, type Story, type StoryEdit } from "../src/shared/story-bank";

const BANK = `# Story Bank

My own note about these stories.

## S1 · Handover sheet for allergy notes
- When: 2024
- Themes: ownership, across teams
- Evidence: context:ward:handover
- My mood that day: calm
- Cues: Night shift missed notes; one-page sheet; walked every nurse through it
- Shows: I fix the cause
- Framing limit: No numbers beyond these.
  Said the same in two interviews.

## S2: The delivery that came twice
* **Themes:** conflict
* **Evidence:** context:orbit:twice
* **Cues:** Two vans · one order
* **Framing limit:** As told.

## Ideas
- Ask Robin about the summer party
`;
const edit = (story: Story, over: Partial<StoryEdit> = {}): StoryEdit => ({ title: story.title, when: story.when ?? "", themes: story.themes, cues: story.cues, shows: story.shows ?? "", framingLimit: story.framingLimit, ...over });
const story = (bank: string, id: string) => parseStoryBank(bank).find((item) => item.id === id)!;
const changedLines = (before: string, after: string) => { const old = before.split("\n"); return after.split("\n").filter((line) => !old.includes(line)); };

const made: string[] = [];
afterEach(async () => { await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });
async function workspace(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), "sensei-story-page-")); made.push(root);
  for (const [path, content] of Object.entries(files)) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), content); }
  return root;
}

describe("changing one story", () => {
  it("writes only the changed field's line; lines the app doesn't read stay", () => {
    const next = editStory(BANK, "S1", edit(story(BANK, "S1"), { when: "spring 2024" }));
    expect(changedLines(BANK, next)).toEqual(["- When: spring 2024"]);
    expect(next.split("\n")).toHaveLength(BANK.split("\n").length);
  });
  it("saving a story unchanged changes nothing, whatever its marks", () => {
    for (const id of ["S1", "S2"]) expect(editStory(BANK, id, edit(story(BANK, id)))).toBe(BANK);
  });
  it("keeps the person's own bullet style and adds a missing field in its place", () => {
    const next = editStory(BANK, "S2", edit(story(BANK, "S2"), { title: "The order that came twice", when: "2023", cues: ["Two vans", "one order; one bill"] }));
    expect(changedLines(BANK, next)).toEqual(["## S2 · The order that came twice", "- When: 2023", "* **Cues:** Two vans · one order, one bill"]);
    expect(story(next, "S2")).toMatchObject({ title: "The order that came twice", when: "2023", themes: ["conflict"], cues: ["Two vans", "one order, one bill"], evidenceIds: ["context:orbit:twice"] });
    expect(next.endsWith("## Ideas\n- Ask Robin about the summer party\n")).toBe(true);
  });
  it("an emptied field loses its line, but a story keeps its title and framing limit", () => {
    const next = editStory(BANK, "S1", edit(story(BANK, "S1"), { shows: "", themes: [] }));
    expect(next).toBe(BANK.replace("- Shows: I fix the cause\n", "").replace("- Themes: ownership, across teams\n", ""));
    expect(() => editStory(BANK, "S1", edit(story(BANK, "S1"), { framingLimit: " " }))).toThrow(/framing limit/);
    expect(() => editStory(BANK, "S1", edit(story(BANK, "S1"), { title: "" }))).toThrow(/title/);
  });
  it("keeps Windows line ends and text with dollar signs", () => {
    const windows = BANK.replaceAll("\n", "\r\n");
    const next = editStory(windows, "S1", edit(story(windows, "S1"), { shows: "I saved $& and $1" }));
    expect(next).toBe(windows.replace("- Shows: I fix the cause", () => "- Shows: I saved $& and $1"));
  });
  it("won't guess between two stories with one number", () => {
    expect(() => editStory(`${BANK}\n## S1 · Again\n- Themes: x\n`, "S1", edit(story(BANK, "S1"), { when: "2020" }))).toThrow(/Two stories/);
  });
  it("an empty field is empty, not the next line", () => {
    expect(story("## S1 · A\n- Themes:\n- Framing limit: As told.\n", "S1").themes).toEqual([]);
  });
  it("shows what the file holds beside the fields", () => {
    const extras = storyBankExtras(BANK);
    expect(extras.byStory).toEqual({ S1: "- My mood that day: calm\n  Said the same in two interviews." });
    expect(extras.rest).toContain("My own note about these stories.");
    expect(extras.rest).toContain("- Ask Robin about the summer party");
  });
});

describe("saving to disk", () => {
  it("saves with a backup, and refuses when the file changed since it was shown", async () => {
    const root = await workspace({ "profile/story_bank.md": BANK });
    const file = join(root, "profile/story_bank.md");
    const saved = await saveStoryEdit(root, "S1", edit(story(BANK, "S1"), { when: "2025" }), BANK);
    expect(await readFile(file, "utf8")).toBe(saved);
    await writeFile(file, `${saved}\n## S3 · Added by a recording\n- Themes: x\n`);
    const onDisk = await readFile(file, "utf8");
    await expect(saveStoryEdit(root, "S1", edit(story(saved, "S1"), { when: "2026" }), saved)).rejects.toThrow(/changed on disk/);
    expect(await readFile(file, "utf8")).toBe(onDisk);
  });
  it("a saved answer keeps everything but its text, and a changed one is refused", async () => {
    const answer = { id: "a1", question: "Why do you want to work here?", answer: "Old words.", kind: "motivation", company: "Orbit", jobId: "orbit-nurse", evidenceIds: ["context:a:b"], storyIds: ["S1"], savedAt: "2026-12-01T00:00:00Z" };
    const root = await workspace({ "profile/answer_bank.json": JSON.stringify({ schemaVersion: 1, answers: [answer, { ...answer, id: "a2" }] }) });
    await updateSavedAnswer(root, "a1", "New words.\n", "Old words.");
    expect((await readAnswerBank(root)).answers).toEqual([{ ...answer, answer: "New words." }, { ...answer, id: "a2" }]);
    await expect(updateSavedAnswer(root, "a1", "Other", "Old words.")).rejects.toThrow(/changed/);
    await expect(updateSavedAnswer(root, "a2", "  ", "Old words.")).rejects.toThrow(/empty/);
  });
});

it("knows where a story was used: written answers and prepared rounds, each job once", async () => {
  const root = await workspace({
    "jobs/orbit-nurse/.sensei/application_questions.json": JSON.stringify({ answers: [{ decision: "answer", storyIds: ["S1"] }, { decision: "answer", storyIds: ["S1", "S2"] }, { decision: "skip", storyIds: ["S3"] }] }),
    "jobs/orbit-nurse/interviews/01-recruiter-screen/question_bank.md": "### Question 1: Why?\n- **Proof:** The sheet (S1)\n",
    "profile/answer_bank.json": JSON.stringify({ schemaVersion: 1, answers: [{ id: "a1", question: "Describe a project you are proud of.", answer: "x", kind: "experience", company: "Lumen", jobId: "gone", evidenceIds: [], storyIds: ["S2"], savedAt: "2026-12-01T00:00:00Z" }] }),
  });
  expect(await storyUses(root, { "orbit-nurse": "Orbit, Nurse" })).toEqual({
    S1: [{ kind: "answer", job: "Orbit, Nurse" }, { kind: "prep", job: "Orbit, Nurse" }],
    S2: [{ kind: "answer", job: "Orbit, Nurse" }, { kind: "answer", job: "Lumen" }],
  });
});

it("a table says its column names again where a column moves under the row, and opens one row", () => {
  const html = renderToStaticMarkup(createElement(RowTable<{ id: string }>, {
    label: "Things", className: "x-table", rows: [{ id: "a" }, { id: "b" }], id: (row) => row.id, openId: "b", onOpen: () => undefined, opens: (row) => row.id === "b",
    columns: [{ head: "Name", cell: (row) => row.id }, { head: "Themes", low: true, cell: () => "ownership" }], detail: () => "DETAIL",
  }));
  expect(html.match(/data-label="Themes"/g)).toHaveLength(2);
  expect(html.match(/DETAIL/g)).toHaveLength(1);
  expect(html.match(/aria-expanded="true"/g)).toHaveLength(1);
  expect(html.match(/tabindex="0"/gi)).toHaveLength(1);
});
