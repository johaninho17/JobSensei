// A draft is stale only when a file it read changed, never because the selection was rewritten (U135, #295).
// Fictional candidate (Alex Morgan / Northstar Labs).
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildContextManifest, refreshActiveContextManifest } from "../electron/context";
import { changedSnapshotSources, createEvidenceSnapshot } from "../electron/evidence-snapshot";
import { finalizeApplication } from "../electron/application-finalize";
import { validateJobApplication } from "../electron/application-validation";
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

  it("a career file the draft read changing mid-run still stops it, naming the file and the way out", async () => {
    process.env.JOBSENSEI_EDITION = "recruiter"; // no letter needed, so the bundle is only a resume
    const root = await workspace();
    const snapshot = await createEvidenceSnapshot(root, "sample-role");
    await writeBundle(root, true);
    await writeFile(join(root, "context", "structured", "work.md"), `${await readFile(join(root, "context", "structured", "work.md"), "utf8")}\nEdited.\n`);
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
