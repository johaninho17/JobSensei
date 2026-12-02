// Formatting sweep (U138, #301): no side scroll from closed popups or tab rows; in-app documents at app scale.
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("formatting sweep", () => {
  it("closed popups take no space and page tab rows wrap", async () => {
    const css = await readFile("src/renderer/layout.css", "utf8");
    expect(css).toContain(".info-tip:not([open]) > .info-tip-body, .jobs-more:not([open]) > .jobs-more-menu { display: none; }");
    expect(css).toContain(".workspace-tabs-row .workspace-tabs { flex-wrap: wrap;");
    expect(css).toContain(".subtabs-list { flex-wrap: wrap;");
  });

  it("documents in the app use app-sized headings, and setup tags take their own width", async () => {
    const css = await readFile("src/renderer/layout.css", "utf8");
    expect(css).toContain(".doc-inline .markdown-document h1 { margin-top: 0; font-size: var(--fs-22);");
    expect(css).toContain(".setup-row { grid-template-columns: max-content minmax(0, 1fr) auto; }");
  });

  it("the screenshot check names what overflows", async () => {
    const script = await readFile("scripts/screenshot-pages.mjs", "utf8");
    expect(script).toContain("Name what sticks out");
  });
});
