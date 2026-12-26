import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { fileAnswers, readAnswerInbox } from "../electron/answer-filing";
import { buildContextManifest } from "../electron/context";
import { createEvidenceSnapshot } from "../electron/evidence-snapshot";
import { buildPostingRecord } from "../electron/posting-record";
import { answerTool, toolNotes } from "../electron/tool-answers";
import { readToolAnswers, toolStatementRows } from "../electron/tool-statements";
import { namesTool, spellingsOf, toolsIn, type ToolNote } from "../src/shared/tool-names";
import { ToolNotes, enterAnswersNothing } from "../src/renderer/ToolNotes";
import { TOOL_POSTINGS, TRICKY_POSTINGS } from "./tool-postings";

const RECORD = ["# Evidence: Larkfield", "", "- years: 2024-present", "", "| Evidence ID | Year | Project | Explicit claim | Scope note | Source locator | Confidence | Public use |", "| --- | --- | --- | --- | --- | --- | --- | --- |"];
const row = (id: string, claim: string) => `| context:larkfield:${id} | 2025 | Larkfield | ${claim} | | Notes | high | eligible |`;
async function workspace(records = [row("charts", "Charted for 20 patients a shift in PowerChart.")]) {
  const root = await mkdtemp(join(tmpdir(), "sensei-tools-"));
  for (const folder of ["resumes", "context/structured", "profile", "jobs", ".sensei"]) await mkdir(join(root, folder), { recursive: true });
  await writeFile(join(root, "resumes/Robin_Vale_Resume.md"), "# Robin Vale\nrobin@example.com\n\n## Experience\n\n### Larkfield Hospital, Nurse (2022 - Present)\n- Gave medication on a 30 bed unit.\n- Go to person for new nurses.\n");
  await writeFile(join(root, "context/structured/larkfield.md"), [...RECORD, ...records, ""].join("\n"));
  await buildContextManifest(root, {}, { baseResumePath: "resumes/Robin_Vale_Resume.md" });
  return root;
}
const posting = (required: string[], duties: string[] = []) => ({ company: "Elm Clinic", requirements: [...duties.map((text, index) => ({ id: `req:${index + 20}`, text, kind: "responsibility" as const })), ...required.map((text, index) => ({ id: `req:${index + 1}`, text, kind: "required" as const }))] });
const asks = (notes: ToolNote[]) => notes.filter((note) => note.state === "ask").map((note) => note.name);

describe("Names of tools", () => {
  it("offers tools, at most 1 in 10 of them none, on 30 made-up postings from six fields", () => {
    let [offered, wrong] = [0, 0];
    for (const { text, tools } of [...TOOL_POSTINGS, ...TRICKY_POSTINGS]) {
      const record = buildPostingRecord(text);
      const names = new Set([...record.requirements.map((request) => request.text), ...record.preferred].flatMap(toolsIn));
      offered += names.size;
      wrong += [...names].filter((name) => !spellingsOf(name).some((one) => tools.includes(one))).length;
    }
    expect(TOOL_POSTINGS).toHaveLength(30);
    expect(offered).toBeGreaterThan(100);
    expect(wrong / offered).toBeLessThan(0.1);
  });
  it("reads every spelling as one name", () => {
    expect(["Power BI", "PowerBI", "Microsoft Power BI"].map((text) => toolsIn(`Reports in ${text}`))).toEqual([["Power BI"], ["Power BI"], ["Power BI"]]);
    expect(toolsIn("quickbooks, QuickBooks and Quick Books")).toEqual(["QuickBooks"]);
  });
  it("reads the clear short forms as the tool", () => {
    for (const [short, name] of [["eCW", "eClinicalWorks"], ["Sales Nav", "Sales Navigator"], ["GSheets", "Google Sheets"], ["PSQL", "PostgreSQL"], ["Mongo", "MongoDB"], ["CSharp", "C#"], ["FCPX", "Final Cut Pro"]]) expect(toolsIn(`Works in ${short}`), short).toEqual([name]);
  });
  it("is unsure about a short form that also means something else", () => {
    for (const [short, name] of [["PBI", "Power BI"], ["PPT", "PowerPoint"], ["QB", "QuickBooks"], ["BQ", "BigQuery"], ["JS", "JavaScript"], ["TS", "TypeScript"], ["CPP", "C++"], ["AE", "After Effects"], ["SNOW", "ServiceNow"], ["Athena", "athenahealth"]]) {
      expect(namesTool(`Works in ${short}`, name!), short).toBe("maybe");
      expect(toolsIn(`Works in ${short}`), short).toEqual([]);
    }
    expect(namesTool("Sorted bq samples", "BigQuery")).toBe("no");
  });
  it("leaves ordinary words alone", () => {
    for (const text of ["Excel at teamwork", "Go to market with us", "Works with every teammate", "Hits monthly SQL targets", "Sells against Oracle", "Slack time"]) expect(toolsIn(text), text).toEqual([]);
    expect(namesTool("Go to person for new nurses", "Go")).toBe("maybe");
  });
});

