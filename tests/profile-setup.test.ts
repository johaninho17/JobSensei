// What is missing shows the setup steps first (#566, ledger U205, U229). With real data the lists
// (data findings, saved answers) printed in full above the checklist on every Profile tab, findings showed stored
// table rows, and the status said "Ready" while Agy sign-in was still to do. These tests hold each fix.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readableQuote } from "../src/shared/data-analysis";
import { aboutSections } from "../src/renderer/about";
import type { Readiness, ReadinessItem } from "../src/shared/readiness";
import { SetupSteps, setupStatus } from "../src/renderer/SetupAndContext";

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
  });
});

describe("What is missing (U229)", () => {
  const step = (id: string, level: ReadinessItem["level"], state: ReadinessItem["state"], action: ReadinessItem["action"]): ReadinessItem => ({ ...item(id, level, state), action });
  const render = (items: ReadinessItem[], ready: boolean) => renderToStaticMarkup(createElement(SetupSteps, { readiness: readiness(items, ready), profile: null, onProfileSaved: () => undefined, onRefresh: () => undefined, onAction: () => undefined, onReveal: () => undefined, onAddLinkedin: () => undefined }));

  it("asks for what is needed first, then what makes drafts better, and folds what is filled in", () => {
    const html = render([step("Voice", "recommended", "missing", "none"), step("Base resume", "required", "missing", "resume"), step("Your name", "required", "done", "profile")], false);
    expect(html.indexOf("Needed first")).toBeLessThan(html.indexOf("Makes drafts better"));
    expect(html.indexOf("Base resume")).toBeLessThan(html.indexOf("Voice"));
    expect(html).toContain("Choose resume");
    expect(html).not.toContain("Your name");
    expect(html).toContain('aria-label="Show 1, Filled in"');
  });
  it("says nothing about readiness once nothing is needed, and never counts the steps", () => {
    const html = render([step("Your name", "required", "done", "profile"), step("Voice", "recommended", "missing", "none")], true);
    expect(html).not.toContain('class="setup-status"');
    expect(html).not.toMatch(/\d of \d/);
  });
  it("saved answers and career files are sections of their own, not part of it", () => {
    const page = readFileSync(join(__dirname, "..", "src", "renderer", "AboutYou.tsx"), "utf8");
    const missing = page.slice(page.indexOf("function Missing("), page.indexOf("export function AboutYou"));
    expect(missing).not.toMatch(/SavedAnswers|BulletBank|YourFiles/);
  });
});

describe("the sections of About you (U229)", () => {
  const solo = { candidates: false, interviews: true, mockInterview: true, overview: true, contentRefresh: true, interviewProfile: true };
  const recruiter = { candidates: true, interviews: false, mockInterview: false, overview: false, contentRefresh: false, interviewProfile: false };
  it("start with what is missing, then the person's facts, then their interviews", () => {
    expect(aboutSections(solo).map((entry) => entry.label)).toEqual(["What is missing", "Your files", "Story bank", "Answers and bullets", "Get better", "Recordings", "Mock interviews", "Past interviews", "Numbers"]);
  });
  it("the Recruiter Edition has the candidate's own, and nothing about interviews", () => {
    expect(aboutSections(recruiter).map((entry) => entry.label)).toEqual(["What is missing", "Base resume", "Files", "Other resumes", "Notes", "Their settings"]);
  });
});
