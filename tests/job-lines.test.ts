// The job page's two texts (U229): lines, pairs with the posting, choices, and asking Agy to change one line. The fictional
// demo candidate only; Agy is a function here, never the real program.
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { validateJobApplication } from "../electron/application-validation";
import { noteOwnSave } from "../electron/document-state";
import { saveMarkdownFile } from "../electron/files";
import { chooseLine, jobLinesFor, keepPart, linesOpened } from "../electron/job-lines";
import { LineWriter, parseLineReply } from "../electron/line-writer";
import { resumeChangesFor } from "../electron/resume-changes";
import { letterBody } from "../src/shared/base-cover-letter";
import { boldStart, linesOf, notOpened, plainLine, requestState, toCheck, withMarks, type JobLine } from "../src/shared/job-lines";

const JOB = "parcelwren-carrier-integrations-engineer";
const RESUME = `jobs/${JOB}/Alex_Morgan_Parcelwren_Resume.md`;
const made: string[] = [];
let root = "";
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "sensei-lines-"));
  made.push(root);
  await cp("examples/demo-workspace", root, { recursive: true });
});
afterEach(async () => { await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });

const resume = () => readFile(join(root, RESUME), "utf8");
const line = async (words: string, document: "resume" | "letter" = "resume"): Promise<JobLine> => linesOf((await jobLinesFor(root, JOB))[document]).find((candidate) => candidate.text.includes(words))!;
const choose = async (words: string, choice: Parameters<typeof chooseLine>[2]["choice"], text?: string) => { const found = await line(words); await chooseLine(root, JOB, { document: "resume", id: found.id, line: found.text, choice, text }); };
/** Another program writes the file. */
const outside = async (from: string, to: string) => { const now = await resume(); expect(now).toContain(from); await writeFile(join(root, RESUME), now.replace(from, to)); };
/** The person saves the whole document in the app's editor. */
const edit = async (from: string, to: string) => {
  const now = await resume(); expect(now).toContain(from);
  await saveMarkdownFile(root, { relativePath: RESUME, content: now.replace(from, to), expectedContent: now, expectedModifiedAt: new Date().toISOString() });
};

