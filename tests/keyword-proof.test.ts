import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pruneUnsupportedSkills, validateNamedTermSupport, validateWorkTools } from "../electron/application-artifacts";
import { citedEvidenceIds } from "../electron/application-validation";
import { checkKeywords, missingKeywords, rewordedMatches } from "../electron/keyword-check";
import { restoreSkillOrder } from "../electron/resume-guards";
import { agyBundleSchema, type EvidenceSnapshot } from "../src/shared/schemas";

// Agy judges what the evidence means; the app checks only words it can find (#574, decision R15).
// Six fictional candidates: nurse, accountant, warehouse, special education, sales, software.
const row = (evidenceId: string, claim: string, scope = "Hands-on work.") => ({
  evidenceId, year: "2025", recencyBand: "current", project: "Northstar", employer: "Northstar", claim, scope,
  sourcePath: "context/structured/work.md", eligibility: "eligible", classification: "verified", confidence: "high",
});
const snapshotOf = (posting: string, rows: ReturnType<typeof row>[]) => ({
  jobId: "x", canonicalResume: { baselineId: "b", originalSkillsLines: ["**Skills:** Planning"], employers: [{ name: "Northstar", originalBulletCount: 1, originalBullets: ["Did the work."] }] },
  evidenceRows: [row("job:x:original-jd", posting), ...rows],
}) as unknown as EvidenceSnapshot;
/** The list as the app reads it from Agy's bundle. */
const read = (keywords: unknown) => agyBundleSchema.parse({ schemaVersion: 1, keywords, resume: { skillsLines: [{ text: "**Skills:** Planning" }], employers: [{ name: "Northstar", bullets: [{ baseline: 1 }] }] } }).keywords ?? [];
const check = (keywords: unknown, snapshot: EvidenceSnapshot) => checkKeywords(read(keywords) as never, snapshot);
/** What stays of the added skills. */
const kept = (skills: string, snapshot: EvidenceSnapshot, keywords: unknown = [], cited: string[] = []) =>
  pruneUnsupportedSkills(`**Skills:** Planning, ${skills}`, cited, snapshot, check(keywords, snapshot).keywords).text.replace(/^\*\*Skills:\*\* Planning(?:, )?/, "");

describe("a backed keyword needs its own words in the evidence (F1, F4)", () => {
  it.each([
    ["CPA", "CPA license", "Closed the books each month.", "backed", "Closed the books"],
    ["CCRN", "CCRN", "Taught families to care for wounds.", "backed", undefined],
    ["Hazmat certification", "Hazmat certification", "Completed forklift safety training.", "backed", undefined],
    ["Orton-Gillingham", "Orton-Gillingham", "Planned reading lessons.", "adjacent", undefined],
    ["MEDDIC", "MEDDIC", "Kept the CRM up to date.", "backed", undefined],
    ["Kubernetes", "Kubernetes", "Ran services on EKS.", "backed", "EKS"],
  ])("%s does not reach the skills on Agy's word", (term, posting, claim, status, inEvidence) => {
    const snapshot = snapshotOf(`Needs ${posting}.`, [row("context:a", claim)]);
    const listed = [{ term, status, evidenceIds: ["context:a"], ...(inEvidence ? { inEvidence } : {}) }];
    expect(kept(term, snapshot, listed, ["context:a"])).toBe("");
    expect(missingKeywords("Planning.", check(listed, snapshot).keywords)).toEqual([]);
  });

  it("a keyword cited to a row that doesn't name it is not counted, and the note says so", () => {
    const snapshot = snapshotOf("Kubernetes.", [row("context:a", "Containerized services with Docker but not Kubernetes."), row("context:b", "Wrote billing services.")]);
    const { keywords, forUser } = check([{ term: "Kubernetes", status: "backed", evidenceIds: ["context:b"] }], snapshot);
    expect(keywords).toEqual([]);
    expect(forUser.join(" ")).toContain("Kubernetes");
    // Once Agy reads the denial and says so, no skill brings it in.
    for (const skill of ["Kubernetes", "Docker (Kubernetes)", "Kubernetes Administration"]) expect(kept(skill, snapshot, [{ term: "Kubernetes", status: "not_backed" }])).toBe("");
  });

  it("an abbreviation counts when the row spells it out", () => {
    for (const [term, words] of [["AP", "accounts payable"], ["ICU", "intensive care unit"], ["IEPs", "individualized education programs"], ["CI/CD", "continuous integration and continuous delivery"], ["WMS", "warehouse management system"], ["CRM", "customer relationship management"]]) {
      const snapshot = snapshotOf(`Needs ${term}.`, [row("context:a", `Handled ${words} work.`)]);
      expect(kept(term!, snapshot, [{ term, status: "backed", evidenceIds: ["context:a"], inEvidence: words }])).toBe(term);
    }
    // Joined with a skill the rows name, too.
    const sales = snapshotOf("CRM.", [row("context:a", "Ran the customer relationship management system in Salesforce.")]);
    expect(kept("Salesforce CRM", sales, [{ term: "CRM", status: "backed", evidenceIds: ["context:a"], inEvidence: "customer relationship management" }])).toBe("Salesforce CRM");
    // Two different names for one thing stand together, so the reader sees the true one.
    expect(kept("EHR (Epic)", snapshotOf("EHR.", [row("context:a", "Charted in Epic.")]))).toBe("EHR (Epic)");
  });
});

