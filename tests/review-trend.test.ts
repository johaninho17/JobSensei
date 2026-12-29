// Scores across real interviews and mocks over time (U134, #289). Fictional data.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { improvement, reviewTrend } from "../src/shared/review-trend";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });
const scored = (structure: number, specifics: number, relevance: number) => ({ scores: { structure, specifics, relevance } });

describe("how answers score over time", () => {
  it("one row per scored review, oldest first, with averages; reviews without answers are left out", () => {
    const rows = reviewTrend([
      { reviewedAt: "2026-11-20T10:00:00Z", source: "real", label: "northwind-recruiter", answers: [scored(3, 2, 4), scored(4, 3, 4)], verdict: "borderline" },
      { reviewedAt: "2026-11-10T10:00:00Z", source: "mock", label: "Northwind · Recruiter", answers: [scored(2, 2, 3)], verdict: "not-yet" },
      { reviewedAt: "2026-11-25T10:00:00Z", source: "real", label: "notes", answers: [], verdict: "borderline" },
    ]);
    expect(rows.map((row) => row.label)).toEqual(["Northwind · Recruiter", "northwind-recruiter"]);
    expect(rows[1]).toMatchObject({ structure: 3.5, specifics: 2.5, relevance: 4, score: 3.3, answers: 2, source: "real" });
    expect(improvement(rows)).toBeNull();
  });

  it("with four or more, compares the latest three with up to three before, for the score and each part", () => {
    const at = (day: number) => `2026-11-${String(day).padStart(2, "0")}T10:00:00Z`;
    const rows = reviewTrend([1, 2, 3, 4, 5].map((day) => ({ reviewedAt: at(day), source: "mock" as const, label: `m${day}`, answers: Array.from({ length: 3 }, () => scored(day < 3 ? 2 : 4, 3, 3)), verdict: null })));
    expect(improvement(rows)).toMatchObject({ recent: 3, earlier: 2, parts: { structure: 2, specifics: 0, relevance: 0 } });
    expect(improvement(rows.slice(0, 3))).toMatchObject({ earlier: 0, change: 0 });
  });

  it("stands on Get better, one row per interview, and not on the Overview page too (#827)", async () => {
    const better = await readFile("src/renderer/GetBetter.tsx", "utf8");
    for (const part of ["Date", "Interview", "Score", "Verdict", "Structure", "Specifics", "Relevance"]) expect(better).toContain(`head: "${part}"`);
    expect(better).toContain("<ScoresTable rows={scores} />");
    expect(await readFile("src/renderer/InterviewsHome.tsx", "utf8")).not.toMatch(/reviewTrend|How your answers score/);
  });
});

describe("a real interview goes by its readable name, and a practice recording is a mock (#563)", () => {
  it("names a recording by company and round, never the file slug when either is known", async () => {
    const { recordingLabel } = await import("../src/shared/recordings");
    expect(recordingLabel("debrief/northstar-se-hiring-manager.md", "Northstar Labs")).toBe("Northstar Labs · Hiring manager");
    expect(recordingLabel("debrief/northstar-se-recruiter.md", null)).toBe("Recruiter");
    expect(recordingLabel("debrief/mock-1.md", null)).toBe("Mock 1");
  });
  it("labels each recording's score by what the app already calls it", async () => {
    const { readFileSync } = await import("node:fs");
    const view = readFileSync("src/renderer/GetBetter.tsx", "utf8");
    expect(view).toContain('source: isPracticeRecording(path) ? "mock" as const : "real" as const');
    expect(view).toContain("label: entry.label");
    expect(readFileSync("electron/content-ipc.ts", "utf8")).toContain("label: recordingLabel(recording.path,");
  });
});
