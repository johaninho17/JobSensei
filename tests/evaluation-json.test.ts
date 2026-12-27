// The fit evaluation is data end to end (#306, U140): Agy writes `evaluation` JSON, the app scores it, and the job
// page draws the scored view from the application status, never from markdown. Fictional candidate (Alex Morgan).
import { readFileSync } from "node:fs";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildContextManifest } from "../electron/context";
import { createEvidenceSnapshot } from "../electron/evidence-snapshot";
import { finalizeApplication } from "../electron/application-finalize";
import { getJobApplicationStatus } from "../electron/application-validation";
import { readTextFile } from "../electron/persistence";
import { evaluationView, DEFAULT_FIT_SETTINGS } from "../electron/fit-scoring";
import { agyEvaluationSchema, evaluationMarkdownFromAgy } from "../src/shared/evaluation";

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

async function writeBundle(root: string, withLetter: boolean, evaluation: unknown): Promise<void> {
  const snapshot = JSON.parse(await readTextFile(join(root, "jobs", "sample-role", ".sensei", "evidence_snapshot.json")));
  const run = JSON.parse(await readFile(join(root, "jobs", "sample-role", ".sensei", "application_run.json"), "utf8"));
  await writeFile(join(root, "jobs", "sample-role", ".sensei", "application_bundle.json"), JSON.stringify({
    schemaVersion: 1, applicationRunId: run.runId, evidenceSnapshotId: snapshot.snapshotId, canonicalBaselineId: snapshot.canonicalResume.baselineId,
    evaluation,
    resume: { skillsLines: [{ text: "**Engineering:** TypeScript", evidenceIds: [] }], employers: [{ name: "Northstar Labs", bullets: Array.from({ length: 10 }, (_, index) => ({ text: `Configured and tested API integration workflow ${index + 1}.`, evidenceIds: ["context:work:api"] })) }] },
    ...(withLetter ? { coverLetter: { date: "November 10, 2026", recipientLines: ["Hiring Manager", "Sample"], salutation: "Dear Hiring Manager,", bodyParagraphs: [{ sentences: [{ text: "I configured and tested API integrations for customer workflows.", evidenceIds: ["context:work:api"] }] }, { sentences: [{ text: "Thank you for your consideration.", evidenceIds: [] }] }], closing: "Sincerely," } } : {}),
    excludedClaims: [], warnings: [],
  }));
}


const edition = process.env.JOBSENSEI_EDITION;
afterEach(() => { if (edition === undefined) delete process.env.JOBSENSEI_EDITION; else process.env.JOBSENSEI_EDITION = edition; });

const agy = {
  requirements: [
    { id: "req:1", category: "core", classification: "direct", evidenceId: null, blocker: false },
    { id: "req:2", category: "technical", classification: "gap", evidenceId: null, blocker: false },
  ],
  topStrength: "Hands-on API integration work.",
  mainGap: null,
  recommendation: "Apply.",
};

describe("fit evaluation as data (#306)", () => {
  it("leaves an unsupported line empty and refuses filler", () => {
    expect(agyEvaluationSchema.parse(agy).mainGap).toBeNull();
    expect(agyEvaluationSchema.safeParse({ ...agy, mainGap: "TBD" }).success).toBe(false);
    expect(agyEvaluationSchema.safeParse({ ...agy, mainGap: "N/A" }).success).toBe(false);
  });

  it("turns Agy's evaluation into the table the scorer reads", () => {
    const view = evaluationView(evaluationMarkdownFromAgy(agyEvaluationSchema.parse(agy)), DEFAULT_FIT_SETTINGS, agyEvaluationSchema.parse(agy));
    expect(view?.requirements.map((row) => row.classification)).toEqual(["direct", "gap"]);
    expect(view?.topStrength).toBe("Hands-on API integration work.");
    expect(view?.mainGap).toBeNull();
  });

  it("finalizes a bundle with `evaluation` and the status carries the scored view", async () => {
    process.env.JOBSENSEI_EDITION = "recruiter";
    const root = await workspace();
    await createEvidenceSnapshot(root, "sample-role");
    await writeBundle(root, true, agy);
    const report = await finalizeApplication(root, "sample-role", false);
    expect(report.fitScore).not.toBeNull();
    expect(await readFile(join(root, "jobs", "sample-role", "evaluation.md"), "utf8")).toContain("### Requirement Scoring");
    const status = await getJobApplicationStatus(root, "sample-role");
    expect(status.evaluation?.score).toBe(report.fitScore);
    expect(status.evaluation?.recommendation).toBe("Apply.");
    expect(status.evaluation?.requirements.length).toBeGreaterThan(0);
  });

  it("a bundle with no evaluation is sent back to fix", async () => {
    process.env.JOBSENSEI_EDITION = "recruiter";
    const root = await workspace();
    await createEvidenceSnapshot(root, "sample-role");
    await writeBundle(root, true, undefined);
    await expect(finalizeApplication(root, "sample-role", false)).rejects.toThrow("Fix the draft and run finalize once more: the bundle has no `evaluation`");
  });

  it("Agy is told to write data, and the job page draws the evaluation from the status", () => {
    const skill = readFileSync(".agents/skills/jobsensei-application-pipeline/SKILL.md", "utf8");
    expect(skill).toContain('"evaluation": {');
    expect(skill).not.toContain("evaluationMarkdown");
    expect(readFileSync("src/renderer/JobChecks.tsx", "utf8")).toContain("status?.evaluation ? <EvaluationPanel jobId={job.id} view={status.evaluation} stretch={job.stretch} settings={job.hasApplicationMaterials ? jobSettingsScore(job.settingsScore) : null} />");
  });
});

// #343: the "leave it empty, never guess" rule made Agy rate lower on the same evidence (median 3.4 → 2.5 after Dec 2).
// It covers text fields only; ratings follow the closest evidence row.
describe("the empty-field rule never reaches ratings", () => {
  it("scopes the rule to text and rates by the closest evidence row", () => {
    const agents = readFileSync("AGENTS.md", "utf8");
    expect(agents).toMatch(/a text field you can't support stays `null`/);
    expect(agents).toMatch(/This is about text, not ratings/);
    const pipeline = readFileSync(".agents/skills/jobsensei-application-pipeline/SKILL.md", "utf8");
    expect(pipeline).toMatch(/Rate by the closest evidence row[^.]*`evidenceIds`[^.]*`gap` only when no row touches the requirement/);
  });
});
