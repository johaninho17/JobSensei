import { describe, expect, it } from "vitest";
import { finishedRounds, nextInterviewStep } from "../src/shared/interview-progress";
import { DRAFT_ACTION_ID, buildJobActions } from "../src/renderer/job-actions";

const round = (id: string, stage: string, status = "prep_ready") => ({ id, stage, status }) as never;

describe("what comes next in interviews", () => {
  it("moves on once the user recorded the recruiter interview, even though its prep is still 'ready'", () => {
    const rounds = [round("01", "recruiter_screen")];
    expect(nextInterviewStep({ rounds, knownProcess: [], recorded: [] })).toEqual({ kind: "practice", roundId: "01", stage: "recruiter_screen" });
    expect(nextInterviewStep({ rounds, knownProcess: [], recorded: [{ round: "recruiter" }] })).toEqual({ kind: "prepare", stage: "hiring_manager" });
    expect([...finishedRounds(rounds, [{ round: "recruiter" }]).keys()]).toEqual(["01"]);
    const both = [round("01", "recruiter_screen"), round("02", "hiring_manager")];
    expect(nextInterviewStep({ rounds: both, knownProcess: [], recorded: [{ round: "recruiter" }] })).toEqual({ kind: "practice", roundId: "02", stage: "hiring_manager" });
  });

  it("puts the soonest entered date first, whatever the stage, and ignores a day that passed (#587)", () => {
    const round = (id: string, stage: "recruiter_screen" | "technical_challenge", scheduledDate: string | null) => ({ id, stage, status: "ready", scheduledDate });
    const next = (first: string | null, second: string | null) => nextInterviewStep({ rounds: [round("01", "recruiter_screen", first), round("03", "technical_challenge", second)], knownProcess: [], recorded: [] }, "2026-12-24");
    expect(next(null, "2026-12-29")).toMatchObject({ roundId: "03" });
    expect(next("2027-01-08", "2026-12-29")).toMatchObject({ roundId: "03" });
    expect(next("2026-12-24", "2026-12-29")).toMatchObject({ roundId: "01" });
    expect(next(null, "2026-12-20")).toMatchObject({ roundId: "01" });
  });

  it("never suggests a round that was skipped before the one the user started at", () => {
    const rounds = [round("01", "hiring_manager", "completed")];
    expect(nextInterviewStep({ rounds, knownProcess: [], recorded: [] })).toEqual({ kind: "prepare", stage: "practical_evaluation" });
    const withProcess = { rounds, knownProcess: [{ stage: "recruiter_screen" }, { stage: "hiring_manager" }, { stage: "technical_challenge" }] as never, recorded: [] };
    expect(nextInterviewStep(withProcess)).toEqual({ kind: "prepare", stage: "technical_challenge" });
    expect(nextInterviewStep({ rounds: [], knownProcess: [], recorded: [{ round: "hiring_manager" }] })).toEqual({ kind: "prepare", stage: "practical_evaluation" });
  });

  it("starts at the recruiter round with nothing yet, and stops after the last step of the posting's process", () => {
    expect(nextInterviewStep({ rounds: [], knownProcess: [], recorded: [] })).toEqual({ kind: "prepare", stage: "recruiter_screen" });
    expect(nextInterviewStep({ rounds: [round("01", "final_panel", "debriefed")], knownProcess: [{ stage: "recruiter_screen" }, { stage: "final_panel" }] as never, recorded: [] })).toEqual({ kind: "none" });
  });

  it("puts the next step on the job's main action", () => {
    const job = { id: "northstar-se", company: "Northstar Labs", title: "Solutions Engineer", name: "northstar-se", tracker: { interviews: [{ round: "recruiter", date: "2026-11-04", note: "", source: "user" }] } } as never;
    const interview = { currentRoundId: "01", knownProcess: [], rounds: [{ id: "01", stage: "recruiter_screen", status: "prep_ready", debriefSourcePaths: [], artifactPaths: {} }] } as never;
    const main = buildJobActions(job, interview, null).find((action) => action.recommended)!;
    expect(main.label).toBe("Prepare hiring manager interview");
  });

  // U207: the next step to practice a round uses the Mock interview tab's own name.
  it("names a round to practice like the Mock interview tab", () => {
    const job = { id: "northstar-se", company: "Northstar Labs", title: "Solutions Engineer", name: "northstar-se", tracker: { status: "interviewing", interviews: [{ round: "recruiter", date: "2026-11-04", note: "", source: "user" }] } } as never;
    const interview = { currentRoundId: "02", knownProcess: [], rounds: [
      { id: "01", stage: "recruiter_screen", status: "prep_ready", debriefSourcePaths: [], artifactPaths: {} },
      { id: "02", stage: "hiring_manager", status: "prep_ready", debriefSourcePaths: [], artifactPaths: {} },
    ] } as never;
    const main = buildJobActions(job, interview, null).find((action) => action.recommended)!;
    expect(main.label).toBe("Mock interview: hiring manager");
  });

  it("makes drafting the next step for a saved job that has no drafts and no interview rounds", () => {
    const saved = { id: "northstar-se", company: "Northstar Labs", title: "Solutions Engineer", name: "northstar-se", tracker: null, hasApplicationMaterials: false } as never;
    const [first] = buildJobActions(saved, null, null);
    // Waiting for Agy: nothing offers to draft it a second time (#595).
    expect(buildJobActions(saved, null, null, true).some((action) => action.id === "draft-application")).toBe(false);
    expect(first).toMatchObject({ id: DRAFT_ACTION_ID, label: "Draft now", recommended: true, jobId: "northstar-se" });
    expect(buildJobActions({ ...(saved as object), hasApplicationMaterials: true } as never, null, null).some((action) => action.id === DRAFT_ACTION_ID)).toBe(false);
  });
});

