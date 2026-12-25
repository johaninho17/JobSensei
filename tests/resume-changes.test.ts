// What changed (#351): the tailored resume against the base resume, bullet by bullet. Fictional candidate (Alex Morgan).
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { compareBullets, compareResume, wordDiff } from "../src/shared/resume-changes";
import { loadCanonicalResumeBaseline } from "../electron/canonical-resume";
import { resumeChangesFor } from "../electron/resume-changes";

describe("resume changes", () => {
  it("marks words a reworded bullet added and removed", () => {
    expect(wordDiff("Led onboarding for 40 customers", "Led API onboarding for 40 enterprise customers")).toEqual([
      { text: "Led", change: "same" }, { text: "API", change: "added" }, { text: "onboarding for 40", change: "same" }, { text: "enterprise", change: "added" }, { text: "customers", change: "same" },
    ]);
  });

  it("pairs each tailored bullet with its base bullet: unchanged, reworded, added, removed", () => {
    const base = ["Ran onboarding for new customers across three regions", "Wrote the support runbook used by the whole team", "Planned the quarterly offsite"];
    const tailored = ["Wrote the support runbook used by the whole team", "Ran API onboarding for new enterprise customers across three regions", "Built a dashboard for ticket trends"];
    const changes = compareBullets(base, tailored);
    // A removed bullet shows where it stood in the base: after the bullet that took the base line before it.
    expect(changes.map((change) => change.state)).toEqual(["unchanged", "reworded", "removed", "added"]);
    expect(changes[1]).toMatchObject({ before: base[0], text: tailored[1] });
    expect(changes[2]).toMatchObject({ text: "Planned the quarterly offsite" });
  });

  it("ignores bold and spacing, and counts every changed line", () => {
    const result = compareResume(
      [{ name: "Skills", lines: ["**Tools:** SQL, Python"] }, { name: "Northstar Labs", lines: ["Cut response time by **30%**", "Mentored two new hires"] }],
      [{ name: "Skills", lines: ["Tools: SQL,  Python"] }, { name: "Northstar Labs", lines: ["Cut first response time by 30%", "Mentored two new hires"] }],
    );
    expect(result.sections[0]!.changes).toEqual([{ state: "unchanged", text: "Tools: SQL, Python" }]);
    expect(result.sections[1]!.changes.map((change) => change.state)).toEqual(["reworded", "unchanged"]);
    expect(result.changed).toBe(1);
  });
});

describe("resume changes for a job", () => {
  let workspace = "";
  afterEach(async () => { if (workspace) await rm(workspace, { recursive: true, force: true }); });

  it("compares the job's resume with the snapshot's base resume", async () => {
    workspace = await mkdtemp(join(tmpdir(), "jobsensei-changes-"));
    const base = await readFile(join(__dirname, "../examples/demo-workspace/resumes/Alex_Morgan_Resume.md"), "utf8");
    await mkdir(join(workspace, "resumes"), { recursive: true });
    await writeFile(join(workspace, "resumes/Alex_Morgan_Resume.md"), base);
    const baseline = await loadCanonicalResumeBaseline(workspace, "resumes/Alex_Morgan_Resume.md");
    const job = join(workspace, "jobs/northstar-labs-solutions-engineer");
    await mkdir(join(job, ".sensei"), { recursive: true });
    await writeFile(join(job, ".sensei/evidence_snapshot.json"), JSON.stringify({ canonicalResume: baseline }));
    const first = baseline.employers[0]!.originalBullets[0]!;
    await writeFile(join(job, "Alex_Morgan_Resume.md"), base.replace(first, `${first} for enterprise accounts`));

    const changes = (await resumeChangesFor(workspace, "northstar-labs-solutions-engineer"))!;
    expect(changes.changed).toBe(1);
    const role = changes.sections.find((section) => section.changes.some((change) => change.state === "reworded"))!;
    expect(role.changes.find((change) => change.state === "reworded")).toMatchObject({ words: expect.arrayContaining([{ text: "for enterprise accounts", change: "added" }]) });
  });

  it("has nothing to compare without a snapshot", async () => {
    workspace = await mkdtemp(join(tmpdir(), "jobsensei-changes-"));
    await mkdir(join(workspace, "jobs/plain-job"), { recursive: true });
    expect(await resumeChangesFor(workspace, "plain-job")).toBeNull();
  });
});

describe("Compare with base for the cover letter (#550)", () => {
  it("compares the job's letter with the base letter paragraph by paragraph", async () => {
    const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { letterChangesFor } = await import("../electron/resume-changes");
    const root = await mkdtemp(join(tmpdir(), "letter-changes-"));
    try {
      const opening = "I build integrations that keep partner data flowing, and I like the hard cases where two systems disagree.";
      const closing = "I would welcome the chance to talk about how this experience fits the team and the work ahead of it.";
      await mkdir(join(root, "cover-letters"), { recursive: true });
      await writeFile(join(root, "cover-letters", "base-cover-letter.md"), `Dear team,\n\n${opening}\n\n${closing}\n\nAlex Morgan\n`);
      await mkdir(join(root, "jobs", "northwind-support"), { recursive: true });
      await writeFile(join(root, "jobs", "northwind-support", "Alex_Northwind_Cover_Letter.md"),
        `Dear Northwind team,\n\n${opening.replace("partner data", "Northwind's partner data")}\n\n${closing}\n\nAlex Morgan\n`);
      const changes = await letterChangesFor(root, "northwind-support");
      expect(changes?.changed).toBe(1);
      expect(changes?.sections[0]?.changes.map((change) => change.state)).toEqual(["reworded", "unchanged"]);
      expect(await letterChangesFor(root, "no-letter-here").catch(() => "missing")).toBe(null);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

describe("Compare with base reads a gzipped snapshot (#550)", () => {
  it("finds the base resume in the demo job's compressed snapshot", async () => {
    const { resumeChangesFor } = await import("../electron/resume-changes");
    const changes = await resumeChangesFor("examples/demo-workspace", "parcelwren-carrier-integrations-engineer");
    expect(changes).not.toBeNull();
    expect(changes!.sections.length).toBeGreaterThan(0);
  });
});
