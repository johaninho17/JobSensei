import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { putBackSkillOrder } from "../electron/application-finalize";
import { buildResumePlan, bulletPlanLine, SKILLS_INSTRUCTION } from "../electron/evidence-snapshot";
import { applicationContextSchema, type EvidenceSnapshot } from "../src/shared/schemas";

// Fictional postings and candidates in several fields (#574, decision R15).
const row = (evidenceId: string, claim: string, extra: Record<string, unknown> = {}) => ({
  evidenceId, year: "2025", startYear: 2025, endYear: 2026, isOngoing: true, recencyBand: "current", project: "Northstar Labs", employer: "Northstar Labs", claim,
  scope: "Hands-on work.", sourcePath: "context/structured/work.md", sourceFamily: null, sourceLocator: "W", confidence: "high",
  classification: "verified", eligibility: "eligible", ...extra,
});
const snapshotOf = (jd: string[], skills: string[], bullets: string[], rows: ReturnType<typeof row>[]) => ({
  jobId: "x",
  canonicalResume: { baselineId: "b1", originalSkillsLines: skills, employers: [{ name: "Northstar Labs", originalBulletCount: bullets.length, originalBullets: bullets }] },
  evidenceRows: [row("job:x:original-jd", `# Role\n\n## Requirements\n\n${jd.map((item) => `- ${item}`).join("\n")}\n`, { sourcePath: "original_jd.md" }), ...rows],
}) as unknown as EvidenceSnapshot;
const finalize = (snapshot: EvidenceSnapshot, skills: string[], bullets: string[]) => putBackSkillOrder({
  warnings: [], resume: { skillsLines: skills.map((text) => ({ text, evidenceIds: [] })), employers: [{ name: "Northstar Labs", bullets: bullets.map((text) => ({ text, evidenceIds: ["context:a"] })) }] },
} as never, snapshot);

describe("what the finalizer puts back", () => {
  const seller = snapshotOf(
    ["Experience with contract negotiation and pipeline forecasting", "Salesforce"],
    ["**Sales:** Prospecting, Account Planning, Negotiation", "**Tools:** Excel, HubSpot"],
    ["Managed a book of regional accounts and ran quarterly reviews.", "Prepared proposals for new buyers."],
    [row("context:a", "Negotiated renewal contracts and forecast the pipeline each month.")],
  );
  const base = seller.canonicalResume!;
  const bullets = base.employers[0]!.originalBullets;

  it("a skills line that only changed order gets the base order again", () => {
    const done = finalize(seller, ["**Sales:** Negotiation, Prospecting, Account Planning", "**Tools:** Excel, HubSpot"], bullets);
    expect(done.resume.skillsLines.map((line) => line.text)).toEqual(base.originalSkillsLines);
    expect(done.warnings).toHaveLength(1);
  });

  it("skills lines that only swapped places go back, and a line with a new skill stays", () => {
    expect(finalize(seller, [...base.originalSkillsLines].reverse(), bullets).resume.skillsLines.map((line) => line.text)).toEqual(base.originalSkillsLines);
    const changed = ["**Sales:** Contract Negotiation, Prospecting, Pipeline Forecasting", "**Tools:** Excel, HubSpot"];
    const kept = finalize(seller, changed, bullets);
    expect(kept.resume.skillsLines.map((line) => line.text)).toEqual(changed);
    expect(kept.warnings).toEqual([]);
  });

  it("never judges a bullet: rewritten, merged, split, swapped and added ones stay as Agy wrote them", () => {
    const cases: Array<[string[], string[], string[]]> = [
      [["Fundraising experience"], ["Ran the spring gala.", "Managed 40 volunteers."], ["Ran the spring gala and managed 40 volunteers."]],
      [["Fundraising experience"], ["Ordered office supplies."], ["Raised 2 million dollars from three foundations."]],
      [["Event planning"], ["Ran the spring gala and managed 40 volunteers."], ["Ran the spring gala.", "Managed 40 volunteers."]],
      [["Differentiated instruction"], ["Taught a class of 28."], ["Adapted each lesson to 28 pupils' different reading levels."]],
      [["Electrical schematics and motor controls"], ["Maintained plant equipment."], ["Traced motor faults from wiring diagrams before they stopped the line."]],
      [["Classroom management"], ["Taught grade 5 science."], ["Taught grade 5 science.", "Ran the after-school club."]],
    ];
    for (const [jd, was, now] of cases) {
      const done = finalize(snapshotOf(jd, ["**Skills:** Planning"], was, []), ["**Skills:** Planning"], now);
      expect(done.resume.employers[0]!.bullets.map((bullet) => bullet.text)).toEqual(now);
      expect(done.warnings).toEqual([]);
    }
  });
});

