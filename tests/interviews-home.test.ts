import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// U229: the interviews that are on stand on the Jobs page, the past ones, Get better and Recordings in About you.
describe("where interviews live", () => {
  const home = readFileSync("src/renderer/JobsHome.tsx", "utf8");
  const about = readFileSync("src/renderer/AboutYou.tsx", "utf8");
  const recordings = readFileSync("src/renderer/Recordings.tsx", "utf8");
  it("Past interviews, Get better and Recordings stand in About you", () => {
    expect(about).toContain("<PastInterviews ");
    expect(about).toContain("<GetBetterView ");
    expect(about).toContain("<RecordingsList ");
    // No role memory or interview voice files: Get better replaced them.
    for (const page of [home, about, recordings]) expect(page).not.toMatch(/interview_voice|interview-memory|Role memory/);
  });
  it("draws every process from the shared list of rounds, so a recorded interview shows (#587)", () => {
    expect(home).toContain("interviewsOpen(job), isArchived(job))");
    expect(home).not.toMatch(/\{[^}]*scheduledDate/);
    const jobPage = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(jobPage).toContain("interviewSteps(overview, job.tracker?.interviews ?? [], interviewsOpen(job), isArchived(job))");
    expect(jobPage).not.toMatch(/scheduledDate|interviewRoundCount|\{event\.date\}</);
  });
  it("lists the jobs the shared rule names, and the job page's round line shows recorded interviews (#590)", () => {
    expect(home).toContain("activeInterviews(jobs)");
    expect(readFileSync("src/renderer/PastInterviews.tsx", "utf8")).toContain("interviewJobs(jobs).filter(interviewIsPast)");
    const jobPage = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(jobPage).toMatch(/: steps\.length > 0 && \(trackerStatus === "applied" \|\| activeTab === "interview"\)/);
  });
  it("says what fills Get better: a recording Agy reads or a mock it reviews (#590)", () => {
    const better = readFileSync("src/renderer/GetBetter.tsx", "utf8");
    expect(better).not.toContain("first recorded interview");
    // Both ways to fill it are buttons at the top of the page, on every section (U208, U229).
    expect(about).toMatch(/onClick=\{startMock\}>Practice out loud/);
    expect(about).toMatch(/onClick=\{\(\) => setAdding\(true\)\}>Add a recording/);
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