describe("The tools a job names", () => {
  it("says nothing under a tool the person's files name, unless they said Yes about it", async () => {
    const root = await workspace();
    expect(await toolNotes(root, "job-a", posting(["Charting in Cerner"]))).toEqual([]);
    await answerTool(root, "job-a", "Cerner", "yes", "On days at Larkfield.");
    expect(await toolNotes(root, "job-a", posting(["Charting in Cerner"]))).toEqual([{ requestId: "req:1", name: "Cerner", state: "yes", where: "On days at Larkfield." }]);
  });
  it("asks nothing where the files use a short form that may mean something else, and never takes it as proof", async () => {
    const root = await workspace([row("pcc", "Charted in PCC on nights.")]);
    expect(await toolNotes(root, "job-a", posting(["Daily charting in PointClickCare"]))).toEqual([]);
    expect(namesTool("Charted in PCC on nights.", "PointClickCare")).toBe("maybe");
    expect(toolsIn("Delivers PCC to every resident")).toEqual([]);
    await answerTool(root, "job-a", "PointClickCare", "no");
    expect(await toolNotes(root, "job-a", posting(["Daily charting in PointClickCare"]))).toMatchObject([{ state: "no" }]);
  });
  it("asks at most three questions a job, required ones first, and no more once they are answered", async () => {
    const root = await workspace();
    const job = posting(["Pyxis and Omnicell", "Pyxis again"], ["Uses Excel and Zendesk"]);
    expect(asks(await toolNotes(root, "job-a", job))).toEqual(["Pyxis", "Omnicell", "Excel"]);
    await answerTool(root, "job-a", "Pyxis", "skip");
    await answerTool(root, "job-a", "Omnicell", "no");
    expect(asks(await toolNotes(root, "job-a", job))).toEqual(["Excel"]);
    await answerTool(root, "job-a", "Excel", "no");
    await answerTool(root, "job-b", "Excel", "yes", "At Larkfield, for the supply list.");
    expect(asks(await toolNotes(root, "job-a", job))).toEqual([]);
  });
  it("never asks twice: an answer holds for every job and every spelling", async () => {
    const root = await workspace();
    await answerTool(root, "job-a", "PowerBI", "no");
    expect(await toolNotes(root, "job-b", posting(["Reports in Microsoft Power BI"]))).toEqual([{ requestId: "req:1", name: "Power BI", state: "no" }]);
    await answerTool(root, "job-a", "Pyxis", "skip");
    expect(await toolNotes(root, "job-b", posting(["Knows Pyxis"]))).toEqual([]);
    expect(await toolNotes(root, "job-b", posting(["Knows Omnicell"]), ["Omnicell"])).toEqual([]);
  });
  it("says nothing about a name the files may mean, and asks nothing without a base resume", async () => {
    const root = await workspace();
    expect(await toolNotes(root, "job-a", posting(["Writes Python or Go"]))).toEqual([{ requestId: "req:1", name: "Python", state: "ask" }]);
    const empty = await mkdtemp(join(tmpdir(), "sensei-tools-"));
    expect(await toolNotes(empty, "job-a", posting(["Knows Pyxis"]))).toEqual([]);
  });
  it("shows only a No the person gave as missing", async () => {
    const root = await workspace();
    await answerTool(root, "job-a", "Omnicell", "no");
    const notes = await toolNotes(root, "job-a", posting(["Pyxis, Omnicell and Cerner"]));
    const html = renderToStaticMarkup(createElement(ToolNotes, { jobId: "job-a", notes, onAnswered: () => undefined }));
    expect(html.match(/haven(?:'|&#x27;)t used [A-Za-z]+/g)).toEqual(["haven&#x27;t used Omnicell"]);
    expect(html).toContain("Not seen in your files: Pyxis. Have you used it?");
    expect(html).not.toMatch(/missing|lack|don(?:'|&#x27;)t have|%/i);
  });
  it("lets a file that names the tool win over an older No", async () => {
    const root = await workspace();
    await answerTool(root, "job-a", "Pyxis", "no");
    await writeFile(join(root, "context/structured/new.md"), [...RECORD, row("pyxis", "Stocked the Pyxis cabinet each night."), ""].join("\n"));
    expect(await toolNotes(root, "job-a", posting(["Knows Pyxis"]))).toEqual([]);
  });
  it("answers nothing on Enter", () => {
    const preventDefault = vi.fn();
    enterAnswersNothing({ key: "Enter", preventDefault });
    enterAnswersNothing({ key: " ", preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    const html = renderToStaticMarkup(createElement(ToolNotes, { jobId: "job-a", notes: [{ requestId: "req:1", name: "Pyxis", state: "ask" }], onAnswered: () => undefined }));
    expect(html).not.toMatch(/<form|type="submit"|autofocus/i);
    expect(html.match(/<button/g)).toHaveLength(html.match(/type="button"/g)!.length);
  });
});

describe("An answer can be changed", () => {
  it("keeps a Yes in the person's words, waiting for filing, and takes it back with a No", async () => {
    const root = await workspace();
    await expect(answerTool(root, "job-a", "Pyxis", "yes", " ")).rejects.toThrow("one sentence");
    expect(await answerTool(root, "job-a", "Pyxis", "yes", "On nights at Larkfield.")).toEqual({ queued: true });
    expect(await readAnswerInbox(root)).toMatchObject([{ question: "Have you used Pyxis?", answer: "Yes. On nights at Larkfield.", status: "pending" }]);
    expect(await toolNotes(root, "job-b", posting(["Knows Pyxis"]))).toMatchObject([{ state: "yes", where: "On nights at Larkfield." }]);
    await answerTool(root, "job-b", "Pyxis", "no");
    expect(await readAnswerInbox(root)).toEqual([]);
    expect(await toolNotes(root, "job-a", posting(["Knows Pyxis"]))).toMatchObject([{ state: "no" }]);
    await answerTool(root, "job-a", "Pyxis", null);
    expect(asks(await toolNotes(root, "job-a", posting(["Knows Pyxis"])))).toEqual(["Pyxis"]);
  });
  const filing = (action: "add" | "update", evidenceId: string) => async (prompt: string) => ({ response: JSON.stringify({ filings: [{ answerId: /answer-[a-z0-9]+/.exec(prompt)![0], action, file: "context/structured/larkfield.md", evidenceId, year: "2025", project: "Larkfield", claim: "Used Pyxis on nights.", scope: "", publicUse: "eligible" }], skipped: [] }) }) as never;
  it("takes the row a filed Yes made out of the record again", async () => {
    const root = await workspace();
    await answerTool(root, "job-a", "Pyxis", "yes", "On nights at Larkfield.");
    await fileAnswers(root, filing("add", "context:larkfield:pyxis"));
    expect(await readFile(join(root, "context/structured/larkfield.md"), "utf8")).toContain("Used Pyxis on nights.");
    await answerTool(root, "job-a", "Pyxis", "no");
    const text = await readFile(join(root, "context/structured/larkfield.md"), "utf8");
    expect(text).not.toContain("Pyxis");
    expect(text).toContain("PowerChart");
    expect(await toolNotes(root, "job-a", posting(["Knows Pyxis"]))).toMatchObject([{ state: "no" }]);
  });
  it("asks for the correction where the Yes went into a row that says more", async () => {
    const root = await workspace();
    await answerTool(root, "job-a", "Pyxis", "yes", "On nights at Larkfield.");
    await fileAnswers(root, filing("update", "context:larkfield:charts"));
    expect(await answerTool(root, "job-a", "Pyxis", "no")).toEqual({ queued: true });
    expect((await readAnswerInbox(root)).at(-1)).toMatchObject({ status: "pending", answer: expect.stringContaining("No, I have not used Pyxis") });
  });
  it("files nothing that was taken back while Agy read", async () => {
    const root = await workspace();
    await answerTool(root, "job-a", "Pyxis", "yes", "On nights at Larkfield.");
    await fileAnswers(root, async (prompt: string) => { await answerTool(root, "job-a", "Pyxis", "no"); return filing("add", "context:larkfield:pyxis")(prompt); });
    expect(await readFile(join(root, "context/structured/larkfield.md"), "utf8")).not.toContain("Pyxis");
  });
});

describe("What a draft reads", () => {
  it("the snapshot of a draft has the Yes and nothing of the No", async () => {
    const root = await workspace();
    await mkdir(join(root, "jobs/elm-nurse"), { recursive: true });
    await writeFile(join(root, "jobs/elm-nurse/original_jd.md"), "# Nurse\n\n## Requirements\n- Stocks the Pyxis cabinet\n- Knows Omnicell\n");
    await answerTool(root, "elm-nurse", "Pyxis", "yes", "On nights at Larkfield.");
    await answerTool(root, "elm-nurse", "Omnicell", "no");
    const snapshot = await createEvidenceSnapshot(root, "elm-nurse");
    expect(snapshot.evidenceRows.filter((one) => one.evidenceId.startsWith("said:"))).toMatchObject([{ evidenceId: "said:pyxis", employer: null, eligibility: "eligible" }]);
    expect(snapshot.applicationRouting?.selectedEvidenceIds).toContain("said:pyxis");
  });
  it("has a Yes that waits for filing as the person's own words, and never a No or a Skip", async () => {
    const root = await workspace();
    await answerTool(root, "job-a", "Pyxis", "yes", "On nights at Larkfield.");
    await answerTool(root, "job-a", "Omnicell", "no");
    await answerTool(root, "job-a", "Excel", "skip");
    const rows = toolStatementRows(await readToolAnswers(root), []);
    expect(rows).toMatchObject([{ claim: "Pyxis: On nights at Larkfield.", employer: null, eligibility: "eligible" }]);
    // Once a record names it, the record speaks.
    expect(toolStatementRows(await readToolAnswers(root), [{ ...rows[0]!, evidenceId: "context:larkfield:pyxis", claim: "Used Pyxis on nights." }])).toEqual([]);
  });
  it("never makes work experience of a tool that was studied", async () => {
    const root = await workspace();
    await answerTool(root, "job-a", "Pyxis", "yes", "In a course at nursing school.");
    expect(toolStatementRows(await readToolAnswers(root), [])).toMatchObject([{ employer: null, eligibility: "corroboration-required", scope: expect.stringContaining("not used at work") }]);
  });
});
