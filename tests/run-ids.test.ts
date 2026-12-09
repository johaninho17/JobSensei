// The app fills in the run, snapshot, and baseline IDs on Agy's bundle (#375): Agy never copies 64-character hashes,
// so one wrong character can no longer throw away a finished draft. Fictional candidate (Alex Morgan).
import { readFileSync } from "node:fs";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildContextManifest } from "../electron/context";
import { createEvidenceSnapshot } from "../electron/evidence-snapshot";
import { finalizeApplication } from "../electron/application-finalize";
import { agyBundleSchema, stampBundle } from "../src/shared/schemas";

async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "sensei-stale-"));
  for (const dir of [".sensei", "context/structured", "resumes", "jobs/sample-role", "profile"]) await mkdir(join(root, dir), { recursive: true });
  const bullets = ["Supported API integrations.", "Documented integration setup.", "Tested SDK examples.", "Troubleshot authentication failures.", "Translated customer requirements.", "Coordinated implementation feedback.", "Built internal workflow tools.", "Reviewed data mappings.", "Added automated checks.", "Supported deployment validation."];
  await Promise.all([
    writeFile(join(root, "resumes", "base.md"), `# **ALEX MORGAN**\nalex@example.com\n\n## **SKILLS**\n**Engineering:** TypeScript\n\n## **PROFESSIONAL EXPERIENCE**\n### **Northstar Labs**\n*Solutions Engineer* | *2024 - Present*\n${bullets.map((bullet) => `- ${bullet}`).join("\n")}\n\n## **EDUCATION**\n### **Example University**\nBachelor of Science\n`),
    writeFile(join(root, "context", "denylist.md"), "# Career Claim Denylist\n"),
    writeFile(join(root, "context", "structured", "work.md"), `# Work\n\n- source_role: direct project notes\n- confidence: high\n\n| Evidence ID | Year | Project | Explicit claim | Scope note | Source locator | Confidence | Public use |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| context:work:api | 2025 | Northstar Labs | Configured and tested API integrations for customer workflows. | Configuration and testing scope. | Notes | high | eligible |\n| context:work:docs | 2025 | Northstar Labs | Wrote setup guides for customer integrations. | Documentation scope. | Notes | high | eligible |\n`),
    writeFile(join(root, "profile", "candidate.json"), JSON.stringify({ schemaVersion: 1, identity: { fullName: "Alex Morgan", artifactPrefix: "Alex_Morgan" }, sources: { baseResumePath: "resumes/base.md" }, career: {}, preferences: { resume: {}, coverLetter: {} }, truth: {}, updatedAt: "2026-11-10T00:00:00.000Z" })),
    writeFile(join(root, "jobs", "sample-role", "job.json"), JSON.stringify({ company: "Sample", title: "Engineer" })),
    writeFile(join(root, "jobs", "sample-role", "original_jd.txt"), "Sample needs API integration and customer workflow experience."),
  ]);
  await buildContextManifest(root, { structuredPaths: ["context/structured/work.md"], broadPaths: [], careerPaths: [], jobPaths: [], jobIds: [] }, { baseResumePath: "resumes/base.md", secondaryResumePaths: [], linkedinProfilePath: null });
  return root;
}

const agy = { requirements: [{ id: "req:1", category: "core", classification: "direct", evidenceId: null, blocker: false }, { id: "req:2", category: "technical", classification: "gap", evidenceId: null, blocker: false }], topStrength: null, mainGap: null, recommendation: null };

async function writeBundle(root: string, ids: Record<string, string>): Promise<void> {
  await writeFile(join(root, "jobs", "sample-role", ".sensei", "application_bundle.json"), JSON.stringify({
    schemaVersion: 1, ...ids, evaluation: agy,
    resume: { skillsLines: [{ text: "**Engineering:** TypeScript", evidenceIds: [] }], employers: [{ name: "Northstar Labs", bullets: Array.from({ length: 10 }, (_, index) => ({ text: `Configured and tested API integration workflow ${index + 1}.`, evidenceIds: ["context:work:api"] })) }] },
    coverLetter: { date: "November 10, 2026", recipientLines: ["Hiring Manager", "Sample"], salutation: "Dear Hiring Manager,", bodyParagraphs: [{ sentences: [{ text: "I configured and tested API integrations for customer workflows.", evidenceIds: ["context:work:api"] }, { text: "I wrote the setup guides customers used for those integrations.", evidenceIds: ["context:work:docs"] }] }, { sentences: [{ text: "Thank you for your consideration.", evidenceIds: [] }] }], closing: "Sincerely," },
    excludedClaims: [], warnings: [],
  }));
}

describe("the app stamps the run IDs (#375)", () => {
  it("replaces whatever Agy wrote with the pinned run's IDs", () => {
    const bundle = agyBundleSchema.parse({ schemaVersion: 1, applicationRunId: "typo", evaluation: agy, resume: { skillsLines: [{ text: "**Engineering:** TypeScript", evidenceIds: [] }], employers: [{ name: "Northstar Labs", bullets: [{ text: "Built tools.", evidenceIds: [] }] }] } });
    const stamped = stampBundle(bundle, { runId: "run-1", snapshotId: "snap-1", canonicalBaselineId: "base-1" }, null);
    expect([stamped.applicationRunId, stamped.evidenceSnapshotId, stamped.canonicalBaselineId]).toEqual(["run-1", "snap-1", "base-1"]);
  });

  it("finalizes a bundle with no IDs and one with a mistyped snapshot ID", async () => {
    for (const ids of [{}, { applicationRunId: "x", evidenceSnapshotId: "bf1a8002d585fa23f82e02fe2038e6a62f69c068962ddaf99af3316b55951a78" }]) {
      const root = await workspace();
      await createEvidenceSnapshot(root, "sample-role");
      await writeBundle(root, ids);
      const report = await finalizeApplication(root, "sample-role", false);
      expect(report.issues.map((issue) => issue.message).join(" ")).not.toContain("pinned");
      expect(report.status).not.toBe("not_ready");
    }
  });

  it("finalizing a passed run again keeps its result (#377)", async () => {
    const root = await workspace();
    await createEvidenceSnapshot(root, "sample-role");
    await writeBundle(root, {});
    const first = await finalizeApplication(root, "sample-role", true);
    expect(first.status).toBe("passed");
    const second = await finalizeApplication(root, "sample-role", true);
    expect(second.issues.map((issue) => issue.code)).not.toContain("VALIDATION_BUDGET_EXHAUSTED");
    expect(second.status).toBe(first.status);
  });

  it("Agy is never asked to copy the IDs", () => {
    const skill = readFileSync(".agents/skills/jobsensei-application-pipeline/SKILL.md", "utf8");
    expect(skill).not.toMatch(/"applicationRunId"|"evidenceSnapshotId"|"canonicalBaselineId"/);
    const snapshotCli = readFileSync("electron/evidence-snapshot.ts", "utf8");
    const printed = snapshotCli.slice(snapshotCli.indexOf("process.stdout.write(`${JSON.stringify({"), snapshotCli.indexOf("next: `Read jobs/"));
    expect(printed).not.toMatch(/runId:|snapshotId:|canonicalBaselineId:/);
  });
});
