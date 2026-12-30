import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { markDifferences } from "../src/shared/compare-pages";

const marks = (html: string) => [...html.matchAll(/<mark>(.*?)<\/mark>/g)].map((match) => match[1]);
const bare = (html: string) => html.replace(/<\/?mark>/g, "");

describe("the two pages beside each other (#839)", () => {
  it("marks what each side has alone and changes nothing else", () => {
    const base = "<h2>EXPERIENCE</h2>\n<ul>\n<li>Built billing tools for small clinics with a team of three.</li>\n<li>Answered support calls every day.</li>\n</ul>";
    const draft = "<h2>EXPERIENCE</h2>\n<ul>\n<li>Built <strong>billing APIs</strong> for small clinics with a team of three.</li>\n<li>Wrote guides that new staff follow.</li>\n</ul>";
    const result = markDifferences(base, draft);
    expect(marks(result.base)).toEqual(["tools", "Answered support calls every day."]);
    expect(marks(result.draft)).toEqual(["APIs", "Wrote guides that new staff follow."]);
    expect(result.changed).toBe(3);
    expect([bare(result.base), bare(result.draft)]).toEqual([base, draft]);
  });
  it("says nothing changed for the same document", () => {
    const page = "<p><strong>ALEX MORGAN</strong></p>\n<li>Ran R&amp;D &lt;fast&gt;.</li>";
    expect(markDifferences(page, page)).toEqual({ base: page, draft: page, changed: 0 });
  });
  it("does not mark a skill that only moved", () => {
    const result = markDifferences("<p><strong>Tools:</strong> SQL, Python, Docker, Git, Looker, Excel.</p>", "<p><strong>Tools:</strong> Python, SQL, Agent Systems, Git, Looker, Excel, Docker.</p>");
    expect(marks(result.base)).toEqual([]);
    expect(marks(result.draft)).toEqual(["Agent Systems,"]);
    expect(result.changed).toBe(1);
  });
  it("leaves a letter's address block out", () => {
    const result = markDifferences("<p>Alex Morgan</p>\n<p>Dear team,</p>\n<p>I fix things that break.</p>", "<p>December 30, 2026</p>\n<p>Dear team,</p>\n<p>I fix things that break.</p>", true);
    expect(result.changed).toBe(0);
  });
});

it("the menu above a document is not cut off by the row it stands in (#839)", () => {
  const css = readFileSync("src/renderer/styles.css", "utf8");
  // The row's first span is cut to its width (a long path); the buttons are the first span when nothing stands before them.
  expect(css).toContain(".document-meta > span:first-child:not(.markdown-actions) { overflow: hidden");
  expect(css).not.toMatch(/\.document-meta span:first-child/);
});
