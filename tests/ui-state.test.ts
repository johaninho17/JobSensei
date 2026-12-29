// Issue #452: pages keep their state when the user leaves and comes back. ui-state.ts is the one owner of what the
// renderer remembers: in memory for the session, or on this computer across restarts.
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OPEN_JOB_REQUEST, clearSession, flag, json, leaveRequest, loadSaved, oneOf, readSaved, readSession, storeSaved, takeRequest, writeSaved, writeSession } from "../src/renderer/ui-state";

const rendererDir = new URL("../src/renderer/", import.meta.url);
const source = (name: string) => readFileSync(new URL(name, rendererDir), "utf8");

function fakeStorage(stored: Record<string, string>, broken: boolean) {
  return {
    getItem: (key: string) => { if (broken) throw new Error("blocked"); return stored[key] ?? null; },
    setItem: (key: string, value: string) => { if (broken) throw new Error("blocked"); stored[key] = value; },
    removeItem: (key: string) => { if (broken) throw new Error("blocked"); delete stored[key]; },
  };
}

function fakeWindow(saved: Record<string, string> = {}, broken = false) {
  const session: Record<string, string> = {};
  vi.stubGlobal("window", { localStorage: fakeStorage(saved, broken), sessionStorage: fakeStorage(session, broken) });
  return { saved, session };
}

afterEach(() => { vi.unstubAllGlobals(); clearSession(); });

describe("saved values", () => {
  it("keep the old key names and formats, so nothing the user set resets", () => {
    const { saved } = fakeWindow({ "sensei-jobs-sort": "fit", "sensei-mock-captions": "off" });
    expect(loadSaved("sensei-jobs-sort", oneOf(["added", "fit"] as const), "added")).toBe("fit");
    expect(loadSaved("sensei-mock-captions", flag("on", "off"), true)).toBe(false);
    storeSaved("sensei-jobs-add-open", flag(), true);
    expect(saved["sensei-jobs-add-open"]).toBe("open");
  });

  it("fall back on an unknown or unreadable value", () => {
    fakeWindow({ "sensei-jobs-sort": "nonsense", list: "{not json" });
    expect(loadSaved("sensei-jobs-sort", oneOf(["added", "fit"] as const), "added")).toBe("added");
    expect(loadSaved("list", json<string[]>(), [])).toEqual([]);
    expect(loadSaved("missing", flag(), false)).toBe(false);
  });

  it("checks JSON when asked", () => {
    fakeWindow({ ids: JSON.stringify(["a", 1]) });
    const strings = json<string[]>((value) => Array.isArray(value) && value.every((item) => typeof item === "string") ? value : undefined);
    expect(loadSaved("ids", strings, [])).toEqual([]);
  });

  it("never throw when storage is blocked", () => {
    fakeWindow({}, true);
    expect(readSaved("anything")).toBeNull();
    expect(() => writeSaved("anything", "x")).not.toThrow();
    expect(takeRequest(OPEN_JOB_REQUEST)).toBeNull();
  });
});

describe("session values", () => {
  it("live in memory, not on disk", () => {
    const { saved } = fakeWindow();
    writeSession("jobs:add-input", "https://example.com/job");
    expect(readSession("jobs:add-input")).toBe("https://example.com/job");
    expect(Object.keys(saved)).toEqual([]);
  });

  it("a one-time request is taken once", () => {
    fakeWindow();
    leaveRequest(OPEN_JOB_REQUEST, "acme-engineer");
    expect(takeRequest(OPEN_JOB_REQUEST)).toBe("acme-engineer");
    expect(takeRequest(OPEN_JOB_REQUEST)).toBeNull();
  });
});

describe("one owner for remembered UI state", () => {
  it("only ui-state.ts touches window storage in the renderer", () => {
    const files = readdirSync(rendererDir, { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name) && name !== "ui-state.ts");
    const offenders = files.filter((name) => /\b(localStorage|sessionStorage)\b/.test(source(name)));
    expect(offenders).toEqual([]);
  });

  it("Add jobs stays open across pages and restarts, and its text for the session", () => {
    const jobs = source("JobsHome.tsx");
    expect(jobs).toMatch(/const \[addOpen, setAddOpen\] = useUiState\("sensei-jobs-add-open", false, \{ saved: flag\(\) \}\)/);
    const box = source("JobQueueBox.tsx");
    expect(box).toMatch(/const \[input, setInput\] = useTypedDraft\("jobs:add-input", /);
    expect(box).toMatch(/autoFocus=\{focus\}/);
  });

  it("the pages that lost state on every visit keep it now", () => {
    const kept: Array<[string, RegExp]> = [
      ["JobsHome.tsx", /useUiState\("jobs:query"/],
      ["JobsHome.tsx", /useUiState<JobsFilter>\("jobs:filter"/],
      ["JobsHome.tsx", /useUiState<JobFacets>\("jobs:facets"/],
      ["JobSearchView.tsx", /useSharedUiState<SearchView>\(SEARCH_VIEW_KEY/],
      ["JobSearchView.tsx", /useUiState<JobSearchState \| null>\("search:state"/],
      ["JobSearchView.tsx", /useUiState\("search:watch-link"/],
      ["InterviewsHome.tsx", /useSharedUiState<InterviewsView>\(INTERVIEWS_VIEW_KEY/],
      ["InterviewsHome.tsx", /useUiState\("interviews:add-pasted"/],
      ["InterviewsHome.tsx", /useUiState<Record<string, InterviewOverview \| null>>\("interviews:overviews"/],
      ["JobWorkspace.tsx", /useUiState<ApplicationView>\(`job:\$\{job\.id\}:app-view`/],
      ["JobWorkspace.tsx", /useTypedDraft\(`job:\$\{jobId\}:posting-paste`/],
      ["JobWorkspace.tsx", /useUiState\(`job:\$\{jobId\}:question-draft`/],
      ["JobWorkspace.tsx", /`job:\$\{jobId\}:files-view`/],
      ["JobWorkspace.tsx", /`job:\$\{job\.id\}:notes:/],
      ["MockInterviewView.tsx", /useUiState<"practice" \| "general">\("mock:tab"/],
      ["SetupAndContext.tsx", /useSharedUiState<ContextView>\(PROFILE_VIEW_KEY/],
      ["InterviewView.tsx", /`job:\$\{job\.id\}:round-view`/],
      ["InterviewView.tsx", /`round:\$\{job\.id\}:\$\{round\.id\}:debrief-text`/],
      ["Documents.tsx", /`doc:\$\{preview\.relativePath\}:question-filter`/],
      ["BulletBankPanel.tsx", /useUiState\("bullets:text"/],
      ["App.tsx", /useScrollMemory\(locationKey\(currentLocation\), viewerRef\)/],
    ];
    const missing = kept.filter(([file, pattern]) => !pattern.test(source(file))).map(([file, pattern]) => `${file}: ${pattern}`);
    expect(missing).toEqual([]);
  });
});
