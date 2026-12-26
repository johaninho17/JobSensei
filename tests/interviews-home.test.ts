import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// #270: the Interviews home lists interview processes with their next action. Get better and Recordings are sections of About you (U229).
describe("Interviews home", () => {
  const home = readFileSync("src/renderer/InterviewsHome.tsx", "utf8");
  const about = readFileSync("src/renderer/AboutYou.tsx", "utf8");
  const recordings = readFileSync("src/renderer/Recordings.tsx", "utf8");
  it("has Current and Past; Get better and Recordings stand in About you", () => {
    expect(home).toContain('label: "Current"');
    expect(home).toContain('label: "Past"');
    expect(about).toContain("<GetBetterView ");
    expect(about).toContain("<RecordingsList ");
    // No role memory or interview voice files: Get better replaced them.
    for (const page of [home, about, recordings]) expect(page).not.toMatch(/interview_voice|interview-memory|Role memory/);
    expect(home).not.toMatch(/label: "Learnings"/);
  });
  it("shows each process's next round, mock scores, and one next action", () => {
    for (const text of ["process-row", "`Prepare ${step.label.toLowerCase()}`", "Mock interview", '"Debrief"', "mockScores"]) expect(home).toContain(text);
  });
  it("draws every process from the shared list of rounds, so a recorded interview shows (#587)", () => {
    expect(home).toContain("interviewSteps(overviews[job.id] ?? null, job.tracker?.interviews ?? [], interviewsOpen(job), isArchived(job))");
    expect(home).not.toMatch(/\{[^}]*scheduledDate/);
    const jobPage = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(jobPage).toContain("interviewSteps(overview, job.tracker?.interviews ?? [], interviewsOpen(job), isArchived(job))");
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
    // Both ways to fill it are buttons (U208).
    expect(better).toMatch(/onClick=\{onTryMock\}>Practice out loud/);
    expect(better).toMatch(/onClick=\{onAddRecording\}>Add a recording/);
    expect(about).toContain("onAddRecording={() => setAdding(true)}");
  });
  it("each fact is asked about once, on What is missing, and Get better folds all but the first three (U208)", () => {
    const better = readFileSync("src/renderer/GetBetter.tsx", "utf8");
    expect(better).toContain("const FIRST = 3;");
    expect(better).not.toContain("<FactsToApprove />");
    expect(about.match(/<FactsToApprove \/>/g)).toHaveLength(1);
  });
  it("says why career files can't be read, instead of doing nothing (#654)", () => {
    const notice = readFileSync("src/renderer/ContentNotice.tsx", "utf8");
    expect(notice).toMatch(/analysis\.run\(\); \} catch \(caught\) \{ setProblem\(/);
    expect(notice).toContain('<Problem>{problem}</Problem>');
  });
  it("each recorded interview has a note, and a short recording says what length is read (#594)", () => {
    const page = readFileSync("src/renderer/JobDebrief.tsx", "utf8");
    expect(page).toMatch(/<InterviewNote round=.*latest\.current\.map/);
    // Add, Remove and the note all start from the last change, so a click that also saves a note loses neither.
    expect(page).not.toMatch(/interviews: interviews\.filter/);
    expect(recordings).toContain("Agy reads {SHORT_RECORDING_WORDS} words or more.");
    expect(recordings).not.toContain("Too short to read");
  });
  it("tells the interview window when files change, and it reads its rounds again (#587)", () => {
    const main = readFileSync("electron/main.ts", "utf8");
    expect(main).toMatch(/for \(const window of \[mainWindow, \.\.\.featureWindows\(\)\]\) window\?\.webContents\.send\("workspace:changed"/);
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    expect(app.slice(app.indexOf("function InterviewWorkspaceStandalone"))).toContain("window.sensei.workspace.onChanged(");
  });
});
