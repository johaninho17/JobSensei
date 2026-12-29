import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INTERVIEW_PARTS } from "../src/renderer/page-parts";

// #270: the Interviews home lists interview processes with their next action. U204: Get better and Recordings tabs.
describe("Interviews home", () => {
  const home = readFileSync("src/renderer/InterviewsHome.tsx", "utf8");
  it("has Current, Past, Get better, and Recordings", () => {
    expect(INTERVIEW_PARTS.map((part) => part.label)).toEqual(["Current", "Past", "Get better", "Recordings"]);
    expect(home).toContain("views={INTERVIEW_PARTS.map(");
    expect(home).toContain("<GetBetterView ");
    // No role memory or interview voice files: Get better replaced them.
    expect(home).not.toMatch(/interview_voice|interview-memory|Role memory/);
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
    expect(home).toContain("activeInterviews(allJobs)");
    expect(home).toContain("jobsWithInterviews(allJobs)");
    const jobPage = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(jobPage).toMatch(/: steps\.length > 0 && \(trackerStatus === "applied" \|\| activeTab === "interview"\)/);
  });
  it("says what fills Get better: a recording Agy reads or a mock it reviews (#590)", () => {
    const better = readFileSync("src/renderer/GetBetter.tsx", "utf8");
    expect(better).not.toContain("first recorded interview");
    // Both ways to fill it are buttons (U208).
    expect(better).toMatch(/onClick=\{onTryMock\}>Try a mock interview/);
    expect(better).toMatch(/onClick=\{onAddRecording\}>Add a recording/);
    expect(home).toContain('onAddRecording={() => setView("learned")}');
  });
  it("Get better asks about each fact once, above the list, and puts what is still to do first (#800)", () => {
    const better = readFileSync("src/renderer/GetBetter.tsx", "utf8");
    expect(better).toContain('(["new", "improving", "done"] as const).flatMap');
    expect(better.indexOf("<FactsToApprove />")).toBeLessThan(better.indexOf('className="better-table"'));
    expect(home).toContain('{view !== "better" && <ContentNotice');
  });
  it("says why career files can't be read, instead of doing nothing (#654)", () => {
    const notice = readFileSync("src/renderer/ContentNotice.tsx", "utf8");
    expect(notice).toMatch(/readCareerFiles\(window\.sensei\)[^\n]*\} catch \(caught\) \{ setProblem\(/);
    expect(notice).toContain('role="alert">{problem}');
  });
  it("each recorded interview has a note, and a short recording says what length is read (#594)", () => {
    const page = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(page).toMatch(/<InterviewNote round=.*latest\.current\.map/);
    // Add, Remove and the note all start from the last change, so a click that also saves a note loses neither.
    expect(page).not.toMatch(/interviews: interviews\.filter/);
    expect(readFileSync("src/shared/interviews-page.ts", "utf8")).toContain("Agy reads ${SHORT_RECORDING_WORDS} words or more.");
    expect(home).not.toContain("Too short to read");
  });
  it("tells the interview window when files change, and it reads its rounds again (#587)", () => {
    const main = readFileSync("electron/main.ts", "utf8");
    expect(main).toMatch(/for \(const window of \[mainWindow, \.\.\.featureWindows\(\)\]\) window\?\.webContents\.send\("workspace:changed"/);
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    expect(app.slice(app.indexOf("function InterviewWorkspaceStandalone"))).toContain("window.sensei.workspace.onChanged(");
  });
});
