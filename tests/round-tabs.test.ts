import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { importRecordingText } from "../electron/recording-import";

// #268: a round's page has Prep, Questions, Mock, Debrief; files sit in a menu. #307 (2026-12-02): the job's
// company research is a Research tab beside Prep instead of a separate button.
describe("interview round page", () => {
  const view = readFileSync("src/renderer/InterviewView.tsx", "utf8");

  it("has Prep, Research, Questions, Mock and Debrief tabs, and no Files tab", () => {
    expect(view).toContain('type RoundView = "prep" | "research" | "questions" | "mock" | "debrief";');
    expect(view).toMatch(/\{ id: "research", label: "Research"/);
    expect(view).not.toMatch(/\{ id: "files"/);
    expect(view).toContain("Company research");
    expect(view).toContain('className="iv-files-menu"');
  });

  it("embeds this round's mock and a debrief for it", () => {
    // It starts on this round but keeps the round picker, so any round can be practiced (#279).
    expect(view).toContain("<MockInterviewView key={round.id} jobs={[job]} fixed={{ jobId: job.id }} defaultRoundId={round.id}");
    expect(view).toContain('importRecordingText(text, "interview", job.id, round.id)');
  });

  it("the sidebar's Mock Interview opens the mock page, where any current job and round can be practiced (#279)", () => {
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    expect(app).toContain('const openMockInterview = () => void showPage("mock-home");');
    expect(app).toContain("onClick={openMockInterview}");
  });

  it("names a round's debrief notes for the round", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-debrief-"));
    const result = await importRecordingText(root, "They asked about onboarding and a tough customer.", "interview", null, new Date("2026-11-28T12:00:00Z"), "02-hiring-manager");
    expect(result.added).toEqual(["debrief/hiring-manager-notes-2026-11-28.md"]);
    const files = await readdir(join(root, "debrief"));
    expect(await readFile(join(root, "debrief", files[0]!), "utf8")).toContain("tough customer");
  });
});