describe("a skill is never removed for ordinary words (F2)", () => {
  it.each([
    ["Expense Reporting", "Audited expense claims.", "Do not infer financial reporting ownership."],
    ["UI State Management", "Built UI state for the dashboard.", "Do not state proposal ownership."],
    ["NetSuite", "Never missed a month-end close in NetSuite.", undefined],
    ["Epic", "Reduced no-show appointments using Epic.", undefined],
    ["Epic", "No one else on the unit knew Epic, so I trained them.", undefined],
  ])("%s stays, from: %s", (skill, claim, scope) => {
    const snapshot = snapshotOf(`Needs ${skill}.`, [row("context:a", claim, scope)]);
    expect(kept(skill, snapshot)).toBe(skill);
    expect(kept(skill, snapshot, [{ term: skill, status: "backed", evidenceIds: ["context:a"] }])).toBe(skill);
    expect(() => validateWorkTools(`Ran daily work in ${skill}.`, snapshot)).not.toThrow();
  });
});

describe("Agy says what was not done or only studied (F3, F5)", () => {
  it.each([
    ["Reach truck", "Watched coworkers drive the reach truck but have not operated it."],
    ["SAP", "SAP was handled by the finance team."], ["SAP", "Another team handled SAP."],
    ["Salesforce", "My only Salesforce exposure was reading reports others built."],
    ["Epic", "Unfamiliar with Epic."], ["Epic", "Used Cerner; Epic is new to me."],
    ["NetSuite", "Left NetSuite setup to the consultants."], ["Forklift certification", "Forklift certification expired in 2019."],
    ["CPA", "Failed the CPA exam."], ["CPA", "Studying for the CPA exam."], ["CCRN", "Preparing for the CCRN exam."], ["PMP", "Pursuing PMP certification."],
  ])("%s marked not backed stays off the skills and warns in a bullet: %s", (term, claim) => {
    const snapshot = snapshotOf(`Needs ${term}.`, [row("context:a", claim)]);
    const listed = [{ term, status: "not_backed", evidenceIds: ["context:a"] }];
    expect(kept(term, snapshot, listed)).toBe("");
    const { keywords } = check(listed, snapshot);
    for (const bullet of [`Handled ${term} work for the team.`, `${term} work for the team.`]) expect(() => validateWorkTools(bullet, snapshot, keywords)).toThrow(term);
  });

  it.each([
    ["Canvas", "Took a Canvas training course and have not used it with students."], ["Kafka", "Built a Kafka demo in a bootcamp."], ["Excel", "Self-taught in Excel."],
    ["Salesforce", "Finished an online certificate program in Salesforce."], ["Kubernetes", "Runs Kubernetes in a home lab."], ["Epic", "Completed a module on Epic."],
  ])("%s marked studied may stand in the skills, never in a work bullet: %s", (term, claim) => {
    const snapshot = snapshotOf(`Needs ${term}.`, [row("context:a", claim)]);
    const { keywords } = check([{ term, status: "studied", evidenceIds: ["context:a"] }], snapshot);
    expect(pruneUnsupportedSkills(`**Skills:** ${term}`, [], snapshot, keywords).removed).toEqual([]);
    expect(() => validateWorkTools(`${term} work for the team.`, snapshot, keywords)).toThrow(/studied/);
    expect(keywords).toHaveLength(1);
    expect(missingKeywords("Planning.", keywords)).toEqual([]);
  });
});

