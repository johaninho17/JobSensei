// A draft is stale only when a file it read changed, never because the selection was rewritten (U135, #295).
// Fictional candidate (Alex Morgan / Northstar Labs).
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildContextManifest, refreshActiveContextManifest } from "../electron/context";
import { changedSnapshotSources, createEvidenceSnapshot } from "../electron/evidence-snapshot";
import { finalizeApplication } from "../electron/application-finalize";
import { citedEvidenceIds, validateJobApplication } from "../electron/application-validation";
import { readTextFile } from "../electron/persistence";

async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "sensei-stale-"));
  for (const dir of [".sensei", "context/structured", "resumes", "jobs/sample-role", "profile"]) await mkdir(join(root, dir), { recursive: true });
  const bullets = ["Supported API integrations.", "Documented integration setup.", "Tested SDK examples.", "Troubleshot authentication failures.", "Translated customer requirements.", "Coordinated implementation feedback.", "Built internal workflow tools.", "Reviewed data mappings.", "Added automated checks.", "Supported deployment validation."];
  await Promise.all([
    writeFile(join(root, "resumes", "base.md"), `# **ALEX MORGAN**\nalex@example.com\n\n## **SKILLS**\n**Engineering:** TypeScript\n\n## **PROFESSIONAL EXPERIENCE**\n### **Northstar Labs**\n*Solutions Engineer* | *2024 - Present*\n${bullets.map((bullet) => `- ${bullet}`).join("\n")}\n\n## **EDUCATION**\n### **Example University**\nBachelor of Science\n`),
    writeFile(join(root, "context", "denylist.md"), "# Career Claim Denylist\n"),
    writeFile(join(root, "context", "structured", "work.md"), `# Work\n\n- source_role: direct project notes\n- confidence: high\n\n| Evidence ID | Year | Project | Explicit claim | Scope note | Source locator | Confidence | Public use |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| context:work:api | 2025 | Northstar Labs | Configured and tested API integrations for customer workflows. | Configuration and testing scope. | Notes | high | eligible |\n`),
    writeFile(join(root, "profile", "candidate.json"), JSON.stringify({ schemaVersion: 1, identity: { fullName: "Alex Morgan", artifactPrefix: "Alex_Morgan" }, sources: { baseResumePath: "resumes/base.md" }, career: {}, preferences: { resume: {}, coverLetter: {} }, truth: {}, updatedAt: "2026-11-10T00:00:00.000Z" })),
    writeFile(join(root, "jobs", "sample-role", "job.json"), JSON.stringify({ company: "Sample", title: "Engineer" })),
    writeFile(join(root, "jobs", "sample-role", "original_jd.txt"), "Sample needs API integration and customer workflow experience."),
  ]);
  await buildContextManifest(root, { structuredPaths: ["context/structured/work.md"], broadPaths: [], careerPaths: [], jobPaths: [], jobIds: [] }, { baseResumePath: "resumes/base.md", secondaryResumePaths: [], linkedinProfilePath: null });
  return root;
}

async function writeBundle(root: string, withLetter: boolean): Promise<void> {
  const snapshot = JSON.parse(await readTextFile(join(root, "jobs", "sample-role", ".sensei", "evidence_snapshot.json")));
  const run = JSON.parse(await readFile(join(root, "jobs", "sample-role", ".sensei", "application_run.json"), "utf8"));
  await writeFile(join(root, "jobs", "sample-role", ".sensei", "application_bundle.json"), JSON.stringify({
    schemaVersion: 1, applicationRunId: run.runId, evidenceSnapshotId: snapshot.snapshotId, canonicalBaselineId: snapshot.canonicalResume.baselineId,
    evaluationMarkdown: "# Application Evaluation\n\n### Requirement Scoring\n| Requirement | Category | Weight | Material | Classification | Evidence |\n| --- | --- | ---: | --- | --- | --- |\n| API integration | core | 100% | yes | direct | context:work:api |",
    resume: { skillsLines: [{ text: "**Engineering:** TypeScript", evidenceIds: [] }], employers: [{ name: "Northstar Labs", bullets: Array.from({ length: 10 }, (_, index) => ({ text: `Configured and tested API integration workflow ${index + 1}.`, evidenceIds: ["context:work:api"] })) }] },
    ...(withLetter ? { coverLetter: { date: "November 10, 2026", recipientLines: ["Hiring Manager", "Sample"], salutation: "Dear Hiring Manager,", bodyParagraphs: [{ sentences: [{ text: "I configured and tested API integrations for customer workflows.", evidenceIds: ["context:work:api"] }] }, { sentences: [{ text: "Thank you for your consideration.", evidenceIds: [] }] }], closing: "Sincerely," } } : {}),
    excludedClaims: [], warnings: [],
  }));
}


