// A draft is judged against the candidate's own base resume, whatever its length or section order (#591), and a draft
// refused for its shape can be fixed and checked once more (#602). Fictional candidates only.
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resumeArtifactStats } from "../electron/application-artifacts";
import { finalizeApplication } from "../electron/application-finalize";
import { buildContextManifest } from "../electron/context";
import { createEvidenceSnapshot } from "../electron/evidence-snapshot";

const fixture = (name: string) => readFile(join(__dirname, "fixtures", "resumes", name), "utf8");
const bullets = (count: number, what: string) => Array.from({ length: count }, (_, index) => `- Handled ${what} task ${index + 1} for the evening shift.`).join("\n");
const sections = {
  skills: "## Skills\n**Service:** Scheduling, Inventory",
  experience: (first: number, second: number) => `## Professional Experience\n### **Larkfield Goods**\n*Shift Lead* | *2022 - Present*\n${bullets(first, "floor")}\n\n### **Bramble Market**\n*Cashier* | *2018 - 2022*\n${bullets(second, "register")}`,
  education: "## Education\n### **Example College**\nCertificate",
};
const resume = (...parts: string[]) => `# **ALEX MORGAN**\nalex@example.com\n\n${parts.join("\n\n")}\n`;

async function job(base: string) {
  const root = await mkdtemp(join(tmpdir(), "sensei-shape-"));
  for (const dir of [".sensei", "context/structured", "resumes", "jobs/sample-role/.sensei", "profile"]) await mkdir(join(root, dir), { recursive: true });
  await Promise.all([
    writeFile(join(root, "resumes", "base.md"), base),
    writeFile(join(root, "context", "denylist.md"), "# Career Claim Denylist\n"),
    writeFile(join(root, "profile", "candidate.json"), JSON.stringify({ schemaVersion: 1, identity: { fullName: "Alex Morgan", artifactPrefix: "Alex_Morgan" }, sources: { baseResumePath: "resumes/base.md" }, career: {}, preferences: { resume: {}, coverLetter: { enabled: false } }, truth: {}, updatedAt: "2026-11-10T00:00:00.000Z" })),
    writeFile(join(root, "jobs", "sample-role", "job.json"), JSON.stringify({ company: "Sample", title: "Coordinator" })),
    writeFile(join(root, "jobs", "sample-role", "original_jd.txt"), "Sample needs a coordinator.\n\nRequirements\n- Scheduling\n"),
  ]);
  await buildContextManifest(root, { structuredPaths: [], broadPaths: [], careerPaths: [], jobPaths: [], jobIds: [] }, { baseResumePath: "resumes/base.md", secondaryResumePaths: [], linkedinProfilePath: null });
  const snapshot = await createEvidenceSnapshot(root, "sample-role");
  const baseline = snapshot.canonicalResume!;
  const write = (employers: unknown) => writeFile(join(root, "jobs", "sample-role", ".sensei", "application_bundle.json"), JSON.stringify({
    schemaVersion: 1,
    evaluation: { requirements: [{ id: "req:1", category: "core", classification: "gap", evidenceId: null, blocker: false }], topStrength: null, mainGap: null, recommendation: null },
    keywords: [],
    resume: { skillsLines: baseline.originalSkillsLines.map((text) => ({ text, evidenceIds: [] })), employers },
  }));
  const finalize = () => finalizeApplication(root, "sample-role", true);
  return { baseline, write, finalize };
}
const errors = (report: { issues: Array<{ severity: string; code: string; message: string }> }) => report.issues.filter((issue) => issue.severity === "error").map((issue) => `${issue.code}: ${issue.message}`);
const codes = (report: { issues: Array<{ code: string }> }) => report.issues.map((issue) => issue.code);

