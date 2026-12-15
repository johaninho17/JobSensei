import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pastedHtmlText, STAGED_JDS_DIR, stagePastedJobDescription } from "../electron/jd-fetch";
import { readingSections } from "../electron/posting-record";

// A formatted paste keeps its headings and lists (#505). Fictional postings only (Northstar Labs).
const duties = ["Run discovery calls with customer teams", "Build demos on the Northstar platform", "Scope integrations with the customer's data team"];
const needs = ["3+ years in a customer-facing technical role", "Working knowledge of REST APIs and SQL", "Clear written communication with technical buyers"];

const html = `<meta charset="utf-8"><!--StartFragment--><h1>Solutions Engineer</h1><p>Northstar Labs · Austin, TX</p>
<h2>About this role</h2><p>As a Solutions Engineer, you will run discovery with customer teams and build demos on the Northstar Labs platform for every evaluation we run.</p>
<h2>What you'll do</h2><ul>${duties.map((item) => `<li>${item}</li>`).join("")}</ul>
<h2>What we look for</h2><ul>${needs.map((item) => `<li>${item}</li>`).join("")}</ul>
<p><strong>About Northstar Labs</strong></p><p>Northstar Labs builds route planning software for regional freight carriers.</p><!--EndFragment-->`;

// What the same copy gives as plain text: every heading and item a bare line.
const plain = ["Solutions Engineer", "Northstar Labs · Austin, TX", "About this role",
  "As a Solutions Engineer, you will run discovery with customer teams and build demos on the Northstar Labs platform for every evaluation we run.",
  "What you'll do", ...duties, "What we look for", ...needs, "About Northstar Labs", "Northstar Labs builds route planning software for regional freight carriers."].join("\n");

describe("a formatted paste", () => {
  it("reads the clipboard's HTML into headings and bullets", () => {
    const text = pastedHtmlText(html, plain)!;
    expect(text).toContain("## What you'll do");
    expect(text).toContain("- Build demos on the Northstar platform");
    expect(text).not.toMatch(/StartFragment|<\w/);
  });

  it("falls back to the plain text when the HTML is missing, thin, or has no structure", () => {
    expect(pastedHtmlText(undefined, plain)).toBeNull();
    expect(pastedHtmlText("<p>Solutions Engineer</p>", plain)).toBeNull();
    expect(pastedHtmlText(`<div>${plain.split("\n").join("</div><div>")}</div>`, plain)).toBeNull();
  });

  it("saves headings and lists, so the duties and requirements are read as lists", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-formatted-"));
    const meta = await stagePastedJobDescription(root, plain, "paste-format1", new Date(), html);
    expect(meta.title).toBe("Solutions Engineer");
    const saved = await readFile(join(root, STAGED_JDS_DIR, "paste-format1.md"), "utf8");
    expect(saved).toContain("- Build demos on the Northstar platform");
    const sections = readingSections(saved);
    expect(sections.find((section) => section.kind === "responsibilities")!.blocks).toEqual([{ type: "list", items: duties }]);
    expect(sections.find((section) => section.kind === "requirements")!.blocks).toEqual([{ type: "list", items: needs }]);
  });
});
