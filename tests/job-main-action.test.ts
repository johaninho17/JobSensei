import { describe, expect, it } from "vitest";
import { jobSteps, mainAction } from "../src/renderer/job-main-action";
import type { JobAction } from "../src/renderer/job-actions";

const act = (id: string, label: string): JobAction => ({ id, label, prompt: "", group: "Recommended", recommended: true, jobId: "j", company: "Northwind" });
const base = { next: undefined, closed: false, ready: true, errors: 0, pdf: "none" as const, letter: true, marksApplied: true };

describe("the job page's one main button (U208)", () => {
  it("follows the round's own button: Debrief after its day, its prep on the day (#587)", () => {
    const interview = { ...base, ready: false, next: act("start-current-mock", "Mock interview: recruiter") };
    expect(mainAction({ ...interview, round: "mock" })).toEqual({ kind: "round", label: "Mock interview: recruiter", tab: "mock" });
    expect(mainAction({ ...interview, round: "debrief" })).toEqual({ kind: "round", label: "Debrief", tab: "debrief" });
    expect(mainAction({ ...interview, round: "live" })).toEqual({ kind: "round", label: "Open prep", tab: "questions" });
  });

  it("follows the job from draft to interview", () => {
    expect(mainAction({ ...base, ready: false, next: act("draft-application", "Draft application") })?.label).toBe("Draft with Agy");
    expect(mainAction({ ...base, errors: 3 })).toEqual({ kind: "review", label: "Review 3 to fix" });
    expect(mainAction(base)).toEqual({ kind: "pdfs", label: "Make PDFs and mark applied" });
    expect(mainAction({ ...base, letter: false, pdf: "stale" })?.label).toBe("Update PDF and mark applied");
    expect(mainAction({ ...base, pdf: "current" })).toEqual({ kind: "applied", label: "Mark applied" });
    expect(mainAction({ ...base, ready: false })).toBeNull();
    expect(mainAction({ ...base, ready: false, next: act("start-current-mock", "Mock interview: recruiter") })?.label).toBe("Mock interview: recruiter");
    expect(mainAction({ ...base, closed: true, errors: 2 })).toBeNull();
  });
  it("never says it marks the job applied where making PDFs doesn't (Recruiter Edition)", () => {
    expect(mainAction({ ...base, marksApplied: false })?.label).toBe("Make PDFs");
  });
  it("shows nothing until the PDFs' state is read", () => { expect(mainAction({ ...base, pdf: null })).toBeNull(); });
});

describe("the progress line (U196, U208)", () => {
  const input = { issues: 2, errors: 0, pdf: "none" as const, applied: false, appliedOn: null, marksApplied: true, interviews: true };
  const read = (steps: ReturnType<typeof jobSteps>) => steps.map((step) => `${step.done ? "✓" : step.now ? ">" : ""}${step.label}${step.note ? `, ${step.note}` : ""}`);
  it("says what each step still needs; things to check never hold the job up", () => {
    expect(read(jobSteps(input))).toEqual(["✓Drafted", "Checks, 2 left", ">PDFs, not made", "Applied, with the PDFs", "Interview, when invited"]);
    expect(read(jobSteps({ ...input, errors: 1 }))[1]).toBe(">Checks, fix first");
    expect(read(jobSteps({ ...input, issues: 0, pdf: "current" }))).toEqual(["✓Drafted", "✓Checked", "✓PDFs, ready to drag", ">Applied, when sent", "Interview, when invited"]);
    expect(read(jobSteps({ ...input, applied: true, appliedOn: "Dec 22", pdf: "current" })).slice(1)).toEqual(["✓Checked", "✓PDFs, ready to drag", "✓Applied, Dec 22", ">Interview, when invited"]);
  });
  it("has no interview step in the Recruiter Edition", () => { expect(jobSteps({ ...input, interviews: false })).toHaveLength(4); });
});
