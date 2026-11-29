import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractJobDescription, hasRequirements } from "../electron/jd-fetch";

// #250: sites that fold sections behind "+" put them in separate JobPosting fields, or only in the page.
const ld = (posting: Record<string, unknown>) => `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "JobPosting", title: "Solutions Consultant", hiringOrganization: "Northwind", ...posting })}</script>`;
const page = (head: string, body = "") => `<html><head><title>Solutions Consultant</title>${head}</head><body><main>${body}</main></body></html>`;
const DESCRIPTION = "<p><b>Who we are:</b></p><p>Northwind builds service software for retailers and helps them run support at scale across many channels every day.</p><p><b>The work:</b></p><ul><li>Embed with client teams to understand their support operation.</li><li>Build prototypes that prove value quickly.</li></ul>";

describe("folded posting sections", () => {
  it("reads qualifications and other JobPosting text fields, not only description", () => {
    const html = page(ld({
      description: DESCRIPTION,
      qualifications: "<p><b>Here&#39;s what you&#39;ll need:</b></p><ul><li>3+ years building customer-facing software.</li><li>Willingness to travel to client sites.</li></ul><p><b>Bonus points if you have:</b></p><ul><li>Experience with conversational tools.</li></ul>",
      responsibilities: "Solutions Consultant",
      skills: ["Service Design"],
    }));
    const { markdown } = extractJobDescription(html, "https://careers.example.com/job?id=1");
    expect(markdown).toContain("Here's what you'll need");
    expect(markdown).toContain("- 3+ years building customer-facing software.");
    expect(markdown).toContain("Bonus points if you have");
    // Short label fields are not sections.
    expect(markdown).not.toContain("**Responsibilities:**");
    expect(markdown).not.toContain("**Skills:**");
  });

  it("labels a field that has no heading of its own, and never repeats text the description holds", () => {
    const html = page(ld({ description: DESCRIPTION, educationRequirements: "A degree in a technical field, or equivalent experience building and supporting software." , jobBenefits: DESCRIPTION }));
    const { markdown } = extractJobDescription(html, "https://careers.example.com/job?id=2");
    expect(markdown).toContain("**Education:**\nA degree in a technical field");
    expect(markdown.split("Who we are").length).toBe(2);
  });

  it("uses the page's text when the structured data lacks the requirements the page shows", () => {
    const html = page(ld({ description: DESCRIPTION }), `<h1>Solutions Consultant</h1>${DESCRIPTION}<h2>Qualifications</h2><ul><li>3+ years building customer-facing software.</li></ul>`);
    const { markdown } = extractJobDescription(html, "https://careers.example.com/job?id=3");
    expect(markdown).toContain("## Qualifications");
    expect(markdown).toContain("3+ years building customer-facing software.");
  });

  it("finds requirements by meaning", () => {
    expect(hasRequirements("**Here's what you'll need:**\n- Python")).toBe(true);
    expect(hasRequirements("## Basic Qualifications\n- SQL")).toBe(true);
    expect(hasRequirements("**Who we are:**\nA team")).toBe(false);
  });

  it("the hidden browser opens folded sections before reading, and can't be navigated away", () => {
    const render = readFileSync("electron/page-render.ts", "utf8");
    expect(render).toContain('details:not([open])');
    expect(render).toContain('[aria-expanded="false"]');
    expect(render).toContain('"will-navigate", (event) => event.preventDefault()');
  });
});
