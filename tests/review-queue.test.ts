import { describe, expect, it } from "vitest";
import { createReviewQueue } from "../electron/review-queue";
import { parseAgyJson } from "../src/shared/agy-json";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the recording review queue (U203)", () => {
  it("reviews one recording at a time and never the same one twice, when sweeps arrive together", async () => {
    let running = 0;
    let most = 0;
    const reviewed: string[] = [];
    const queue = createReviewQueue({
      // A draft check that takes a moment: the gap where two sweeps used to both start a review.
      draftRunning: async () => { await tick(); return false; },
      review: async (path) => { running += 1; most = Math.max(most, running); await tick(); reviewed.push(path); running -= 1; },
      failure: () => "failed",
    });
    // Three sweeps (start, page load, folder watch) queue the same two recordings at once.
    for (let sweep = 0; sweep < 3; sweep += 1) { queue.enqueue("debrief/a.md"); queue.enqueue("debrief/b.md"); }
    for (let wait = 0; wait < 20; wait += 1) await tick();
    expect(most).toBe(1);
    expect(reviewed).toEqual(["debrief/a.md", "debrief/b.md"]);
  });

  it("waits while a draft runs, and a failed review waits for Try again", async () => {
    let drafting = true;
    const reviewed: string[] = [];
    const queue = createReviewQueue({ draftRunning: async () => drafting, review: async (path) => { if (path.includes("bad")) throw new Error("no"); reviewed.push(path); }, failure: () => "failed", waitMs: 5 });
    queue.enqueue("debrief/a.md");
    await tick();
    expect(queue.state("debrief/a.md")).toBe("queued");
    expect(reviewed).toEqual([]);
    drafting = false;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(reviewed).toEqual(["debrief/a.md"]);
    queue.enqueue("debrief/bad.md");
    for (let wait = 0; wait < 5; wait += 1) await tick();
    expect(queue.state("debrief/bad.md")).toBe("failed");
    expect(queue.failedMessage("debrief/bad.md")).toBe("failed");
  });
});

describe("Agy's reply", () => {
  it("reads the first JSON object when Agy adds a line after it", () => {
    expect(parseAgyJson('```json\n{"kind": "interview", "note": "a } in text"}\n```')).toEqual({ kind: "interview", note: "a } in text" });
    expect(parseAgyJson('{"kind": "interview"}\nDone. I followed the workflow.')).toEqual({ kind: "interview" });
    expect(() => parseAgyJson("no json here")).toThrow();
  });
});

describe("what a recording changes carries the interview's date (U203)", () => {
  it("takes a date from the recording's name, else from when the file was added", async () => {
    const { mkdtemp, mkdir, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { localDay } = await import("../src/shared/dates");
    const { recordingDate } = await import("../electron/get-better");
    const root = await mkdtemp(join(tmpdir(), "sensei-date-"));
    await mkdir(join(root, "debrief"));
    await writeFile(join(root, "debrief/northstar-recruiter.md"), "text");
    expect(await recordingDate(root, "debrief/northstar-recruiter-2026-07-30-2252.md", "2026-12-17T00:00:00Z")).toBe("2026-07-30");
    expect(await recordingDate(root, "debrief/northstar-recruiter.md", "2020-01-01T00:00:00Z")).toBe(localDay());
    expect(await recordingDate(root, "debrief/missing.md", "2026-12-17T12:00:00")).toBe("2026-12-17");
  });
});