const edition = process.env.JOBSENSEI_EDITION;
afterEach(() => { if (edition === undefined) delete process.env.JOBSENSEI_EDITION; else process.env.JOBSENSEI_EDITION = edition; });

describe("stale drafts (U135)", () => {
  it("restarting the app rewrites the selection (README included, defaults) and the draft still finalizes", async () => {
    process.env.JOBSENSEI_EDITION = "recruiter"; // no letter needed, so the bundle is only a resume
    const root = await workspace();
    const snapshot = await createEvidenceSnapshot(root, "sample-role");
    await writeBundle(root, true);
    // What an app restart did: Agy's start wrote the default selection (the whole folder, README too).
    await writeFile(join(root, "context", "structured", "README.md"), "# Work records\n");
    const rewritten = await buildContextManifest(root, {}, { baseResumePath: "resumes/base.md", secondaryResumePaths: [], linkedinProfilePath: null });
    expect(rewritten.selectedCareerPaths).toContain("context/structured/README.md");
    expect(await changedSnapshotSources(root, snapshot)).toEqual([]);
    const report = await finalizeApplication(root, "sample-role", false);
    expect(report.issues.map((issue) => issue.code)).not.toContain("MANIFEST_STALE");
    expect((await validateJobApplication(root, "sample-role")).issues.map((issue) => issue.code)).not.toContain("MANIFEST_STALE");
  });

  it("a row the draft cites changing mid-run still stops it, naming the file and the way out", async () => {
    process.env.JOBSENSEI_EDITION = "recruiter"; // no letter needed, so the bundle is only a resume
    const root = await workspace();
    const snapshot = await createEvidenceSnapshot(root, "sample-role");
    await writeBundle(root, true);
    // The row the draft cites says something else now (#575: a row it doesn't cite never stops it).
    await writeFile(join(root, "context", "structured", "work.md"), (await readFile(join(root, "context", "structured", "work.md"), "utf8")).replace("Configured and tested API integrations", "Documented API integrations"));
    expect(await changedSnapshotSources(root, snapshot)).toEqual(["context/structured/work.md"]);
    await expect(finalizeApplication(root, "sample-role", false)).rejects.toThrow("Stop: begin a fresh run. context/structured/work.md changed after this draft started, so it may use old text. Use Draft application on this job in the app for a new run.");
  });

  it("starting Agy keeps the user's chosen files instead of the defaults", async () => {
    const root = await workspace();
    await writeFile(join(root, "context", "structured", "other.md"), "# Other\n");
    const kept = await refreshActiveContextManifest(root, { baseResumePath: "resumes/base.md", secondaryResumePaths: [], linkedinProfilePath: null });
    expect(kept.selectedStructuredPaths).toEqual(["context/structured/work.md"]);
    await writeFile(join(root, ".sensei", "active-context.json"), "{}");
    const fresh = await refreshActiveContextManifest(root, { baseResumePath: "resumes/base.md", secondaryResumePaths: [], linkedinProfilePath: null });
    expect(fresh.selectedStructuredPaths).toEqual(["context/structured/other.md", "context/structured/work.md"]);
  });
});

