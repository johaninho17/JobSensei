// A phone, email or place edited in Settings reaches new resumes and letters (#705). Fictional people only.
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { finalizeApplication } from "../electron/application-finalize";
import { oldContactFindings, validateJobApplication } from "../electron/application-validation";
import { saveApplicationFacts } from "../electron/candidate-facts";
import { readCandidateProfile, updateCandidateProfileDetails, updateCandidateProfileSources } from "../electron/candidate-profile";
import { loadCanonicalResumeBaseline } from "../electron/canonical-resume";
import { savingContactChanges } from "../electron/contact-changes";
import { applyContactChanges } from "../electron/contact-details";
import { buildContextManifest } from "../electron/context";
import { createEvidenceSnapshot } from "../electron/evidence-snapshot";
import { readTextFile } from "../electron/persistence";
import { computeReadiness } from "../electron/setup-readiness";
import { IdentityForm } from "../src/renderer/ProfileFields";
import { findingWords } from "../src/shared/check-wording";
import { featuresFor } from "../src/shared/edition";
import { keptOnResumeNote, knownLogistics } from "../src/shared/profile-fields";
import type { Settings } from "../src/shared/schemas";

const BASE = "resumes/base.md";
const OLD = { phone: "(555) 010-0100", email: "alex@example.com", location: "Austin, TX" };
const BODY = `\n\n## **SKILLS**\n**Engineering:** TypeScript\n\n## **PROFESSIONAL EXPERIENCE**\n### **Northstar Labs**\n*Solutions Engineer* | *2024 - Present*\n${Array.from({ length: 10 }, (_, index) => `- Supported API integration ${index + 1}.`).join("\n")}\n\n## **EDUCATION**\n### **Example University**\nBachelor of Science\n`;
const HEADER = "# **ALEX MORGAN**\n(555) 010-0100 | alex@example.com | Austin, TX";

const edition = process.env.JOBSENSEI_EDITION;
let root = "";
beforeEach(async () => {
  delete process.env.JOBSENSEI_EDITION;
  root = await mkdtemp(join(tmpdir(), "contact-"));
  for (const dir of [".sensei", "context/structured", "resumes", "jobs/sample-role/.sensei", "profile"]) await mkdir(join(root, dir), { recursive: true });
});
afterEach(async () => {
  if (edition === undefined) delete process.env.JOBSENSEI_EDITION; else process.env.JOBSENSEI_EDITION = edition;
  await rm(root, { recursive: true, force: true });
});

type Identity = { phone?: string | null; email?: string | null; location?: string | null };
async function person(header = HEADER, identity: Identity = OLD, interview = {}): Promise<void> {
  await writeFile(join(root, BASE), header + BODY);
  await writeFile(join(root, "profile", "candidate.json"), JSON.stringify({ schemaVersion: 1, identity: { fullName: "Alex Morgan", artifactPrefix: "Alex_Morgan", ...identity }, sources: { baseResumePath: BASE }, career: {}, preferences: { resume: {}, coverLetter: {}, interview }, truth: {}, updatedAt: "2026-11-10T00:00:00.000Z" }));
}
const edit = (identity: Record<string, string>) => savingContactChanges(root, () => updateCandidateProfileDetails(root, { identity }));
const header = async (path = BASE) => (await loadCanonicalResumeBaseline(root, path)).headerLines.join("\n");
const settings = (baseResumePath: string): Settings => ({ schemaVersion: 1, workspacePath: null, baseResumePath, secondaryResumePaths: [], linkedinProfilePath: null, updatedAt: "" });

