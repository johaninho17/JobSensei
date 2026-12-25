import { describe, expect, it } from "vitest";
import { pastInterviews } from "../src/renderer/PastInterviews";
import type { JobFolderSummary } from "../src/shared/schemas";

const job = (id: string, status: string, over: Partial<JobFolderSummary> & { dates?: string[] } = {}): JobFolderSummary => {
  const { dates = [], ...rest } = over;
  return { id, name: id, company: id, title: "Engineer", modifiedAt: "2026-01-01T00:00:00.000Z", interviewRoundLabel: null, tracker: { status, interviews: dates.map((date) => ({ round: "recruiter", date, note: "", source: "user" })) }, ...rest } as unknown as JobFolderSummary;
};

describe("past interviews live in About you (U229)", () => {
  it("lists interviewed jobs that are over, the latest interview first, and no job still going", () => {
    const jobs = [job("early", "rejected", { dates: ["2026-02-01"] }), job("late", "rejected", { dates: ["2026-05-01"] }), job("going", "interviewing", { dates: ["2026-06-01"] }), job("never", "rejected")];
    expect(pastInterviews(jobs).map((entry) => entry.id)).toEqual(["late", "early"]);
  });
});
