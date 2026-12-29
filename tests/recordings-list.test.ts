// The Recordings list (#730, #800): a row says which interview it was, when, whether it was read, and only what the file says.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { seenAt } from "../src/renderer/GetBetter";
import { recordingRows } from "../src/shared/interviews-page";
import type { JobFolderSummary, RecordingInfo } from "../src/shared/schemas";

const recording = (more: object) => ({ path: "debrief/interview.md", addedAt: "2026-12-20T10:00:00.000Z", jobId: null, state: "imported", words: 900, kind: "interview", title: null, date: null, dateFrom: "added", suggestedJobId: null, chosen: false, ...more }) as unknown as RecordingInfo;
const jobs = [{ id: "lumenfield-support-lead", title: "Support Lead", company: "Lumenfield" }] as unknown as JobFolderSummary[];
const rowsOf = (recordings: RecordingInfo[], readings: object = {}) => recordingRows({ jobs, recordings, readings: readings as never, mocks: [], mockReadings: {} });
const review = (overall: object | null, more: object = {}) => ({ state: "done", message: null, review: { overall, answers: [], score: 0, ...more } });

describe("a recording's row", () => {
  it("is named after its job, else its own title, else its file name in words", () => {
    expect(rowsOf([recording({ jobId: "lumenfield-support-lead" })])[0]).toMatchObject({ company: "Lumenfield", role: "Support Lead", kind: "Real" });
    expect(rowsOf([recording({ title: "Call with Lumenfield" })])[0]).toMatchObject({ company: null, title: "Call with Lumenfield" });
    expect(rowsOf([recording({ path: "debrief/lumenfield-hiring-manager.md" })])[0]!.title).not.toContain(".md");
  });
  it("says when the interview was, and says so when only the day it was added is known", () => {
    expect(rowsOf([recording({ date: "2026-11-03", dateFrom: "file" })])[0]).toMatchObject({ day: "2026-11-03", dayAdded: false });
    expect(rowsOf([recording({})])[0]).toMatchObject({ day: "2026-12-20", dayAdded: true });
  });
  it("says whether it was read, and why not", () => {
    const path = "debrief/interview.md";
    const read = (more: object, entry?: object) => rowsOf([recording(more)], entry ? { [path]: entry } : {})[0]!.read;
    expect(read({}, { state: "reviewing", message: null, review: null }).words).toBe("Being read");
    expect(read({}, { state: "failed", message: "Agy stopped.", review: null })).toEqual({ state: "failed", words: "Didn't finish", why: "Agy stopped." });
    expect(read({}, review({ verdict: "solid" })).words).toBe("Read");
    expect(read({ words: 40 })).toEqual({ state: "not-read", words: "Not read", why: "40 words. Agy reads 300 words or more." });
    expect(read({}, review(null, { kind: "not-interview" }))).toEqual({ state: "not-read", words: "Not read", why: "Not an interview" });
  });
  it("lists the newest first and leaves exact copies to their own list", () => {
    const rows = rowsOf([recording({ path: "debrief/a.md", date: "2026-11-03", dateFrom: "file" }), recording({ path: "debrief/b.md", date: "2026-12-01", dateFrom: "file", kind: "practice" }), recording({ path: "debrief/c.md", state: "duplicate" })]);
    expect(rows.map((row) => [row.path, row.kind])).toEqual([["debrief/b.md", "Practice"], ["debrief/a.md", "Real"]]);
  });
  it("links a suggested job in one click", () => {
    const source = readFileSync("src/renderer/InterviewsHome.tsx", "utf8");
    expect(source).toContain("onClick={() => void link(row.path, suggested(row)!.id)}>Link to");
  });
});

describe("where a point to work on was seen", () => {
  it("keeps the company and the round apart", () => {
    expect(seenAt("Lumenfield · Recruiter")).toEqual({ company: "Lumenfield", round: "Recruiter" });
    expect(seenAt("Mock · Hiring manager")).toEqual({ company: "Practice", round: "Hiring manager" });
    expect(seenAt("Call with Lumenfield")).toEqual({ company: "Call with Lumenfield", round: null });
  });
});
