import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readStagedPosting, setStagedFacts, stagePastedJobDescription, withHeaderFacts } from "../electron/jd-fetch";
import { postingRecordFor } from "../electron/posting-record";
import { draftWarnings } from "../src/renderer/AddJobPanel";
import type { StagedReading } from "../src/shared/schemas";

// The add-job panel (#516, U183). Fictional postings only (Northstar Labs).

const POSTING = `Solutions Engineer

About Northstar Labs
Northstar Labs builds route planning software for regional freight carriers and their dispatch teams across the country.

What you will do
- Run discovery calls with customer teams and map their dispatch workflows.
- Build demos on the Northstar platform for each prospect.
- Partner with sales on technical evaluations and pilots.

What we look for
- 3+ years in a customer-facing technical role.
- Working knowledge of REST APIs and SQL.
- Clear writing for customers and internal teams.
`;

const reading = (patch: Partial<StagedReading["reading"]> = {}, meta: Partial<StagedReading["meta"]> = {}): StagedReading => ({
  meta: { url: "pasted", title: "Solutions Engineer", company: "Northstar Labs", location: null, suggestedJobId: null, ...meta },
  reading: { title: "Solutions Engineer", company: "Northstar Labs", location: null, workSetup: null, pay: null, requirements: 6, characters: 2400, sections: [], ...patch },
});
const fields = { title: "Solutions Engineer", company: "Northstar Labs", location: "", workSetup: "", pay: "" };

describe("the add-job panel", () => {
  it("writes the confirmed facts into the posting header, before Source, and removes an emptied one", () => {
    const markdown = "# Job Description\n\n**Company:** Old Name  \n**Location:** Austin  \n**Source:** pasted\n\nBody text.\n";
    const updated = withHeaderFacts(markdown, { title: "Solutions Engineer", company: "Northstar Labs", location: "", workSetup: "Hybrid", pay: "$90,000–$110,000/year" });
    expect(updated).toBe("# Solutions Engineer\n\n**Company:** Northstar Labs  \n**Work setup:** Hybrid  \n**Compensation:** $90,000–$110,000/year  \n**Source:** pasted\n\nBody text.\n");
  });

  it("saves the corrected fields so the reader, and so the snapshot and Agy, read them", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-add-job-"));
    const staged = await stagePastedJobDescription(root, POSTING, "paste-panel001");
    expect(staged.company).toBe("Northstar Labs");
    const saved = await setStagedFacts(root, "paste-panel001", { title: "Senior Solutions Engineer", company: "Northstar Labs", location: "Austin, TX", workSetup: "Hybrid", pay: "" });
    expect(saved).toMatchObject({ title: "Senior Solutions Engineer", company: "Northstar Labs", location: "Austin, TX", unsure: [] });
    expect(saved.suggestedJobId).toMatch(/^northstar-labs-senior-solutions-engineer/);
    const { markdown } = await readStagedPosting(root, "paste-panel001");
    const record = postingRecordFor(markdown);
    expect(record).toMatchObject({ title: "Senior Solutions Engineer", company: "Northstar Labs", location: "Austin, TX" });
    expect(record.workSetup?.mode).toBe("hybrid");
    expect(record.requirements.length).toBeGreaterThan(0);
  });

  it("shows the reader's checks as warnings: no title, title is the company, no requirements, a short posting", () => {
    expect(draftWarnings(fields, reading())).toEqual([]);
    expect(draftWarnings({ ...fields, title: "" }, reading())).toEqual(["No title was read. Enter the role's title."]);
    expect(draftWarnings({ ...fields, title: "Northstar Labs" }, reading())).toEqual(["The title is the company name. Enter the role's title."]);
    expect(draftWarnings(fields, reading({ requirements: 0 }))[0]).toMatch(/No requirements or duties/);
    expect(draftWarnings(fields, reading({ characters: 900 }))[0]).toMatch(/short/);
    expect(draftWarnings({ ...fields, company: "" }, reading())).toEqual(["No company was read. Enter the employer's name."]);
  });

  it("is the one way in: the Agy chat and a paste on the window open it instead of queueing (U183)", async () => {
    const [chat, app] = await Promise.all(["src/renderer/TerminalPanel.tsx", "src/renderer/App.tsx"].map((path) => readFile(path, "utf8")));
    expect(chat).toMatch(/if \(onAddJob && \/\^https\?/);
    expect(chat).toMatch(/onAddJob\(\{ kind: "paste", text: pasteToSend\.content/);
    expect(app).toMatch(/if \(!FEATURES\.candidates\) \{ openAddJob\(/);
    expect(app).toContain("onAddJob={FEATURES.candidates ? null : openAddJob}");
  });
});

describe("the company from an About heading (#516)", () => {
  it("reads the employer from \"About <Name>\" when the posting uses the name, and skips About the role/team", async () => {
    const { aboutHeadingCompany, parseJobDescriptionMetadata } = await import("../electron/job-description");
    expect(aboutHeadingCompany(POSTING)).toBe("Northstar Labs");
    expect(parseJobDescriptionMetadata(POSTING).company).toBe("Northstar Labs");
    expect(aboutHeadingCompany("Support Analyst\n\nAbout the team\nThe team helps customers.\n\nAbout you\nYou like data.")).toBe(null);
    expect(aboutHeadingCompany("About Brightway\nA heading with no other mention.")).toBe(null);
  });
});