describe("one owner for skills and bullets", () => {
  it("the snapshot instruction asks for evidence and never for a quota", () => {
    for (const part of ["`keywords`", "posting's own words", "not_backed", "inEvidence", "cite the rows", "Never pile up keywords", "`studied`", "exam not passed yet"]) expect(SKILLS_INSTRUCTION).toContain(part);
    const line = bulletPlanLine({ employerTargets: [{ employer: "Northstar Labs", baseBullets: 5, maxBullets: 5, rewriteUpTo: 4 }] } as never);
    expect(line).toContain("At most 4; this is a limit, not a target");
    expect(line).toContain("no rewrites is a good result");
    // The app never undoes a bullet, so Agy isn't told it does.
    expect(line).not.toContain("put back");
  });

  it("licences are listed and never reworded, rewrites are the exception, and each rule stands once", () => {
    expect(SKILLS_INSTRUCTION).toContain("the tools, skills and kinds of work it asks for, and every licence and certification it names, held or not, in the posting's own words, whatever the field");
    expect(SKILLS_INSTRUCTION).toContain("`reworded` (a row shows the candidate did this kind of work in other words, with the row's whole sentence copied exactly as `inEvidence`; for the skills line only; never a licence, certification, product or named method)");
    // A keyword shown only in other words is never `backed`: the app would remove the skill.
    expect(SKILLS_INSTRUCTION).toContain("`backed` (a row names it, or spells it out, and says the candidate did, used or holds it; in other words is `reworded`)");
    // Every status but `not_backed` needs its rows.
    expect(SKILLS_INSTRUCTION).toContain("Cite the rows for the first four");
    const line = bulletPlanLine({ employerTargets: [{ employer: "Northstar Labs", baseBullets: 5, maxBullets: 5, rewriteUpTo: 4 }] } as never);
    expect(line).toContain("Rewriting is the exception. Rewrite a bullet (as text) only when it shows a requirement or keyword of this job that the base resume misses and the evidence shows. A rewrite keeps everything its base bullet says and adds only what rows about the same work show; never join separate work in one bullet. At most 4; this is a limit, not a target, and no rewrites is a good result.");
    expect(line).toContain("A role never ends with fewer bullets than its base.");
    expect(line).not.toContain("replace a weaker bullet");
    const skill = (name: string) => readFileSync(`.agents/skills/${name}/SKILL.md`, "utf8");
    expect(skill("jobsensei-resume-tailor")).not.toMatch(/separate projects/);
    expect(skill("jobsensei-career-evidence")).toContain("For ATS tailoring, the `Skills` line in the snapshot `instructions` owns which posting terms may be written.");
    expect(skill("jobsensei-career-evidence")).not.toMatch(/`transferable`|truthful synonym/);
    expect(readFileSync("electron/application-validation.ts", "utf8")).toContain("Cite the evidence row that names or spells out the claim's terms, or reword the line to what the row says.");
    for (const file of ["application-validation", "evidence-snapshot"]) expect(readFileSync(`electron/${file}.ts`, "utf8")).not.toMatch(/weaker bullet|replaced, not dropped/);
  });

  it("an earlier role opens when the candidate has evidence for it beyond the base resume, and only then", () => {
    const roles = { employers: [{ name: "Northstar Labs", originalBulletCount: 4 }, { name: "Lakeside Clinic", originalBulletCount: 3 }, { name: "Acme Corp", originalBulletCount: 2 }] };
    const rows = [
      row("context:clinic:triage", "Triaged walk-in patients on night shifts.", { employer: "Lakeside Clinic" }),
      row("base:r3:b1", "Answered phones.", { employer: "Acme Corp" }),
      row("context:acme:rumor", "Ran the front desk.", { employer: "Acme Corp", eligibility: "corroboration-required" }),
    ];
    const plan = buildResumePlan(rows as never, roles as never, {} as never, "Charge nurse", null);
    expect(plan.employerTargets.map((target) => target.rewriteUpTo)).toEqual([4, 3, 0]);
    const line = bulletPlanLine(plan);
    expect(line).toContain("At most 4 across all roles");
    expect(line).toContain("Lakeside Clinic (earlier role, 3 base bullets)");
    expect(line).toContain("Acme Corp: leave out of the bundle");
    const none = { preferences: { agy: { linesReworked: 0 } } };
    expect(bulletPlanLine(buildResumePlan(rows as never, roles as never, {} as never, "Charge nurse", none as never))).toContain("Lakeside Clinic, Acme Corp: leave out of the bundle");
  });

  it("a saved context with the old skillsToAdd or keywords field still reads", () => {
    const v2 = applicationContextSchema.options[1].shape.resumeTemplate;
    const old = { baselineId: "b1", originalSkillsLines: [], employers: [], editableSkillCategories: [], skillsToAdd: [{ skill: "Webhooks", evidenceIds: ["context:a"] }], keywords: { onResume: [], backed: [], adjacent: [], notBacked: ["SAP"] } };
    const read = v2.parse(old);
    expect(read).not.toHaveProperty("skillsToAdd");
    expect(read).not.toHaveProperty("keywords");
  });
});
