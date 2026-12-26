// #730: a recording's title, day, people, kind, and job come from the recording itself. Fictional people and companies.
import { mkdir, mkdtemp, readFile, readdir, rename, rm, utimes, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { linkRecordings, scanRecordings } from "../electron/content-refresh";
import { saveAndFile, readDebriefReview, undoRecording } from "../electron/debrief-review";
import { recordingDate } from "../electron/get-better";
import { importRecordingText, importRecordings } from "../electron/recording-import";
import { debriefReviewReplySchema } from "../src/shared/debrief-review";
import { recordingFacts, suggestJob } from "../src/shared/recording-facts";
import { recordingKind, recordingName } from "../src/shared/recordings";
import { localDay } from "../src/shared/dates";

const made: string[] = [];
afterEach(async () => { await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });
async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "recording-facts-")); made.push(root);
  const write = async (path: string, content: string) => { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), content); };
  await mkdir(join(root, "debrief"), { recursive: true });
  return { root, write };
}
const ADDED = new Date(2026, 11, 25, 9, 0);
const facts = (text: string, path = "debrief/call.md", self: string | null = "Alex Morgan") => recordingFacts({ path, text, added: ADDED, self });
const GRANOLA = "**Meeting Title: Lumenfield onboarding lead interview with Pat Lee**  \n**Date: Oct 21, 2026**  \n**Meeting participants: Alex Morgan**  \n\n**Transcript:**  \n\n**Pat Lee:**  \n**Tell me about yourself.**\n";

describe("title and day from the top of the file", () => {
  it.each([
    ["Granola", GRANOLA, "Lumenfield onboarding lead interview with Pat Lee", "2026-10-21"],
    ["Otter", "Lumenfield intro call\nWed, Oct 21, 2026 3:01PM • 32:14\nSUMMARY KEYWORDS\nsupport, imports\n", "Lumenfield intro call", "2026-10-21"],
    ["Teams", "Support lead chat-20261021_100000-Meeting Recording\nOctober 21, 2026, 3:00PM\n32m 14s\n\nPat Lee   0:03\nHi.", "Support lead chat", "2026-10-21"],
    ["a heading with a date line", "# Lumenfield, second round\nDate: 2026-10-21\n\nThey asked about imports.", "Lumenfield, second round", "2026-10-21"],
    ["front matter", "---\ntitle: \"Lumenfield screen\"\ndate: 2026-10-21\n---\nNotes.", "Lumenfield screen", "2026-10-21"],
    ["day first", "Topic: Lumenfield screen\nStart Time: 21st October 2026 10:00\n", "Lumenfield screen", "2026-10-21"],
    ["numbers with one reading", "Title: Lumenfield screen\nDate: 10/21/2026\n", "Lumenfield screen", "2026-10-21"],
    ["underscores and a date line", "Lumenfield_second_round\nOctober 21, 2026\nOverview\n", "Lumenfield second round", "2026-10-21"],
  ])("%s", (_name, text, title, date) => {
    expect(facts(text)).toMatchObject({ title, date, dateFrom: "file", dateAsWritten: null });
  });

  it.each([["03/04/2026"], ["3.4.2026"], ["10/21/26"], ["Oct 21"], ["2026-13-45"]])("never guesses %s: the added day stands in, and the data says so", (written) => {
    expect(facts(`Title: Lumenfield screen\nDate: ${written}\n`)).toMatchObject({ date: "2026-12-25", dateFrom: "added", dateAsWritten: written });
  });
  it("a date later than the file, a date in the talk, and a generic heading are not the recording's", () => {
    expect(facts("Date: January 9, 2027\nNotes for the next round.")).toMatchObject({ date: "2026-12-25", dateFrom: "added" });
    expect(facts("Pat Lee: We start on December 1, 2026.\nAlex Morgan: Good.")).toMatchObject({ title: null, date: "2026-12-25", dateFrom: "added", dateAsWritten: null });
    expect(facts("# Live Interview Transcript\nHello")).toMatchObject({ title: null });
  });
  it("a day in the name counts when the text says none; pasted notes carry the day they were pasted", () => {
    expect(facts("Hello", "debrief/lumenfield-recruiter-2026-11-03-1010.md")).toMatchObject({ date: "2026-11-03", dateFrom: "name" });
    expect(facts("Hello", "debrief/lumenfield_call_2026_11_03.md")).toMatchObject({ date: "2026-11-03", dateFrom: "name" });
    expect(facts("# Interview notes, 2026-12-20\n\nThey asked why.", "debrief/interview-notes-2026-12-20.md")).toMatchObject({ title: null, date: "2026-12-20", dateFrom: "added" });
    expect(facts(`# Interview notes, 2026-12-20\n\n${GRANOLA}`, "debrief/interview-notes-2026-12-20.md")).toMatchObject({ date: "2026-10-21", dateFrom: "file" });
  });
  it("names the other person, never the candidate", () => {
    expect(facts(GRANOLA).who).toBe("Pat Lee");
    expect(facts("Meeting: Weekly catch-up between Pat Lee and Alex Morgan | AI Notes by Example\n").who).toBe("Pat Lee");
    expect(facts(Array.from({ length: 4 }, () => "[00:01] Sam Roe: Next?\n[00:02] Alex Morgan: Yes.").join("\n")).who).toBe("Sam Roe");
    expect(facts("Speaker 1  00:00\nHi\nSpeaker 2  00:01\nHi").who).toBeNull();
  });
  it("the day filed for a review is the file's own", async () => {
    const { root, write } = await workspace();
    await write("debrief/interview.md", GRANOLA);
    expect(await recordingDate(root, "debrief/interview.md", "2026-12-25T10:00:00Z")).toBe("2026-10-21" <= localDay() ? "2026-10-21" : localDay());
  });
});

