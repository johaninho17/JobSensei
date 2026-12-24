import { describe, expect, it } from "vitest";
import { pruneUnsupportedSkills } from "../electron/application-artifacts";
import { checkKeywords, missingKeywords } from "../electron/keyword-check";
import { rowsForPosting } from "../electron/evidence-snapshot";
import { agyBundleSchema, applicationEvidenceSchema, type EvidenceSnapshot, type PostingKeyword } from "../src/shared/schemas";

// Agy names the posting's keywords; the app only checks its answer (#574, decision R15). Fictional candidates.
const row = (evidenceId: string, claim: string, extra: Record<string, unknown> = {}) => ({
  evidenceId, year: "2025", recencyBand: "current", project: "Northstar", employer: "Northstar", claim, scope: "Hands-on work.",
  sourcePath: "context/structured/work.md", eligibility: "eligible", classification: "verified", confidence: "high", ...extra,
});
const snapshotOf = (posting: string, rows: ReturnType<typeof row>[], skills = ["**Skills:** Planning"], bullets = ["Did the work."]) => ({
  jobId: "x", canonicalResume: { baselineId: "b", originalSkillsLines: skills, employers: [{ name: "Northstar", originalBulletCount: 1, originalBullets: bullets }] },
  evidenceRows: [row("job:x:original-jd", posting), ...rows],
}) as unknown as EvidenceSnapshot;
const word = (term: string, status: PostingKeyword["status"], evidenceIds: string[] = [], extra: Partial<PostingKeyword> = {}): PostingKeyword => ({ term, status, evidenceIds, ...extra });
const statuses = (listed: PostingKeyword[], snapshot: EvidenceSnapshot) => Object.fromEntries(checkKeywords(listed, snapshot).keywords.map((item) => [item.term, item.status]));

describe("checking the keywords Agy names", () => {
  const nurse = snapshotOf("Needs wound care, patient education, Epic charting and telemetry monitoring.", [
    row("context:unit", "Provided wound care and taught patients to change dressings on a 30-bed unit."),
    row("context:old", "Read telemetry strips.", { eligibility: "corroboration-required" }),
  ]);

  it("keeps what the posting and the cited rows show", () => {
    expect(statuses([word("wound care", "backed", ["context:unit"]), word("patient education", "adjacent", ["context:unit"]), word("Epic", "not_backed")], nurse))
      .toEqual({ "wound care": "backed", "patient education": "adjacent", Epic: "not_backed" });
  });

  it("drops a keyword the posting doesn't say, in any field", () => {
    const { keywords, notes } = checkKeywords([word("phlebotomy", "backed", ["context:unit"])], nurse);
    expect(keywords).toEqual([]);
    expect(notes[0]).toContain("phlebotomy");
  });

  it("a row that doesn't exist, may not be used or doesn't say it backs nothing", () => {
    expect(statuses([word("wound care", "backed", ["context:made-up"]), word("telemetry monitoring", "backed", ["context:old"]), word("patient education", "backed", ["context:unit"])], nurse)).toEqual({});
    expect(statuses([word("Epic", "backed", ["job:x:original-jd"])], nurse)).toEqual({});
  });

  it("the base resume or a cited row must name the keyword", () => {
    const books = snapshotOf("QuickBooks, Xero and Excel.", [row("context:books", "Closed the books each month in QuickBooks."), row("context:vendors", "Paid 40 vendors.")], ["**Tools:** Excel"]);
    expect(statuses([word("QuickBooks", "backed", ["context:books"]), word("Xero", "backed", ["context:vendors"]), word("Excel", "backed")], books)).toEqual({ QuickBooks: "backed", Excel: "backed" });
  });

  it("a row Agy could not read, because it is not in this job's context, proves nothing", () => {
    const routed = { ...nurse, applicationRouting: { selectedEvidenceIds: ["context:old"] } } as unknown as EvidenceSnapshot;
    expect(statuses([word("wound care", "backed", ["context:unit"])], routed)).toEqual({});
    expect(pruneUnsupportedSkills("**Skills:** Planning, Wound Care", [], routed).removed).toEqual(["Wound Care"]);
  });
});

