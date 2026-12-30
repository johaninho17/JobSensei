// Profile → Setup shows the checklist first and one line per list (#566, ledger U205). With real data the lists
// (data findings, saved answers) printed in full above the checklist on every Profile tab, findings showed stored
// table rows, and the status said "Ready" while Agy sign-in was still to do. These tests hold each fix.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readableQuote } from "../src/shared/data-analysis";
import type { Readiness, ReadinessItem } from "../src/shared/readiness";
import { ContextHome, setupStatus } from "../src/renderer/SetupAndContext";

const item = (id: string, level: ReadinessItem["level"], state: ReadinessItem["state"]): ReadinessItem =>
  ({ id, level, state, title: id, detail: "", improves: "", lines: [], action: "none", path: null });
const readiness = (items: ReadinessItem[], ready: boolean): Readiness =>
  ({ items, ready, blocker: null, done: items.filter((entry) => entry.state === "done").length, total: items.length });

describe("Findings read as text, not stored rows (#566)", () => {
  it("a stored table row loses its pipes and row ID", () => {
    expect(readableQuote("| context:acme-health:2023:firebase | 2023 | Acme Health | Moved login to Firebase |"))
      .toBe("2023 · Acme Health · Moved login to Firebase");
  });
  it("separator cells and empty cells are left out", () => {
    expect(readableQuote("|---|2021| |Ran onboarding calls|")).toBe("2021 · Ran onboarding calls");
  });
  it("plain quotes and dates stay as written", () => {
    expect(readableQuote("Led weekly demos for new customers.")).toBe("Led weekly demos for new customers.");
    expect(readableQuote("| 2023/01/05 | Started | x |")).toBe("2023/01/05 · Started · x");
    expect(readableQuote("one | two")).toBe("one | two");
  });
});

describe("One status that agrees with the checklist (#566)", () => {
  it("never says Ready while Agy sign-in is still to do", () => {
    const status = setupStatus(readiness([item("profile", "required", "done"), item("resume", "required", "done"), item("agy", "required", "missing")], true), false);
    expect(status).not.toMatch(/^Ready/);
    expect(status).toMatch(/Sign in to Agy/);
  });
  it("says Ready when every required step is done", () => {
    expect(setupStatus(readiness([item("profile", "required", "done"), item("agy", "required", "done"), item("voice", "recommended", "missing")], true), false)).toMatch(/^Ready\./);
  });
  it("names the required steps when one is missing", () => {
    expect(setupStatus(readiness([item("resume", "required", "missing")], false), false)).toMatch(/Finish the required steps/);
    // A candidate is not "Ready for jobs" while Agy still needs a sign-in (#829).
    expect(setupStatus(readiness([item("resume", "required", "done"), item("agy", "required", "missing")], true), true)).toMatch(/Sign in to Agy/);
    expect(setupStatus(readiness([item("resume", "required", "done"), item("agy", "required", "done")], true), true)).toBe("Ready for jobs.");
  });
});

describe("Setup lists nothing in full (#566)", () => {
  const render = () => renderToStaticMarkup(createElement(ContextHome, {
    startView: "setup",
    setup: createElement("div", { id: "checklist" }, "CHECKLIST"),
    notice: () => createElement("div", { id: "lines" }, "LINES"),
    findings: createElement("div", null, "FULL-FINDINGS"),
    savedAnswers: createElement("div", null, "FULL-ANSWERS"),
    sources: createElement("div", null, "SOURCES"),
    notes: null, resumes: null, jobFiles: null,
    onOpen: () => undefined,
  }));

  it("opens on the checklist, with the summary lines below it", () => {
    const html = render();
    expect(html).toContain("CHECKLIST");
    expect(html.indexOf("CHECKLIST")).toBeLessThan(html.indexOf("LINES"));
  });
  it("the full lists are their own tabs, not part of Setup", () => {
    const html = render();
    expect(html).not.toContain("FULL-FINDINGS");
    expect(html).not.toContain("FULL-ANSWERS");
    expect(html).not.toContain("SOURCES");
    // Findings and Saved answers share one "Your data" segment beside Setup (U113: about four segments a row).
    expect(html).toMatch(/aria-haspopup="menu"[^>]*>Your data/);
  });
  it("the Profile page passes only one-line summaries to Setup", () => {
    const app = readFileSync(join(__dirname, "..", "src", "renderer", "App.tsx"), "utf8");
    const start = app.indexOf("notice={(show) =>");
    expect(start, "App.tsx gives ContextHome its notice as a render function").toBeGreaterThan(-1);
    const notice = app.slice(start, app.indexOf("resumes={", start));
    expect(notice).not.toMatch(/<DataAnalysis\s/);
    expect(notice).not.toMatch(/<SavedAnswers\s/);
    expect(notice).toMatch(/<DataAnalysisLine\s/);
    expect(notice).toMatch(/<SavedAnswersLine\s/);
  });
});
