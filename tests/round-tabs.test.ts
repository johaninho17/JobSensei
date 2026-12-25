import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { roundStep } from "../src/renderer/InterviewView";
import type { InterviewStep } from "../src/shared/interview-progress";
import { importRecordingText } from "../electron/recording-import";

// #268: a round's page has Prep, Questions, Mock, Debrief; files sit in a menu. #307 (2026-12-02): the job's
// company research is a Research tab beside Prep instead of a separate button.
describe("interview round page", () => {
  const view = readFileSync("src/renderer/InterviewView.tsx", "utf8");

  it("has Prep, Research, Questions, Mock and Debrief tabs, and no Files tab", () => {
    expect(view).toContain('type RoundView = "prep" | "research" | "questions" | "mock" | "debrief";');
    expect(view).toMatch(/\{ id: "research" as const, label: "Research"/);
    expect(view).not.toMatch(/\{ id: "files"/);
    expect(view).toContain("Company research");
    expect(view).toContain('label="More for this round"');
  });

  // #587: one question at a time, rounds on the top line, one main button, a date the user can set.
  it("shows one question beside the list, keeps the search, and has no cards to open", () => {
    expect(view).toContain('<TwoTexts listTitle="What they may ask"');
    expect(view).toContain('<article className="paper iv-answer"');
    expect(view).toContain('aria-label="Search the questions"');
    expect(view).not.toMatch(/icard|Expand all|aria-expanded=\{hasDetail/);
    const css = readFileSync("src/renderer/layout.css", "utf8");
    expect(css).not.toMatch(/\.icard|\.iv-|\.qa-|\.live-|\.round-line/);
  });

  // Lead-changes 12h: another company's questions or research never pass for this job's.
  it("says which job the questions and the research were written for", () => {
    expect(view.match(/<WrittenFor job=\{job\} \/>/g)?.length).toBe(3);
  });

  it("names one next step from facts only, and none when its view is open", () => {
    const step = (date: string | null) => ({ label: "Hiring manager", date, time: null, state: "next", over: false }) as unknown as InterviewStep;
    const has = { today: "2026-12-25", cards: true, view: "questions" as const, canPrepare: true, mock: true };
    expect(roundStep(step(null), "mock", has)).toMatchObject({ sentence: "Practice the hiring manager interview", act: "mock" });
    expect(roundStep(step("2026-12-25"), "live", has)).toMatchObject({ sentence: "The hiring manager interview is today", act: "live" });
    // A round without a date says nothing about when.
    expect(roundStep(step(null), "prepare", has)?.sentence).toBe("The hiring manager interview is not prepared");
    expect(roundStep(step(null), "mock", { ...has, view: "mock" })).toBeNull();
    expect(roundStep(step(null), "debrief", { ...has, view: "debrief" })).toBeNull();
    expect(roundStep(step(null), "prepare", { ...has, canPrepare: false })).toBeNull();
  });

  it("puts one main button on the title line, by the rule the Interviews page uses", () => {
    expect(view).toContain("roundAction(step!, FEATURES.mockInterview, today)");
    const job = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(job).toContain('{openStep ? <span ref={setActionSlot} /> : queuePlace && queuePlace.state !== "stopped" ? null : main &&');
    expect(job).toMatch(/showRounds \? interviewLoading \? .*<RoundLine steps=\{steps\}/);
  });

  it("shows the rounds, not the application steps, once sent, and wherever a round page is open", () => {
    const job = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(job).toContain('steps.length > 0 && (trackerStatus === "applied" || activeTab === "interview")');
  });

  it("saves a typed date only on Save, never on each key", () => {
    expect(view).toContain('<input type="date" autoFocus value={value}');
    expect(view).toContain("setRoundDate(jobId, step.id, day, day ? time || null : null)");
    expect(view).toMatch(/onChange=\{\(event\) => setValue\(event\.target\.value\)\} \/><\/label>\s*<label className="round-date-time">Time<input type="time" value=\{time\} onChange=\{\(event\) => setTime\(event\.target\.value\)\} \/><\/label>\s*<button className="btn-quiet" disabled=\{!value\}>Save/);
  });

  it("embeds this round's mock and a debrief for it", () => {
    // It starts on this round but keeps the round picker, so any round can be practiced (#279).
    expect(view).toContain("<MockInterviewView key={round.id} jobs={[job]} fixed={{ jobId: job.id }} defaultRoundId={round.id}");
    expect(view).toContain('importRecordingText(text, "interview", job.id, round.id)');
  });

  it("Mock interview opens the mock page from other pages, where any current job and round can be practiced (#279)", () => {
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    expect(app).toContain('const openMockInterview = () => void showPage("mock-home");');
    expect(app).toContain("onOpenMock={FEATURES.mockInterview ? openMockInterview : undefined}");
  });

  it("names a round's debrief notes for the round", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-debrief-"));
    const result = await importRecordingText(root, "They asked about onboarding and a tough customer.", "interview", null, new Date("2026-11-28T12:00:00Z"), "02-hiring-manager");
    expect(result.added).toEqual(["debrief/hiring-manager-notes-2026-11-28.md"]);
    const files = await readdir(join(root, "debrief"));
    expect(await readFile(join(root, "debrief", files[0]!), "utf8")).toContain("tough customer");
  });
});
