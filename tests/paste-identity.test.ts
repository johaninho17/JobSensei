import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stagePastedJobDescription } from "../electron/jd-fetch";
import { pastedIdentity } from "../electron/job-description";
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
