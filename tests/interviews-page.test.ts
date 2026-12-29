// The Interviews page (#798, U236): what is coming up, and one list of recordings, practice and unrecorded rounds.
// Made-up companies only.
import { Fragment, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { doneRows } from "../src/renderer/InterviewsPage";
import { comingUp, prepWords, unrecordedRounds } from "../src/shared/interviews-page";
import type { InterviewOverview, JobFolderSummary } from "../src/shared/schemas";

const TODAY = "2026-12-27";
const job = (id: string, status: string, over: { rounds?: number; logged?: string[] } = {}) => ({ id, name: id, company: id, title: "Engineer", modifiedAt: "2026-12-26T00:00:00.000Z", interviewRoundLabel: over.rounds ? "Recruiter screen" : null, interviewRoundCount: over.rounds ?? 0, tracker: { status, archivedAt: null, history: [], interviews: (over.logged ?? []).map((date) => ({ round: "recruiter", date, note: "", source: "user" })) } }) as unknown as JobFolderSummary;
const round = (over: Record<string, unknown> = {}) => ({ id: "01-recruiter-screen", sequence: 1, stage: "recruiter_screen", label: "Recruiter screen", status: "prep_ready", scheduledDate: null, scheduledTime: null, artifactPaths: {}, dashboardBrief: null, ...over });
const overview = (...rounds: unknown[]) => ({ rounds, knownProcess: [] }) as unknown as InterviewOverview;

describe("coming up", () => {
  it("puts dated rounds first, the soonest on top, then a passed one nobody wrote about, then those without a date", () => {
    const jobs = ["undated", "later", "passed", "soon", "over"].map((id) => job(id, id === "over" ? "rejected" : "interviewing", { rounds: 1 }));
    const list = comingUp(jobs, {
      undated: overview(round()), later: overview(round({ scheduledDate: "2027-01-04" })), passed: overview(round({ scheduledDate: "2026-12-20" })), soon: overview(round({ scheduledDate: TODAY })), over: overview(round({ scheduledDate: "2027-01-05" })),
    }, TODAY);
    expect(list.map((entry) => [entry.job.id, entry.when])).toEqual([["soon", "ahead"], ["later", "ahead"], ["passed", "passed"], ["undated", "undated"]]);
  });
  it("says what is ready or missing from the round's own files", () => {
    expect(prepWords(round({ status: "planned" }) as never)).toEqual({ ready: false, words: "Not prepared" });
    expect(prepWords(round({ dashboardBrief: { priorityQuestions: [{}, {}] } }) as never).words).toBe("2 questions ready");
    expect(prepWords(round({ artifactPaths: { prep: "x" } }) as never).words).toBe("Prep notes ready, no questions yet");
  });
});

describe("past rounds without a recording", () => {
  const recording = (path: string, jobId: string, date?: string) => ({ path, jobId, state: "imported", kind: "interview", date });
  it("every one stays in reach, a job only prepared says so, and a recorded round is not listed twice", () => {
    const jobs = [job("orbit", "rejected", { logged: ["2026-11-02"] }), job("fable", "rejected", { rounds: 1 }), job("tern", "rejected", { logged: ["2026-11-05"] }), job("wren", "interviewing", { logged: ["2026-12-01"] })];
    const overviews = { orbit: overview(), fable: overview(round()), tern: overview(), wren: overview() };
    const rows = unrecordedRounds(jobs, overviews, [recording("debrief/tern-recruiter.md", "tern")], TODAY);
    expect(rows.map((entry) => [entry.job.id, entry.step?.label ?? null, entry.day])).toEqual([["orbit", "Recruiter", "2026-11-02"], ["fable", null, null], ["wren", "Recruiter", "2026-12-01"]]);
  });
  it("counts prep of an old format, and waits for a job's rounds to be read", () => {
    const old = { ...job("moss", "rejected"), interviewRoundCount: 2 } as JobFolderSummary;
    expect(unrecordedRounds([old], { moss: null }, [], TODAY)).toHaveLength(1);
    expect(unrecordedRounds([old], {}, [], TODAY)).toEqual([]);
  });
});

describe("Done", () => {
  const nothing = () => undefined;
  const review = (verdict: string, fix: string) => ({ state: "done", message: null, review: { overall: { verdict, verdictReason: "", topFixes: [fix], etiquette: [] }, answers: [], evidence: [], score: 0 } });
  const file = "mock-orbit-recruiter-2026-12-20.json";
  const jobs = [job("orbit", "interviewing"), job("fable", "rejected", { rounds: 1 })];
  const rows = doneRows({
    recordings: [
      { path: "debrief/orbit-recruiter.md", jobId: "orbit", state: "imported", kind: "interview", words: 900, date: "2026-12-18", dateFrom: "file", addedAt: "2026-12-26T10:00:00.000Z" },
      { path: "debrief/orbit-panel.md", jobId: "orbit", state: "imported", kind: "interview", words: 900, date: "2026-12-22", dateFrom: "file", addedAt: "2026-12-26T10:00:00.000Z" },
      // The transcript the mock itself saved.
      { path: `debrief/mocks/${file.replace(".json", ".md")}`, jobId: null, state: "new", kind: "practice", words: 90, addedAt: "2026-12-20T10:00:00.000Z" },
    ] as never,
    reviews: { "debrief/orbit-recruiter.md": review("not-yet", "Give the range, then stop") } as never,
    mocks: [{ file, session: { jobId: "orbit", company: "Orbit", title: "Engineer", roundId: "01", roundLabel: "Recruiter screen", startedAt: "2026-12-20T15:00:00.000Z", endedAt: "2026-12-20T15:10:00.000Z", endedBy: "gemini" } }] as never,
    mockReviews: { [file]: review("likely-pass", "Say the result first") } as never,
    rounds: [{ job: jobs[1]!, step: null, day: null }], today: TODAY,
    reload: { recordings: nothing, mocks: nothing }, actions: { jobs, onPractice: nothing, onOpenFile: nothing, onOpenInterview: nothing },
  });
  const words = rows.map(({ row }) => renderToStaticMarkup(createElement(Fragment, null, row.title, " | ", row.place, " | ", row.facts?.[1], " | ", row.state)).replace(/<[^>]+>/g, ""));

  it("holds both kinds in one list by date, and a row without a day last", () => {
    expect(words.map((line) => line.split(" | ")[0])).toEqual(["Recording, panel", "Practice, recruiter screen", "Recording, recruiter", "Interview"]);
    expect(rows.at(-1)!.at).toBeNull();
  });
  it("a reviewed mock shows its result once, and never as a recording nobody read", () => {
    expect(words.filter((line) => line.startsWith("Practice"))).toEqual(["Practice, recruiter screen | Orbit | Went well | Say the result first"]);
    expect(words.join("\n")).not.toMatch(/not read/i);
  });
  it("says in words how it went", () => {
    expect(words[2]).toBe("Recording, recruiter | orbit | Weak | Give the range, then stop");
    expect(words[3]).toBe("Interview | fable |  | Prepared only");
  });
});
