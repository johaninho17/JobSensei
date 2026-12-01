// The Interviews badge counts only what's new; rows show date and kind; short files fold (U134, #287). Fictional data.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { LEDGER_FILE, markRecordingsSeen, recordingsSeenAt, scanRecordings } from "../electron/content-refresh";
import { SHORT_RECORDING_WORDS, newSinceSeen, recordingKind, splitWaiting, wordCount } from "../src/shared/recordings";

const made: string[] = [];
afterEach(async () => { await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });
const words = (count: number) => Array.from({ length: count }, (_, index) => `word${index}`).join(" ");
const transcript = (turns: number) => Array.from({ length: turns }, (_, index) => index % 2 ? `Alex Morgan: ${words(30)}` : `Interviewer: ${words(20)}?`).join("\n");

describe("what a recording is", () => {
  it("an interview has turns between two main speakers; notes don't; practice goes by its name", () => {
    expect(recordingKind("debrief/northstar-recruiter.md", transcript(8))).toBe("interview");
    expect(recordingKind("debrief/northstar-recruiter.md", "Speaker 1  00:00\nHi there\n\nSpeaker 2  00:04\nHello\n\nSpeaker 1  00:09\nSo\n\nSpeaker 2  00:12\nYes\n\nSpeaker 1  00:15\nOk\n\nSpeaker 2  00:20\nGreat")).toBe("interview");
    expect(recordingKind("debrief/northstar-notes.md", "Date: Monday\nLocation: Remote\nRole: Support\nNext: Tuesday\nPay: open\nStage: recruiter\nThey asked why I'm looking.")).toBe("notes");
    expect(recordingKind("debrief/mock-3.md", transcript(8))).toBe("practice");
    expect(recordingKind("debrief/orbit-recruiter.md", Array.from({ length: 8 }, (_, index) => index % 2 ? "**You:**  \n**Yes, I led the rollout.**" : "**Unknown speaker:**  \n**Tell me about yourself.**").join("\n"))).toBe("interview");
    expect(wordCount("It's a well-known API — twice.")).toBe(5);
  });
});

describe("the badge and the list", () => {
  const item = (path: string, addedAt: string, size: number, state: "new" | "imported" = "new") => ({ path, addedAt, words: size, state });
  it("counts only recordings worth reading that were added after the list was last opened", () => {
    const list = [item("old.md", "2026-07-30T10:00:00Z", 900), item("short.md", "2026-12-01T09:00:00Z", 40), item("today.md", "2026-12-01T10:00:00Z", 2000), item("read.md", "2026-12-01T11:00:00Z", 2000, "imported")];
    expect(newSinceSeen(list, "2026-11-17T00:00:00Z").map((recording) => recording.path)).toEqual(["today.md"]);
    expect(newSinceSeen(list, null).map((recording) => recording.path)).toEqual(["old.md", "today.md"]);
    const { worth, short } = splitWaiting(list);
    expect(worth.map((recording) => recording.path)).toEqual(["old.md", "today.md"]);
    expect(short.map((recording) => recording.path)).toEqual(["short.md"]);
    expect(SHORT_RECORDING_WORDS).toBe(300);
  });

  it("the scan gives each recording its date, words, and kind; seen time falls back to the last import, then is remembered", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-rec-")); made.push(root);
    await mkdir(join(root, "debrief"), { recursive: true });
    await writeFile(join(root, "debrief", "northstar-recruiter.md"), transcript(16));
    await writeFile(join(root, "debrief", "test-session.md"), "Interviewer: hi");
    const [first, second] = await scanRecordings(root);
    expect(first).toMatchObject({ path: "debrief/northstar-recruiter.md", kind: "interview", state: "new" });
    expect(first!.words).toBeGreaterThan(SHORT_RECORDING_WORDS);
    expect(Number.isNaN(Date.parse(first!.addedAt))).toBe(false);
    expect(second).toMatchObject({ path: "debrief/test-session.md", kind: "notes", words: 2 });
    expect(await recordingsSeenAt(root)).toBeNull();
    await mkdir(join(root, ".sensei"), { recursive: true });
    await writeFile(join(root, LEDGER_FILE), JSON.stringify({ files: { "debrief/a.md": { hash: "x", size: 1, firstSeen: "2026-11-01T00:00:00Z", status: "imported", importedAt: "2026-11-17T08:00:00Z" } } }));
    expect(await recordingsSeenAt(root)).toBe("2026-11-17T08:00:00Z");
    await markRecordingsSeen(root, new Date("2026-12-01T12:00:00Z"));
    expect(await recordingsSeenAt(root)).toBe("2026-12-01T12:00:00.000Z");
    expect(JSON.parse(await readFile(join(root, LEDGER_FILE), "utf8")).files["debrief/a.md"].status).toBe("imported");
  });
});
