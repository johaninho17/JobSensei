import { describe, expect, it } from "vitest";
import { computeOverview } from "../src/shared/overview";
import { computeLearnings } from "../src/shared/learnings";
import { jobFolderSummarySchema, type JobFolderSummary } from "../src/shared/schemas";

const job = (id: string, fields: Partial<JobFolderSummary> & { status?: string; appliedAt?: string; history?: Array<{ at: string; status: string }>; archivedAt?: string }): JobFolderSummary => jobFolderSummarySchema.parse({
  id, relativePath: `jobs/${id}`, name: id, company: "Northstar Labs", createdAt: "2026-06-01T00:00:00Z", modifiedAt: "2026-06-01T00:00:00Z", artifactCount: 0,
  ...fields,
  tracker: fields.status ? { status: fields.status, appliedAt: fields.appliedAt ?? null, history: fields.history ?? [], archivedAt: fields.archivedAt ?? null } : null,
});

describe("Overview numbers (#490)", () => {
  const now = new Date(2026, 11, 12);
  const jobs = [
    job("a", { status: "applied", appliedAt: "2026-12-02", rating: 4.2 }),
    job("b", { status: "rejected", appliedAt: "2026-11-10", rating: 4.5, interviewRoundCount: 2, archivedAt: "2026-12-01" }),
    job("c", { status: "rejected", appliedAt: "2026-08-03", rating: 2.5, history: [{ at: "2026-08-20", status: "interviewing" }] }),
    job("d", { status: "applied", appliedAt: "2026-11-20", rating: 3.4 }),
    job("e", {}),
  ];

  it("counts interviews by the shared rule, archived and rejected jobs included", () => {
    const view = computeOverview(jobs, now);
    expect(view).toMatchObject({ applied: 4, interviewed: 2, appliedThisMonth: 1, appliedLastMonth: 2 });
    expect(view.rateRecent).toBeCloseTo(1 / 3);
    expect(view.rateEarlier).toBe(1);
    expect(view.months.map((month) => month.month)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(view.months.find((month) => month.month === "2026-11")).toMatchObject({ applied: 2, interviewed: 1 });
    expect(view.byFit.find((row) => row.label === "Fit 4 or more")).toMatchObject({ applied: 2, interviewed: 1 });
  });

  it("Learnings agrees on who got an interview", () => expect(computeLearnings(jobs).interviewed).toBe(2));
});
