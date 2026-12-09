// A cover letter that cites too little evidence for a career arc is a draft Agy can fix, not a stopped run.
// Fictional candidate (Alex Morgan / Northstar Labs).
import { readFileSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildContextManifest } from "../electron/context";
import { createEvidenceSnapshot } from "../electron/evidence-snapshot";
import { FIX_DRAFT, finalizeApplication } from "../electron/application-finalize";
import { readTextFile } from "../electron/persistence";

const temps: string[] = [];
const edition = process.env.JOBSENSEI_EDITION;
afterEach(async () => {
  if (edition === undefined) delete process.env.JOBSENSEI_EDITION; else process.env.JOBSENSEI_EDITION = edition;
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
const exists = (path: string) => stat(path).then(() => true, () => false);

async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "sensei-arc-"));
  temps.push(root);
  for (const dir of [".sensei", "context/structured", "resumes", "jobs/sample-role", "profile"]) await mkdir(join(root, dir), { recursive: true });
  const current = ["Supported API integrations.", "Documented integration setup.", "Tested SDK examples.", "Troubleshot authentication failures.", "Translated customer requirements."];
  const prior = ["Answered customer support tickets.", "Wrote help center articles.", "Escalated product defects.", "Trained new support staff.", "Tracked ticket trends."];
  await Promise.all([
    writeFile(join(root, "resumes", "base.md"), `# **ALEX MORGAN**\nalex@example.com\n\n## **SKILLS**\n**Engineering:** TypeScript\n\n## **PROFESSIONAL EXPERIENCE**\n### **Northstar Labs**\n*Solutions Engineer* | *2024 - Present*\n${current.map((b) => `- ${b}`).join("\n")}\n\n### **Harbor Support Co**\n*Support Specialist* | *2020 - 2024*\n${prior.map((b) => `- ${b}`).join("\n")}\n\n## **EDUCATION**\n### **Example University**\nBachelor of Science\n`),
    writeFile(join(root, "context", "denylist.md"), "# Career Claim Denylist\n"),
    writeFile(join(root, "context", "structured", "work.md"), `# Work\n\n- source_role: direct project notes\n- confidence: high\n\n| Evidence ID | Year | Project | Explicit claim | Scope note | Source locator | Confidence | Public use |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| context:work:api | 2025 | Northstar Labs | Configured and tested API integrations for customer workflows. | Configuration and testing scope. | Notes | high | eligible |\n| context:work:support | 2021 | Harbor Support Co | Answered customer support tickets about integration setup. | Support scope. | Notes | high | eligible |\n`),
    writeFile(join(root, "profile", "candidate.json"), JSON.stringify({ schemaVersion: 1, identity: { fullName: "Alex Morgan", artifactPrefix: "Alex_Morgan" }, sources: { baseResumePath: "resumes/base.md" }, career: {}, preferences: { resume: {}, coverLetter: {} }, truth: {}, updatedAt: "2026-11-10T00:00:00.000Z" })),
    writeFile(join(root, "jobs", "sample-role", "job.json"), JSON.stringify({ company: "Sample", title: "Engineer" })),
    writeFile(join(root, "jobs", "sample-role", "original_jd.txt"), "Sample needs API integration, customer support, and workflow experience."),
  ]);
  await buildContextManifest(root, { structuredPaths: ["context/structured/work.md"], broadPaths: [], careerPaths: [], jobPaths: [], jobIds: [] }, { baseResumePath: "resumes/base.md", secondaryResumePaths: [], linkedinProfilePath: null });
  return root;
}

type Sentence = { text: string; evidenceIds: string[] };
async function writeBundle(root: string, sentences: Sentence[]): Promise<void> {
  const state = join(root, "jobs", "sample-role", ".sensei");
  const snapshot = JSON.parse(await readTextFile(join(state, "evidence_snapshot.json")));
  const run = JSON.parse(await readFile(join(state, "application_run.json"), "utf8"));
  await writeFile(join(state, "application_bundle.json"), JSON.stringify({
    schemaVersion: 1, applicationRunId: run.runId, evidenceSnapshotId: snapshot.snapshotId, canonicalBaselineId: snapshot.canonicalResume.baselineId,
    evaluation: {
      requirements: [{ id: "req:1", category: "core", classification: "direct", evidenceId: null, blocker: false }],
      topStrength: "Hands-on API integration work.", mainGap: null, recommendation: "Apply.",
    },
    resume: {
      skillsLines: [{ text: "**Engineering:** TypeScript", evidenceIds: [] }],
      employers: [
        { name: "Northstar Labs", bullets: Array.from({ length: 5 }, (_, i) => ({ text: `Configured and tested API integration workflow ${i + 1}.`, evidenceIds: ["context:work:api"] })) },
        { name: "Harbor Support Co", bullets: Array.from({ length: 5 }, (_, i) => ({ baseline: i + 1 })) },
      ],
    },
    coverLetter: { date: "November 10, 2026", recipientLines: ["Hiring Manager", "Sample"], salutation: "Dear Hiring Manager,", bodyParagraphs: [{ sentences }, { sentences: [{ text: "Thank you for your consideration.", evidenceIds: [] }] }], closing: "Sincerely," },
    excludedClaims: [], warnings: [],
  }));
}

describe("career arc from the letter", () => {
  it("sends a letter citing one row back to fix, instead of stopping the run", async () => {
    delete process.env.JOBSENSEI_EDITION;
    const root = await workspace();
    await createEvidenceSnapshot(root, "sample-role");
    await writeBundle(root, [
      { text: "I configured and tested API integrations for customer workflows.", evidenceIds: ["context:work:api"] },
      { text: "That integration work is what I would bring to Sample.", evidenceIds: ["context:work:api"] },
    ]);
    await expect(finalizeApplication(root, "sample-role", false)).rejects.toThrow(`${FIX_DRAFT} the cover letter's factual sentences cite only one set of evidence`);
    expect(await exists(join(root, "jobs", "sample-role", "cover_letter.md"))).toBe(false);
  });

  it("finalizes once two sentences cite different rows, giving each stage only its new evidence", async () => {
    delete process.env.JOBSENSEI_EDITION;
    const root = await workspace();
    await createEvidenceSnapshot(root, "sample-role");
    await writeBundle(root, [
      { text: "I started out answering customer support tickets about integration setup.", evidenceIds: ["context:work:support"] },
      { text: "Now I configure and test API integrations for customer workflows, building on that support work.", evidenceIds: ["context:work:support", "context:work:api"] },
    ]);
    await finalizeApplication(root, "sample-role", false);
    expect(await exists(join(root, "jobs", "sample-role", "cover_letter.md"))).toBe(true);
    const evidence = JSON.parse(await readFile(join(root, "jobs", "sample-role", ".sensei", "application_evidence.json"), "utf8"));
    expect(evidence.coverLetter.careerArc.map((stage: { evidenceIds: string[] }) => stage.evidenceIds)).toEqual([["context:work:support"], ["context:work:api"]]);
  });

  it("the pipeline skill tells Agy the arc needs two different rows, even for a stretch role", () => {
    const skill = readFileSync(".agents/skills/jobsensei-application-pipeline/SKILL.md", "utf8");
    expect(skill).toContain("At least two letter sentences must cite different routed rows");
    expect(skill).toContain("even for a stretch role");
  });
});