describe("a draft that keeps the base resume's shape passes", () => {
  it.each<[string, () => string | Promise<string>, number]>([
    ["4 bullets", () => resume(sections.skills, sections.experience(2, 2), sections.education), 4],
    ["20 bullets", () => resume(sections.skills, sections.experience(12, 8), sections.education), 20],
    ["Education first", () => resume(sections.education, sections.skills, sections.experience(4, 3)), 7],
    ["a plain Summary heading", () => resume("## Summary\nShift lead with six years in retail.", sections.skills, sections.experience(4, 3), sections.education), 7],
    ["a recent graduate, Education first and Skills last", () => fixture("education-first-graduate.md"), 4],
    ["half a page", () => fixture("half-page-retail.md"), 5],
    ["Experience before Skills", () => fixture("experience-first-finance.md"), 5],
    ["a summary and its own headings", () => fixture("one-page-summary-sales.md"), 10],
    ["two pages with licences after Education", () => fixture("two-page-nursing.md"), 0],
  ])("%s", async (_name, base, count) => {
    const { baseline, write, finalize } = await job(await base());
    const total = baseline.employers.reduce((sum, employer) => sum + employer.originalBulletCount, 0);
    if (count) expect(total).toBe(count);
    await write([]);
    const report = await finalize();
    expect(errors(report)).toEqual([]);
    expect(report.status).toBe("passed");
    expect(codes(report)).not.toContain("RESUME_BULLET_PLAN_MISMATCH");
    expect(codes(report)).not.toContain("RESUME_EMPLOYER_PLAN_MISMATCH");
    expect(report.issues.filter((issue) => issue.code === "RESUME_GROUNDING_INVALID").map((issue) => issue.message)).toEqual([]);
  });

  it("a draft that drops base bullets is still reported, with both numbers", async () => {
    const { write, finalize } = await job(resume(sections.education, sections.skills, sections.experience(12, 8)));
    await write([{ name: "Larkfield Goods", bullets: [{ baseline: 1 }, { baseline: 2 }] }]);
    const report = await finalize();
    expect(report.issues.find((issue) => issue.code === "RESUME_BULLET_PLAN_MISMATCH")?.message).toBe("The resume has 10 experience bullets; the base resume has 20, so lines were dropped.");
    expect(report.issues.find((issue) => issue.code === "RESUME_EMPLOYER_PLAN_MISMATCH")?.message).toContain("The resume has 2 current-employer bullets; the base resume has 12");
  });

  it("counts bullets under Experience only, in any order", () => {
    const text = resume(sections.education, sections.experience(2, 3), "## Certifications\n- Food handler card", sections.skills);
    expect(resumeArtifactStats(text)).toMatchObject({ bulletCount: 5, currentEmployerBulletCount: 2 });
    expect(resumeArtifactStats(resume(sections.skills, sections.education))).toMatchObject({ bulletCount: 0, currentEmployerBulletCount: 0 });
  });
});

describe("a refused draft (#602)", () => {
  const base = resume(sections.skills, sections.experience(2, 2), sections.education);
  const unreadable = [{ name: "Larkfield Goods", bullets: [] }];

  it("can be fixed and checked once more, with the normal findings", async () => {
    const { write, finalize } = await job(base);
    await write(unreadable);
    const refused = await finalize();
    expect(codes(refused)).toEqual(["INPUT_SCHEMA_INVALID"]);
    expect(refused.issues[0]!.repairHint).toMatch(/^Fix the draft and run finalize once more:/);
    await write([{ name: "Larkfield Goods", bullets: [{ baseline: 1 }] }]);
    const second = await finalize();
    expect(codes(second)).toContain("RESUME_BULLET_PLAN_MISMATCH");
    expect(codes(second)).not.toContain("VALIDATION_BUDGET_EXHAUSTED");
  });

  it("refused twice, it stops: a third try gets no check", async () => {
    const { write, finalize } = await job(base);
    await write(unreadable);
    await finalize();
    expect((await finalize()).issues[0]!.repairHint).toMatch(/^Stop: begin a fresh run\./);
    await write([]);
    expect(codes(await finalize())).toEqual(["VALIDATION_BUDGET_EXHAUSTED"]);
  });
});