// 2026-12-19 (U135, U207): after drafting, only the evidence rows the draft cited count. Records that grow on their
// own (interview stories filed from recordings) must not make every older draft stale.
describe("stale drafts by cited rows (U135)", () => {
  const work = (root: string) => join(root, "context", "structured", "work.md");
  const ROW = "| context:work:api | 2025 | Northstar Labs | Configured and tested API integrations for customer workflows. | Configuration and testing scope. | Notes | high | eligible |";
  async function drafted() {
    process.env.JOBSENSEI_EDITION = "recruiter";
    const root = await workspace();
    const snapshot = await createEvidenceSnapshot(root, "sample-role");
    await writeBundle(root, true);
    const cited = await citedEvidenceIds(join(root, "jobs", "sample-role", ".sensei"), null);
    return { root, snapshot, cited };
  }
  const stale = async (root: string) => (await validateJobApplication(root, "sample-role")).issues.some((issue) => issue.code === "MANIFEST_STALE");

  it("reads the draft's cited IDs from its bundle", async () => {
    const { cited } = await drafted();
    expect([...cited ?? []]).toContain("context:work:api");
  });

  it("an appended row, or prose outside the rows, leaves the draft current", async () => {
    const { root, snapshot, cited } = await drafted();
    const text = await readFile(work(root), "utf8");
    await writeFile(work(root), `${text.replace(ROW, `${ROW}\n| context:work:docs | 2026 | Northstar Labs | Wrote setup guides for new customers. | Documentation scope. | Notes | high | eligible |`)}\nA note added later.\n`);
    expect(await changedSnapshotSources(root, snapshot, cited)).toEqual([]);
    expect(await stale(root)).toBe(false);
  });

  it("an edited cited row makes the draft stale", async () => {
    const { root, snapshot, cited } = await drafted();
    await writeFile(work(root), (await readFile(work(root), "utf8")).replace("Configured and tested API integrations", "Built API integrations"));
    expect(await changedSnapshotSources(root, snapshot, cited)).toEqual(["context/structured/work.md"]);
    expect(await stale(root)).toBe(true);
  });

  it("a removed cited row makes the draft stale", async () => {
    const { root, snapshot, cited } = await drafted();
    await writeFile(work(root), (await readFile(work(root), "utf8")).replace(`${ROW}\n`, ""));
    expect(await changedSnapshotSources(root, snapshot, cited)).toEqual(["context/structured/work.md"]);
    expect(await stale(root)).toBe(true);
  });

  it("a draft with no cited IDs falls back to whole files", async () => {
    const { root, snapshot } = await drafted();
    await writeFile(work(root), `${await readFile(work(root), "utf8")}\nA note added later.\n`);
    expect(await changedSnapshotSources(root, snapshot, null)).toEqual(["context/structured/work.md"]);
    expect(await changedSnapshotSources(root, snapshot)).toEqual(["context/structured/work.md"]);
  });

  // #575: finalize judges a career record the same way, so a recording or answer filed mid-draft never stops it.
  it("rows added mid-draft, or edits to rows the draft doesn't cite, don't stop finalize", async () => {
    const { root } = await drafted();
    const text = await readFile(work(root), "utf8");
    await writeFile(work(root), text.replace(ROW, `${ROW}\n| context:work:docs | 2026 | Northstar Labs | Wrote setup guides for new customers. | Documentation scope. | Notes | high | eligible |`));
    const report = await finalizeApplication(root, "sample-role", false);
    expect(report.issues.map((issue) => issue.code)).not.toContain("MANIFEST_STALE");
  });

  it("the first rows in a record that had none don't stop finalize; prose in a file with no table does", async () => {
    process.env.JOBSENSEI_EDITION = "recruiter";
    const root = await workspace();
    const stories = join(root, "context", "structured", "interview-stories.md");
    const notes = join(root, "context", "structured", "notes.md");
    const empty = "# Interview stories\n\n| Evidence ID | Year | Project | Explicit claim | Scope note | Source locator | Confidence | Public use |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n";
    await writeFile(stories, empty);
    await writeFile(notes, "# Notes\n\nPlain notes with no table.\n");
    await buildContextManifest(root, { structuredPaths: ["context/structured/work.md", "context/structured/interview-stories.md", "context/structured/notes.md"], broadPaths: [], careerPaths: [], jobPaths: [], jobIds: [] }, { baseResumePath: "resumes/base.md", secondaryResumePaths: [], linkedinProfilePath: null });
    await createEvidenceSnapshot(root, "sample-role");
    await writeBundle(root, true);
    await writeFile(stories, `${empty}| context:interview-stories:retries | 2025 | skill | Found failed webhook retries. | As said. | Debrief | high | eligible |\n`);
    await expect(finalizeApplication(root, "sample-role", false)).resolves.toBeTruthy();
    await writeFile(notes, "# Notes\n\nDifferent notes.\n");
    await expect(finalizeApplication(root, "sample-role", false)).rejects.toThrow("context/structured/notes.md changed after this draft started");
  });

  it("a removed cited row, an edited posting, or an edited base resume still stops finalize", async () => {
    for (const [path, from, to] of [["context/structured/work.md", `${ROW}\n`, ""], ["jobs/sample-role/original_jd.txt", "API integration", "phone support"], ["resumes/base.md", "Supported API integrations.", "Supported phone calls."]] as const) {
      const { root } = await drafted();
      const file = join(root, path);
      await writeFile(file, (await readFile(file, "utf8")).replace(from, to));
      await expect(finalizeApplication(root, "sample-role", false), path).rejects.toThrow(`${path} changed after this draft started`);
    }
  });

  // Tester, 2026-12-22: a cited row marked "do not use" mid-draft still passed. The whole row counts, not a list of columns.
  const swap = (from: string, to: string) => (text: string) => { const next = text.replace(from, to); expect(next).not.toBe(text); return next; };
  const rowWith = (from: string, to: string) => swap(ROW, ROW.replace(from, to));
  const MADE_UNUSABLE: Array<[string, (text: string) => string]> = [
    ["public use: do not use", rowWith("| eligible |", "| do not use |")],
    ["public use: a limit that still says eligible", rowWith("| eligible |", "| eligible without the customer's name |")],
    ["confidence: contradicted", rowWith("| high |", "| contradicted |")],
    ["confidence: low, corroboration required", rowWith("| high | eligible |", "| low | corroboration required |")],
    ["source: a practice interview", rowWith("| Notes |", "| Mock interview |")],
    ["year", rowWith("| 2025 |", "| 2019 |")],
    ["scope", rowWith("Configuration and testing scope.", "Observed only.")],
    ["a column the app has no name for", (text) => text.replace("| Public use |", "| Public use | Restriction |").replace("| --- | --- |\n| context", "| --- | --- | --- |\n| context").replace(ROW, `${ROW} under NDA |`)],
    ["the record no longer belongs to an employer", swap("- confidence: high", "- confidence: high\n- employer: none")],
    ["the row can't be read (a cell is missing)", rowWith("| Notes | high |", "| high |")],
    ["the table can't be read (no Evidence ID column)", swap("| Evidence ID |", "| Ref |")],
    ["the claim is blank", rowWith("Configured and tested API integrations for customer workflows.", "")],
  ];
  it.each(MADE_UNUSABLE)("a cited row changed mid-draft stops finalize and marks a finished draft stale: %s", async (_name, change) => {
    for (const edition of ["recruiter", "solo"]) {
      const { root, snapshot, cited } = await drafted();
      process.env.JOBSENSEI_EDITION = edition;
      await writeFile(work(root), change(await readFile(work(root), "utf8")));
      expect(await changedSnapshotSources(root, snapshot, cited), edition).toEqual(["context/structured/work.md"]);
      expect(await stale(root), edition).toBe(true);
      await expect(finalizeApplication(root, "sample-role", false), edition).rejects.toThrow("context/structured/work.md changed after this draft started");
    }
  });

  it("a file-wide default counts for the cited rows that rely on it, and a deleted record stops the draft", async () => {
    process.env.JOBSENSEI_EDITION = "recruiter";
    const root = await workspace();
    await writeFile(work(root), (await readFile(work(root), "utf8")).replace("| Notes | high |", "| Notes |  |"));
    const snapshot = await createEvidenceSnapshot(root, "sample-role");
    const cited = new Set(["context:work:api"]);
    const text = await readFile(work(root), "utf8");
    await writeFile(work(root), text.replace("- confidence: high", "- confidence: contradicted"));
    expect(await changedSnapshotSources(root, snapshot, cited)).toEqual(["context/structured/work.md"]);
    await rm(work(root));
    expect(await changedSnapshotSources(root, snapshot, cited)).toEqual(["context/structured/work.md"]);
  });

  it("the same changes to a row the draft doesn't cite, or only new spacing in the table, leave it current", async () => {
    process.env.JOBSENSEI_EDITION = "recruiter";
    const root = await workspace();
    const OTHER = "| context:work:docs | 2024 | Northstar Labs | Wrote setup guides for new customers. | Documentation scope. | Notes | high | eligible |";
    const start = (await readFile(work(root), "utf8")).replace(ROW, `${ROW}\n${OTHER}`);
    await writeFile(work(root), start);
    const snapshot = await createEvidenceSnapshot(root, "sample-role");
    await writeBundle(root, true);
    const cited = await citedEvidenceIds(join(root, "jobs", "sample-role", ".sensei"), null);
    expect(cited?.has("context:work:docs")).toBe(false);
    for (const text of [
      start.replace(OTHER, OTHER.replace("| eligible |", "| do not use |")),
      start.replace(OTHER, OTHER.replace("| high |", "| contradicted |")),
      start.replace(`${OTHER}\n`, ""),
      start.replace(OTHER, OTHER.replace("| Notes | high |", "| high |")),
      start.replace(ROW, ROW.replaceAll(" | ", "   |  ")),
    ]) {
      expect(text).not.toBe(start);
      await writeFile(work(root), text);
      expect(await changedSnapshotSources(root, snapshot, cited)).toEqual([]);
    }
    await expect(finalizeApplication(root, "sample-role", false)).resolves.toBeTruthy();
  });
});
