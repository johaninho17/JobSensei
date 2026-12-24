// A candidate with only a base resume, and a draft that rewrites no bullet (#574, ledger T8). Fictional candidate.
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildContextManifest } from "../electron/context";
import { createEvidenceSnapshot } from "../electron/evidence-snapshot";
import { finalizeApplication } from "../electron/application-finalize";
import { workspace } from "./fixtures/sample-workspace";

const current = ["Picked and packed customer orders for same-day shipping.", "Loaded and unloaded trailers at the dock.", "Counted stock and reported shortages.", "Kept aisles clear and followed site safety rules."];
const earlier = ["Stocked shelves overnight.", "Helped customers find items."];

async function warehouse(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "sensei-base-only-"));
  for (const dir of [".sensei", "context/structured", "resumes", "jobs/sample-role", "profile"]) await mkdir(join(root, dir), { recursive: true });
  const list = (bullets: string[]) => bullets.map((bullet) => `- ${bullet}`).join("\n");
  await Promise.all([
    writeFile(join(root, "resumes", "base.md"), `# **ALEX MORGAN**\nalex@example.com\n\n## **SKILLS**\n**Operations:** Order picking, Packing, Loading trailers\n**Equipment:** Pallet jack\n\n## **PROFESSIONAL EXPERIENCE**\n### **Northstar Distribution**\n*Warehouse Associate* | *2022 - Present*\n${list(current)}\n\n### **Lakeside Market**\n*Stock Clerk* | *2020 - 2022*\n${list(earlier)}\n\n## **EDUCATION**\n### **Example High School**\nDiploma\n`),
    writeFile(join(root, "context", "denylist.md"), "# Career Claim Denylist\n"),
    writeFile(join(root, "profile", "candidate.json"), JSON.stringify({ schemaVersion: 1, identity: { fullName: "Alex Morgan", artifactPrefix: "Alex_Morgan" }, sources: { baseResumePath: "resumes/base.md" }, career: {}, preferences: { resume: {}, coverLetter: { enabled: false } }, truth: {}, updatedAt: "2026-11-10T00:00:00.000Z" })),
    writeFile(join(root, "jobs", "sample-role", "job.json"), JSON.stringify({ company: "Sample", title: "Inventory Lead" })),
    writeFile(join(root, "jobs", "sample-role", "original_jd.txt"), "Sample needs an inventory lead.\n\nRequirements\n- Cycle counting\n- Ship and receive freight\n- RF scanner\n"),
  ]);
  await buildContextManifest(root, { structuredPaths: [], broadPaths: [], careerPaths: [], jobPaths: [], jobIds: [] }, { baseResumePath: "resumes/base.md", secondaryResumePaths: [], linkedinProfilePath: null });
  return root;
}

describe("a draft that rewrites no bullet", () => {
  it("may leave out every employer: the resume keeps all base bullets, a matched skill reaches the report, and a copied duty makes way for the base skill (#612)", async () => {
    const root = await warehouse();
    await createEvidenceSnapshot(root, "sample-role");
    const requirements = JSON.parse(await readFile(join(root, "jobs", "sample-role", ".sensei", "application_context.json"), "utf8")).job?.requirements ?? [];
    const matched = (term: string, id: string, inEvidence: string) => ({ term, status: "reworded", evidenceIds: [id], inEvidence });
    await writeFile(join(root, "jobs", "sample-role", ".sensei", "application_bundle.json"), JSON.stringify({
      schemaVersion: 1,
      evaluation: { requirements: (requirements.length ? requirements : [1, 2, 3]).map((_: unknown, index: number) => ({ id: `req:${index + 1}`, category: "core", classification: "gap", evidenceId: null, blocker: false })), topStrength: null, mainGap: null, recommendation: null },
      keywords: [matched("Cycle counting", "base:r1:b3", current[2]!), matched("Ship and receive freight", "base:r1:b2", current[1]!), { term: "RF scanner", status: "not_backed", evidenceIds: [] }],
      resume: { skillsLines: [{ text: "**Operations:** Order picking, Packing, Ship and receive freight, Cycle counting", evidenceIds: ["base:skills:1", "base:r1:b2", "base:r1:b3"] }, { text: "**Equipment:** Pallet jack", evidenceIds: ["base:skills:2"] }], employers: [] },
    }));
    const report = await finalizeApplication(root, "sample-role", false);
    expect(report.issues.map((issue) => issue.code)).not.toContain("INPUT_SCHEMA_INVALID");
    // The user reads the resume's own line, not the app's note about base rows.
    expect(report.issues.filter((issue) => issue.code === "RESUME_KEYWORD_REWORDED").map((issue) => issue.explanation?.sentence)).toEqual([
      `Cycle counting: "${current[2]}"`,
    ]);
    const resume = await readFile(join(root, "jobs", "sample-role", "Alex_Morgan_Sample_Resume.md"), "utf8");
    expect(resume).toContain("**Operations:** Order picking, Packing, Cycle counting, Loading trailers");
    for (const bullet of [...current, ...earlier]) expect(resume).toContain(bullet);
  });
});

describe("a candidate with only a base resume still gets a close tailoring (T8)", () => {
  it("the base resume rule and the Bullets line both ask for it", async () => {
    const root = await warehouse();
    await createEvidenceSnapshot(root, "sample-role");
    const { instructions } = JSON.parse(await readFile(join(root, "jobs", "sample-role", ".sensei", "application_context.json"), "utf8")) as { instructions: string[] };
    expect(instructions.join("\n")).toContain("so a base line reworded for this job may cite its own `base:` row. A candidate with only a base resume still gets a close tailoring: up to the `Bullets` limit, reword the bullets closest to this job in the posting's words, keeping every fact and adding none.");
    const line = instructions.find((instruction) => instruction.startsWith("Bullets (owner"));
    expect(line).toContain("Reword the bullets closest to this job in the posting's words, keeping every fact and adding none. At most 4. Keep the rest");
    expect(line).not.toMatch(/exception|good result|not a target/);
  });

  it("anyone with other evidence keeps the usual rule, with no word about a base-only candidate", async () => {
    const root = await workspace();
    await createEvidenceSnapshot(root, "sample-role");
    const { instructions } = JSON.parse(await readFile(join(root, "jobs", "sample-role", ".sensei", "application_context.json"), "utf8")) as { instructions: string[] };
    const line = instructions.find((instruction) => instruction.startsWith("Bullets (owner"));
    expect(line).toContain("Rewriting is the exception.");
    expect(line).toContain("no rewrites is a good result. Keep the rest");
  });
});

describe("the rule map", () => {
  it("quotes the citation rule the pipeline skill gives", async () => {
    const quote = "cite the row that names or spells out the line's terms";
    for (const file of [".agents/skills/jobsensei-application-pipeline/SKILL.md", ".claude/skills/jobsensei-architecture/references/rule-ownership-map.md"]) {
      expect((await readFile(file, "utf8")).includes(quote), file).toBe(true);
    }
  });
});