describe("one bad entry never costs the others (F6)", () => {
  const nurse = snapshotOf("Needs ICU, wound care and triage.", [row("context:a", "Gave wound care in the intensive care unit.")]);
  const good = { term: "ICU", status: "backed", evidenceIds: ["context:a"], inEvidence: "intensive care unit" };

  it.each([
    [{ term: "triage", status: "partial" }], [{ status: "backed" }], [{ term: "triage", status: "backed", evidenceIds: "context:a" }], ["triage"], [null],
  ])("%j is dropped and counted, and the rest is kept", (bad) => {
    const { keywords, forUser } = check([bad, good], nurse);
    expect(keywords.map((item) => item.term)).toEqual(["ICU"]);
    expect(forUser.join(" ")).toMatch(/1 entry/);
    expect(kept("ICU", nurse, [bad, good])).toBe("ICU");
  });

  it("an empty or null inEvidence, null evidence IDs and an old tool field all read", () => {
    for (const extra of [{ inEvidence: null }, { inEvidence: "" }, { tool: "yes" }]) expect(check([{ term: "wound care", status: "backed", evidenceIds: ["context:a"], ...extra }], nurse).keywords).toHaveLength(1);
    expect(check([{ term: "triage", status: "not_backed", evidenceIds: null }], nurse).keywords).toHaveLength(1);
  });
});

describe("a bullet may use the posting's abbreviation (F7.6)", () => {
  it.each([["ICU", "intensive care unit"], ["AP", "accounts payable"], ["AR", "accounts receivable"], ["RF", "radio frequency"], ["WMS", "warehouse management system"], ["CRM", "customer relationship management"],
    ["CI/CD", "continuous integration and continuous delivery"], ["IEPs", "individualized education programs"], ["PBIS", "positive behavioral interventions and supports"], ["EHR", "electronic health record"]])("%s, when the cited row says %s", (term, words) => {
    const snapshot = snapshotOf(`Needs ${term}.`, [row("context:a", `Handled ${words} work each day.`), row("context:b", "Handled front desk work each day.")]);
    const { keywords } = check([{ term, status: "backed", evidenceIds: ["context:a"], inEvidence: words }], snapshot);
    const bullet = `Handled the ${term} work each day.`;
    expect(() => validateNamedTermSupport(bullet, ["context:a"], snapshot, "candidate", keywords)).not.toThrow();
    // Only beside the row that says it.
    expect(() => validateNamedTermSupport(bullet, ["context:b"], snapshot, "candidate", keywords)).toThrow(/Names terms/);
  });
});

describe("order and stale drafts (F9)", () => {
  it("items reordered inside brackets go back too", () => {
    const base = "**Tools:** Excel (lookups, pivot tables), QuickBooks";
    expect(restoreSkillOrder([{ text: "**Tools:** Excel (pivot tables, lookups), QuickBooks", evidenceIds: [] }], [base]).lines[0]!.text).toBe(base);
    const other = "**Tools:** Excel (macros, lookups), QuickBooks";
    expect(restoreSkillOrder([{ text: other, evidenceIds: [] }], [base]).lines[0]!.text).toBe(other);
  });

  it("only keywords kept as held or close count as cited", async () => {
    const state = join(await mkdtemp(join(tmpdir(), "sensei-cited-")), ".sensei");
    await mkdir(state);
    await writeFile(join(state, "application_bundle.json"), JSON.stringify({ keywords: [{ term: "a", evidenceIds: ["context:dropped"] }], resume: { skillsLines: [{ text: "x", evidenceIds: ["context:skill"] }] } }));
    const keywords = [["backed", "b"], ["adjacent", "c"], ["studied", "d"], ["not_backed", "e"]].map(([status, id]) => ({ term: id, status, evidenceIds: [`context:${id}`] }));
    expect([...(await citedEvidenceIds(state, { keywords }))!].sort()).toEqual(["context:b", "context:c", "context:d", "context:skill"]);
  });
});

