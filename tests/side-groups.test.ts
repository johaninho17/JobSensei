import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SideGroup, sideGroupOpen } from "../src/renderer/SideGroup";
import { AGY_PARTS, INTERVIEW_PARTS, SEARCH_PARTS, PROFILE_PARTS, sideParts } from "../src/renderer/page-parts";
import { featuresFor } from "../src/shared/edition";

// Every page's parts are listed in the sidebar with the page's own names (#817).
const source = (name: string) => readFileSync(`src/renderer/${name}.tsx`, "utf8");
const app = source("App");
const labels = (parts: Array<{ label: string }>) => parts.map((part) => part.label);

describe("the sidebar's entries", () => {
  it("are the pages' own tabs, by name", () => {
    expect(labels(INTERVIEW_PARTS)).toEqual(["Current", "Past", "Get better", "Recordings"]);
    expect(labels(SEARCH_PARTS)).toEqual(["Matches", "Sent for drafts", "Saved", "Dismissed", "Search settings", "Runs"]);
    expect(labels(PROFILE_PARTS)).toEqual(["Overview", "Tailor", "Setup", "Sources", "Resumes", "Job files", "Findings", "Saved answers", "Reusable bullets", "Story bank"]);
    expect(labels(AGY_PARTS)).toEqual(["Runs", "Actions", "Behavior", "Memory", "Conversations", "How it works", "What Agy sees"]);
  });
  it("show Profile's groups as the page's tabs do, not every list (#839)", () => {
    expect(labels(sideParts(PROFILE_PARTS, "overview"))).toEqual(["Overview", "Tailor", "Setup", "Career files", "Your data", "Interview"]);
    // A group is marked while one of its lists is open, and stays on it.
    expect(sideParts(PROFILE_PARTS, "answers").filter((part) => part.current)).toEqual([{ id: "answers", label: "Your data", current: true }]);
    expect(app).toContain("sideParts(PROFILE_PARTS, profilePart).map(");
    expect(app).not.toContain('<span className="side-label">Overview</span>');
  });
  it("and the page read one list and one open part", () => {
    for (const [page, list, key] of [["InterviewsHome", "INTERVIEW_PARTS", "INTERVIEWS_VIEW_KEY"], ["JobSearchView", "SEARCH_PARTS", "SEARCH_VIEW_KEY"], ["SetupAndContext", "PROFILE_PARTS", "PROFILE_VIEW_KEY"], ["AgyView", "AGY_PARTS", "AGY_TAB_KEY"]] as const) {
      for (const text of [source(page), app]) { expect(text, page).toContain(`${list}.`.replace("AGY_PARTS.", "AGY_PARTS").replace("PROFILE_PARTS.", "PROFILE_PARTS")); expect(text, page).toMatch(new RegExp(`useSharedUiState<\\w+>\\(${key}`)); }
    }
  });
  it("open a page the page can draw: every part has its content", () => {
    const drawn = { InterviewsHome: INTERVIEW_PARTS, AgyView: AGY_PARTS, SetupAndContext: PROFILE_PARTS };
    for (const [page, parts] of Object.entries(drawn)) for (const part of parts) expect(source(page), `${page} ${part.id}`).toMatch(new RegExp(`(view|tab) === "${part.id}"`));
  });
  it("the Recruiter Edition has none for pages it doesn't have", () => {
    const recruiter = featuresFor("recruiter");
    expect([recruiter.jobSearch, recruiter.interviews, recruiter.agyPage]).toEqual([false, false, false]);
    for (const [flag, id] of [["jobSearch", "search"], ["interviews", "interviews"]]) expect(app).toContain(`{FEATURES.${flag} && <SideGroup id="${id}"`);
    // Agy stands with Docs and Settings, in sight however long the lists above are.
    expect(app).toMatch(/<div className="side-foot">\s*\{FEATURES\.agyPage && <ul className="side-nav">/);
    expect(app).toContain("parts={FEATURES.candidates ? [] : sideParts(PROFILE_PARTS, profilePart).map(");
  });
});

describe("folding a group", () => {
  it("starts with Jobs, Interviews and Profile open, the others while their page is open; a choice wins", () => {
    expect(["jobs", "interviews", "profile", "search", "agy"].map((id) => sideGroupOpen(id, null, false))).toEqual([true, true, true, false, false]);
    expect(sideGroupOpen("agy", null, true)).toBe(true);
    expect(sideGroupOpen("agy", "closed", true)).toBe(false);
    expect(sideGroupOpen("search", "open", false)).toBe(true);
  });
  it("marks the open part and names its arrow", () => {
    const html = renderToStaticMarkup(createElement(SideGroup, { id: "interviews", name: "interview views", current: true, onOpen: () => undefined, parts: [{ id: "active", label: "Current", current: false, onOpen: () => undefined }, { id: "past", label: "Past", current: true, onOpen: () => undefined }], children: "Interviews" }));
    expect(html).toContain('aria-label="Hide interview views" aria-expanded="true" aria-controls="side-interviews-views"');
    expect(html).toMatch(/<button aria-current="page"><span class="side-label">Past/);
    expect(html).toMatch(/<button><span class="side-label">Current/);
  });
});
