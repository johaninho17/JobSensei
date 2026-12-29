// The Recordings list (U229, lead-changes 13): a row says which interview it was, when, and only what the file says.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { recordingDay, recordingTitle } from "../src/renderer/Recordings";
import type { JobFolderSummary, RecordingInfo } from "../src/shared/schemas";

const recording = (more: object) => ({ path: "debrief/interview.md", addedAt: "2026-12-20T10:00:00.000Z", jobId: null, ...more }) as unknown as RecordingInfo;
const job = { id: "northwind-support", company: "Northwind", title: "Support Engineer" } as JobFolderSummary;

describe("a recording's row", () => {
  it("is named after the linked job, else its own title, else its file name in words", () => {
    expect(recordingTitle(recording({}), job)).toBe("Northwind, Support Engineer");
    expect(recordingTitle(recording({ title: "Call with Lumenfield" }), null)).toBe("Call with Lumenfield");
    expect(recordingTitle(recording({ path: "debrief/lumenfield-hiring-manager.md" }), null)).not.toContain(".md");
  });
  it("says when the interview was, and says so when only the day it was added is known", () => {
    expect(recordingDay(recording({ date: "2026-11-03", dateFrom: "file" }) as never)).toMatch(/Nov 3/);
    expect(recordingDay(recording({ date: "2026-12-20", dateFrom: "added" }) as never)).toMatch(/^Added Dec 20/);
    expect(recordingDay(recording({}) as never)).toMatch(/^Added Dec 20/);
  });
  it("leads with what to do better, links a suggested job in one click, and never says what was updated", () => {
    const source = readFileSync("src/renderer/Recordings.tsx", "utf8");
    expect(source).toMatch(/state: fix \?\?/);
    expect(source).toContain("fixOf(entry)");
    expect(source).toMatch(/onClick=\{\(\) => void linkTo\(recording, job\.id, onChanged\)\}>Link to/);
    expect(source + readFileSync("src/renderer/DebriefReview.tsx", "utf8")).not.toMatch(/update\.summary/);
  });
});
