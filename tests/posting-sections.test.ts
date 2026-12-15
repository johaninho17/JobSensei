import { describe, expect, it } from "vitest";
import { buildPostingRecord, readingSections } from "../electron/posting-record";
import { postingRecordSchema } from "../src/shared/posting";

// The posting as the app shows it (#501). Fictional postings only (Northstar Labs).
const header = ["# Solutions Engineer", "", "**Company:** Northstar Labs  ", "**Location:** Austin, TX  ", "**Source:** pasted", ""];

const plain = [...header,
  "Solutions Engineer, Northstar Labs",
  "Full-time On-site Austin, TX",
  "",
  "About this role",
  "As a Solutions Engineer, you will run discovery with customer teams and build demos on the",
  "Northstar platform for every evaluation.",
  "",
  "What you'll do",
  "Run discovery calls with customer teams",
  "Build demos on the Northstar platform",
  "",
  "Equity",
  "No equity included",
  "Visa sponsorship",
  "Not available",
  "",
  "About Northstar Labs",
  "Northstar Labs builds route planning software for regional freight carriers.",
  "",
  "Team size",
  "40 employees",
].join("\n");

const markdown = [...header,
  "## About this role",
  "As a Solutions Engineer, you will run discovery with customer teams and build demos on the Northstar platform for every evaluation.",
  "",
  "## What you'll do",
  "- Run discovery calls with customer teams",
  "- Build demos on the Northstar platform",
  "",
  "- **Equity:** No equity included",
  "- **Visa sponsorship:** Not available",
  "",
  "## About Northstar Labs",
  "Northstar Labs builds route planning software for regional freight carriers.",
  "",
  "**Team size:** 40 employees",
].join("\n");

const titled = (posting: string) => readingSections(posting).filter((section) => section.heading).map((section) => [section.heading, section.kind]);

describe("the posting as sections", () => {
  it("reads a plain paste into headings, lists and facts", () => {
    const sections = readingSections(plain);
    expect(titled(plain)).toEqual([["About this role", "role"], ["What you'll do", "responsibilities"], ["About Northstar Labs", "company"]]);
    expect(sections.find((section) => section.heading === "About this role")!.blocks[0]).toEqual({
      type: "paragraph", text: "As a Solutions Engineer, you will run discovery with customer teams and build demos on the Northstar platform for every evaluation.",
    });
    const duties = sections.find((section) => section.heading === "What you'll do")!;
    expect(duties.blocks).toEqual([
      { type: "list", items: ["Run discovery calls with customer teams", "Build demos on the Northstar platform"] },
      { type: "facts", items: [{ label: "Equity", value: "No equity included" }, { label: "Visa sponsorship", value: "Not available" }] },
    ]);
    expect(duties.items).toBe(2);
    expect(sections.at(-1)!.blocks.at(-1)).toEqual({ type: "facts", items: [{ label: "Team size", value: "40 employees" }] });
  });

  it("gives a plain paste and the same posting in markdown the same headings and the same list", () => {
    expect(titled(markdown)).toEqual(titled(plain));
    const duties = (posting: string) => readingSections(posting).find((section) => section.kind === "responsibilities")!.blocks[0];
    expect(duties(markdown)).toEqual(duties(plain));
  });

  it("leaves out the header facts and a first line that repeats the title", () => {
    const text = JSON.stringify(readingSections(plain));
    expect(text).not.toContain("Source");
    expect(text).not.toContain("Solutions Engineer, Northstar Labs");
    expect(readingSections(plain)[0]).toMatchObject({ heading: "", blocks: [{ type: "paragraph", text: "Full-time On-site Austin, TX" }] });
  });

  it("drops a fetched page's furniture", () => {
    const page = [...header, "Back to jobs", "Apply", "## About this role", "Lead discovery with customers across the region.", "", "## Similar Jobs", "Support Engineer", "Data Analyst"].join("\n");
    expect(JSON.stringify(readingSections(page))).not.toMatch(/Back to jobs|Apply|Similar|Support Engineer/);
  });

  it("reads one sentence per line in a requirements section as a list", () => {
    const text = [...header, "## About You", "You have 3+ years in a customer-facing technical role.", "You write clear technical documents.", ""].join("\n");
    expect(readingSections(text).find((section) => section.heading === "About You")!.blocks).toEqual([
      { type: "list", items: ["You have 3+ years in a customer-facing technical role.", "You write clear technical documents."] },
    ]);
  });

  it("keeps underscores inside words and saves the sections in posting.json", () => {
    const record = buildPostingRecord(plain.replace("Full-time On-site Austin, TX", "Full-time On-site austin_tx"));
    expect(JSON.stringify(record.sections)).toContain("austin_tx");
    expect(postingRecordSchema.parse(JSON.parse(JSON.stringify(record))).sections.length).toBeGreaterThan(2);
  });
});
