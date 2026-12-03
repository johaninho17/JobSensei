// #316 (ledger U140 rule 3): Docs and Agy → How it works sit on the page canvas with a section rail, not on a
// document sheet; "**When:** …" lines become a label-value grid. The text still comes from docs/app/*.md (U60).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { docSections, factsHtml } from "../src/renderer/DocArticle";

describe("doc article", () => {
  it("lists the page's sections with the heading ids the renderer writes", () => {
    expect(docSections("# How Agy uses your data\n\n## Application drafts\ntext\n## What **never** uses Agy\n")).toEqual([
      { id: "heading-application-drafts", title: "Application drafts" },
      { id: "heading-what-never-uses-agy", title: "What never uses Agy" },
    ]);
  });

  it("turns a run of label lines into one grid and leaves other paragraphs alone", () => {
    const html = "<p>Intro.</p>\n<p><strong>When:</strong> a job reaches the front.</p>\n<p><strong>Agy reads:</strong> the posting.</p>\n<p>After.</p>";
    expect(factsHtml(html)).toBe("<p>Intro.</p>\n<dl class=\"doc-facts\"><div><dt>When</dt><dd>a job reaches the front.</dd></div><div><dt>Agy reads</dt><dd>the posting.</dd></div></dl><p>After.</p>");
    expect(factsHtml("<p><strong>Your name and file prefix</strong> (Setup).</p>")).toBe("<p><strong>Your name and file prefix</strong> (Setup).</p>");
  });

  it("Docs and How it works use it; no sheet class is left", () => {
    const docs = readFileSync("src/renderer/DocsView.tsx", "utf8");
    const agy = readFileSync("src/renderer/AgyView.tsx", "utf8");
    expect(docs).toContain("<DocArticle<DocsPage>");
    expect(docs).not.toContain("<SubTabs");
    expect(agy).toContain('<DocArticle text={howAgy}');
    expect(`${docs}\n${agy}\n${readFileSync("src/renderer/layout.css", "utf8")}`).not.toContain("docs-page");
  });
});
