import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// #248: Interviews → Add recordings links only to jobs that are Interviewing; no picker when there are none.
describe("Link to a job", () => {
  const source = readFileSync("src/renderer/InterviewsHome.tsx", "utf8");
  it("lists only Interviewing jobs (and the one already picked)", () => {
    expect(source).toMatch(/const sorted = jobs\.filter\(\(job\) => effectiveStatus\(job\) === "interviewing" \|\| job\.id === jobId\)/);
  });
  it("hides the picker when no job is Interviewing", () => {
    expect(source).toContain('kind === "interview" && sorted.length > 0 && <details className="debrief-job">');
  });

  it("does not carry the job over to the next recording", () => {
    expect(source.match(/setJobId\(""\)/g)).toHaveLength(2);
  });
});
