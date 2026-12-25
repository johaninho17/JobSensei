import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { extractRequiredItems, extractResponsibilityItems, headingMeaning, isRequiredHeading, joinWrappedLines } from "../electron/fit-scoring";
import { buildPostingRecord } from "../electron/posting-record";
import { unreadHeadings } from "../electron/posting-check";

// Headings read by meaning (#499). Fictional postings only (Northstar Labs).
const posting = (...lines: string[]) => ["# Solutions Engineer", "", "**Company:** Northstar Labs  ", "**Source:** pasted", "", ...lines].join("\n");

describe("headings are read by meaning", () => {
  it("spells contractions out, so every wording of a heading means one thing", () => {
    expect(headingMeaning("**What You’ll Do:**")).toBe("what you will do");
    expect(headingMeaning("## What you will do")).toBe("what you will do");
    expect(headingMeaning("You're perfect for this role if…")).toBe("you are perfect for this role if");
    expect(headingMeaning("This Role Isn’t for You If")).toBe("this role is not for you if");
  });

  it.each([
    ["What you’ll own", "responsibilities"],
    ["What You Will Be Doing", "responsibilities"],
    ["You'll be responsible for", "responsibilities"],
    ["In this position you will", "responsibilities"],
    ["As a Solutions Engineer at Northstar Labs, you will", "responsibilities"],
    ["What we look for", "requirements"],
    ["What excites us", "requirements"],
    ["What You Should Have", "requirements"],
    ["What You Will Need", "requirements"],
    ["If You’ve Got It - We Want It", "requirements"],
    ["You might excel if you", "requirements"],
    ["You Might Not Be a Fit If You", "other"],
    ["This won't be the right role if you…", "other"],
  ])("reads %s as %s", (heading, kind) => {
    const record = buildPostingRecord(posting(`## ${heading}`, "- Build integrations with partner APIs", "- Run discovery calls with customer teams"));
    expect(record.sections.find((section) => section.heading.startsWith(heading.replace(/…$/, "")))?.kind).toBe(kind);
  });

  it("never rates a 'not a fit' list as requirements", () => {
    expect(isRequiredHeading("You Might Not Be a Fit If You")).toBe(false);
    expect(isRequiredHeading("You might be a fit if you")).toBe(true);
  });

  it("reads 'you will' duties and 'what excites us' requirements from one posting", () => {
    const text = posting("## You will", "- Lead technical discovery with customers", "- Build demos on the Northstar platform", "", "## What excites us", "- 3+ years in a customer-facing technical role", "- Experience with REST APIs and SQL");
    expect(extractResponsibilityItems(text)).toEqual(["Lead technical discovery with customers", "Build demos on the Northstar platform"]);
    expect(extractRequiredItems(text)).toEqual(["3+ years in a customer-facing technical role", "Experience with REST APIs and SQL"]);
  });
});

describe("titled groups under one heading", () => {
  const grouped = posting(
    "## What You’ll Own", "", "### Discovery & Scoping", "- Go onsite and map how the work happens", "- Turn vague requests into scoped builds", "",
    "### Build & Ship", "- Ship internal tools end to end", "", "## What Success Looks Like", "- Customers trust the reports", "",
    "## Qualifications", "- 4+ years building production software",
  );

  it("collects every group's bullets as the duties and stops at the company's own sections", () => {
    expect(extractResponsibilityItems(grouped)).toEqual(["Go onsite and map how the work happens", "Turn vague requests into scoped builds", "Ship internal tools end to end"]);
  });

  it("gives each group its heading's kind in the record", () => {
    const kinds = Object.fromEntries(buildPostingRecord(grouped).sections.map((section) => [section.heading, section.kind]));
    expect(kinds).toMatchObject({ "Discovery & Scoping": "responsibilities", "Build & Ship": "responsibilities", "What Success Looks Like": "other", Qualifications: "requirements" });
  });

  it("reads two requirement sections in a row together", () => {
    const text = posting("## Who we're looking for", "- Experience with high-touch accounts", "", "## Experience requirements", "- 2–4 years in a technical support role");
    expect(extractRequiredItems(text)).toEqual(["Experience with high-touch accounts", "2–4 years in a technical support role"]);
  });
});