describe("stale drafts (U207)", () => {
  it("recommends Draft again for a drafted job whose draft is stale, and nothing for a fresh one", () => {
    const drafted = { id: "northstar-se", company: "Northstar Labs", title: "Solutions Engineer", name: "northstar-se", tracker: null, hasApplicationMaterials: true } as never;
    const first = buildJobActions(drafted, null, { state: "stale" } as never).find((action) => action.recommended);
    expect(first).toMatchObject({ id: DRAFT_ACTION_ID, label: "Draft again", jobId: "northstar-se" });
    expect(buildJobActions(drafted, null, { state: "validated" } as never).some((action) => action.recommended)).toBe(false);
    expect(buildJobActions({ ...(drafted as object), tracker: { status: "withdrawn" } } as never, null, { state: "stale" } as never).some((action) => action.recommended)).toBe(false);
  });
});

describe("stale drafts of jobs already sent (U207)", () => {
  const job = (status: string) => ({ id: "northstar-se", company: "Northstar Labs", title: "Solutions Engineer", name: "northstar-se", tracker: { status }, hasApplicationMaterials: true }) as never;
  const stale = { state: "stale" } as never;
  it("keeps interview prep as the next step for Interviewing and Offer, and recommends nothing for Applied", () => {
    for (const status of ["interviewing", "offer"]) {
      const recommended = buildJobActions(job(status), null, stale).filter((action) => action.recommended);
      expect(recommended.map((action) => action.id), status).toEqual(["prepare-next-round"]);
    }
    expect(buildJobActions(job("applied"), null, stale).some((action) => action.recommended)).toBe(false);
  });
  it("still lists Draft again among the application actions", () => {
    for (const status of ["applied", "interviewing", "offer"]) expect(buildJobActions(job(status), null, stale), status).toContainEqual(expect.objectContaining({ id: DRAFT_ACTION_ID, label: "Draft again", recommended: false }));
    expect(buildJobActions(job("applied"), null, { state: "validated" } as never).some((action) => action.id === DRAFT_ACTION_ID)).toBe(false);
  });
});

describe("closed jobs (U207)", () => {
  it("recommends nothing for a withdrawn, rejected or archived job, even one with interview rounds", () => {
    const interview = { currentRoundId: "01", knownProcess: [], rounds: [{ id: "01", stage: "recruiter_screen", status: "prep_ready", debriefSourcePaths: [], artifactPaths: {} }] } as never;
    const base = { id: "northstar-se", company: "Northstar Labs", title: "Solutions Engineer", name: "northstar-se", hasApplicationMaterials: true };
    for (const tracker of [{ status: "withdrawn" }, { status: "rejected" }, { status: "interviewing", archivedAt: "2026-12-01" }]) {
      const actions = buildJobActions({ ...base, tracker } as never, interview, null);
      expect(actions.some((action) => action.recommended)).toBe(false);
      expect(actions.length).toBeGreaterThan(0);
    }
    expect(buildJobActions({ ...base, tracker: { status: "interviewing" } } as never, interview, null).some((action) => action.recommended)).toBe(true);
  });
});

