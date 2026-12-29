import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { lastInterview } from "../src/renderer/InterviewsHome";
import type { JobFolderSummary } from "../src/shared/schemas";

const job = (id: string, status: string, over: Partial<JobFolderSummary> & { dates?: string[] } = {}): JobFolderSummary => {
  const { dates = [], ...rest } = over;
  return { id, name: id, company: id, title: "Engineer", modifiedAt: "2026-01-01T00:00:00.000Z", interviewRoundLabel: null, tracker: { status, interviews: dates.map((date) => ({ round: "recruiter", date, note: "", source: "user" })) }, ...rest } as unknown as JobFolderSummary;
};

describe("past interviews", () => {
  it("stand the latest interview first, whatever changed in the job since", () => {
    const early = job("early", "rejected", { dates: ["2026-02-01"], modifiedAt: "2026-12-01T00:00:00.000Z" }), late = job("late", "rejected", { dates: ["2026-05-01", "2026-04-01"] });
    expect([early, late].sort((a, b) => lastInterview(b).localeCompare(lastInterview(a))).map((entry) => entry.id)).toEqual(["late", "early"]);
    expect(lastInterview(job("undated", "rejected"))).toBe("2026-01-01T00:00:00.000Z");
    expect(readFileSync("src/renderer/InterviewsHome.tsx", "utf8")).toContain("interviewIsPast(a.job) ? lastInterview(b.job).localeCompare(lastInterview(a.job)) : 0");
  });
});
