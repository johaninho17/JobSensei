// Interviews → Past (#798): recordings, practice and rounds in one list, one row each. Made-up companies only.
import { describe, expect, it } from "vitest";
import { mockOfRecording, pastInterviews } from "../src/shared/interviews-page";
import type { InterviewOverview, JobFolderSummary, RecordingInfo } from "../src/shared/schemas";

const TODAY = "2026-12-27";
const job = (id: string, status: string, over: { rounds?: number; logged?: Array<[string, string | null, string?]> } = {}) => ({ id, name: id, company: id, title: "Engineer", modifiedAt: "2026-12-26T00:00:00.000Z", interviewRoundLabel: over.rounds ? "Recruiter screen" : null, interviewRoundCount: over.rounds ?? 0, tracker: { status, archivedAt: null, history: [], interviews: (over.logged ?? []).map(([round, date, note]) => ({ round, date, note: note ?? "", source: "user" })) } }) as unknown as JobFolderSummary;
const round = (over: Record<string, unknown> = {}) => ({ id: "01-recruiter-screen", sequence: 1, stage: "recruiter_screen", label: "Recruiter screen", status: "prep_ready", scheduledDate: null, scheduledTime: null, artifactPaths: {}, dashboardBrief: null, ...over });
const manager = (over: Record<string, unknown> = {}) => round({ id: "02-hiring-manager", sequence: 2, stage: "hiring_manager", label: "Hiring manager", ...over });
const overview = (...rounds: unknown[]) => ({ rounds, knownProcess: [] }) as unknown as InterviewOverview;
const recording = (path: string, jobId: string | null, date?: string, over: object = {}) => ({ path: `debrief/${path}`, jobId, state: "imported", kind: "interview", words: 900, size: 1, duplicateOf: null, addedAt: "2026-12-26T18:00:00.000Z", ...(date ? { date, dateFrom: "file" } : { date: "2026-12-26", dateFrom: "added" }), ...over }) as unknown as RecordingInfo;
const answer = {};
const reading = (score: number, fix: string, over: object = {}) => ({ state: "done", message: null, review: { kind: "interview", kindReason: "", score, answers: score ? [answer] : [], evidence: [], overall: { verdict: "not-yet", verdictReason: "", topFixes: [fix], etiquette: [] }, ...over } });
const mock = (file: string, jobId: string, startedAt: string) => ({ file, session: { jobId, company: "Orbit", title: "Engineer", roundId: "01-recruiter-screen", roundLabel: "Recruiter screen", startedAt, endedAt: startedAt, endedBy: "gemini" } });
const list = (input: object) => pastInterviews({ jobs: [], overviews: {}, recordings: [], readings: {}, mocks: [], mockReadings: {}, today: TODAY, ...input } as never);
const how = (row: ReturnType<typeof list>[number]) => row.result.kind === "score" ? row.result.score : row.result.kind === "verdict" ? row.result.verdict : row.result.words;

describe("one interview is one row", () => {
  it("also with a round, a recording and a review", () => {
    const rows = list({ jobs: [job("orbit", "interviewing", { rounds: 1, logged: [["recruiter", "2026-12-18"]] })], overviews: { orbit: overview(round()) }, recordings: [recording("orbit-recruiter.md", "orbit", "2026-12-18")], readings: { "debrief/orbit-recruiter.md": reading(3.3, "Give the range, then stop") } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ day: "2026-12-18", round: "Recruiter screen", roundId: "01-recruiter-screen", practice: false, result: { kind: "score", score: 3.3 }, fix: "Give the range, then stop" });
  });
  it("a prepared round nobody marked done is named by its recording, and a round still to come is not", () => {
    const jobs = [job("orbit", "interviewing", { rounds: 2 })];
    const rows = list({ jobs, overviews: { orbit: overview(round(), manager({ scheduledDate: "2027-01-04" })) }, recordings: [recording("orbit-recruiter.md", "orbit", "2026-12-18"), recording("orbit-hiring-manager.md", "orbit", "2026-12-20")] });
    expect(rows.map((row) => [row.round, row.roundId])).toEqual([["Hiring manager", null], ["Recruiter screen", "01-recruiter-screen"]]);
  });
  it("a transcript and its summary are one, two rounds on one day are two", () => {
    const jobs = [job("orbit", "rejected", { logged: [["recruiter", "2026-12-10"], ["hiring_manager", "2026-12-10"]] })];
    const rows = list({ jobs, overviews: { orbit: overview() }, recordings: [recording("orbit-recruiter.md", "orbit", "2026-12-10"), recording("orbit-hiring-manager.md", "orbit", "2026-12-10"), recording("orbit-hiring-manager-summary.md", "orbit", undefined, { kind: "notes", words: 400 })] });
    expect(rows.map((row) => [row.round, row.recordings.length]).sort()).toEqual([["Hiring manager", 2], ["Recruiter", 1]]);
  });
  it("two interviews of one kind weeks apart stay two", () => {
    const rows = list({ jobs: [job("orbit", "rejected", { logged: [["practical", "2026-11-01"]] })], overviews: { orbit: overview() }, recordings: [recording("orbit-technical.md", "orbit", "2026-12-01")] });
    expect(rows.map((row) => [row.day, how(row)])).toEqual([["2026-12-01", "Not reviewed"], ["2026-11-01", "Not recorded"]]);
  });
  it("a role's own words are not taken for a round", () => {
    const rows = list({ jobs: [job("orbit-account-manager", "rejected", { logged: [["recruiter", "2026-12-10"]] })], overviews: { "orbit-account-manager": overview() }, recordings: [recording("orbit-account-manager-interview.md", "orbit-account-manager", "2026-12-10")] });
    expect(rows.map((row) => row.round)).toEqual(["Recruiter"]);
  });
  it("leaves out copies and files that are no interview", () => {
    expect(list({ recordings: [recording("a.md", null, "2026-12-01", { state: "duplicate" }), recording("b.md", null, "2026-12-01")], readings: { "debrief/b.md": reading(0, "", { kind: "not-interview", overall: null }) } })).toEqual([]);
  });
});

