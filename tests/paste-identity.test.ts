import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stagePastedJobDescription } from "../electron/jd-fetch";
import { parseJobDescriptionMetadata, pastedIdentity } from "../electron/job-description";
import { postingRecordFor } from "../electron/posting-record";
import { normalLocation } from "../src/shared/posting-fields";

// A paste's title is never its company (#503). Fictional postings only (Northstar Labs).
const body = [
  "",
  "About this role",
  "As a Solutions Engineer, you will run discovery with customer teams and build demos on the Northstar Labs platform.",
  "",
  "Requirements",
  ...Array.from({ length: 8 }, () => "3+ years in a customer-facing technical role, working with REST APIs and SQL every day"),
  "",
  "About Northstar Labs",
  "Northstar Labs builds route planning software for regional freight carriers.",
].join("\n");

describe("a paste's title and company", () => {
  it("never takes a first line that is the company as the title", () => {
    expect(pastedIdentity(`Northstar Labs\nSolutions Engineer\nFull-time${body}`)).toEqual({ title: "Solutions Engineer", company: "Northstar Labs" });
  });

  it.each([
    ["Solutions Engineer, Northstar Labs"],
    ["Solutions Engineer at Northstar Labs"],
    ["Solutions Engineer @ Northstar Labs"],
  ])("splits %s into the role and the company the posting names", (line) => {
    expect(pastedIdentity(`${line}\nFull-time On-site${body}`)).toEqual({ title: "Solutions Engineer", company: "Northstar Labs" });
  });

  it("keeps a team, place or product after the role as part of the title", () => {
    expect(pastedIdentity(`Senior Engineer, Backend${body}`)).toEqual({ title: "Senior Engineer, Backend", company: null });
    expect(pastedIdentity(`Solutions Engineer, Remote${body}`)).toEqual({ title: "Solutions Engineer, Remote", company: null });
    expect(pastedIdentity(`Software Engineer III - Integrations${body}`).company).toBeNull();
  });

  it("saves the role as the title when the paste opens with the company, so the job ID is not company-company", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-identity-"));
    const meta = await stagePastedJobDescription(root, `Northstar Labs\nSolutions Engineer\nFull-time${body}`, "paste-ident1");
    expect(meta).toMatchObject({ title: "Solutions Engineer", company: "Northstar Labs", suggestedJobId: "northstar-labs-solutions-engineer", warnings: [] });
    expect(meta.unsure).toEqual(["location"]);
  });

  it.each(["Title", "**Title**", "Job title", "Role", "Position"])("reads the title from a %s: line under the company (#677)", async (label) => {
    const root = await mkdtemp(join(tmpdir(), "sensei-identity-"));
    const meta = await stagePastedJobDescription(root, `Company: Northstar Labs\n${label}: Solutions Engineer\nLocation: Austin, TX${body}`, "paste-ident3");
    expect(meta).toMatchObject({ title: "Solutions Engineer", company: "Northstar Labs", location: "Austin, TX" });
  });

  it("a Title: line further down, or under a heading, never replaces the title", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-identity-"));
    const late = await stagePastedJobDescription(root, `Solutions Engineer\nNorthstar Labs${body}\n${"- A duty line.\n".repeat(12)}Title: Dr. Reyes`, "paste-ident4");
    expect(late.title).toBe("Solutions Engineer");
    const other = await stagePastedJobDescription(root, `Front Desk Lead\nNorthstar Labs\nTulsa, OK\nTitle: Exempt${body}`, "paste-ident6");
    expect(other.title).toBe("Front Desk Lead");
    const empty = await stagePastedJobDescription(root, `Company: Northstar Labs\nTitle:\nLocation: Tulsa, OK${body}`, "paste-ident7");
    expect(empty.title).toBeNull();
    const heading = await stagePastedJobDescription(root, `# Solutions Engineer\nCompany: Northstar Labs\nTitle: Reports to the VP${body}`, "paste-ident5");
    expect(heading.title).toBe("Solutions Engineer");
  });

  it("leaves a title that is the company empty and says so", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-identity-"));
    const meta = await stagePastedJobDescription(root, `Job Title: Northstar Labs\nCompany: Northstar Labs${body}`, "paste-ident2");
    expect(meta.title).toBeNull();
    expect(meta.unsure).toContain("title");
    expect(meta.warnings).toEqual(["The title read is the company name. Enter the role's title."]);
  });
});

describe("locations in words", () => {
  it.each([["san_francisco", "San Francisco"], ["new-york", "New York"], ["Austin, TX", "Austin, TX"]])("%s reads %s", (raw, words) => {
    expect(normalLocation(raw)).toBe(words);
  });
});

// The opening block, with the company named nowhere else (#609).
const duties = "\n\nWhat you will do\n- Partner with the CEO and the sponsor.\n- Run the weekly plan for two sites.\n\nRequirements\n- 3+ years leading a team";

describe("a paste's opening block", () => {
  it.each([
    ["Warehouse Lead\nHarbor Freightways\nTacoma, WA", "Warehouse Lead", "Harbor Freightways", "Tacoma, WA"],
    ["Registered Nurse\nLakeside Health · Tucson, AZ (Hybrid)", "Registered Nurse", "Lakeside Health", "Tucson, AZ"],
    ["Corporate Trainer\nBrightpath Learning | Remote", "Corporate Trainer", "Brightpath Learning", "Remote"],
    ["Harbor Freightways\nWarehouse Lead\nTacoma, WA", "Warehouse Lead", "Harbor Freightways", "Tacoma, WA"],
    ["Billing Specialist\nCedar Ridge Health Partners\nDayton, OH (Hybrid)", "Billing Specialist", "Cedar Ridge Health Partners", "Dayton, OH"],
    ["Account Manager\nHill & Associates\nTucson, AZ", "Account Manager", "Hill & Associates", "Tucson, AZ"],
  ])("reads %j", (top, title, company, location) => {
    expect(parseJobDescriptionMetadata(`${top}${duties}`)).toMatchObject({ title, company, location });
  });

  it.each([
    "Warehouse Lead\nSecond Shift\nTacoma, WA",
    "Warehouse Lead\nOperations Team\nTacoma, WA",
    "Warehouse Lead\nHarbor Freightways",
    "Harbor Freightways\nBarista\nSales, Marketing",
  ])("leaves the company of %j empty", (top) => {
    expect(parseJobDescriptionMetadata(`${top}${duties}`).company).toBeNull();
  });

  it("keeps the place when the line above it is a role, not a company", () => {
    expect(parseJobDescriptionMetadata(`Store Manager\nSales Associates\nTacoma, WA${duties}`)).toMatchObject({ company: null, location: "Tacoma, WA" });
  });

  it("does not take a sponsor named in a duty for work authorization", () => {
    expect(postingRecordFor(`Warehouse Lead${duties}`).workAuthorization).toBeNull();
    for (const line of ["We are unable to sponsor visas.", "Visa sponsorship is not available.", "We do not sponsor.", "No sponsorship.", "Requires authorization to work in the United States without employer sponsorship."]) {
      expect(postingRecordFor(`Warehouse Lead${duties}\n\n${line}`).workAuthorization).toContain("sponsor");
    }
    for (const line of ["Conference sponsorship and book reimbursement.", "Earn trust with the leaders who sponsor them."]) {
      expect(postingRecordFor(`Warehouse Lead${duties}\n\n${line}`).workAuthorization).toBeNull();
    }
  });
});
