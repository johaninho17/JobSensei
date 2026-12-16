import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pdfLines } from "../electron/document-text";
import { joinWrappedLines } from "../electron/fit-scoring";
import { stagePastedJobDescription, suggestJobId } from "../electron/jd-fetch";
import { parseJobDescriptionMetadata, placeIn } from "../electron/job-description";
import { formatPlainPosting } from "../electron/posting-clean";
import { buildPostingRecord, readingSections } from "../electron/posting-record";
import { isPageMarkLine, normalTitle } from "../src/shared/posting-fields";

// Titles without the company or a PDF's page header (#527), places under a location heading (#528), and postings
// from a PDF read as lists, not broken lines (#529). Fictional postings only (Northstar Labs).

describe("a title without the company or a page mark (#527)", () => {
  it.each([
    ["Northstar Labs | Solutions Architect — Data Center Page 1", "Northstar Labs", "Solutions Architect - Data Center"],
    ["Northstar Labs - Support Engineer", "Northstar Labs, Inc.", "Support Engineer"],
    ["Support Engineer Page 2 of 3", null, "Support Engineer"],
    ["Northstar Labs", "Northstar Labs", "Northstar Labs"],
    ["Support Engineer at Northstar Labs - Northstar Careers", "Northstar Labs", "Support Engineer at Northstar Labs"],
  ])("%s", (value, company, expected) => expect(normalTitle(value, company)).toBe(expected));

  it("names the company once in the job ID", () => {
    expect(suggestJobId("Northstar Labs", "Northstar Labs | Solutions Architect — Data Center Page 1")).toBe("northstar-labs-solutions-architect-data-center");
  });

  it("knows a page mark from a line that ends in numbers", () => {
    expect(["Northstar Labs | Solutions Architect Page 2", "Page 3 of 4", "- 2 -", "3 / 5"].every(isPageMarkLine)).toBe(true);
    expect(["Support customers 24/7", "Ship 3 releases a year", "Landing page"].some(isPageMarkLine)).toBe(false);
  });

  it("stages a posting whose first line is the company and role, with the title the panel shows", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-title-"));
    const text = [
      "Northstar Labs | Solutions Architect — Data Center",
      "",
      "## About Northstar Labs",
      "Northstar Labs builds route planning software for regional freight carriers. Northstar Labs works with dispatch teams.",
      "",
      "## What you will do",
      "- Run discovery calls with customer teams and turn what you learn into demos",
      "- Build demos on the Northstar platform for each carrier",
      "",
      "## What we look for",
      "- 3+ years in a customer-facing technical role",
      "- Working knowledge of REST APIs and SQL",
    ].join("\n");
    const meta = await stagePastedJobDescription(root, text, "paste-title01");
    expect(meta).toMatchObject({ title: "Solutions Architect - Data Center", company: "Northstar Labs", suggestedJobId: "northstar-labs-solutions-architect-data-center" });
  });
});

describe("a place under a location heading (#528)", () => {
  const posting = (location: string) => `# Solutions Engineer\n\n**Company:** Northstar Labs  \n**Source:** pasted\n\n## What you will do\n\n- Run discovery calls\n\nLOCATION\n\n${location}\n\nTECH STACK\n\n- TypeScript, Postgres\n`;

  it("reads the place and the setup from the line under the heading", () => {
    const record = buildPostingRecord(posting("- Hybrid: 3 days in the office in Austin, TX, USA"));
    expect(record.location).toBe("Austin, TX");
    expect(record.workSetup).toMatchObject({ mode: "hybrid", daysInOffice: 3 });
    expect(parseJobDescriptionMetadata(posting("- Hybrid: 3 days in the office in Austin, TX, USA")).location).toBe("Austin, TX");
  });

  it.each([
    ["1 Congress Ave, Austin, TX, 78701, US", "Austin, TX"],
    ["Remote (US)", "Remote (US)"],
    ["Based in Lisbon", "Lisbon"],
    ["Hybrid", null],
    ["We meet twice a year as a team.", null],
  ])("place in %s", (line, expected) => expect(placeIn(line)).toBe(expected));

  it("keeps a bulleted line under LOCATION as the section's list when a plain paste is cleaned", () => {
    expect(formatPlainPosting("LOCATION\n\n- Hybrid: 3 days in the office in Austin, TX, USA")).toBe("## Location\n\n- Hybrid: 3 days in the office in Austin, TX, USA");
    expect(parseJobDescriptionMetadata("# Solutions Engineer\n\n**Location:** Hybrid: 3 days in the office in Austin, TX\n").location).toBe("Austin, TX");
    expect(parseJobDescriptionMetadata("# Solutions Engineer\n\n**Location:** Remote - US\n").location).toBe("Remote - US");
  });

  it("leaves a posting with no location heading without a location", () => {
    expect(buildPostingRecord("# Solutions Engineer\n\n## What you will do\n\n- Run discovery calls in Austin, TX\n").location).toBeNull();
  });
});