describe("practice", () => {
  const file = "mock-orbit-recruiter-screen-2026-12-20.json";
  const transcript = recording(`mocks/${file.replace(".json", ".md")}`, null, "2026-12-20", { kind: "practice", words: 132 });
  const input = { jobs: [job("orbit", "interviewing", { rounds: 1 })], overviews: { orbit: overview(round()) }, recordings: [transcript], mocks: [mock(file, "orbit", "2026-12-20T15:00:00")] };
  it("a reviewed one shows its result once, never as a recording nobody read", () => {
    const rows = list({ ...input, mockReadings: { [file]: reading(4, "Say the result first") } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ practice: true, day: "2026-12-20", company: "Orbit", round: "Recruiter screen", result: { kind: "score", score: 4 }, fix: "Say the result first", mock: file });
    expect(mockOfRecording(transcript.path, input.mocks)?.file).toBe(file);
  });
  it("says what it waits for otherwise", () => {
    expect(how(list({ ...input, mockReadings: { [file]: { state: "waiting", message: null, review: null } } })[0]!)).toBe("Waiting to be read");
    expect(list({ ...input, mockReadings: { [file]: { state: "failed", message: "Agy ran out of time", review: null } } })[0]!.result).toEqual({ kind: "words", words: "Review didn't finish", why: "Agy ran out of time" });
  });
  it("one with an outside interviewer never takes a real round", () => {
    const rows = list({ jobs: [job("orbit", "rejected", { logged: [["recruiter", "2026-12-10"]] })], overviews: { orbit: overview() }, recordings: [recording("mock-orbit-recruiter.md", "orbit", "2026-12-10", { kind: "practice" })] });
    expect(rows.map((row) => row.practice).sort()).toEqual([false, true]);
  });
});

describe("rounds without a recording", () => {
  it("every past one stays in reach, with the user's own note", () => {
    const jobs = [job("orbit", "rejected", { logged: [["recruiter", "2026-11-02", "Went well"]] }), job("fable", "rejected", { rounds: 1 }), job("wren", "interviewing", { rounds: 2 }), { ...job("moss", "rejected"), interviewRoundCount: 2 } as JobFolderSummary];
    const rows = list({ jobs, overviews: { orbit: overview(), fable: overview(round({ scheduledDate: "2027-02-01" })), wren: overview(round({ scheduledDate: "2026-12-20" }), manager()), moss: null } });
    expect(rows.map((row) => row.held)).toEqual([true, true, false, false]);
    expect(rows.map((row) => [row.jobId, row.day, how(row), row.note, row.roundId])).toEqual([
      ["wren", "2026-12-20", "Not recorded", "", "01-recruiter-screen"],
      ["orbit", "2026-11-02", "Not recorded", "Went well", null],
      ["fable", null, "Prepared only", "", "01-recruiter-screen"],
      ["moss", null, "Prepared only", "", null],
    ]);
  });
});

describe("order", () => {
  it("newest first whatever the kind; a file whose day is only the one it was added says so", () => {
    const rows = list({
      jobs: [job("orbit", "rejected", { logged: [["final", "2026-12-22"], ["other", null]] })], overviews: { orbit: overview() },
      recordings: [recording("tern-call.md", null, "2026-12-18", { title: "Call with Tern" }), recording("later.md", null)],
      mocks: [mock("mock-a.json", "gone", "2026-12-20T15:00:00")],
    });
    expect(rows.map((row) => [row.day, row.dayAdded, row.company, row.practice])).toEqual([["2026-12-26", true, "Later", false], ["2026-12-22", false, "orbit", false], ["2026-12-20", false, "Orbit", true], ["2026-12-18", false, "Call with Tern", false], [null, false, "orbit", false]]);
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
  });
});