describe("reading the lines", () => {
  it("draws the whole file: every line once, everything else as it is", async () => {
    const { resume: read, letter } = await jobLinesFor(root, JOB);
    expect(read!.compared).toBe(true);
    expect(linesOf(read)).toHaveLength(16);
    const text = read!.blocks.map((block) => block.kind === "line" ? block.line.text : plainLine(block.markdown)).join(" ");
    for (const words of ["ALEX MORGAN", "PROFESSIONAL EXPERIENCE", "Kinetics Data Platform", "EDUCATION", "Mentored a distributed squad"]) expect(text).toContain(words);
    expect(linesOf(letter)).toHaveLength(4);
  });

  it("keeps a letter paragraph cut to a few words as a line, with Undo (#718)", async () => {
    const before = await readFile(join(root, "jobs", JOB, "cover_letter.md"), "utf8");
    const last = linesOf((await jobLinesFor(root, JOB)).letter).at(-1)!;
    for (const words of ["Thank you. I would be glad to talk.", "Glad to talk"]) {
      await chooseLine(root, JOB, { document: "letter", id: last.id, line: last.text, choice: "reword", text: words });
      const now = linesOf((await jobLinesFor(root, JOB)).letter);
      expect(now.map((entry) => entry.text)).toContain(words);
      expect(now).toHaveLength(4);
      await chooseLine(root, JOB, { document: "letter", id: null, line: words, choice: "oldWords" });
      expect(await readFile(join(root, "jobs", JOB, "cover_letter.md"), "utf8")).toBe(before);
    }
  });

  it("takes no greeting, sign-off, name or address for a paragraph of the letter", () => {
    const body = ["I like this work.", "Regards to the team are due, too.", "Talk soon."];
    expect(letterBody(`Alex Morgan\n\n12 Pine Street\n\nDecember 1, 2026\n\nDear team,\n\n${body.join("\n\n")}\n\nBest regards,\nAlex Morgan`)).toEqual(body);
    expect(letterBody("Hello,\n\nShort one.\n\nThank you,\n\nAlex Morgan")).toEqual(["Short one."]);
    // Without a greeting and a sign-off only full paragraphs count, as before.
    expect(letterBody("Alex Morgan\n\nShort one.")).toEqual([]);
  });

  it("says what changed, with the line before and what the files say, and nothing on a line as it was", async () => {
    const mentored = await line("Mentored a distributed squad");
    expect(mentored).toMatchObject({ kind: "same", before: null, check: null });
    const ran = await line("Ran PostgreSQL diagnostic queries");
    expect(ran.kind).not.toBe("same");
    expect(ran.source?.says).toBeTruthy();
    const architected = await line("Architected and scaled");
    expect(architected).toMatchObject({ kind: "changed", by: "agy" });
    expect(architected.before).toContain("core platform domains");
  });

  it("pairs a request with its lines both ways, from the record the draft saved", async () => {
    const read = await jobLinesFor(root, JOB);
    expect(read.paired).toBe(true);
    const sql = read.requests.find((request) => request.text.includes("diagnostic queries"))!;
    const ran = linesOf(read.resume).find((candidate) => candidate.text.startsWith("Ran PostgreSQL"))!;
    expect(sql.lines.resume).toContain(ran.id);
    expect(ran.asks).toContain(sql.text);
    // What the job requires and what the person would do there are told apart (#789).
    expect(sql.kind).toBe("required");
    expect(read.requests.find((request) => request.text.startsWith("Track down"))!.kind).toBe("responsibility");
  });

  it("says nothing about requests when the draft saved no records", async () => {
    const path = join(root, "jobs", JOB, "evaluation.md");
    await writeFile(path, (await readFile(path, "utf8")).replace(/\| (?:context|base):[a-z0-9:-]+ \|/g, "|  |"));
    const read = await jobLinesFor(root, JOB);
    expect(read.paired).toBe(false);
    expect(read.requests.length).toBeGreaterThan(5);
    expect(read.requests.every((request) => request.state === null && !request.lines.resume.length)).toBe(true);
  });

  it("never calls a skill that is on the resume or in the files close or missing", () => {
    const facts = { paired: true, hasLines: false, unusedSkill: false, knownSkill: false };
    expect(requestState({ classification: "adjacent_transferable", evidenceId: "a:b:c" }, facts)).toBe("close");
    expect(requestState({ classification: "adjacent_transferable", evidenceId: "a:b:c" }, { ...facts, knownSkill: true })).toBeNull();
    expect(requestState({ classification: "gap", evidenceId: null }, facts)).toBe("missing");
    expect(requestState({ classification: "gap", evidenceId: null }, { ...facts, knownSkill: true })).toBeNull();
    expect(requestState({ classification: "gap", evidenceId: null }, { ...facts, unusedSkill: true, knownSkill: true })).toBe("unused");
    expect(requestState({ classification: "direct", evidenceId: "a:b:c" }, facts)).toBeNull();
    expect(requestState({ classification: "gap", evidenceId: null }, { ...facts, paired: false })).toBeNull();
  });

  it("reads a job without a draft, and one whose records are damaged", async () => {
    await writeFile(join(root, "jobs", JOB, ".sensei", "application_evidence.json"), "{ damaged");
    await writeFile(join(root, "jobs", JOB, ".sensei", "document-state.json"), "{ damaged");
    const read = await jobLinesFor(root, JOB);
    expect(linesOf(read.resume)).toHaveLength(16);
    expect(linesOf(read.resume).every((candidate) => candidate.source === null)).toBe(true);
    await rm(join(root, RESUME));
    expect((await jobLinesFor(root, JOB)).resume).toBeNull();
  });
});

