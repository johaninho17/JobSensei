import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkInterviewRound } from "../electron/interviews/interview-check";
import { INTERVIEW_STAGES } from "../electron/interviews/interview-context";
import { getInterviewOverview, setCurrentInterviewRound, setInterviewRoundDate } from "../electron/interviews/interviews";
import { localDay } from "../src/shared/dates";
import { PLANNED_ROUNDS, activeInterviews, addableRounds, dayWords, interviewJobs, interviewSteps, nextInterviewStep, openingStep, roundAction, roundDay, stepWhen, type InterviewStep } from "../src/shared/interview-progress";
import type { InterviewEvent, InterviewOverview, InterviewRound, JobFolderSummary } from "../src/shared/schemas";

const JOB = "harborview-nurse";
async function workspace(interview?: unknown): Promise<{ root: string; file: string }> {
  const root = await mkdtemp(join(tmpdir(), "sensei-round-dates-"));
  await mkdir(join(root, "jobs", JOB, "interviews"), { recursive: true });
  const file = join(root, "jobs", JOB, "interviews", "interview.json");
  if (interview !== undefined) await writeFile(file, typeof interview === "string" ? interview : JSON.stringify(interview));
  return { root, file };
}
const saved = async (file: string) => JSON.parse(await readFile(file, "utf8"));
const recorded = (round: InterviewEvent["round"], date: string | null = null): InterviewEvent => ({ round, date, note: "", source: "user" });
const round = (patch: Partial<InterviewRound>): InterviewRound => ({ id: "02-hiring-manager", sequence: 2, stage: "hiring_manager", label: "Hiring manager", interviewer: null, format: null, assessmentMode: null, scheduledDate: null, scheduledTime: null, status: "prep_ready", legacy: false, artifactPaths: { research: null, prep: null, questionBank: null, challengeBrief: null, practiceLabs: null, debriefAnalysis: null }, debriefSourcePaths: [], dashboardBrief: null, ...patch });
const overview = (...rounds: InterviewRound[]): InterviewOverview => ({ schemaVersion: 2, jobId: JOB, company: null, role: null, currentRoundId: null, rounds, knownProcess: [], isLegacy: false });

