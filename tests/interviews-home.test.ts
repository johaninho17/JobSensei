import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// #270: the Interviews home lists interview processes with their next action. Get better and Recordings are a page of their own (U229).
describe("Interviews home", () => {
  const home = readFileSync("src/renderer/InterviewsHome.tsx", "utf8");
  const practice = readFileSync("src/renderer/PracticeHome.tsx", "utf8");
  it("has Current and Past; what to work on and Recordings are the Get better page", () => {
    expect(home).toContain('label: "Current"');
    expect(home).toContain('label: "Past"');
    expect(practice).toContain('label: "What to work on"');
    expect(practice).toContain('label: "Recordings"');
    expect(practice).toContain("<GetBetterView ");
    // No role memory or interview voice files: Get better replaced them.
    for (const page of [home, practice]) expect(page).not.toMatch(/interview_voice|interview-memory|Role memory/);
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
    expect(better).toMatch(/onClick=\{onTryMock\}>Try a mock interview/);
    expect(better).toMatch(/onClick=\{onAddRecording\}>Add a recording/);
    expect(practice).toContain('onAddRecording={() => setView("recordings")}');
  });
  it("Get better asks about each fact once, above the list, and folds all but the first three (U208)", () => {
    const better = readFileSync("src/renderer/GetBetter.tsx", "utf8");
    expect(better).toContain("const FIRST = 3;");
    expect(better.indexOf("<FactsToApprove />")).toBeLessThan(better.indexOf('className="better-first"'));
    expect(practice).toContain('{view === "recordings" && <ContentNotice');
  });
  it("says why career files can't be read, instead of doing nothing (#654)", () => {
    const notice = readFileSync("src/renderer/ContentNotice.tsx", "utf8");
    expect(notice).toMatch(/analysis\.run\(\); \} catch \(caught\) \{ setProblem\(/);
    expect(notice).toContain('<Problem>{problem}</Problem>');
  });
  it("each recorded interview has a note, and a short recording says what length is read (#594)", () => {
    const page = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(page).toMatch(/<InterviewNote round=.*latest\.current\.map/);
    // Add, Remove and the note all start from the last change, so a click that also saves a note loses neither.
    expect(page).not.toMatch(/interviews: interviews\.filter/);
    expect(practice).toContain("Agy reads ${SHORT_RECORDING_WORDS} words or more.");
    expect(practice).not.toContain("Too short to read");
  });
  it("tells the interview window when files change, and it reads its rounds again (#587)", () => {
    const main = readFileSync("electron/main.ts", "utf8");
    expect(main).toMatch(/for \(const window of \[mainWindow, \.\.\.featureWindows\(\)\]\) window\?\.webContents\.send\("workspace:changed"/);
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    expect(app.slice(app.indexOf("function InterviewWorkspaceStandalone"))).toContain("window.sensei.workspace.onChanged(");
  });
});