describe("a detail edited in Settings", () => {
  const NEW = { phone: "555-020-0200", email: "alex.new@example.com", location: "Denver, CO" };
  it.each([
    ["one line", HEADER, "# **ALEX MORGAN**\n555-020-0200 | alex.new@example.com | Denver, CO"],
    ["labels and bold", "**Alex Morgan**\n\n**Austin, TX** • Phone: 555.010.0100 • Email: ALEX@example.com", "**Alex Morgan**\n**Denver, CO** • Phone: 555-020-0200 • Email: alex.new@example.com"],
    ["one per line", "**Alex Morgan**\nAustin, TX, USA\n+1 (555) 010-0100\nalex@example.com", "**Alex Morgan**\nDenver, CO\n555-020-0200\nalex.new@example.com"],
    ["links", "**Alex Morgan**\n[(555) 010-0100](tel:+15550100100) | [alex@example.com](mailto:alex@example.com) | [linkedin.com/in/alex-5550100100](https://linkedin.com/in/alex-5550100100) | Austin, TX", "**Alex Morgan**\n[555-020-0200](tel:5550200200) | [alex.new@example.com](mailto:alex.new@example.com) | [linkedin.com/in/alex-5550100100](https://linkedin.com/in/alex-5550100100) | Denver, CO"],
    ["commas and a zip code", "**Alex Morgan**\nAustin, TX 78701 555-010-0100, alex@example.com", "**Alex Morgan**\nDenver, CO 555-020-0200, alex.new@example.com"],
    ["the name on the same line", "**Alex Morgan** | Austin, TX | (555) 010-0100 | alex@example.com", "**Alex Morgan** | Denver, CO | 555-020-0200 | alex.new@example.com"],
  ])("takes the old one's place: %s", async (_name, before, after) => {
    await person(before);
    expect((await edit(NEW)).keptOnResume).toBeUndefined();
    expect(await header()).toBe(after);
    expect(await readFile(join(root, BASE), "utf8")).toBe(before + BODY);
  });

  it("also when Settings had none before, and again after a second edit", async () => {
    await person(HEADER, {});
    // A place is never told by its shape; the one on the resume is not known to be the old one.
    expect((await edit({ phone: "555-020-0200", location: "Denver, CO" })).keptOnResume).toEqual(["location"]);
    await edit({ phone: "555-030-0300", location: "Boise, ID" });
    expect(await header()).toBe("# **ALEX MORGAN**\n555-030-0300 | alex@example.com | Austin, TX");
  });

  it("leaves everything else alone, and spaces or another way to write a number are not an edit", async () => {
    await person("# **ALEX MORGAN**\n555-099-0999 | other@example.com | Boise, ID");
    await edit(OLD);
    await edit({ phone: " 555 010 0100 ", email: "ALEX@example.com ", location: "Austin,  TX " });
    expect(await header()).toContain("555-099-0999 | other@example.com | Boise, ID");
    await expect(readFile(join(root, "profile", "resume_additions.json"))).rejects.toThrow();
  });

  it("an edit of the phone never touches a place that differs on purpose, and an edit of the place says it can't be matched", async () => {
    await person("**Alex Morgan**\nCentral Illinois | (555) 010-0100", { ...OLD, location: "Springfield, IL" });
    expect((await edit({ ...OLD, phone: "555-020-0200", location: "Springfield, IL" })).keptOnResume).toBeUndefined();
    expect(await header()).toBe("**Alex Morgan**\nCentral Illinois | 555-020-0200");
    const saved = await edit({ location: "Peoria, IL" });
    expect(saved.keptOnResume).toEqual(["location"]);
    expect(keptOnResumeNote(saved.keptOnResume, saved.identity)).toBe("The location couldn't be matched on your base resume, so new resumes follow that file. Put the new location there.");
    expect(await header()).toContain("Central Illinois | 555-020-0200");
    // Said once: the next save names only what it changed (this resume has no email), and nothing of it is stored.
    expect((await edit({ email: "alex.new@example.com" })).keptOnResume).toEqual(["email"]);
    expect(await readFile(join(root, "profile", "candidate.json"), "utf8")).not.toContain("keptOnResume");
  });

  it.each([
    ["two phones", "phone", "**Alex Morgan**\n555-011-0111 | 555-012-0122"],
    ["letters after the name", "location", "Alex Morgan, PA\nalex@example.com | 555-010-0100"],
    ["a job title before a state", "location", "**Alex Morgan**\nRegistered Nurse, CA | 555-010-0100"],
    ["a street address", "location", "**Alex Morgan**\n12 Main St, Austin, TX 78701 | 555-010-0100"],
  ] as const)("is not guessed at: %s", (_name, kind, text) => {
    const lines = text.split("\n");
    expect(applyContactChanges(lines, { [kind]: { to: NEW[kind], was: [] } }, "edit")).toEqual({ lines, found: {} });
  });

  const NOT_DETAILS = [
    "NMLS #1234567", "RN License 9876543", "Bar No. 24012345", "Employee ID 00451234", "NPI 1234567890", "Fax: 555-012-0122", "Available 01.02.2027", "TS/SCI (2019 - 2027)",
    "Excel, MS", "Licensed Realtor, CA", "RN, CA", "Authorized to work, US", "Austin | Remote, US", "github.com/alex@example.com-site",
    "BSN, RN", "Python, SQL", "Secret Clearance (exp. 2027-01-02)", "Member No. 555-012-0122", "Member #: 555-012-0122", "NPI: 555.012.0122", "License No. - 555-012-0122", "#555-012-0122",
    "CS 1010-2020-3030", "Zip 78701-1234", "78701-1234", "12 Main St, Austin, TX 78701", "ISBN 978-0-555-01010-0", "PMP 1234567", "CDL Class A, TX", "Notary Public, State of Texas, 13245678-9",
    "Fax 555.012.0122", "F: (555) 012-0122", "555-012-0122 (fax)", "Fax | 555-012-0122", "Fax:\n555-012-0122", "OSHA 30, 36-005512345", "5550120122", "2015 - 2024", "05-06-2024", "C++ 1234567", "Google Cloud, PCA 12345678",
    "https://example.org/u/555-012-0122", "https://example.org/?to=lee@example.com", "medium.com/@lee@example.com", "Reference: lee@example.com", "Series 7, 63 | CRD 1234567", "DEA AB1234567", "Lic. (1234567)", "Case Manager, PA", "Epic, OR", "Paralegal, NY 10001",
    "Badge 555-012-0122", "State Board, GA, RN123456", "SSN 123-45-6789", "+1 mentor, 2 awards", "Class of 2004-2008, GPA 3.9",
  ];
  it.each(NOT_DETAILS)("is left alone, byte for byte: %s", async (text) => {
    const contact = "(555) 010-0100 | alex@example.com | Austin, TX";
    // On a resume without the details nothing is touched, and each one is said.
    await person(`**Alex Morgan**\n${text}`, { phone: "555-011-0111", email: "old@example.com", location: "Reno, NV" });
    const alone = await header();
    expect((await edit(NEW)).keptOnResume).toEqual(["phone", "email", "location"]);
    expect(await header()).toBe(alone);
    // Beside the real ones, only those change.
    for (const lines of [[text, contact], [contact, text]]) {
      await rm(join(root, "profile", "resume_additions.json"), { force: true });
      await person(["**Alex Morgan**", ...lines].join("\n"), { ...OLD, phone: "555-011-0111", email: "old@example.com" });
      const before = await header();
      expect((await edit(NEW)).keptOnResume).toBeUndefined();
      expect(await header()).toBe(before.replace(contact, "555-020-0200 | alex.new@example.com | Denver, CO"));
    }
  });

  it.each([
    ["p: 5550120122", "p: 555-020-0200"], ["Tel. 020 7946 0958", "Tel. 555-020-0200"], ["Mobile (555-012-0122)", "Mobile (555-020-0200)"], ["+44 20 7946 0958", "555-020-0200"], ["1-555-012-0122", "555-020-0200"],
    ["**Cell:** 5550120122", "**Cell:** 555-020-0200"], ["[Call](tel:5550120122)", "[Call](tel:5550200200)"], ["Phone: 555-012-0122 | Fax: 555-013-0133", "Phone: 555-020-0200 | Fax: 555-013-0133"], ["(555) 012-0122 Fax: 555-013-0133", "555-020-0200 Fax: 555-013-0133"],
  ])("a number that is certainly a phone is replaced: %s", async (text, after) => {
    await person(`**Alex Morgan**\n${text}`, { phone: "555-011-0111" });
    expect((await edit({ phone: NEW.phone })).keptOnResume).toBeUndefined();
    expect(await header()).toBe(`**Alex Morgan**\n${after}`);
  });

  it("the old phone is replaced in any writing, never as a fax, and an old email never inside a web address", async () => {
    await person("**Alex Morgan**\nContact: 5550100100 | Fax: 555-010-0100 | [alex@example.com](mailto:alex@example.com) | github.com/alex@example.com-site");
    await edit({ phone: NEW.phone, email: NEW.email });
    expect(await header()).toBe("**Alex Morgan**\nContact: 555-020-0200 | Fax: 555-010-0100 | [alex.new@example.com](mailto:alex.new@example.com) | github.com/alex@example.com-site");
  });

  it("a cleared detail, or one that can't be used, goes back to the file's own and says so", async () => {
    await person();
    await edit({ phone: NEW.phone });
    const saved = await edit({ phone: "" });
    expect(await header()).toBe(HEADER);
    expect(keptOnResumeNote(saved.keptOnResume, saved.identity)).toBe("New resumes use the phone in your resume file, if it has one.");
    await edit({ phone: NEW.phone });
    expect((await edit({ phone: "ask me" })).keptOnResume).toEqual(["phone"]);
    expect(await header()).toBe(HEADER);
  });

  const rewrite = (text: string, file = BASE) => writeFile(join(root, file), text + BODY.replace("Supported API integration 1.", "Supported API integrations."));

  it("stands when something else in the resume file is fixed, and when the old place is written another way", async () => {
    await person();
    await edit({ phone: "555-020-0200", location: "Denver, CO" });
    await rewrite("# **ALEX MORGAN**\n555.010.0100 | alex@example.com | Austin, Texas 78701");
    expect(await header()).toBe("# **ALEX MORGAN**\n555-020-0200 | alex@example.com | Denver, CO");
  });

  it("gives way, per detail, when the file shows something else for it", async () => {
    await person();
    await edit({ phone: "555-020-0200", location: "Denver, CO" });
    await rewrite("# **ALEX MORGAN**\n555-030-0300 | alex@example.com | Austin, TX");
    expect(await header()).toBe("# **ALEX MORGAN**\n555-030-0300 | alex@example.com | Denver, CO");
    // The new number in the file's own writing, or no number at all, is left as the file has it.
    await rewrite("# **ALEX MORGAN**\n(555) 020 0200 | alex@example.com | Reno, NV");
    expect(await header()).toBe("# **ALEX MORGAN**\n(555) 020 0200 | alex@example.com | Reno, NV");
    await rewrite("# **ALEX MORGAN**\nalex@example.com");
    expect(await header()).toBe("# **ALEX MORGAN**\nalex@example.com");
  });

  it("another base resume: an old detail is replaced there too, a new one stands", async () => {
    await person();
    await edit({ phone: "555-020-0200", location: "Denver, CO" });
    await rewrite("**Alex Morgan**\nBoise, ID | 555-010-0100", "resumes/second.md");
    await updateCandidateProfileSources(root, settings("resumes/second.md"));
    expect(await header("resumes/second.md")).toBe("**Alex Morgan**\nBoise, ID | 555-020-0200");
  });

  it("a second edit replaces the first and what the file still shows; an edit back leaves the file's own", async () => {
    await person();
    await edit({ phone: "555-020-0200" });
    await edit({ phone: "555-030-0300" });
    await rewrite(HEADER);
    expect(await header()).toContain("555-030-0300 |");
    await edit({ phone: "555 010 0100" });
    expect(await header()).toBe(HEADER);
  });

  it("reaches a PDF base resume read from its copy, also after the copy or the PDF changes", async () => {
    await person();
    await writeFile(join(root, "resumes", "base.pdf"), "%PDF-1.4 made up");
    await updateCandidateProfileSources(root, settings("resumes/base.pdf"));
    await edit({ phone: "555-020-0200" });
    await rewrite(HEADER);
    await writeFile(join(root, "resumes", "base.pdf"), "%PDF-1.4 made up again");
    expect(await header("resumes/base.pdf")).toContain("555-020-0200");
    // The copy is read and measured; the PDF itself is never opened.
    expect((await loadCanonicalResumeBaseline(root, "resumes/base.pdf")).footprint).toMatchObject({ sourcePath: "resumes/base.pdf", format: "markdown", status: "reliable" });
    await rewrite(HEADER.replace("(555) 010-0100", "555-040-0400"));
    expect(await header("resumes/base.pdf")).toContain("555-040-0400");
  });

  it("one candidate's edit never reaches another's resume, with the same file name and the same details", async () => {
    process.env.JOBSENSEI_EDITION = "recruiter";
    await person();
    const other = await mkdtemp(join(tmpdir(), "contact-other-"));
    try {
      await cp(root, other, { recursive: true });
      await edit({ phone: "555-020-0200" });
      expect(await header()).toContain("555-020-0200");
      expect((await loadCanonicalResumeBaseline(other, BASE)).headerLines.join("\n")).toBe(HEADER);
      expect((await readCandidateProfile(other))?.identity.phone).toBe(OLD.phone);
    } finally { await rm(other, { recursive: true, force: true }); }
  });

  it("a recruiter's facts form counts only what was typed in it", async () => {
    process.env.JOBSENSEI_EDITION = "recruiter";
    await person(HEADER, { phone: OLD.phone }, { location: "Reno, NV" });
    const save = (input: Parameters<typeof saveApplicationFacts>[1]) => savingContactChanges(root, () => saveApplicationFacts(root, input), ({ identity, preferences }) => ({ ...identity, location: identity.location ?? preferences.interview.location }));
    await save({ phone: OLD.phone, location: "Reno, NV", noticePeriod: "Two weeks" });
    expect(await header()).toBe(HEADER);
    await save({ phone: "555-020-0200", location: "Reno, NV" });
    expect(await header()).toBe("# **ALEX MORGAN**\n555-020-0200 | alex@example.com | Austin, TX");
  });
});