describe("a job is suggested, never linked on a guess", () => {
  const JOBS = [
    { id: "lumenfield-onboarding-lead", company: "Lumenfield", title: "Onboarding Lead" },
    { id: "forward-harbor-analyst", company: "Forward", title: "Analyst" },
    { id: "blue-harbor-support-lead", company: "Blue Harbor", title: "Support Lead" },
    { id: "blue-harbor-data-analyst", company: "Blue Harbor", title: "Data Analyst" },
  ];
  it("by the company in the title, and the role when a company has several jobs", () => {
    const suggest = (title: string, path = "debrief/interview.md") => suggestJob({ path, title }, JOBS);
    expect(suggest("Interview at Lumenfield with Pat")).toBe("lumenfield-onboarding-lead");
    expect(suggest("Blueharbor support lead chat")).toBe("blue-harbor-support-lead");
    expect(suggest("Blue Harbor chat")).toBeNull();
    expect(suggest("Forward deployed engineer interview")).toBeNull();
    expect(suggest("Interview at Lumenfield", "debrief/mock-2.md")).toBeNull();
  });
  it("a company called by an everyday word needs to be written as a name, and a second sign", () => {
    const jobs = [{ id: "harbor-analyst", company: "Harbor", title: "Data Analyst", dates: ["2026-10-22"] }];
    const suggest = (title: string | null, more: { company?: string; date?: string; dateFrom?: "file" | "added" } = {}) => suggestJob({ path: "debrief/call.md", title, ...more }, jobs);
    expect(suggest("A notion about data work")).toBeNull();
    expect(suggest("Harbor of a good analyst")).toBeNull();
    expect(suggest("Debrief. Harbor analyst questions")).toBeNull();
    expect(suggest("Our Harbor of teamwork")).toBeNull();
    expect(suggest("Chat with Harbor")).toBeNull();
    expect(suggest("Chat with Harbor, data team")).toBe("harbor-analyst");
    expect(suggest("Notes from the Harbor recruiter screen")).toBe("harbor-analyst");
    expect(suggest("Chat with Harbor", { date: "2026-10-21", dateFrom: "file" })).toBe("harbor-analyst");
    expect(suggest("Chat with Harbor", { date: "2026-10-21", dateFrom: "added" })).toBeNull();
    expect(suggest(null, { company: "Harbor" })).toBe("harbor-analyst");
  });
  it("the company's name followed by the job's title is a sure sign; a word in a phrase is none (#740)", () => {
    const jobs = [{ id: "bridge-account-executive", company: "Bridge", title: "Account Executive" }];
    const suggest = (title: string) => suggestJob({ path: "debrief/call.md", title }, jobs);
    expect(suggest("Bridge Account Executive interview")).toBe("bridge-account-executive");
    expect(suggest("Building a Bridge to Account Teams")).toBeNull();
  });
  it("after none, no job is suggested again, also once renamed; a choice can be taken back", async () => {
    const { root, write } = await workspace();
    for (const job of JOBS) await write(`jobs/${job.id}/original_jd.md`, "x");
    await write("debrief/chat.md", GRANOLA);
    const one = async () => (await scanRecordings(root, JOBS))[0]!;
    expect(await one()).toMatchObject({ suggestedJobId: "lumenfield-onboarding-lead", chosen: false });
    await linkRecordings(root, ["debrief/chat.md"], "forward-harbor-analyst");
    expect(await one()).toMatchObject({ jobId: "forward-harbor-analyst", chosen: true });
    await linkRecordings(root, ["debrief/chat.md"], null, true);
    expect(await one()).toMatchObject({ jobId: null, suggestedJobId: null, chosen: true });
    await write(".sensei/debrief-reviews/chat.md.json", reviewOf("debrief/chat.md", GRANOLA));
    await rename(join(root, "debrief/chat.md"), join(root, "debrief/pat.md"));
    expect(await one()).toMatchObject({ path: "debrief/pat.md", suggestedJobId: null, chosen: true });
  });
  it("a file added with no job keeps the company in its name, is suggested, and is linked only by the user", async () => {
    const { root, write } = await workspace();
    for (const job of JOBS) await write(`jobs/${job.id}/original_jd.md`, "x");
    await write("in/Lumenfield onboarding lead interview with Pat.md", GRANOLA);
    const { added } = await importRecordings(root, [join(root, "in/Lumenfield onboarding lead interview with Pat.md")], "interview", null);
    expect(added).toEqual(["debrief/lumenfield-onboarding-lead-interview-with-pat.md"]);
    const one = async () => (await scanRecordings(root, JOBS))[0]!;
    expect(await one()).toMatchObject({ jobId: null, suggestedJobId: "lumenfield-onboarding-lead" });
    await rm(join(root, added[0]!));
    await write("in/Lumenfield chat about the role.md", GRANOLA);
    const [path] = (await importRecordings(root, [join(root, "in/Lumenfield chat about the role.md")], "interview", null)).added;
    expect(await one()).toMatchObject({ path, jobId: null, suggestedJobId: "lumenfield-onboarding-lead" });
    await linkRecordings(root, [path!], "lumenfield-onboarding-lead");
    expect(await one()).toMatchObject({ path, jobId: "lumenfield-onboarding-lead", suggestedJobId: null });
  });
  it("a name that only says the company and the round still links, and a picked job is kept", async () => {
    const { root, write } = await workspace();
    for (const job of JOBS) await write(`jobs/${job.id}/original_jd.md`, "x");
    await write("in/lumenfield_recruiter.md", GRANOLA);
    await importRecordings(root, [join(root, "in/lumenfield_recruiter.md")], "interview", null);
    await importRecordingText(root, "Notes on a call that names nobody at all.", "interview", "blue-harbor-data-analyst", ADDED);
    expect((await scanRecordings(root, JOBS)).map((recording) => recording.jobId)).toEqual(["blue-harbor-data-analyst", "lumenfield-onboarding-lead"]);
  });
  it("only the word interview no longer replaces a name", () => {
    expect(recordingName("Lumenfield interview with Pat (1).md", "interview", null, "interview")).toBe("lumenfield-interview-with-pat.md");
  });
});

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const reviewOf = (path: string, text: string, kind = "interview") => JSON.stringify({ schemaVersion: 3, path, hash: sha(text), reviewedAt: "2026-12-20T10:00:00Z", kind, kindReason: "", score: 0, answers: [], overall: null });

