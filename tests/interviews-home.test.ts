import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// #270: the Interviews home lists interview processes with their next action. U204: Get better and Recordings tabs.
describe("Interviews home", () => {
  const home = readFileSync("src/renderer/InterviewsHome.tsx", "utf8");
  it("has Current, Past, Get better, and Recordings", () => {
    expect(home).toContain('label: "Current"');
    expect(home).toContain('label: "Get better"');
    expect(home).toContain('label: "Recordings"');
    expect(home).toContain("<GetBetterView />");
    // No role memory or interview voice files: Get better replaced them.
    expect(home).not.toMatch(/interview_voice|interview-memory|Role memory/);
    expect(home).not.toMatch(/label: "Learnings"/);
  });
  it("shows each process's next round, mock scores, and one next action", () => {
    for (const text of ["process-card", "Prepare first round", "Mock interview", '"Debrief"', "mockScores"]) expect(home).toContain(text);
  });
  it("counts current interviews without prep as processes", () => {
    expect(home).toContain('effectiveStatus(job) === "interviewing" && !isArchived(job)');
  });
});