describe("numbers and tools nothing shows (lead's point 17b)", () => {
  const evidenceFile = () => join(root, "jobs", JOB, ".sensei", "application_evidence.json");
  /** Agy's draft says something else in this line, and its record says so too. */
  const drafted = async (from: string, to: string) => {
    await outside(from, to);
    await writeFile(evidenceFile(), (await readFile(evidenceFile(), "utf8")).replace(from, to));
  };

  it("names every one in the line, not only the first", async () => {
    await drafted("maintain a 15-minute on-call response SLA", "cut 38% of calls and 17 outages with GraphQL");
    const ran = await line("Ran PostgreSQL");
    for (const name of ["38%", "17", "GraphQL"]) expect(ran.check).toContain(name);
  });

  it("names the base resume when that is what shows the number, and doesn't flag it", async () => {
    await drafted("processing over 45M monthly transactions", "processing over 60M monthly application requests");
    const architected = await line("Architected and scaled");
    expect(architected.check ?? "").not.toContain("60M");
    expect(architected.source?.says).toMatch(/^Your base resume: .*60M/);
  });

  it("looks again at a line the person reworded, until they keep it", async () => {
    await choose("Ran PostgreSQL", "reword", "Ran PostgreSQL diagnostic queries that saved 73% of the time.");
    // Their own words are never called Agy's (U233).
    expect((await line("Ran PostgreSQL")).by).toBe("you");
    expect((await line("Ran PostgreSQL")).check).toContain("73%");
    await choose("Ran PostgreSQL", "keep");
    expect((await line("Ran PostgreSQL")).check).toBeNull();
  });
});

