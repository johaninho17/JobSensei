import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Rows and text are 15px or more; 14px is only table heads and counts, 13px only marks and short labels (#817). A new rule
// that uses one of the two small sizes is named here or takes --fs-15.
const css = (name: string) => readFileSync(`src/renderer/${name}.css`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const LABELS = new Set([
  // Table and list heads, and the sidebar's counts.
  ".side-count", ".side-group-title", ".jobs-table th", ".job-list-head", ".agy-conversation-head", ".group-head", ".section-nav-group", ".doc-rail-title", ".search-group h2", ".artifact-table-row.is-heading",
  // Counts, tags and key caps.
  ".section-count", ".count", ".da-count", ".run-count", ".side-due", ".side-nav button .side-due", ".status-pill", ".find-tag", ".menu-label", ".edition-badge", ".wordmark-edition", ".fit-badge-source", ".fit-ring-number", ".tab-badge", '.workspace-tabs [role="tab"] .tab-badge', ".eyebrow", ".terminal-status", ".terminal-engine-tag", ".chat-timestamp",
  ".search-trigger kbd", ".shortcuts-panel kbd", ".search-shortcut", ".search-input-row kbd",
  // Marks: a letter, an icon, an arrow, a chart's figures.
  ".company-mark", ".file-icon", ".base-mark", ".search-result-icon", ".search-palette .search-result-icon", ".info-tip > summary", ".tab-menu-caret", ".tab-more-caret", ".view-switch-caret", ".ov-chart-num", ".ov-chart-label",
]);
const rules = ["layout", "styles"].flatMap((name) => [...css(name).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((rule) => ({ selectors: rule[1]!.split(/,(?![^(]*\))/).map((part) => part.trim()), body: rule[2]! })));

describe("text sizes", () => {
  it("only named labels are smaller than the app's text", () => {
    expect(rules.filter((rule) => /--fs-1[34]\b/.test(rule.body)).flatMap((rule) => rule.selectors).filter((selector) => !LABELS.has(selector))).toEqual([]);
  });
  it("the sizes are what they say, and no rule goes round them", () => {
    const tokens = css("tokens");
    for (const size of [13, 14, 15, 16]) expect(tokens).toContain(`--fs-${size}: ${size}px;`);
    expect(tokens).toMatch(/:root \{ color:[^}]*font-size: var\(--fs-15\)/);
    expect(tokens).toContain("small { font-size: inherit; }");
    expect(rules.filter((rule) => /font-size: *[\d.]+(rem|px)/.test(rule.body) && !/font-size: *(1[5-9]|[2-9]\d)px/.test(rule.body)).map((rule) => rule.selectors[0])).toEqual([]);
  });
  it("a job's title in a row is 16px", () => {
    expect(css("layout")).toMatch(/\.job-row-role \{ font-size: var\(--fs-16\);/);
  });
});
