// The List and the Board file a job by the same saved status (#718, U4): prepared rounds don't make an applied job
// Interviewing, and its interview reminder still leads the page.
import { describe, expect, it } from "vitest";
import { groupOf, headStep, listGroups } from "../src/renderer/jobs-list";
import type { JobFolderSummary } from "../src/shared/schemas";
import { statusGroupOf } from "../src/shared/tracker";

const job = (status: "applied" | "interviewing") => ({
  id: status, name: status, company: "Northstar Labs", title: "Nurse", createdAt: "2026-12-01T10:00:00Z", hasApplicationMaterials: true, hasPdfs: true,
  interviewRoundLabel: "Recruiter screen", interviewRoundCount: 1, tracker: { status, appliedAt: "2026-12-02", archivedAt: null, history: [], interviews: [] },
}) as unknown as JobFolderSummary;

describe("an applied job with interview prep", () => {
  it("stands under Applied in the List as on the Board", () => {
    expect(statusGroupOf(job("applied"))).toBe("applied");
    expect(groupOf(job("applied"), {})).toBe("applied");
    expect(groupOf(job("interviewing"), {})).toBe("interviews");
  });

  it("still leads the page when a round waits for prep", () => {
    const jobs = [job("applied")];
    const step = { id: "recruiter-screen", label: "Recruiter screen", state: "now", date: null, over: false, round: { status: "planned", artifactPaths: {} } } as never;
    expect(headStep(listGroups({ jobs, lines: {}, rounds: { applied: step } }), {}, { applied: step })?.id).toBe("applied");
  });
});
