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
    for (const text of ["process-row", "`Prepare ${step.label.toLowerCase()}`", "Mock interview", '"Debrief"', "mockScores"]) expect(home).toContain(text);
  });
  it("draws every process from the shared list of rounds, so a recorded interview shows (#587)", () => {
    expect(home).toContain("interviewSteps(overviews[job.id] ?? null, job.tracker?.interviews ?? [], interviewsOpen(job))");
    expect(home).not.toMatch(/\{[^}]*scheduledDate/);
    const jobPage = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(jobPage).toContain("interviewSteps(overview, job.tracker?.interviews ?? [], interviewsOpen(job))");
    expect(jobPage).not.toMatch(/scheduledDate|interviewRoundCount|\{event\.date\}</);
  });
  it("lists the jobs the shared rule names, and the job page's round line shows recorded interviews (#590)", () => {
    expect(home).toContain("interviewJobs(allJobs)");
    const jobPage = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(jobPage).toMatch(/: steps\.length > 0 && \(trackerStatus === "applied" \|\| activeTab === "interview"\)/);
  });
  it("says what fills Get better: a recording Agy reads or a mock it reviews (#590)", () => {
    const better = readFileSync("src/renderer/GetBetter.tsx", "utf8");
    expect(better).not.toContain("first recorded interview");
    expect(better).toMatch(/doc-inline-empty">Fills in after Agy reads an interview you add in Recordings or reviews a mock\./);
  });
  it("tells the interview window when files change, and it reads its rounds again (#587)", () => {
    const main = readFileSync("electron/main.ts", "utf8");
    expect(main).toMatch(/for \(const window of \[mainWindow, \.\.\.featureWindows\(\)\]\) window\?\.webContents\.send\("workspace:changed"/);
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    expect(app.slice(app.indexOf("function InterviewWorkspaceStandalone"))).toContain("window.sensei.workspace.onChanged(");
  });
});
