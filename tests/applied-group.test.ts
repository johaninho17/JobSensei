// The Jobs page files a job by its saved status (#718, U4): prepared rounds don't make an applied job Interviewing.
import { describe, expect, it } from "vitest";
import { inJobsTab } from "../src/renderer/JobsHome";
import type { JobFolderSummary } from "../src/shared/schemas";
import { statusGroupOf } from "../src/shared/tracker";

const job = (status: "applied" | "interviewing") => ({
  id: status, name: status, company: "Northstar Labs", title: "Nurse", createdAt: "2026-12-01T10:00:00Z", hasApplicationMaterials: true, hasPdfs: true,
  interviewRoundLabel: "Recruiter screen", interviewRoundCount: 1, tracker: { status, appliedAt: "2026-12-02", archivedAt: null, history: [], interviews: [] },
}) as unknown as JobFolderSummary;

describe("an applied job with interview prep", () => {
  it("stands under Applied in the list as on the board", () => {
    expect(statusGroupOf(job("applied"))).toBe("applied");
    expect([inJobsTab(job("applied"), "applied"), inJobsTab(job("applied"), "interviewing")]).toEqual([true, false]);
    expect(inJobsTab(job("interviewing"), "interviewing")).toBe(true);
  });
});