describe("kind and copies", () => {
  it("the reading's kind wins over the layout, until the file changes; practice stays practice", async () => {
    const { root, write } = await workspace();
    const block = "One long block of what was said without any speaker names.";
    expect(recordingKind("debrief/lumenfield-recruiter.md", block)).toBe("notes");
    await write("debrief/lumenfield-recruiter.md", block);
    await write(".sensei/debrief-reviews/lumenfield-recruiter.md.json", reviewOf("debrief/lumenfield-recruiter.md", block));
    await write("debrief/mock-1.md", "Practice talk.");
    await write(".sensei/debrief-reviews/mock-1.md.json", reviewOf("debrief/mock-1.md", "Practice talk."));
    expect((await scanRecordings(root)).map((recording) => recording.kind)).toEqual(["interview", "practice"]);
    await write("debrief/lumenfield-recruiter.md", `${block} And more.`);
    expect((await scanRecordings(root))[0]!.kind).toBe("notes");
  });
  it("a copy whose original is gone is read; a renamed recording keeps its review and link", async () => {
    const { root, write } = await workspace();
    await write("debrief/lumenfield-recruiter.md", "The call.");
    await write(".sensei/content-sources.json", JSON.stringify({ files: { "debrief/old/call.md": { hash: sha("The call."), size: 9, firstSeen: "2026-11-01T00:00:00Z", status: "imported" } } }));
    expect((await scanRecordings(root))[0]).toMatchObject({ state: "new", duplicateOf: null });
    await write(".sensei/debrief-reviews/lumenfield-recruiter.md.json", reviewOf("debrief/lumenfield-recruiter.md", "The call."));
    await linkRecordings(root, ["debrief/lumenfield-recruiter.md"], "other-job");
    await rename(join(root, "debrief/lumenfield-recruiter.md"), join(root, "debrief/pat-call.md"));
    expect((await scanRecordings(root, ["other-job"]))[0]).toMatchObject({ path: "debrief/pat-call.md", state: "new", kind: "interview", jobId: "other-job" });
    expect((await readDebriefReview(root, "debrief/pat-call.md"))?.path).toBe("debrief/pat-call.md");
  });
});