describe("an upcoming round's date (#587)", () => {
  it("is entered, changed and cleared, and keeps everything else in the file", async () => {
    const { root, file } = await workspace({ schemaVersion: 2, jobId: JOB, custom: "kept", currentRoundId: "02-hiring-manager", rounds: [{ id: "02-hiring-manager", sequence: 2, stage: "hiring_manager", label: "Hiring manager", status: "prep_ready", artifactPaths: {}, note: "kept too" }] });
    expect((await setInterviewRoundDate(root, JOB, "02-hiring-manager", "2026-12-29"))?.rounds[0]?.scheduledDate).toBe("2026-12-29");
    await setInterviewRoundDate(root, JOB, "02-hiring-manager", "2026-12-30");
    expect(await saved(file)).toMatchObject({ custom: "kept", rounds: [{ scheduledDate: "2026-12-30", note: "kept too" }] });
    expect((await setInterviewRoundDate(root, JOB, "02-hiring-manager", null))?.rounds).toMatchObject([{ id: "02-hiring-manager", scheduledDate: null }]);
  });

  it("can be entered before the round is prepared, under the ID its prep will use, and leaves nothing when cleared", async () => {
    for (const spec of Object.values(INTERVIEW_STAGES)) expect(Object.values(PLANNED_ROUNDS)).toContainEqual(expect.objectContaining({ id: spec.roundId, label: spec.label }));
    const { root, file } = await workspace();
    const set = await setInterviewRoundDate(root, JOB, "01-recruiter-screen", "2026-12-29");
    expect(set?.rounds).toMatchObject([{ id: "01-recruiter-screen", status: "planned", scheduledDate: "2026-12-29" }]);
    // Still to prepare: a date alone is not prep.
    expect(nextInterviewStep({ rounds: set!.rounds, knownProcess: [], recorded: [] })).toEqual({ kind: "prepare", stage: "recruiter_screen", roundId: "01-recruiter-screen" });
    await setInterviewRoundDate(root, JOB, "01-recruiter-screen", null);
    expect((await saved(file)).rounds).toEqual([]);
  });

  it("the next round can be named and dated without prep, and only rounds not listed yet are offered (#693)", async () => {
    const { root } = await workspace();
    expect(addableRounds([]).map((round) => round.label)).toEqual(["Recruiter screen", "Hiring manager", "Practical evaluation", "Final panel"]);
    const overview = await setInterviewRoundDate(root, JOB, "02-hiring-manager", "2027-01-08", "14:00");
    const steps = interviewSteps(overview, [], true);
    expect(steps.find((step) => step.id === "02-hiring-manager")).toMatchObject({ label: "Hiring manager", date: "2027-01-08" });
    expect(addableRounds(steps).map((round) => round.id)).not.toContain("02-hiring-manager");
    const view = await readFile("src/renderer/InterviewView.tsx", "utf8");
    expect(view).toContain("onClick={() => setAdding(!adding)}><strong>Next round</strong>");
    expect(view).toContain("onPrepare(rounds.find((item) => item.id === round)?.label ?? null)");
  });

  it("keeps the entered date when Agy prepares the round afterwards", async () => {
    const { root, file } = await workspace();
    await setInterviewRoundDate(root, JOB, "02-hiring-manager", "2026-12-29");
    await checkInterviewRound(root, JOB, "02-hiring-manager");
    expect((await saved(file)).rounds).toMatchObject([{ id: "02-hiring-manager", status: "prep_ready", scheduledDate: "2026-12-29" }]);
  });

  it("works in the oldest one-round layout", async () => {
    const { root, file } = await workspace({ round: "Recruiter Screen", status: "interview_prep_ready", format: "Phone" });
    const id = (await getInterviewOverview(root, JOB))!.rounds[0]!.id;
    expect((await setInterviewRoundDate(root, JOB, id, "2026-12-29"))?.rounds[0]?.scheduledDate).toBe("2026-12-29");
    expect(await saved(file)).toEqual({ round: "Recruiter Screen", status: "interview_prep_ready", format: "Phone", scheduledDate: "2026-12-29", scheduledTime: null });
  });

  it("refuses a date that isn't one, an unknown round, a missing job, and a file it can't read", async () => {
    const { root, file } = await workspace("{ broken");
    await expect(setInterviewRoundDate(root, JOB, "01-recruiter-screen", "2026-02-31")).rejects.toThrow("full date");
    await expect(setInterviewRoundDate(root, "gone", "01-recruiter-screen", "2026-12-29")).rejects.toThrow("no longer exists");
    await expect(setInterviewRoundDate(root, JOB, "01-recruiter-screen", "2026-12-29")).rejects.toThrow("can't be read");
    expect(await readFile(file, "utf8")).toBe("{ broken");
    const other = await workspace({ schemaVersion: 2, rounds: [] });
    await expect(setInterviewRoundDate(other.root, JOB, "09-lunch", "2026-12-29")).rejects.toThrow("does not exist");
  });

  it("is not lost when a round is opened at the same moment", async () => {
    const { root, file } = await workspace({ schemaVersion: 2, rounds: [{ id: "01-recruiter-screen", stage: "recruiter_screen", status: "prep_ready" }, { id: "02-hiring-manager", stage: "hiring_manager", status: "prep_ready" }] });
    await Promise.all([setCurrentInterviewRound(root, JOB, "02-hiring-manager"), setInterviewRoundDate(root, JOB, "02-hiring-manager", "2026-12-29"), setCurrentInterviewRound(root, JOB, "01-recruiter-screen")]);
    expect(await saved(file)).toMatchObject({ currentRoundId: "01-recruiter-screen", rounds: [{}, { scheduledDate: "2026-12-29" }] });
  });
});

