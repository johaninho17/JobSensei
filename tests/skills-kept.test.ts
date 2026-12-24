import { describe, expect, it } from "vitest";
import { pruneUnsupportedSkills } from "../electron/application-artifacts";
import { mendBundleSkills, pruneBundleSkills, putBackSkillOrder } from "../electron/application-finalize";
import { SKILLS_INSTRUCTION } from "../electron/evidence-snapshot";
import { missingKeywords } from "../electron/keyword-check";
import type { EvidenceSnapshot, PostingKeyword } from "../src/shared/schemas";

// Three past drafts for fictional candidates (#612): each lost true base skills, one listed a course as a tool, one a duty.
const row = (evidenceId: string, claim: string) => ({
  evidenceId, year: "2025", recencyBand: "current", project: "Northstar", employer: "Northstar", claim, scope: "Own work.",
  sourcePath: "context/structured/work.md", eligibility: "eligible", classification: "verified", confidence: "high",
});
const word = (term: string, status: PostingKeyword["status"], evidenceIds: string[] = [], inEvidence?: string): PostingKeyword => ({ term, status, evidenceIds, ...(inEvidence ? { inEvidence } : {}) });
type Case = { posting: string[]; base: string[]; bullets: string[]; rows?: ReturnType<typeof row>[]; keywords?: PostingKeyword[]; drafted: string[]; now?: string[] };
const mend = ({ posting, base, bullets, rows = [], keywords = [], drafted, now = bullets }: Case) => {
  const snapshot = {
    jobId: "x", canonicalResume: { baselineId: "b", originalSkillsLines: base, employers: [{ name: "Northstar", originalBulletCount: bullets.length, originalBullets: bullets }] },
    evidenceRows: [row("job:x:original-jd", posting.map((line) => `- ${line}`).join("\n")), ...base.map((line, at) => row(`base:skills:${at + 1}`, line.replaceAll("*", ""))), ...bullets.map((line, at) => row(`base:r1:b${at + 1}`, line)), ...rows],
  } as unknown as EvidenceSnapshot;
  const bundle = { warnings: [], keywords, resume: { skillsLines: drafted.map((text) => ({ text, evidenceIds: ["context:a"] })), employers: [{ name: "Northstar", bullets: now.map((text) => ({ text, evidenceIds: [] })) }] } };
  const done = putBackSkillOrder(mendBundleSkills(pruneBundleSkills(bundle as never, snapshot), snapshot), snapshot);
  const lines = done.resume.skillsLines;
  // The app's own check accepts every line it wrote.
  for (const line of lines) expect(pruneUnsupportedSkills(line.text, line.evidenceIds, snapshot, keywords).removed).toEqual([]);
  return { lines: lines.map((line) => line.text), cited: lines.map((line) => line.evidenceIds), warnings: done.warnings };
};

describe("the three past drafts", () => {
  it("accountant: base skills found nowhere else come back, and the course tool is marked", () => {
    const { lines, cited, warnings } = mend({
      posting: ["Own accounts payable", "AP and AR experience", "Month-end close", "NetSuite or SAP", "Advanced Excel", "Power BI dashboards"],
      base: ["**Accounting:** Journal entries, Bank reconciliations", "**Tools:** QuickBooks"],
      bullets: ["Entered journal entries and reconciled bank accounts.", "Processed vendor invoices and weekly payment runs."],
      rows: [row("context:a", "Processed vendor invoices in NetSuite."), row("context:close", "Closed the books each month."), row("context:excel", "Built pivot tables in Excel."), row("context:bi", "Took an online Power BI course; no work reports built in it.")],
      keywords: [word("accounts payable", "reworded", ["context:a"], "Processed vendor invoices in NetSuite."), word("Month-end close", "reworded", ["context:close"], "Closed the books each month."), word("NetSuite", "backed", ["context:a"]), word("Excel", "backed", ["context:excel"]), word("Power BI", "studied", ["context:bi"])],
      drafted: ["**Accounting:** Month-end close, accounts payable", "**Tools:** NetSuite, Excel, Power BI"],
    });
    // Journal entries still stands in a bullet and the line is already past the base's length.
    expect(lines).toEqual(["**Accounting:** Month-end close, accounts payable, Bank reconciliations", "**Tools:** NetSuite, Excel, Power BI (studied), QuickBooks"]);
    expect(cited[1]).toContain("base:skills:2");
    expect(warnings).toEqual(["Marked as studied, not used at work: Power BI.", "Put back skills from your base resume: Bank reconciliations, QuickBooks."]);
  });

  it("nurse: wound care comes back", () => {
    const { lines } = mend({
      posting: ["Titration of vasoactive drips", "Epic EHR charting", "BLS and ACLS certification"],
      base: ["**Clinical:** Patient assessment, Medication administration, Wound care", "**Certifications:** BLS"],
      bullets: ["Completed head-to-toe assessments."],
      rows: [row("context:a", "Titrated vasoactive drips and charted in Epic."), row("context:certs", "Holds current BLS and ACLS certification.")],
      keywords: [word("Epic", "backed", ["context:a"])],
      drafted: ["**Clinical:** Patient assessment, Medication administration, Epic", "**Certifications:** BLS, ACLS"],
    });
    expect(lines).toEqual(["**Clinical:** Patient assessment, Medication administration, Epic, Wound care", "**Certifications:** BLS, ACLS"]);
  });

  it("warehouse: the copied duty goes and loading trailers comes back", () => {
    const { lines, warnings } = mend({
      posting: ["Ship and receive freight", "Cycle counting"],
      base: ["**Operations:** Order picking, Packing, Loading trailers", "**Equipment:** Pallet jack"],
      bullets: ["Loaded and unloaded trailers at the dock.", "Counted stock and reported shortages."],
      keywords: [word("Cycle counting", "reworded", ["base:r1:b2"], "Counted stock and reported shortages."), word("Ship and receive freight", "reworded", ["base:r1:b1"], "Loaded and unloaded trailers at the dock.")],
      drafted: ["**Operations:** Order picking, Packing, Ship and receive freight, Cycle counting", "**Equipment:** Pallet jack"],
    });
    expect(lines).toEqual(["**Operations:** Order picking, Packing, Cycle counting, Loading trailers", "**Equipment:** Pallet jack"]);
    expect(warnings[0]).toContain("Ship and receive freight");
  });
});