describe("older dates are put right", () => {
  const talk = (name: string, day: string, line: string) => `Meeting Title: ${name}\nDate: ${day}\n\nTranscript:\n\nPat Lee: How do you handle imports?\nAlex Morgan: ${line} I keep a checklist for every import.\n`;
  const TALKS = [
    ["debrief/interview.md", talk("Lumenfield screen", "Dec 2, 2025", "Honestly I start with the logs."), "Reads logs first when an import fails."],
    ["debrief/interview-2.md", talk("Blue Harbor screen", "Dec 9, 2025", "Honestly I call the customer."), "Calls the customer before changing their data."],
  ] as const;
  const reply = (quote: string, fact: string, id: string | null) => debriefReviewReplySchema.parse({
    kind: "interview", kindReason: "Two speakers.", answers: [], overall: null, dropFacts: [], storyProposals: [],
    evidenceProposals: [{ id: "e1", kind: "skill", fact, quote }],
    coaching: { items: [{ id, better: "Name the result", how: "Say it first.", quote, status: "new" }], keepDoing: [] },
    questions: ["How do you handle imports?", `A question only this one asked: ${fact}`],
  });
  /** Two recordings filed as the app did before: with the day they were added instead of their own. */
  async function filedBefore() {
    const { root, write } = await workspace();
    const old = localDay();
    let at = 0;
    for (const [path, text, fact] of TALKS) {
      await write(path, "x");
      const undated = Buffer.from(text.replace(/^Date: .*\n/m, "").replace(/^Meeting Title: .*\n/m, ""));
      await writeFile(join(root, path), undated);
      const quote = /Alex Morgan: ([^.]+\.)/.exec(text)![1]!;
      await saveAndFile(root, { path, data: undated, jobTitle: null, company: null, reply: reply(quote, fact, at ? "c1" : null), stories: [], now: new Date(Date.now() + at * 1000) });
      at += 1;
    }
    // The files as they are on people's computers: they do name their day.
    for (const [path, text] of TALKS) await writeFile(join(root, path), text);
    const files = async () => ({ list: await readFile(join(root, "profile/get_better.json"), "utf8"), record: await readFile(join(root, "context/structured/interview-stories.md"), "utf8"), updates: await readFile(join(root, ".sensei/interview-updates.json"), "utf8") });
    return { root, write, old, files };
  }
  const correct = async (root: string) => (await import("../electron/recording-dates")).correctRecordingDates(root);

  it("in Get better and the record, once, with no file renamed and every Undo still working", async () => {
    const { root, old, files } = await filedBefore();
    const before = await files();
    expect(before.record).toContain(`Interview debrief ${old} (debrief/interview.md)`);
    const names = (await readdir(join(root, "debrief"))).sort();
    await correct(root);
    const after = await files();
    const list = JSON.parse(after.list);
    expect(list.items[0]).toMatchObject({ firstSeen: "2025-12-02", lastSeen: "2025-12-09", moment: { date: "2025-12-09", from: "Blue Harbor screen" } });
    expect(list.questions.map((entry: { lastAsked: string }) => entry.lastAsked).sort()).toEqual(["2025-12-02", "2025-12-09", "2025-12-09"]);
    expect(after.record).toContain("Interview debrief 2025-12-02 (debrief/interview.md)");
    expect(after.record).toContain("Interview debrief 2025-12-09 (debrief/interview-2.md)");
    expect(after.record).not.toContain(`Interview debrief ${old}`);
    expect((await readdir(join(root, "debrief"))).sort()).toEqual(names);
    expect((await correct(root)).changed).toEqual([]);
    expect(await files()).toEqual(after);
    await undoRecording(root, "debrief/interview-2.md");
    const one = JSON.parse((await files()).list);
    expect(one.items[0]).toMatchObject({ lastSeen: "2025-12-02", moment: { date: "2025-12-02", from: "Lumenfield screen" } });
    expect(one.questions.every((entry: { lastAsked: string }) => entry.lastAsked === "2025-12-02")).toBe(true);
    await undoRecording(root, "debrief/interview.md");
    expect(await readFile(join(root, "profile/get_better.json"), "utf8").catch(() => null)).toBeNull();
  });

  it("leaves what the user edited, and an edited file still refuses Undo", async () => {
    const { root, old, files } = await filedBefore();
    const list = JSON.parse((await files()).list);
    list.items[0].better = "My own words"; list.items[0].lastSeen = "2025-11-11"; list.items[0].moment.date = "2025-11-11";
    await writeFile(join(root, "profile/get_better.json"), JSON.stringify(list));
    const record = (await files()).record.replace("Calls the customer before changing their data.", "Calls the customer first, always.").replace(`Interview debrief ${old} (debrief/interview.md)`, "Told on 2025-11-11 (debrief/interview.md)");
    await writeFile(join(root, "context/structured/interview-stories.md"), record);
    await correct(root);
    const after = await files();
    expect(JSON.parse(after.list).items[0]).toMatchObject({ better: "My own words", lastSeen: "2025-11-11", moment: { date: "2025-11-11" } });
    expect(after.record).toContain("Told on 2025-11-11 (debrief/interview.md)");
    expect(after.record).toContain("Calls the customer first, always.");
    expect(after.record).toContain("Interview debrief 2025-12-09 (debrief/interview-2.md)");
    await expect(undoRecording(root, "debrief/interview-2.md")).rejects.toThrow(/later interview changed/);
  });

  it("finishes a correction that was cut off, and leaves a file changed since", async () => {
    const { root, files } = await filedBefore();
    const before = await files();
    await correct(root);
    const after = await files();
    // Cut off after the updates were written and before the two files were.
    await writeFile(join(root, "profile/get_better.json"), before.list);
    await writeFile(join(root, "context/structured/interview-stories.md"), `${before.record}\nMine.\n`);
    await writeFile(join(root, ".sensei/recording-dates.json"), JSON.stringify({ files: [
      { path: "profile/get_better.json", was: sha(before.list), text: after.list },
      { path: "context/structured/interview-stories.md", was: sha(before.record), text: after.record },
      { path: "profile/candidate.json", was: null, text: "{}" },
    ] }));
    await correct(root);
    expect((await files()).list).toBe(after.list);
    expect((await files()).record).toContain("Mine.");
    expect(await readFile(join(root, "profile/candidate.json"), "utf8").catch(() => null)).toBeNull();
    expect(await readFile(join(root, ".sensei/recording-dates.json"), "utf8").catch(() => null)).toBeNull();
  });

  it("a recording that names no day keeps the added one", async () => {
    const { root, files } = await filedBefore();
    for (const [path] of TALKS) { await writeFile(join(root, path), "Pat Lee: Hello.\nAlex Morgan: Hello."); await utimes(join(root, path), new Date(), new Date()); }
    const before = await files();
    await correct(root);
    expect(await files()).toEqual(before);
  });
});