describe("a posting from a PDF reads as headings and lists (#529)", () => {
  it("joins a bullet the page width wrapped, and keeps an unmarked item between bullets apart", () => {
    expect(joinWrappedLines([
      "- Onboard and support customers: Guide and help our customers set up and use",
      "Northstar and its API by answering questions, providing live help, preparing",
      "recipes, and sharing running examples.",
      "- Strong networking fundamentals including TCP/IP, RDMA, and low-latency Ethernet",
      "Hands-on experience with high-speed networking such as 100GbE / 400GbE",
      "- Travel up to 30% to customer sites",
    ])).toEqual([
      "- Onboard and support customers: Guide and help our customers set up and use Northstar and its API by answering questions, providing live help, preparing recipes, and sharing running examples.",
      "- Strong networking fundamentals including TCP/IP, RDMA, and low-latency Ethernet",
      "Hands-on experience with high-speed networking such as 100GbE / 400GbE",
      "- Travel up to 30% to customer sites",
    ]);
  });

  it("drops a running page header and page marks from the reading of a saved posting", () => {
    const sections = readingSections("# Solutions Engineer\n\n**Company:** Northstar Labs  \n**Source:** file: posting.pdf\n\n## What you will do\n\nNorthstar Labs | Solutions Engineer Page 2\n\n- Run discovery calls\n- Build demos\n");
    expect(JSON.stringify(sections)).not.toContain("Page 2");
    expect(sections.find((section) => section.kind === "responsibilities")!.blocks).toEqual([{ type: "list", items: ["Run discovery calls", "Build demos"] }]);
  });

  it("rebuilds a two-page PDF: header once without its page mark, wrapped bullets whole, page numbers gone", () => {
    const run = (str: string, x: number, y: number, size = 10) => ({ str, x, y, size, width: str.length * 5 });
    const pages = [
      [
        run("Northstar Labs | Solutions Engineer Page 1", 72, 760, 9),
        run("What you will do", 72, 700, 14),
        run("•", 72, 680), run("Run discovery calls with regional carriers and turn what their dispatch teams", 84, 680),
        run("say into demos", 84, 667),
        run("•", 72, 640), run("Build demos on the Northstar platform", 84, 640),
        run("1", 300, 40),
      ],
      [
        run("Northstar Labs | Solutions Engineer Page 2", 72, 760, 9),
        run("Location", 72, 700, 14),
        run("Hybrid: 3 days in the office in Austin, TX", 72, 680),
        run("2", 300, 40),
      ],
    ];
    const text = pdfLines(pages);
    expect(text.split("\n")).toEqual([
      "Northstar Labs | Solutions Engineer",
      "",
      "## What you will do",
      "",
      "- Run discovery calls with regional carriers and turn what their dispatch teams say into demos",
      "",
      "- Build demos on the Northstar platform",
      "",
      "## Location",
      "",
      "Hybrid: 3 days in the office in Austin, TX",
    ]);
  });
});
