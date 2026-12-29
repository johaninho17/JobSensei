import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { placesFor } from "../src/renderer/places";
import { goTarget } from "../src/shared/shortcuts";

// U236: everything about interviews has its own place; the jobs that are interviewing stand on the Jobs page too.
describe("where interviews live", () => {
  const home = readFileSync("src/renderer/JobsHome.tsx", "utf8");
  const about = readFileSync("src/renderer/AboutYou.tsx", "utf8");
  const recordings = readFileSync("src/renderer/Recordings.tsx", "utf8");
  const page = readFileSync("src/renderer/InterviewsPage.tsx", "utf8");
  it("Interviews holds what is coming, the coaching and everything done, and Your facts none of it", () => {
    for (const part of ["<ComingCard ", "<BetterCard ", "<BetterRest ", "<Done "]) expect(page).toContain(part);
    expect(about).not.toMatch(/Recordings|MockInterview|BetterCard|PastInterviews/);
    // No role memory or interview voice files: Get better replaced them.
    for (const text of [home, about, recordings, page]) expect(text).not.toMatch(/interview_voice|interview-memory|Role memory/);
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
    expect(readFileSync("src/renderer/JobWorkspace.tsx", "utf8")).toContain('(tracked !== "saved" || steps.length > 0 || view === "interview")');
  });
  it("says what fills Get better: a recording Agy reads or a mock it reviews (#590)", () => {
    const better = readFileSync("src/renderer/GetBetter.tsx", "utf8");
    expect(better).not.toContain("first recorded interview");
    // Both ways to fill it are buttons at the top of the page (U208, U236).
    expect(page).toMatch(/onClick=\{\(\) => practice\(\{\}\)\}>Practice/);
    expect(page).toMatch(/onClick=\{\(\) => setAdding\(true\)\}>Add a recording/);
  });
  it("each fact is asked about once, on What is missing, and the coaching shows one item until the rest is asked for (U236)", () => {
    const better = readFileSync("src/renderer/GetBetter.tsx", "utf8");
    expect(page).toContain("restOpen && <BetterRest ");
    expect(better).not.toContain("<FactsToApprove />");
    expect(about.match(/<FactsToApprove \/>/g)).toHaveLength(1);
  });
  it("the old places open the new page: the shortcut, Agy's actions, and Numbers (U236)", () => {
    expect(goTarget("i", { jobSearch: true, interviews: true })).toBe("interviews-home");
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    expect(app).toContain('if (run.call === "open-recordings") { void openInterviews("home"); return; }');
    expect(app).toContain('onOpenInterviews={() => void openInterviews("home")}');
    // The search finds it by the names its parts had.
    const finds = placesFor({ agyPage: true, candidates: false, interviews: true }).find((place) => place.id === "interviews")!.pages[0]!.finds;
    for (const old of ["recordings", "mock", "get better", "past interviews"]) expect(finds).toContain(old);
  });
  it("says why career files can't be read, instead of doing nothing (#654)", () => {
    const notice = readFileSync("src/renderer/ContentNotice.tsx", "utf8");
    expect(notice).toMatch(/readCareerFiles\(window\.sensei\)[^\n]*\} catch \(caught\) \{ setProblem\(/);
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