describe("Interviews count (#7)", () => {
  it("the sidebar number counts the Current list: prepared jobs and interviewing jobs still to prepare, not rejected or withdrawn", async () => {
    const { activeInterviews } = await import("../src/shared/interview-progress");
    const job = (id: string, status: string | null, round: string | null) => ({ id, name: id, interviewRoundLabel: round, tracker: status ? { status, history: [], interviews: [] } : null, createdAt: "2026-11-01T00:00:00.000Z", modifiedAt: "2026-11-01T00:00:00.000Z" }) as unknown as import("../src/shared/schemas").JobFolderSummary;
    const jobs = [job("a", "interviewing", "Recruiter"), job("b", "rejected", "Hiring manager"), job("c", "withdrawn", "Recruiter"), job("d", "applied", "Recruiter"), job("e", "interviewing", null)];
    expect(activeInterviews(jobs).map((entry) => entry.id)).toEqual(["a", "d", "e"]);
  });
});

describe("nothing is upcoming for a finished job (#563)", () => {
  const job = (status: string, archivedAt: string | null = null) => ({ id: "northstar", name: "northstar", interviewRoundLabel: "Recruiter screen", tracker: { status, history: [], interviews: [], archivedAt }, createdAt: "2026-11-01T00:00:00.000Z", modifiedAt: "2026-11-01T00:00:00.000Z" }) as unknown as import("../src/shared/schemas").JobFolderSummary;
  const rounds = [
    { id: "01-recruiter-screen", stage: "recruiter_screen", label: "Recruiter screen", status: "prep_ready", scheduledDate: "2099-01-05" },
    { id: "02-hiring-manager", stage: "hiring_manager", label: "Hiring manager", status: "planned", scheduledDate: null },
  ] as unknown as import("../src/shared/schemas").InterviewRound[];

  it("says Closed, never a countdown or Prep ready, and offers no mock or prepare", async () => {
    const { interviewSteps, stepWhen, roundAction } = await import("../src/shared/interview-progress");
    const steps = interviewSteps({ rounds, knownProcess: [] }, [], false, true);
    expect(steps.map((step) => stepWhen(step, "2026-12-24"))).toEqual(["Closed", "Closed"]);
    expect(steps.map((step) => step.state)).toEqual(["later", "later"]);
    expect(steps.map((step) => roundAction(step, true, "2026-12-24"))).toEqual(["none", "none"]);
    // A day that has passed still reads as a date, and can still be debriefed.
    expect(stepWhen(steps[0]!, "2099-02-01")).toBe("Mon Jan 5");
    expect(roundAction(steps[0]!, true, "2099-02-01")).toBe("debrief");
  });

  it("puts rejected, withdrawn, and archived jobs under Past", async () => {
    const { activeInterviews, interviewIsPast } = await import("../src/shared/interview-progress");
    for (const finished of [job("rejected"), job("withdrawn"), job("interviewing", "2026-12-01")]) {
      expect(interviewIsPast(finished)).toBe(true);
      expect(activeInterviews([finished])).toEqual([]);
    }
  });

  it("every page that lists rounds says when the job is finished", async () => {
    const { readFileSync } = await import("node:fs");
    for (const file of ["InterviewsHome.tsx", "InterviewView.tsx", "JobWorkspace.tsx"]) {
      expect(readFileSync(`src/renderer/${file}`, "utf8")).toContain("interviewsOpen(job), isArchived(job))");
    }
  });
});

describe("prep made ahead is not an invitation (#827)", () => {
  const job = (status: string, extra: object = {}) => ({ id: "northstar-se", company: "Northstar Labs", title: "Solutions Engineer", name: "northstar-se", hasApplicationMaterials: true, tracker: { status, interviews: [] }, ...extra }) as never;
  const rounds = (scheduledDate: string | null) => ({ currentRoundId: "01", knownProcess: [], rounds: [{ id: "01", sequence: 1, stage: "recruiter_screen", status: "prep_ready", scheduledDate, artifactPaths: {}, debriefSourcePaths: [] }] }) as never;
  const next = (...input: Parameters<typeof buildJobActions>) => buildJobActions(...input).find((action) => action.recommended)?.id;
  it("an applied job has no next step until a round is dated or it is Interviewing; the mock stays in the menu", () => {
    expect(next(job("applied"), rounds(null), null)).toBeUndefined();
    expect(buildJobActions(job("applied"), rounds(null), null).some((action) => action.id === "mock-interview")).toBe(true);
    expect(next(job("applied"), rounds("2027-01-08"), null)).toBe("start-current-mock");
    expect(next(job("interviewing"), rounds(null), null)).toBe("start-current-mock");
    // A saved job with prep but no drafts is still drafted first.
    expect(next(job("saved", { hasApplicationMaterials: false }), rounds(null), null)).toBe(DRAFT_ACTION_ID);
  });
});