describe("plain pastes", () => {
  const plain = posting(
    "About this role",
    "As a Solutions Engineer, you will bridge the gap between customer data and the",
    "Northstar platform by building custom demos and designing head-to-head evaluations. You will serve as the technical lead",
    "throughout the sales cycle, helping to scope production requirements.",
    "",
    "3-5 years of experience as a solutions engineer at data startups",
    "Tech stack",
    "Python, REST APIs, AWS",
    "",
    "We have grown 3x in 2 years.",
  );

  it("joins lines a copy wrapped mid-sentence, and keeps list lines apart", () => {
    expect(joinWrappedLines(["Customers love the product because it saves time and", "money every week."])).toEqual(["Customers love the product because it saves time and money every week."]);
    expect(joinWrappedLines(["Experience with Python, SQL and building data pipelines", "Experience with REST APIs"])).toHaveLength(2);
    expect(joinWrappedLines(["- Build demos for the sales team and the", "- Run discovery"])).toHaveLength(2);
  });

  it("reads 'you will' sentences as duties when the posting has no duty list", () => {
    expect(extractResponsibilityItems(plain)).toEqual([
      "As a Solutions Engineer, you will bridge the gap between customer data and the Northstar platform by building custom demos and designing head-to-head evaluations.",
      "You will serve as the technical lead throughout the sales cycle, helping to scope production requirements.",
    ]);
  });

  it("reads experience and tech-stack lines as requirements when there is no requirements heading", () => {
    expect(extractRequiredItems(plain)).toEqual(["3-5 years of experience as a solutions engineer at data startups", "Tech stack: Python, REST APIs, AWS"]);
  });

  it("keeps preferred, bonus, and intro lines out of the requirements", () => {
    const text = posting("## Requirements", "- 2+ years in a support role", "- Prior consulting experience preferred.", "- Bonus: experience in fintech", "- Must have:", "- Python is a big plus");
    expect(extractRequiredItems(text)).toEqual(["2+ years in a support role"]);
  });
});

describe("posting:check --headings", () => {
  let dir = "";
  afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

  it("lists the headings the reader doesn't know, most used first", async () => {
    dir = await mkdtemp(join(tmpdir(), "posting-headings-"));
    await cp(join(__dirname, "..", "examples", "demo-workspace", "jobs"), join(dir, "jobs"), { recursive: true });
    const { writeFile, mkdir } = await import("node:fs/promises");
    for (const id of ["northstar-a", "northstar-b"]) {
      await mkdir(join(dir, "jobs", id), { recursive: true });
      await writeFile(join(dir, "jobs", id, "original_jd.md"), posting("## How we hire", "- Two interviews", "", "## Requirements", "- 3+ years in support"));
    }
    const headings = await unreadHeadings(dir);
    expect(headings[0]).toMatchObject({ heading: "How we hire", postings: 2, items: 2 });
    expect(headings.map((entry) => entry.heading)).not.toContain("Requirements");
    expect((await readdir(join(dir, "jobs"))).length).toBeGreaterThan(2);
  });

  it("reads a 'What Excites Us' list as the requirements", () => {
    expect(buildPostingRecord(posting("## What Excites Us", "- 3+ years in support")).requiredItems).toEqual(["3+ years in support"]);
  });

  it("reads the demo posting's requirements and pay", async () => {
    const { readFile } = await import("node:fs/promises");
    const demo = await readFile(join(__dirname, "..", "examples", "demo-workspace", "jobs", "parcelwren-carrier-integrations-engineer", "original_jd.md"), "utf8");
    const record = buildPostingRecord(demo);
    expect(record.requiredItems).toHaveLength(6);
    expect(record.pay?.min).toBe(128000);
  });
});