describe("dates in words", () => {
  it("read as the user's own day", () => {
    expect(dayWords("2026-12-29", "2026-12-23")).toBe("Tue Dec 29");
    expect(dayWords("2025-03-04", "2026-12-23")).toBe("Tue Mar 4, 2025");
    expect(dayWords("early January", "2026-12-23")).toBe("early January");
    const late = new Date(2026, 11, 29, 23, 30);
    expect(roundDay(late.toISOString())).toBe("2026-12-29");
  });
  it("say how far away the round is", () => {
    const at = (date: string | null) => stepWhen({ id: "x", label: "x", stage: "hiring_manager", state: "now", date, round: round({}) }, "2026-12-23");
    expect([at("2026-12-29"), at("2026-12-24"), at("2026-12-23"), at("2026-12-22"), at(null)]).toEqual(["Tue Dec 29, in 6 days", "Thu Dec 24, tomorrow", "Today", "Tue Dec 22", "Prep ready"]);
  });
});

describe("one list of rounds for every page (#587)", () => {
  it("an interview recorded without prep is a done round, and the next one follows it", () => {
    const steps = interviewSteps(null, [recorded("recruiter", "2026-12-15")], true);
    expect(steps.map((step) => [step.label, step.state, step.date])).toEqual([["Recruiter", "done", "2026-12-15"], ["Hiring manager", "now", null]]);
    expect(openingStep(steps)?.id).toBe("02-hiring-manager");
  });
  it("a recorded interview gives its prepared round the day it took place, and is not listed twice", () => {
    const steps = interviewSteps(overview(round({ id: "01-recruiter-screen", stage: "recruiter_screen", label: "Recruiter screen", scheduledDate: "2026-12-14" }), round({ scheduledDate: "2026-12-29" })), [recorded("recruiter", "2026-12-15")], true);
    expect(steps.map((step) => [step.id, step.state, step.date])).toEqual([["01-recruiter-screen", "done", "2026-12-15"], ["02-hiring-manager", "now", "2026-12-29"]]);
  });
  it("keeps the order, and adds no next round once the process is over", () => {
    const steps = interviewSteps(overview(round({ id: "01-recruiter-screen", stage: "recruiter_screen" }), round({ id: "04-final-panel", stage: "final_panel" })), [recorded("other"), recorded("hiring_manager"), recorded("practical")], false);
    expect(steps.map((step) => step.stage)).toEqual(["unknown", "recruiter_screen", "hiring_manager", "practical_evaluation", "final_panel"]);
    expect(interviewSteps(null, [recorded("recruiter")], false)).toHaveLength(1);
  });
  it("finds prepared round folders the interview file doesn't list, without writing", async () => {
    const { root, file } = await workspace();
    await mkdir(join(root, "jobs", JOB, "interviews", "01-recruiter-screen"));
    await mkdir(join(root, "jobs", JOB, "interviews", "02-hiring-manager"));
    await writeFile(join(root, "jobs", JOB, "interviews", "01-recruiter-screen", "prep.md"), "# Prep");
    expect((await getInterviewOverview(root, JOB))?.rounds).toMatchObject([{ id: "01-recruiter-screen", stage: "recruiter_screen", label: "Recruiter screen", status: "prep_ready" }]);
    await expect(readFile(file)).rejects.toThrow();
    // Entering its date lists it, with its prep.
    const dated = await setInterviewRoundDate(root, JOB, "01-recruiter-screen", "2026-12-29");
    expect(dated?.rounds).toMatchObject([{ status: "prep_ready", scheduledDate: "2026-12-29", artifactPaths: { prep: `jobs/${JOB}/interviews/01-recruiter-screen/prep.md` } }]);
  });
});