describe("the skills lines follow the checked list", () => {
  it("a short name is found inside a product's name, never inside a plain word", () => {
    const snapshot = snapshotOf("Git, SQL, AP.", [row("context:a", "Published the class site on GitHub with PostgreSQL and helped families apply.")]);
    expect(pruneUnsupportedSkills("**Skills:** Git, SQL, AP", [], snapshot).removed).toEqual(["AP"]);
  });

  it("a note in brackets stays, and an adjacent keyword the evidence never names goes", () => {
    const clerk = snapshotOf("AP, vendor management, Spanish.", [row("context:ap", "Handled accounts payable, vendor calls in Spanish and time management.")]);
    const { keywords } = checkKeywords([word("AP", "backed", ["context:ap"], { inEvidence: "accounts payable" }), word("vendor management", "adjacent", ["context:ap"])], clerk);
    expect(pruneUnsupportedSkills("**Skills:** AP, Vendor Management, Spanish (Fluent)", ["context:ap"], clerk, keywords).removed).toEqual(["Vendor Management"]);
  });

  it("a keyword marked not backed can't ride in beside another skill, but a skill the base resume or a row names in full stays", () => {
    const cook = snapshotOf("Toast, Java and Excel.", [row("context:till", "Ran the till, point of sale and Java Moss orders.")], ["**Tools:** Excel"]);
    const marked = [word("Toast", "not_backed"), word("Java", "not_backed"), word("Excel", "not_backed")];
    expect(pruneUnsupportedSkills("**Skills:** Point of Sale (Toast), Java Moss, Excel, Java", [], cook, marked).removed).toEqual(["Point of Sale (Toast)", "Java"]);
  });
});

describe("the missing-keywords warning", () => {
  it("names a few backed keywords the resume leaves out, in Agy's order", () => {
    const rows = ["lesson planning", "classroom management", "IEP meetings", "phonics", "reading groups", "parent conferences"];
    const teacher = snapshotOf(rows.join(", "), rows.map((claim, index) => row(`context:${index}`, `Led ${claim}.`)));
    const { keywords } = checkKeywords(rows.map((term, index) => word(term, "backed", [`context:${index}`])), teacher);
    expect(missingKeywords("Handled Classroom Management.", keywords)).toEqual(["lesson planning", "IEP meetings", "phonics", "reading groups", "parent conferences"]);
    expect(missingKeywords("Anything.", [word("tutoring", "adjacent", ["context:0"]), word("Canvas", "not_backed")])).toEqual([]);
  });
});

describe("old and odd bundles", () => {
  const bundle = { schemaVersion: 1, resume: { skillsLines: [{ text: "**Skills:** Planning" }], employers: [{ name: "Northstar", bullets: [{ baseline: 1 }] }] } };
  it("a bundle with no list still reads, and a list in the wrong shape is counted as unreadable", () => {
    expect(agyBundleSchema.parse(bundle).keywords).toBeUndefined();
    expect(agyBundleSchema.parse({ ...bundle, keywords: "wound care" }).keywords).toEqual([null]);
    expect(agyBundleSchema.parse({ ...bundle, keywords: [{ term: "wound care", status: "not backed" }] }).keywords).toEqual([{ term: "wound care", status: "not_backed", evidenceIds: [] }]);
    expect(applicationEvidenceSchema.shape.keywords.parse(undefined)).toEqual([]);
  });
});

describe("the rows Agy reads", () => {
  it("bring the posting's words the job's rows don't show yet, rarest first, and stop when none is left", () => {
    const rows = [row("a", "Greeted guests."), row("b", "Poured concrete footings."), row("c", "Read blueprints and poured concrete."), row("d", "Walked dogs.")];
    expect(rowsForPosting("Concrete work from blueprints and footings.", rows as never, ["Greeted guests."])).toEqual(["c", "b"]);
    expect(rowsForPosting("Concrete work.", rows as never, ["Poured concrete."])).toEqual([]);
  });
});