describe("short names, one or many (round 5)", () => {
  it.each([["SKU", "Counted SKUs nightly."], ["IV", "Started IVs on the unit."], ["GPU", "Racked GPUs."], ["PO", "Raised POs."], ["CPU", "Replaced CPUs."], ["MOU", "Drafted MOUs."], ["PC", "Imaged PCs."], ["UI", "Built UIs."], ["LMS", "Ran two LMSs."],
    ["SKUs", "Counted each SKU."], ["IVs", "Started an IV."], ["GPUs", "Racked a GPU."], ["POs", "Raised a PO."]])("%s stays, from: %s", (skill, claim) => {
    const snapshot = snapshotOf(`Needs ${skill}.`, [row("context:a", claim)]);
    expect(kept(skill, snapshot)).toBe(skill);
    expect(kept(skill, snapshot, [{ term: skill, status: "backed", evidenceIds: ["context:a"] }])).toBe(skill);
    expect(check([{ term: skill, status: "backed", evidenceIds: ["context:a"] }], snapshot).keywords).toHaveLength(1);
  });

  it("a short name is not found inside another word", () => {
    const snapshot = snapshotOf("Needs PO, IT, MIS, PLU and AP.", [row("context:a", "Ran the POS and its reports, plus helped families apply and not miss a date.")]);
    for (const skill of ["PO", "POs", "IT", "MIS", "PLU", "AP"]) expect(kept(skill, snapshot)).toBe("");
  });
});

describe("a name in brackets never proves the skill before it (round 6)", () => {
  const at = (employer: string, claim: string) => ({ ...row("context:a", claim), project: employer, employer });

  // Employer, client, school and product names all look alike, so none of several words counts, as before #574.
  it.each([
    ["Hazmat certification (Northgate Distribution)", at("Northgate Distribution", "Picked orders for the night shift.")],
    ["CCRN (Cedar Valley Hospital)", at("Cedar Valley Hospital", "Gave wound care on the unit.")],
    ["CCRN (Mercy Regional Hospital)", at("Cedar Valley Hospital", "Floated to Mercy Regional Hospital for a month.")],
    ["Orton-Gillingham (Lakeside State University)", at("Lakeside School", "Mentored student teachers from Lakeside State University.")],
    ["CPA (Sales Cloud)", at("Harbor Goods", "Logged calls in Sales Cloud.")], ["SAP (Oracle NetSuite)", at("Harbor Goods", "Closed the books in Oracle NetSuite.")],
    ["HubSpot (Salesforce Sales Cloud)", at("Harbor Goods", "Logged calls in Salesforce Sales Cloud.")], ["Kubernetes (Google Cloud)", at("Harbor Goods", "Ran services on Google Cloud.")],
  ])("%s goes", (skill, evidence) => {
    expect(kept(skill, snapshotOf("Needs a licence and tools.", [evidence]))).toBe("");
  });

  it("the evidence's own name first, with the posting's abbreviation in brackets, stays", () => {
    for (const name of ["Epic Systems", "eClinicalWorks"]) expect(kept(`${name} (EHR)`, snapshotOf("Needs EHR.", [row("context:a", `Charted in ${name}.`)]))).toBe(`${name} (EHR)`);
    // The known cost: the other way round is removed.
    expect(kept("EHR (Epic Systems)", snapshotOf("Needs EHR.", [row("context:a", "Charted in Epic Systems.")]))).toBe("");
  });
});

describe("what the first real drafts showed", () => {
  const listed = (term: string, inEvidence: string, status = "backed") => [{ term, status, evidenceIds: ["context:a"], inEvidence }];

  it.each([
    ["ICU", "intensive care unit", "Cared for patients in the intensive care unit.", "20-bed intensive care unit"],
    ["accounts payable", "AP", "Ran AP each week.", "Handled AP"],
  ])("%s is not missing when the resume says %s", (term, words, claim, resume) => {
    const { keywords } = check(listed(term, words), snapshotOf(`Needs ${term}.`, [row("context:a", claim)]));
    expect(keywords).toHaveLength(1);
    expect(missingKeywords(resume, keywords)).toEqual([]);
    expect(missingKeywords("Planning.", keywords)).toEqual([term]);
  });

  it("other words from the row don't hide a keyword the resume leaves out", () => {
    const { keywords } = check(listed("Epic", "charted medications"), snapshotOf("Needs Epic.", [row("context:a", "Charted medications in Epic.")]));
    expect(missingKeywords("Charted medications.", keywords)).toEqual(["Epic"]);
  });

  it.each([["RF scanner", "radio frequency scanner"], ["RF scanners", "radio frequency scanner"], ["Epic EHR", "Epic electronic health record"], ["AP clerk", "accounts payable clerk"]])("a bullet may say %s when its row says %s", (term, words) => {
    const snapshot = snapshotOf(`Needs ${term}.`, [row("context:a", `Worked each day as or with a ${words}.`), row("context:b", "Worked each day at the front desk.")]);
    const { keywords } = check(listed(term, words), snapshot);
    const bullet = `Worked each day with ${term} tasks.`;
    expect(() => validateNamedTermSupport(bullet, ["context:a"], snapshot, "candidate", keywords)).not.toThrow();
    expect(() => validateNamedTermSupport(bullet, ["context:b"], snapshot, "candidate", keywords)).toThrow(/Names terms/);
  });

  it.each([["CPA license", "closed the books", "Closed the books."], ["CDL driver", "forklift driver", "Worked as a forklift driver."], ["Hazmat certification", "forklift certification", "Holds a forklift certification."], ["RF scanner", "scanner", "Used a scanner."]])("%s is still not counted for %s", (term, words, claim) => {
    expect(check(listed(term, words), snapshotOf(`Needs ${term}.`, [row("context:a", claim)])).keywords).toEqual([]);
  });
});

