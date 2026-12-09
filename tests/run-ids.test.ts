// The app fills in the run, snapshot, and baseline IDs on Agy's bundle (#375): Agy never copies 64-character hashes,
// so one wrong character can no longer throw away a finished draft. Fictional candidate (Alex Morgan).
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { workspace } from "./fixtures/sample-workspace";
import { createEvidenceSnapshot } from "../electron/evidence-snapshot";
import { finalizeApplication } from "../electron/application-finalize";
import { agyBundleSchema, stampBundle } from "../src/shared/schemas";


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

  it("finalizing a job that doesn't exist creates no folder (#391)", async () => {
    const root = await workspace();
    const report = await finalizeApplication(root, "no-such-job", true);
    expect(report.status).toBe("not_ready");
    expect(existsSync(join(root, "jobs", "no-such-job"))).toBe(false);
  });

  it("Agy is never asked to copy the IDs", () => {
    const skill = readFileSync(".agents/skills/jobsensei-application-pipeline/SKILL.md", "utf8");
    expect(skill).not.toMatch(/"applicationRunId"|"evidenceSnapshotId"|"canonicalBaselineId"/);
    const snapshotCli = readFileSync("electron/evidence-snapshot.ts", "utf8");
    const printed = snapshotCli.slice(snapshotCli.indexOf("process.stdout.write(`${JSON.stringify({"), snapshotCli.indexOf("next: `Read jobs/"));
    expect(printed).not.toMatch(/runId:|snapshotId:|canonicalBaselineId:/);
  });
});