describe("when a base skill may go", () => {
  const cook = { posting: ["Menu planning", "Food costing"], base: ["**Kitchen:** Menu planning, Inventory"], bullets: ["Took inventory each week."], rows: [row("context:a", "Did food costing and vendor ordering for two kitchens.")] };

  it("one the posting names always comes back, even when a bullet says it", () => {
    expect(mend({ ...cook, bullets: ["Took inventory and did menu planning."], drafted: ["**Kitchen:** Food costing, Vendor ordering, Inventory"] }).lines[0]).toContain("Menu planning");
  });

  it("one a bullet still says goes only when the line has no room", () => {
    expect(mend({ ...cook, drafted: ["**Kitchen:** Menu planning, Food costing, Vendor ordering"] }).lines).toEqual(["**Kitchen:** Menu planning, Food costing, Vendor ordering"]);
    expect(mend({ ...cook, drafted: ["**Kitchen:** Menu planning"] }).lines).toEqual(cook.base);
  });

  it("a whole line Agy dropped comes back in its place, and a renamed one is not doubled", () => {
    const base = ["**Kitchen:** Menu planning", "**Languages:** Spanish"];
    expect(mend({ ...cook, base, drafted: ["**Languages:** Spanish"] }).lines).toEqual(base);
    expect(mend({ ...cook, base, drafted: ["**Cooking:** Menu planning, Food costing", "**Languages:** Spanish"] }).lines[0]).toBe("**Cooking:** Menu planning, Food costing");
  });

  it("another spelling is the same skill, and a shorter name gives way to the base's", () => {
    const base = ["**Tools:** Accounts payable, Microsoft Excel"];
    expect(mend({ ...cook, base, posting: ["AP", "Excel"], keywords: [word("AP", "backed", [], "accounts payable")], drafted: ["**Tools:** AP, Excel"] }).lines).toEqual(["**Tools:** AP, Microsoft Excel"]);
  });
});

describe("studied skills and duties", () => {
  const clerk = { base: ["**Tools:** Excel"], bullets: ["Kept the books."], rows: [row("context:a", "Took a Tableau course. Managed vendor onboarding and wound care supplies.")] };

  it("a mark Agy wrote itself stays as it is, and a studied skill on the base resume is the user's own wording", () => {
    const studied = { ...clerk, posting: ["Tableau", "Excel"], keywords: [word("Tableau", "studied", ["context:a"]), word("Excel", "studied")] };
    expect(mend({ ...studied, drafted: ["**Tools:** Excel, Tableau (studied)"] }).lines).toEqual(["**Tools:** Excel, Tableau (studied)"]);
  });

  it("a duty goes even when the evidence says the same words, and a skill named by a noun stays", () => {
    const posting = ["Manage vendor onboarding", "Wound care", "Vendor onboarding", "Help desk"];
    expect(mend({ ...clerk, posting, drafted: ["**Tools:** Excel, Manage vendor onboarding, Wound care, Vendor onboarding"] }).lines).toEqual(["**Tools:** Excel, Wound care, Vendor onboarding"]);
  });

  it("a duty is never asked for as a missing skill", () => {
    expect(missingKeywords("Kept the books.", [word("Manage vendor onboarding", "backed"), word("Help desk", "backed")])).toEqual(["Help desk"]);
  });

  it("the rule for Agy says the same, once", () => {
    expect(SKILLS_INSTRUCTION).toContain("a base skill may make room only when the posting doesn't name it and a bullet still says it");
    expect(SKILLS_INSTRUCTION).toContain("a duty copied from the posting is never a skill");
    expect(SKILLS_INSTRUCTION).not.toContain("a base skill this job doesn't need");
  });
});