describe("one recorded interview finishes one round (#587, #590)", () => {
  const day = (away: number) => { const date = new Date(); date.setDate(date.getDate() + away); return localDay(date); };
  const challenge = (patch: Partial<InterviewRound> = {}) => round({ id: "03-technical-challenge", sequence: 3, stage: "technical_challenge", label: "Technical challenge", ...patch });
  const practical = (patch: Partial<InterviewRound> = {}) => round({ id: "03-practical-evaluation", sequence: 3, stage: "practical_evaluation", label: "Practical evaluation", ...patch });
  const states = (rounds: InterviewRound[], events: InterviewEvent[]) => interviewSteps(overview(...rounds), events, true).map((step) => [step.id, step.state, step.date]);

  it("leaves the other round of the same stage to do, whichever is listed first", () => {
    const rounds = [challenge({ scheduledDate: day(-5) }), practical({ scheduledDate: day(7) })];
    const expected = [["03-technical-challenge", "done", day(-5)], ["03-practical-evaluation", "now", day(7)]];
    expect(states(rounds, [recorded("practical", day(-5))])).toEqual(expected);
    expect(states([...rounds].reverse(), [recorded("practical", day(-5))])).toEqual([...expected].reverse());
    // The job's next step is the same round, and a second recorded interview finishes it.
    expect(nextInterviewStep({ rounds, knownProcess: [], recorded: [recorded("practical", day(-5))] })).toEqual({ kind: "practice", roundId: "03-practical-evaluation", stage: "practical_evaluation" });
    expect(states([challenge(), practical()], [recorded("practical", day(-5)), recorded("practical", day(-1))]).slice(0, 2)).toEqual([["03-technical-challenge", "done", day(-5)], ["03-practical-evaluation", "done", day(-1)]]);
  });
  it("goes to the round Agy already debriefed before one that is only prepared", () => {
    expect(states([challenge(), practical({ status: "debriefed" })], [recorded("practical", day(-5))])).toEqual([["03-technical-challenge", "now", null], ["03-practical-evaluation", "done", day(-5)]]);
  });
  it("never marks a round that is still to come as done; the recorded interview is listed on its own", () => {
    expect(states([practical({ scheduledDate: day(7) })], [recorded("practical", day(-5))])).toEqual([["recorded-0", "done", day(-5)], ["03-practical-evaluation", "now", day(7)]]);
  });
  it("offers no second final panel once the final interview is recorded", () => {
    const process = { ...overview(), knownProcess: [{ stage: "final_panel" }, { stage: "executive" }] } as unknown as InterviewOverview;
    expect(interviewSteps(process, [recorded("final", day(-1))], true).map((step) => step.id)).toEqual(["recorded-0"]);
  });
});

describe("a recorded interview without prep stays listed (#590)", () => {
  const job = (id: string, status: string, patch: object = {}) => ({ id, name: id, interviewRoundLabel: null, hasApplicationMaterials: true, tracker: { status, history: [], interviews: [recorded("recruiter", "2026-12-18")], ...patch }, createdAt: "2026-11-01T00:00:00.000Z", modifiedAt: "2026-11-01T00:00:00.000Z" }) as unknown as JobFolderSummary;
  it("on Interviews, for every status: over ones under Past, the rest under Current", () => {
    const jobs = [job("rejected", "rejected"), job("withdrawn", "withdrawn"), job("applied", "applied"), job("offer", "offer"), job("interviewing", "interviewing"), job("archived", "applied", { archivedAt: "2026-12-20" }), job("none", "applied", { interviews: [] })];
    expect(interviewJobs(jobs).map((entry) => entry.id)).toEqual(["rejected", "withdrawn", "applied", "offer", "interviewing", "archived"]);
    expect(activeInterviews(jobs).map((entry) => entry.id)).toEqual(["applied", "offer", "interviewing"]);
  });
});

describe("the round's one main button", () => {
  const step = (date: string | null, patch: Partial<InterviewRound> = {}, state: InterviewStep["state"] = "now"): InterviewStep => ({ id: "x", label: "x", stage: "hiring_manager", state, date, round: round(patch) });
  it("is a mock before the day or with no date, live mode on the day, and the debrief after", () => {
    const today = "2026-12-29";
    expect(roundAction(step("2026-12-30"), true, today)).toBe("mock");
    expect(roundAction(step(null), true, today)).toBe("mock");
    expect(roundAction(step("next week"), true, today)).toBe("mock");
    expect(roundAction(step("2026-12-29"), true, today)).toBe("live");
    expect(roundAction(step("2026-12-28"), true, today)).toBe("debrief");
    expect(roundAction(step(null, {}, "done"), true, today)).toBe("debrief");
    expect(roundAction(step("2026-12-29", { status: "planned" }), true, today)).toBe("prepare");
    expect(roundAction(step(null), false, today)).toBe("live");
  });
});
