// Every page on shared templates (#551, ledger U202): pages are framed by AppPage and build panels, headers and
// switches from src/renderer/Templates.tsx. This locks out the page-specific pieces the templates replaced, so a
// page cannot quietly grow its own card, panel or header again.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppPage, Panel, PanelGrid, PropertyList, Stat, ViewSwitch } from "../src/renderer/Templates";

const dir = join(__dirname, "..", "src", "renderer");
const sources = readdirSync(dir).filter((file) => file.endsWith(".tsx")).map((file) => [file, readFileSync(join(dir, file), "utf8")] as const);
const css = ["layout.css", "styles.css", "jobs.css", "job.css", "record.css"].map((file) => readFileSync(join(dir, file), "utf8")).join("\n");

// `job-card` (the board card, U209) and `job-head` (the job header, U208) are decided designs of their own.
describe("Page templates (#551, U202)", () => {
  it("no page uses the retired page header, bento cards or page-specific panels", () => {
    for (const [file, text] of sources) {
      expect(text, file).not.toMatch(/\b(?:PageHead|BentoCard|Kpi)\b/);
      expect(text, file).not.toMatch(/className=["{`][^"}`]*(?<![\w-])(?:page-head|bento-card|bento|overview-panel|iv-section|context-block|process-card|data-card|challenge-card|evaluation-score-card|evaluation-category-card)(?![\w-])/);
    }
    for (const retired of ["page-head", "bento-card", "overview-panel", "iv-section", "context-block", "process-card", "ov-kpi", "data-card", "challenge-card", "evaluation-score-card", "evaluation-category-card"]) expect(css, retired).not.toMatch(new RegExp(`(?<![\\w-])\\.${retired}(?![\\w-])`));
  });

  it("panels, page headers and view switches are styled only inside the templates block", () => {
    const start = css.indexOf("/* templates start");
    const end = css.indexOf("/* templates end */");
    expect(start).toBeGreaterThan(-1);
    const outside = css.slice(0, start) + css.slice(end);
    for (const selector of ["panel", "panel-head", "app-page-head", "view-switch", "property-row", "settings-row", "section-nav"]) expect(outside, selector).not.toMatch(new RegExp(`(?<![\\w-])\\.${selector} \\{`));
  });

  it("AppPage draws one header with the title, views, status and actions, then the body", () => {
    const html = renderToStaticMarkup(createElement(AppPage, {
      title: "Jobs", titleId: "t", status: "3 jobs", actions: createElement("button", null, "Add job"),
      views: createElement(ViewSwitch<"a" | "b">, { label: "Views", value: "a", onChange: () => undefined, views: [{ id: "a", label: "Active", count: 3 }, { id: "b", label: "Archived" }] }),
      children: "body",
    }));
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain('aria-pressed="true">Active<span class="tabular">3</span>');
    expect(html).toContain('<span class="app-page-status">3 jobs</span>');
    expect(html.indexOf("app-page-head")).toBeLessThan(html.indexOf("body"));
  });

  it("grouped views share one segment named after the open view (#239, U113)", () => {
    const html = renderToStaticMarkup(createElement(ViewSwitch<"a" | "b" | "c">, { label: "Views", value: "c", onChange: () => undefined, views: [{ id: "a", label: "Actions" }, { id: "b", label: "Activity", group: "History" }, { id: "c", label: "Conversations", group: "History" }] }));
    expect(html.match(/aria-haspopup="menu"/g)).toHaveLength(1);
    expect(html).toContain('aria-pressed="true" aria-haspopup="menu" aria-expanded="false">Conversations');
  });

  it("panels, stats and property lists render the shared classes, and an empty value says so", () => {
    expect(renderToStaticMarkup(createElement(Panel, { title: "Fit", children: "x" }))).toContain('<section class="panel" aria-label="Fit"><header class="panel-head"><h2>Fit</h2>');
    expect(renderToStaticMarkup(createElement(Stat, { label: "Applied", value: 4, note: "2 last month" }))).toContain('<strong class="stat-value tabular">4</strong>');
    expect(renderToStaticMarkup(createElement(PanelGrid, { columns: 4, children: "x" }))).toContain('class="panel-grid cols-4"');
    expect(renderToStaticMarkup(createElement(PropertyList, { rows: [{ label: "Pay", value: null }] }))).toContain("Not set");
  });
});
