// Scores across real interviews and mocks over time, and Learn building on reviews (U134, #289). Fictional data.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { reviewDebrief } from "../electron/debrief-review";
import { startTune } from "../electron/tune-runner";
import { reviewTrend } from "../src/shared/review-trend";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });
const scored = (structure: number, specifics: number, relevance: number) => ({ scores: { structure, specifics, relevance } });

describe("how answers score over time", () => {
  it("one row per scored review, oldest first, with averages; reviews without answers are left out", () => {
    const { rows, change } = reviewTrend([
      { reviewedAt: "2026-11-20T10:00:00Z", source: "real", label: "northwind-recruiter", answers: [scored(3, 2, 4), scored(4, 3, 4)], verdict: "borderline" },
      { reviewedAt: "2026-11-10T10:00:00Z", source: "mock", label: "Northwind · Recruiter", answers: [scored(2, 2, 3)], verdict: "not-yet" },
      { reviewedAt: "2026-11-25T10:00:00Z", source: "real", label: "notes", answers: [], verdict: "borderline" },
    ]);
    expect(rows.map((row) => row.label)).toEqual(["Northwind · Recruiter", "northwind-recruiter"]);
    expect(rows[1]).toMatchObject({ structure: 3.5, specifics: 2.5, relevance: 4, score: 3.3, answers: 2, source: "real" });
    expect(change).toBeNull();
  });

  it("with four or more, compares the latest three with the ones before", () => {
    const at = (day: number) => `2026-11-${String(day).padStart(2, "0")}T10:00:00Z`;
    const { change } = reviewTrend([1, 2, 3, 4, 5].map((day) => ({ reviewedAt: at(day), source: "mock" as const, label: `m${day}`, answers: [scored(day < 3 ? 2 : 4, 3, 3)], verdict: null })));
    expect(change).toEqual({ structure: 2, specifics: 0, relevance: 0, recent: 3, earlier: 2 });
  });
});

describe("Learn from new recordings builds on reviews", () => {
  it("the brief lists each reviewed recording's verdict, score, fixes, and weakest answers", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-trend-")); temps.push(root);
    const write = async (path: string, content: string) => { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), content); };
    await write("profile/story_bank.md", "# Story bank\n\n## S1 · Runbooks\n- Wrote runbooks\n");
    await write("profile/interview_voice.md", "# Interview voice\n\n## Delivery fixes\n- Slow down — Now: rushed — Aim: calm\n");
    await write("debrief/northwind-recruiter.md", "Interviewer: tell me about runbooks.\nAlex: I wrote runbooks at Northwind.\n");
    await write("debrief/orbit-recruiter.md", "Interviewer: why Orbit?\nAlex: The product.\n");
    const reply = { kind: "interview", kindReason: "Turns.", overall: { verdict: "borderline", verdictReason: "Thin results.", topFixes: ["Say the result", "Shorter openers"], etiquette: [] }, evidenceProposals: [],
      answers: [{ question: "Runbooks?", scores: { structure: 2, specifics: 2, relevance: 3 }, worked: "Named it.", improve: "Add a result.", didntSay: [], nextTime: "Lead with it.", bestStory: "S1", missedKeywords: [], delivery: "" }] };
    await reviewDebrief(root, "debrief/northwind-recruiter.md", [], async () => ({ response: JSON.stringify(reply) }) as never);
    await startTune(root, "interviews");
    const brief = await readFile(join(root, ".sensei/tune/interviews-brief.md"), "utf8");
    expect(brief).toContain("Reviews already made of some of these files");
    expect(brief).toContain("- `debrief/northwind-recruiter.md`: borderline, 2.3 of 5; fixes: Say the result; Shorter openers; weakest: \"Runbooks?\" 2.3");
    expect(brief).not.toContain("`debrief/orbit-recruiter.md`: ");
  });
});