describe("choices on a line", () => {
  it("puts the base resume's line back exactly, and nothing else changes", async () => {
    const before = await resume();
    const skills = await line("Cloud & Infrastructure");
    await choose("Cloud & Infrastructure", "back");
    const after = await resume();
    expect(after).toContain("**Cloud & Infrastructure:** Amazon Web Services (AWS), Docker, Kubernetes");
    expect(await line("Cloud & Infrastructure")).toMatchObject({ kind: "same", check: null });
    const rest = (text: string) => text.split("\n").filter((row) => !row.startsWith("**Cloud")).join("\n");
    expect(rest(after)).toBe(rest(before));
    expect(skills.kind).toBe("changed");
    // Undo brings Agy's words back exactly.
    await chooseLine(root, JOB, { document: "resume", id: null, line: (await line("Cloud & Infrastructure")).text, choice: "oldWords" });
    expect(await resume()).toBe(before);
    expect((await line("Cloud & Infrastructure")).kind).toBe("changed");
  });

  it("gives back the exact text a rewording replaced, unless that line has changed since", async () => {
    const before = await resume();
    const old = await line("Architected and scaled");
    await choose("Architected and scaled", "reword", "Ran the night desk for a small clinic.");
    await outside("Mentored a distributed squad", "Mentored a distributed team");
    await chooseLine(root, JOB, { document: "resume", id: null, line: "Ran the night desk for a small clinic.", choice: "oldWords" });
    expect(await resume()).toBe(before.replace("Mentored a distributed squad", "Mentored a distributed team"));
    expect((await line("Architected and scaled")).text).toBe(old.text);
    await choose("Architected and scaled", "reword", "Ran the day desk.");
    await outside("Ran the day desk.", "Ran the day desk on weekends.");
    const later = await resume();
    await expect(chooseLine(root, JOB, { document: "resume", id: null, line: "Ran the day desk.", choice: "oldWords" })).rejects.toThrow(/changed since/);
    expect(await resume()).toBe(later);
  });

  it("still offers the earlier line after a big rewrite", async () => {
    const earlier = (await line("Architected and scaled")).before!;
    await choose("Architected and scaled", "reword", "Ran the night desk.");
    await choose("Ran the night desk.", "reword", "Kept a clinic open overnight.");
    expect(await line("Kept a clinic open")).toMatchObject({ kind: "changed", before: earlier });
    expect((await jobLinesFor(root, JOB)).resume!.leftOut).not.toContain(earlier);
    await choose("Kept a clinic open", "back");
    expect(await resume()).toContain(earlier);
  });

  it("takes a new line out, and rewords one with its formatting", async () => {
    const before = await resume();
    const added = linesOf((await jobLinesFor(root, JOB)).resume).find((candidate) => candidate.kind === "new")!;
    await choose(added.text, "takeOut");
    expect((await resume()).split("\n")).toHaveLength(before.split("\n").length - 1);
    await choose("Cloud & Infrastructure", "reword", "Cloud & Infrastructure: Docker, Datadog.");
    expect(await resume()).toContain("\n**Cloud & Infrastructure:** Docker, Datadog.\n");
  });

  it("puts lines taken out back where they stood, letter for letter, in either order", async () => {
    const before = await resume();
    const added = linesOf((await jobLinesFor(root, JOB)).resume).filter((candidate) => candidate.kind === "new").slice(0, 2);
    for (const order of [added, [...added].reverse()]) {
      for (const one of added) await choose(one.text, "takeOut");
      expect(await resume()).not.toContain(added[0]!.text);
      for (const one of order) await chooseLine(root, JOB, { document: "resume", id: null, line: one.text, choice: "putIn" });
      expect(await resume()).toBe(before);
    }
    await expect(chooseLine(root, JOB, { document: "resume", id: null, line: added[0]!.text, choice: "putIn" })).rejects.toThrow(/can't be put back/);
  });

  it("puts a letter's paragraph back with the empty line around it, the last one too", async () => {
    const file = join(root, "jobs", JOB, "cover_letter.md");
    const before = await readFile(file, "utf8");
    const paragraphs = linesOf((await jobLinesFor(root, JOB)).letter);
    for (const one of [paragraphs[0]!, paragraphs.at(-1)!]) {
      await chooseLine(root, JOB, { document: "letter", id: one.id, line: one.text, choice: "takeOut" });
      expect(await readFile(file, "utf8")).not.toBe(before);
      await chooseLine(root, JOB, { document: "letter", id: null, line: one.text, choice: "putIn" });
      expect(await readFile(file, "utf8")).toBe(before);
    }
  });

  it("refuses a line that is no longer there, and writes nothing", async () => {
    const before = await resume();
    await expect(chooseLine(root, JOB, { document: "resume", id: "resume-9", line: "Words that were there before.", choice: "takeOut" })).rejects.toThrow(/isn't in the document/);
    expect(await resume()).toBe(before);
  });

  it("remembers opened lines until the next draft", async () => {
    const read = (await jobLinesFor(root, JOB)).resume;
    const changed = linesOf(read).filter((candidate) => candidate.kind !== "same");
    expect(notOpened(read)).toBe(changed.length);
    await linesOpened(root, JOB, [changed[0]!.text]);
    expect(notOpened((await jobLinesFor(root, JOB)).resume)).toBe(changed.length - 1);
    const run = join(root, "jobs", JOB, ".sensei", "application_run.json");
    await writeFile(run, JSON.stringify({ ...JSON.parse(await readFile(run, "utf8")), runId: "a-later-run" }));
    expect(notOpened((await jobLinesFor(root, JOB)).resume)).toBe(changed.length);
  });

  it("does not ask for a look at words the person wrote", async () => {
    const line = linesOf((await jobLinesFor(root, JOB)).resume).find((candidate) => candidate.kind !== "same")!;
    const before = notOpened((await jobLinesFor(root, JOB)).resume);
    await chooseLine(root, JOB, { document: "resume", id: line.id, line: line.text, choice: "reword", text: "Built and ran integrations with carriers." });
    expect(notOpened((await jobLinesFor(root, JOB)).resume)).toBe(before - 1);
  });

  it("keeps bold, slanted and linked words where they still are", () => {
    expect(withMarks("**Tools:** Go, [Docs](https://example.test/a)", "Tools: Go, SQL, Docs")).toBe("**Tools:** Go, SQL, [Docs](https://example.test/a)");
    expect(withMarks("Ran *one* thing", "Ran two things")).toBe("Ran two things");
  });
});

describe("a part the person changed themselves (#718)", () => {
  const codes = async () => (await validateJobApplication(root, JOB)).issues.map((issue) => `${issue.severity} ${issue.code}`);

  it("waits for a look after a save in the app, and is done once kept", async () => {
    await edit("**SKILLS & Languages**", "**TECHNICAL SKILLS**");
    expect(await codes()).toEqual(["warning RESUME_EDITED_BY_USER"]);
    const { resume: read } = await jobLinesFor(root, JOB);
    expect(read!.notes).toHaveLength(1);
    expect(read!.notes[0]).toMatchObject({ mustFix: false });
    expect(read!.notes[0]!.before).toContain("SKILLS & Languages");
    expect(toCheck(read)).toBe(1);
    await keepPart(root, JOB, "resume", read!.notes[0]!.keep!);
    expect(await codes()).toEqual([]);
    expect(toCheck((await jobLinesFor(root, JOB)).resume)).toBe(0);
  });

  it("lists the renamed heading among the changes", async () => {
    await edit("**SKILLS & Languages**", "**TECHNICAL SKILLS**");
    expect(JSON.stringify(await resumeChangesFor(root, JOB))).toContain("TECHNICAL SKILLS");
  });

  it("stays to be fixed when another program changed it, also after the person's next save", async () => {
    await outside("Mar 2021", "Mar 2019");
    expect(await codes()).toContain("error EMPLOYMENT_DATE_DRIFT");
    await edit("Mentored a distributed squad", "Mentored a squad");
    expect(await codes()).toContain("error EMPLOYMENT_DATE_DRIFT");
  });

  it("does not take over another program's change to other jobs after the person deleted one", async () => {
    const text = await resume();
    const job = text.slice(text.indexOf("**Cascade Software Labs"), text.indexOf("**EDUCATION**"));
    await edit(job, "");
    expect((await codes()).filter((code) => /^error|EDITED/.test(code))).toEqual(["warning RESUME_EDITED_BY_USER"]);
    await outside("May 2018", "May 2014");
    expect((await codes()).some((code) => code.startsWith("error"))).toBe(true);
  });

  it("offers to keep what another program changed, only after the person says so", async () => {
    await outside("Mar 2021", "Mar 2019");
    const note = (await jobLinesFor(root, JOB)).resume!.notes[0]!;
    expect(note).toMatchObject({ mustFix: true });
    await keepPart(root, JOB, "resume", note.keep!);
    expect(await codes()).toEqual([]);
    await outside("Mar 2019", "Mar 2017");
    expect((await codes()).some((code) => code.startsWith("error"))).toBe(true);
  });

  it("leaves other files alone", async () => {
    await expect(noteOwnSave(root, `jobs/${JOB}/evaluation.md`, "a", "b")).resolves.toBeUndefined();
  });
});

describe("the way back to Agy's words (#792)", () => {
  const AGYS = "Architected and scaled";
  /** The app was closed and opened: nothing it held in memory is left. */
  const restarted = async () => { vi.resetModules(); return import("../electron/job-lines"); };

  it("stays on the line after the earlier one is back, also after a restart, and restores the file letter for letter", async () => {
    const before = await resume();
    const agys = await line(AGYS);
    expect(agys.agysLine).toBeNull();
    await choose(AGYS, "back");
    const app = await restarted();
    const back = linesOf((await app.jobLinesFor(root, JOB)).resume).find((candidate) => candidate.id === agys.id)!;
    expect(back).toMatchObject({ kind: "same", text: agys.before, agysLine: agys.text });
    await app.chooseLine(root, JOB, { document: "resume", id: back.id, line: back.text, choice: "useAgy" });
    expect(await resume()).toBe(before);
    expect(await line(AGYS)).toMatchObject({ by: "agy", text: agys.text, before: agys.before, agysLine: null });
  });

  it("isn't offered for the person's own words, nor after a new draft", async () => {
    const agys = await line(AGYS);
    await choose(AGYS, "reword", "Built and scaled integration adapters across core platform domains.");
    await choose("Built and scaled integration", "back");
    const at = async () => linesOf((await jobLinesFor(root, JOB)).resume).find((candidate) => candidate.id === agys.id)!;
    expect(await at()).toMatchObject({ kind: "same", agysLine: null });
    await chooseLine(root, JOB, { document: "resume", id: agys.id, line: (await at()).text, choice: "reword", text: agys.text });
    const state = join(root, "jobs", JOB, ".sensei", "document-state.json");
    await writeFile(state, JSON.stringify({ replaced: [{ document: "resume", runId: "an-earlier-draft", line: "x", rows: ["- x"], ask: null }] }));
    await choose(AGYS, "back");
    expect((await at()).agysLine).toBe(agys.text);
    const saved = JSON.parse(await readFile(state, "utf8"));
    expect(saved.replaced).toHaveLength(1);
    await writeFile(state, JSON.stringify({ ...saved, replaced: [{ ...saved.replaced[0], runId: "an-earlier-draft" }] }));
    expect((await at()).agysLine).toBeNull();
    await expect(chooseLine(root, JOB, { document: "resume", id: agys.id, line: (await at()).text, choice: "useAgy" })).rejects.toThrow("isn't there any more");
  });
});

describe("asking Agy to change one line", () => {
  const writer = (reply: (prompt: string) => string | Promise<string>, changed: () => void = () => undefined) => new LineWriter(async () => async (prompt, { signal }) => { if (signal) signals.push(signal); return { response: await reply(prompt), conversationId: null }; }, changed);
  let signals: AbortSignal[] = [];
  beforeEach(() => { signals = []; });
  const answer = (words: string | null, reason = "") => () => JSON.stringify({ line: words, reason });
  const asks = async (running?: ReadonlySet<string>) => (await jobLinesFor(root, JOB, running)).asks;
  const LINE = "Ran PostgreSQL diagnostic queries";

  it("sends the exact line with the person's words, and the answer waits for a choice", async () => {
    const before = await resume();
    const old = await line(LINE);
    let prompt = "";
    const agy = writer((sent) => { prompt = sent; return answer("Ran PostgreSQL diagnostic queries during partner incidents.")(); });
    await agy.ask(root, JOB, "resume", old.text, "Make it shorter, please");
    await agy.idle();
    expect(prompt).toContain(old.text);
    expect(prompt).toContain("Make it shorter, please");
    const now = await line(LINE);
    expect(now).toMatchObject({ text: "Ran PostgreSQL diagnostic queries during partner incidents.", beforeAgy: old.text, check: null });
    expect(toCheck((await jobLinesFor(root, JOB)).resume)).toBe(1);
    expect((await asks())[0]).toMatchObject({ state: "changed", words: "Make it shorter, please" });
    await choose(LINE, "undoAgy");
    expect(await resume()).toBe(before);
    expect(await asks()).toEqual([]);
    // Agy's words can come back, and wait for a choice as before (#792).
    expect((await line(LINE)).agysLine).toBe(now.text);
    await choose(LINE, "useAgy");
    expect(await line(LINE)).toMatchObject({ text: now.text, beforeAgy: old.text, agysLine: null });
    await choose(LINE, "undoAgy");
    expect(await resume()).toBe(before);
  });

  it("says so when Agy adds what nobody asked for and no file shows", async () => {
    const agy = writer(answer("Ran PostgreSQL diagnostic queries, cutting 61% of incidents with GraphQL."));
    await agy.ask(root, JOB, "resume", (await line(LINE)).text, "Say what came of it");
    await agy.idle();
    expect((await line(LINE)).check).toBe("You didn't ask for 61% and GraphQL, and your files don't show them.");
    await choose(LINE, "keep");
    expect(await line(LINE)).toMatchObject({ check: null, beforeAgy: null });
  });

  it("names an ordinary-looking name Agy added: a tool, a company, a name of two words", async () => {
    const { text } = await line(LINE);
    for (const [added, says] of [
      ["for 9,000 stores with Salesforce", "You didn't ask for 9,000 and Salesforce, and your files don't show them."],
      ["with Oracle and Excel", "You didn't ask for Oracle and Excel, and your files don't show them."],
      ["at Northwind", "You didn't ask for Northwind, and your files don't show it."],
      ["for Acme Logistics", "You didn't ask for Acme Logistics, and your files don't show it."],
    ] as const) {
      const agy = writer(answer(`${text.replace(/\.$/, "")} ${added}.`));
      await agy.ask(root, JOB, "resume", text, "Add detail"); await agy.idle();
      expect((await line(LINE)).check).toBe(says);
      await choose(LINE, "undoAgy");
    }
  });

  it("stays quiet about names that were there, were asked for in any case, or stand in the files", async () => {
    const { text } = await line(LINE);
    for (const [words, asked] of [
      ["Queried PostgreSQL during Partner Incidents.", "Shorter"],
      ["Ran PostgreSQL diagnostic queries with Salesforce.", "say I used salesforce"],
      ["Ran PostgreSQL diagnostic queries at Meridian Cloud Systems. Shared Datadog reports.", "Say where"],
    ] as const) {
      const agy = writer(answer(words));
      await agy.ask(root, JOB, "resume", text, asked); await agy.idle();
      const now = linesOf((await jobLinesFor(root, JOB)).resume).find((candidate) => candidate.beforeAgy)!;
      expect(now).toMatchObject({ text: words, check: null });
      await chooseLine(root, JOB, { document: "resume", id: now.id, line: now.text, choice: "undoAgy" });
    }
  });

  it("does not question what the person asked for themselves", async () => {
    const agy = writer(answer("Ran PostgreSQL diagnostic queries, cutting 61% of incidents."));
    await agy.ask(root, JOB, "resume", (await line(LINE)).text, "Say it cut 61% of incidents");
    await agy.idle();
    expect(await line(LINE)).toMatchObject({ check: null });
  });

  it("goes back to the line before the first request after two", async () => {
    const before = await resume();
    let turn = 0;
    const agy = writer(() => answer(`Ran PostgreSQL diagnostic queries, version ${turn++ ? "two" : "one"}.`)());
    await agy.ask(root, JOB, "resume", (await line(LINE)).text, "Again"); await agy.idle();
    await agy.ask(root, JOB, "resume", (await line(LINE)).text, "And again"); await agy.idle();
    expect((await line(LINE)).text).toContain("version two");
    expect(await asks()).toHaveLength(1);
    await choose(LINE, "undoAgy");
    expect(await resume()).toBe(before);
  });

  it("leaves the line alone when Agy changes nothing, answers nothing readable, or fails", async () => {
    const before = await resume();
    const { text } = await line(LINE);
    const same = writer(answer(null, "The line already says it."));
    await same.ask(root, JOB, "resume", text, "Say it"); await same.idle();
    expect((await asks())[0]).toMatchObject({ state: "same", reason: "The line already says it." });
    for (const broken of [writer(() => ""), writer(() => { throw new Error("gone"); })]) {
      await broken.ask(root, JOB, "resume", text, "Say it"); await broken.idle();
      expect(await asks()).toHaveLength(1);
      expect((await asks())[0]).toMatchObject({ state: "failed", words: "Say it" });
    }
    expect(await resume()).toBe(before);
    expect(() => parseLineReply("no JSON")).toThrow();
  });

  it("ends its own run when the request is stopped, gives the words back, and goes on with the next request", async () => {
    const before = await resume();
    const { text } = await line(LINE);
    let finish: (value: string) => void = () => undefined;
    let calls = 0;
    const agy = writer(() => calls++ ? answer("Mentored six engineers.")() : new Promise<string>((resolve) => { finish = resolve; }));
    const id = await agy.ask(root, JOB, "resume", text, "Shorter");
    await agy.ask(root, JOB, "resume", (await line("Mentored")).text, "Shorter too");
    await expect.poll(async () => (await asks(agy.running)).map((ask) => ask.state)).toEqual(["working", "waiting"]);
    expect(await agy.stop(root, JOB, id)).toBe("Shorter");
    finish(answer("Too late.")());
    await agy.idle();
    expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
    expect(await resume()).toContain("- Mentored six engineers.");
    expect(await resume()).toContain(text);
    expect(before).not.toContain("Too late.");
  });

  it("counts a request the app no longer works on as failed, with its words", async () => {
    const agy = writer(() => new Promise<string>(() => undefined));
    await agy.ask(root, JOB, "resume", (await line(LINE)).text, "Shorter");
    await expect.poll(async () => (await asks(agy.running))[0]?.state).toBe("working");
    expect((await asks())[0]).toMatchObject({ state: "failed", words: "Shorter" });
  });

  it("does not write over a line that changed while Agy was working", async () => {
    const { text } = await line(LINE);
    let finish: (value: string) => void = () => undefined;
    const agy = writer(() => new Promise<string>((resolve) => { finish = resolve; }));
    await agy.ask(root, JOB, "resume", text, "Shorter");
    await expect.poll(async () => (await asks(agy.running))[0]?.state).toBe("working");
    await choose(LINE, "reword", "Ran queries of my own wording.");
    finish(answer("Agy's words.")());
    await agy.idle();
    expect(await resume()).toContain("Ran queries of my own wording.");
    expect((await asks())[0]).toMatchObject({ state: "same" });
  });
});

describe("the bold words a line starts with", () => {
  it("are read without their marks, and only at the start", () => {
    expect(boldStart("**Cloud & Tools:** AWS, Docker")).toBe("Cloud & Tools:");
    expect(boldStart("__Languages:__ English")).toBe("Languages:");
    expect(boldStart("Led the **Cloud** team")).toBeNull();
    expect(boldStart("**** odd")).toBeNull();
  });
});