describe("reworded: the same work in other words, for the skills line only", () => {
  const sentence = "Closed the books each month for three entities.";
  const close = row("context:a", `Led a team of two. ${sentence} Trained the new hire.`);
  const listed = (over: Record<string, unknown> = {}) => [{ term: "month-end close", status: "reworded", evidenceIds: ["context:a"], inEvidence: sentence, ...over }];
  const posting = "Needs month-end close.";
  const resume = "**Skills:** Planning, Month-end close";
  const matches = (list: unknown, snapshot: EvidenceSnapshot, markdown = resume) => rewordedMatches(check(list, snapshot).keywords, snapshot, markdown);

  it("a whole sentence keeps the skill, and the user sees the row with its scope note", () => {
    const snapshot = snapshotOf(posting, [close]);
    expect(check(listed(), snapshot).forUser).toEqual([]);
    expect(kept("Month-end close", snapshot, listed())).toBe("Month-end close");
    expect(matches(listed(), snapshot)).toEqual([{ term: "month-end close", claim: close.claim, scope: "Hands-on work." }]);
    // The suggestion says the evidence shows it, so it is never made on Agy's reading alone.
    expect(missingKeywords("Planning.", check(listed(), snapshot).keywords)).toEqual([]);
  });

  it.each([
    ["two sentences in a row", `${sentence} Trained the new hire.`, close.claim],
    ["the whole claim", close.claim, close.claim],
    ["a sentence without its full stop", sentence.slice(0, -1), close.claim],
    ["a claim with no sentence end", "Closed the books each month", "Closed the books each month"],
    ["straight quotes for curly ones", "Kept each client's \"open items\" list.", "Kept each client\u2019s \u201copen items\u201d list."],
    ["curly quotes for straight ones", "Kept each client\u2019s list.", "Kept each client's list."],
  ])("counts with %s", (_name, inEvidence, claim) => {
    expect(check(listed({ inEvidence }), snapshotOf(posting, [row("context:a", claim)])).keywords).toHaveLength(1);
  });

  it.each([
    ["a quote cut before a denial (F1)", { inEvidence: "closed the books" }, row("context:a", "Have not closed the books.")],
    ["a quote cut after the work", { inEvidence: "Closed the books" }, row("context:a", "Closed the books only in training.")],
    ["one word (F2)", { inEvidence: "the" }, close], ["one letter", { inEvidence: "a" }, close], ["a number", { inEvidence: "4" }, row("context:a", "Counted 4 aisles.")],
    ["two sentences that don't follow each other", { inEvidence: "Led a team of two. Trained the new hire." }, close],
    ["words the row doesn't have", { inEvidence: "Ran the monthly close." }, close],
    ["no words", { inEvidence: null }, close], ["only punctuation", { inEvidence: "." }, close],
    ["a row that isn't cited", { evidenceIds: ["context:b"] }, close],
    ["a row that may not stand alone", {}, { ...close, eligibility: "corroboration-required" }],
    ["the posting's own line", { evidenceIds: ["job:x:original-jd"], inEvidence: "Needs month-end close." }, close],
    ["the scope note", { inEvidence: "Hands-on work." }, close], ["an employer's name", { inEvidence: "Northstar" }, close],
    ["the same quote marked backed", { status: "backed" }, close], ["the same quote marked studied", { status: "studied" }, close],
  ])("does not count with %s", (_name, over, evidence) => {
    const snapshot = snapshotOf(posting, [evidence as typeof close, row("context:b", "Answered the phones.")]);
    const { keywords, forUser } = check(listed(over), snapshot);
    expect(keywords).toEqual([]);
    expect(forUser.join(" ")).toContain("not counted as yours: month-end close");
    expect(kept("Month-end close", snapshot, listed(over))).toBe("");
  });

  it("a row the job wasn't given does not count", () => {
    const snapshot = { ...snapshotOf(posting, [close]), applicationRouting: { selectedEvidenceIds: ["context:b"] } } as unknown as EvidenceSnapshot;
    expect(check(listed(), snapshot).keywords).toEqual([]);
  });

  it("a work bullet that names it gets a warning, even beside the row it came from (F1)", () => {
    const snapshot = snapshotOf(posting, [close]);
    const { keywords } = check(listed(), snapshot);
    expect(() => validateWorkTools("Closed the books at each month-end close.", snapshot, keywords)).toThrow(/other words: month-end close/);
    const ap = snapshotOf("Needs AP.", [row("context:a", "Processed vendor invoices each week.")]);
    const list = check(listed({ term: "AP", inEvidence: "Processed vendor invoices each week." }), ap).keywords;
    expect(list).toHaveLength(1);
    expect(() => validateNamedTermSupport("Processed AP invoices each week.", ["context:a"], ap, "candidate", list)).toThrow(/Names terms/);
  });

  it("only the keyword itself is kept, never another skill built from its words", () => {
    const snapshot = snapshotOf("Needs month-end close.", [close, row("context:b", "Holds a safety certification.")]);
    for (const skill of ["Month-end close certification", "Close month-end"]) expect(kept(skill, snapshot, listed())).toBe("");
  });

  it("a denial in the scope note shows with the match (F1)", () => {
    const snapshot = snapshotOf("Needs menu costing.", [row("context:a", "Priced dishes each week.", "Watched only; the head chef did it.")]);
    expect(matches(listed({ term: "menu costing", inEvidence: "Priced dishes each week." }), snapshot, "Menu costing")).toEqual([{ term: "menu costing", claim: "Priced dishes each week.", scope: "Watched only; the head chef did it." }]);
  });

  it.each(["not_backed", "adjacent"])("no match is shown when another entry marks it %s (F4)", (status) => {
    const both = [...listed(), { term: "Month-end close", status, evidenceIds: ["context:a"] }];
    for (const list of [both, [...both].reverse()]) {
      expect(kept("Month-end close", snapshotOf(posting, [close]), list)).toBe("");
      expect(matches(list, snapshotOf(posting, [close]))).toEqual([]);
    }
  });

  it("no match is shown for a keyword that isn't on the resume (F5)", () => {
    expect(matches(listed(), snapshotOf(posting, [close]), "**Skills:** Planning")).toEqual([]);
  });

  it("a licence marked reworded by mistake is shown while it is on the resume", () => {
    const snapshot = snapshotOf("Needs CPA license.", [close]);
    expect(matches(listed({ term: "CPA license" }), snapshot, "**Skills:** CPA license").map((match) => match.term)).toEqual(["CPA license"]);
  });

  it("is a backed keyword when the row names it anyway", () => {
    const snapshot = snapshotOf(posting, [row("context:a", "Ran the month-end close.")]);
    const { keywords } = check(listed({ inEvidence: "Ran the month-end close." }), snapshot);
    expect(keywords.map((keyword) => keyword.status)).toEqual(["backed"]);
    expect(rewordedMatches(keywords, snapshot, resume)).toEqual([]);
    expect(() => validateWorkTools("Ran the month-end close.", snapshot, keywords)).not.toThrow();
  });

  it("a keyword counted by one entry isn't also listed as not counted", () => {
    const { keywords, forUser } = check([...listed({ inEvidence: "books" }), ...listed()], snapshotOf(posting, [close]));
    expect(keywords).toHaveLength(1);
    expect(forUser).toEqual([]);
  });
});

it("a curly apostrophe in the posting or a row is the same as a straight one (F6)", () => {
  const snapshot = snapshotOf("Bachelor\u2019s degree and driver's license.", [row("context:a", "Holds a bachelor's degree and a driver\u2019s license.")]);
  const list = ["Bachelor's degree", "driver\u2019s license"].map((term) => ({ term, status: "backed", evidenceIds: ["context:a"] }));
  expect(check(list, snapshot).keywords).toHaveLength(2);
  expect(kept("Bachelor's degree, Driver's license", snapshot, list)).toBe("Bachelor's degree, Driver's license");
});
