import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cardFact } from "../src/renderer/JobsHome";
import type { JobFolderSummary } from "../src/shared/schemas";

const css = (name: string) => readFileSync(`src/renderer/${name}.css`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

describe("keyboard focus and size of what is pressed (#797)", () => {
  it("the open page, chosen view and picked tab show the focus over their own shadow", () => {
    expect(css("tokens")).toMatch(/:is\(\[aria-current\], \[aria-pressed="true"\], \[aria-selected="true"\]\):focus-visible \{ box-shadow: var\(--focus\) !important; \}/);
    expect(css("layout")).toMatch(/\.app-sidebar :focus-visible \{ box-shadow: inset 0 0 0 2px var\(--brass\) !important; \}/);
  });
  it("the page scrolls a focused row clear of the headings that stay at the top", () => {
    expect(css("layout")).toMatch(/\.shell \.viewer-panel \{[^}]*scroll-padding-top: 6\dpx/);
    expect(css("layout")).toMatch(/\.group-head \{ position: sticky; top: calc\(-1 \* var\(--space-4\)\)/);
  });
  it("every button and fold is at least 24px high", () => {
    expect(css("tokens")).toMatch(/:where\(button, summary, dd > a\) \{ min-height: 24px; \}/);
    for (const name of ["layout", "styles"]) {
      const small = [...css(name).matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((rule) => /summary|btn|button|th-sort/.test(rule[1]!) && /(?:^|[; ])(?:min-|max-)?height: *(?:1?\d|2[0-3])px/.test(rule[2]!)).map((rule) => rule[1]!.trim());
      expect(small).toEqual([]);
    }
  });
  it("a card's age also says the day", () => {
    const job = { status: "active", tracker: { status: "applied", appliedAt: "2026-11-21", history: [] }, mustHaves: [], rating: null, hasApplicationMaterials: true } as unknown as JobFolderSummary;
    const fact = cardFact(job, new Date(2026, 11, 29));
    expect(fact).toMatchObject({ kind: "text", text: "38 days ago" });
    expect((fact as { title?: string }).title).toMatch(/^Applied .*21/);
  });
});

describe("nothing is cut off beside the Agy panel or at 1024 (#797)", () => {
  it("the interview tables take two lines before their columns stop fitting", () => {
    const layout = readFileSync("src/renderer/layout.css", "utf8");
    for (const row of [".process-list .process-row", ".past-list .past-row"]) {
      const at = layout.indexOf(`${row} { grid-template-columns:`);
      const columns = layout.slice(at, layout.indexOf("}", at));
      const widths = [...columns.replace(/minmax\((\d+)px,[^)]*\)/g, "$1px").matchAll(/(\d+)px/g)].map((match) => Number(match[1]));
      expect(widths).toHaveLength(6);
      // Five gaps of 12px, 16px of padding on both sides, and the table's border.
      const needs = widths.reduce((sum, width) => sum + width, 0) + 5 * 12 + 2 * 16 + 2;
      const limit = Number(/@container app-page \(max-width: (\d+)px\)/.exec(layout.slice(at))![1]);
      expect(limit, row).toBeGreaterThanOrEqual(needs);
    }
  });
  it("a company's name keeps room in the jobs table, and the whole of it on hover", () => {
    const jobs = readFileSync("src/renderer/JobsHome.tsx", "utf8");
    expect(jobs).toContain('company: "minmax(148px, 1.3fr)"');
    expect(readFileSync("src/renderer/layout.css", "utf8")).toMatch(/max-width: 820px\) \{[^@]*?\.jobs-table-list \.job-list-head, \.jobs-table-list \.job-row \{ grid-template-columns: var\(--job-grid-stacked\)/);
    expect(jobs).toContain("<span className=\"job-row-name\" title={name(job)}>{name(job)}</span>");
  });
});
