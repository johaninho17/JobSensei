// The Recordings list (#730): a row says which interview it was, when, and only what the file says.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { recordingDay, recordingTitle } from "../src/renderer/InterviewsHome";
import type { RecordingInfo } from "../src/shared/schemas";

const recording = (more: object) => ({ path: "debrief/interview.md", addedAt: "2026-12-20T10:00:00.000Z", jobId: null, ...more }) as unknown as RecordingInfo;

describe("a recording's row", () => {
  it("is named after its own title, else its file name in words", () => {
    expect(recordingTitle(recording({ title: "Call with Lumenfield" }))).toBe("Call with Lumenfield");
    expect(recordingTitle(recording({ path: "debrief/lumenfield-hiring-manager.md" }))).not.toContain(".md");
  });
  it("says when the interview was, and says so when only the day it was added is known", () => {
    expect(recordingDay(recording({ date: "2026-11-03", dateFrom: "file" }))).toMatch(/Nov 3/);
    expect(recordingDay(recording({ date: "2026-12-20", dateFrom: "added" }))).toMatch(/^Added Dec 20/);
    expect(recordingDay(recording({}))).toMatch(/^Added Dec 20/);
  });
  it("links a suggested job in one click", () => {
    const source = readFileSync("src/renderer/InterviewsHome.tsx", "utf8");
    expect(source).toMatch(/onClick=\{\(\) => void link\(recording, recording\.suggestedJobId\)\}>Link to/);
  });
});