describe("drafts and the check", () => {
  const job = (name: string) => join(root, "jobs", "sample-role", name);
  async function draft(): Promise<void> {
    await buildContextManifest(root, { structuredPaths: ["context/structured/work.md"], broadPaths: [], careerPaths: [], jobPaths: [], jobIds: [] }, { baseResumePath: BASE, secondaryResumePaths: [], linkedinProfilePath: null });
    await createEvidenceSnapshot(root, "sample-role");
    const snapshot = JSON.parse(await readTextFile(job(".sensei/evidence_snapshot.json")));
    const run = JSON.parse(await readFile(job(".sensei/application_run.json"), "utf8"));
    const evidenceIds = ["context:work:api"];
    await writeFile(job(".sensei/application_bundle.json"), JSON.stringify({
      schemaVersion: 1, applicationRunId: run.runId, evidenceSnapshotId: snapshot.snapshotId, canonicalBaselineId: snapshot.canonicalResume.baselineId,
      evaluationMarkdown: "# Application Evaluation\n\n### Requirement Scoring\n| Requirement | Category | Weight | Material | Classification | Evidence |\n| --- | --- | ---: | --- | --- | --- |\n| API integration | core | 100% | yes | direct | context:work:api |",
      resume: { skillsLines: [{ text: "**Engineering:** TypeScript", evidenceIds: [] }], employers: [{ name: "Northstar Labs", bullets: Array.from({ length: 10 }, (_, index) => ({ text: `Configured and tested API integration workflow ${index + 1}.`, evidenceIds })) }] },
      coverLetter: { date: "November 10, 2026", recipientLines: ["Hiring Manager", "Sample"], salutation: "Dear Hiring Manager,", bodyParagraphs: [{ sentences: [{ text: "I configured and tested API integrations for customer workflows.", evidenceIds }] }, { sentences: [{ text: "Before that, I documented customer workflows and API setup for new engineers.", evidenceIds: ["context:work:docs"] }] }, { sentences: [{ text: "Thank you for your consideration.", evidenceIds: [] }] }], closing: "Sincerely," },
      excludedClaims: [], warnings: [],
    }));
    await finalizeApplication(root, "sample-role", false);
  }
  const files = async () => ({ resume: job((await readdir(job(""))).find((name) => name.endsWith("_Resume.md"))!), letter: job("cover_letter.md") });
  const issues = async () => (await validateJobApplication(root, "sample-role")).issues;
  // The question before a PDF is made reads the same findings as the check.
  const old = async () => {
    const found = (await issues()).filter((issue) => issue.code === "OLD_CONTACT_DETAILS");
    expect(await oldContactFindings(root, "sample-role")).toEqual(found);
    return found;
  };
  beforeEach(async () => {
    await person();
    await writeFile(join(root, "context", "denylist.md"), "# Career Claim Denylist\n");
    await writeFile(join(root, "context", "structured", "work.md"), "# Work\n\n- source_role: direct project notes\n- confidence: high\n\n| Evidence ID | Year | Project | Explicit claim | Scope note | Source locator | Confidence | Public use |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| context:work:api | 2025 | Northstar Labs | Configured and tested API integrations for customer workflows. | Configuration and testing scope. | Notes | high | eligible |\n| context:work:docs | 2024 | Northstar Labs | Documented customer workflows and API setup for new engineers. | Documentation scope. | Notes | high | eligible |\n");
    await writeFile(job("job.json"), JSON.stringify({ company: "Sample", title: "Engineer" }));
    await writeFile(job("original_jd.txt"), "Sample needs API integration and customer workflow experience.");
  });

  it("a new resume and letter carry the edited details", async () => {
    await edit({ phone: "555-020-0200", location: "Denver, CO" });
    await draft();
    const { resume, letter } = await files();
    for (const file of [resume, letter]) expect(await readFile(file, "utf8")).toContain("555-020-0200 | alex@example.com | Denver, CO");
    expect((await issues()).filter((issue) => /CONTACT|HEADER/.test(issue.code))).toEqual([]);
  });

  it("a finished one that shows the old detail says so until it is corrected or sent", async () => {
    await draft();
    expect(await old()).toEqual([]);
    await edit({ phone: "555-020-0200" });
    expect((await old()).map((issue) => findingWords(issue).what)).toEqual(["The resume still shows your old phone.", "The letter still shows your old phone."]);
    const { resume, letter } = await files();
    for (const file of [resume, letter]) await writeFile(file, (await readFile(file, "utf8")).replace("(555) 010-0100", "(555) 020-0200"));
    expect((await issues()).filter((issue) => /CONTACT|HEADER/.test(issue.code))).toEqual([]);
    // Any other number is still a change nobody made in Settings.
    await writeFile(resume, (await readFile(resume, "utf8")).replace("(555) 020-0200", "555-040-0400"));
    expect((await issues()).map((issue) => issue.code)).toContain("CONTACT_DRIFT");
    await writeFile(resume, (await readFile(resume, "utf8")).replace("555-040-0400", "(555) 010-0100"));
    expect(await old()).toHaveLength(1);
    await writeFile(job(".sensei/tracker.json"), JSON.stringify({ schemaVersion: 1, status: "applied", appliedAt: "2026-11-12", updatedAt: "2026-11-12T00:00:00.000Z" }));
    expect(await old()).toEqual([]);
  });
});

it("the note stays beside its own field", () => {
  const html = renderToStaticMarkup(createElement(IdentityForm, { values: { fullName: "", artifactPrefix: "", email: "", phone: "", location: "Peoria, IL" }, onChange: () => undefined, kept: ["phone", "location"] }));
  expect(html.match(/be matched on your base resume/g)).toHaveLength(1);
  expect(html.slice(html.indexOf("Peoria, IL"))).toContain("be matched on your base resume");
  expect(html).toContain("New resumes use the phone in your resume file, if it has one.");
});

it("a location saved with the details is not missing in Setup, What Agy sees or prep", async () => {
  await person(HEADER, OLD, { workAuthorization: "Yes", compensation: "$90,000", noticePeriod: "Two weeks", workArrangement: "Remote" });
  const profile = await readCandidateProfile(root);
  expect(knownLogistics(profile).location).toBe("Austin, TX");
  const readiness = await computeReadiness({ workspacePath: root, profile, settings: null, manifest: null, contextFileCount: 0, agy: { installed: true, signedIn: true }, features: featuresFor("standard") } as unknown as Parameters<typeof computeReadiness>[0]);
  expect(readiness.items.find((item) => item.id === "logistics")).toMatchObject({ state: "done" });
});
