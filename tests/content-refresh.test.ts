import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { importedFromList, matchJob, scanRecordings } from "../electron/content-refresh";

const STORIES = [
  "# Interview stories",
  "## Imported recordings",
  "- `debrief/northstar/recruiter.md` (recruiter, Oct 1): imported 2026-10-20",
  "",
  "## Evidence Inventory",
  "| Evidence ID | Claim |",
  "| --- | --- |",
  "| context:interview-stories:import-fix | Fixed a stalled customer import |",
].join("\n");
const BANK = [
  "# Story bank",
  "## S1 · Stalled import",
  "- Situation: a customer import kept failing (context:interview-stories:import-fix)",
  "- Result: customer live in two days",
  "",
  "## S2 · Guide for support",
  "- Wrote the troubleshooting guide the team still uses",
].join("\n");

describe("recording ledger", () => {
  let dir = "";
  afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });
  async function workspace() {
    dir = await mkdtemp(join(tmpdir(), "content-refresh-"));
    for (const folder of ["debrief/northstar", "debrief/orbit", "debrief/interview-memory", "context/structured", "profile"]) await mkdir(join(dir, folder), { recursive: true });
    await writeFile(join(dir, "context/structured/interview-stories.md"), STORIES);
    await writeFile(join(dir, "profile/story_bank.md"), BANK);
    await writeFile(join(dir, "debrief/northstar/recruiter.md"), "Recruiter: why are you looking?");
    await writeFile(join(dir, "debrief/northstar/hiring-manager.md"), "Manager: walk me through a project.");
    await writeFile(join(dir, "debrief/orbit/copy.md"), "Manager: walk me through a project.");
    await writeFile(join(dir, "debrief/interview-memory/notes.md"), "# Role memory");
    // The AI summary saved beside an imported transcript, at the same time, counts as imported too.
    await writeFile(join(dir, "debrief/northstar/recruiter-summary.txt"), "Summary of the recruiter call");
    const { utimes } = await import("node:fs/promises");
    const when = new Date("2026-10-01T10:00:00Z");
    await utimes(join(dir, "debrief/northstar/recruiter.md"), when, when);
    await utimes(join(dir, "debrief/northstar/recruiter-summary.txt"), when, when);
    return dir;
  }

  it("seeds from the old import list, finds new files, skips role memory, and flags exact copies", async () => {
    await workspace();
    expect(importedFromList(STORIES)).toEqual(["debrief/northstar/recruiter.md"]);
    const recordings = await scanRecordings(dir, ["northstar-support-engineer", "orbit-analyst", "orbit-analyst-2"]);
    expect(recordings.map((recording) => [recording.path, recording.state, recording.duplicateOf, recording.jobId])).toEqual([
      ["debrief/northstar/hiring-manager.md", "new", null, "northstar-support-engineer"],
      ["debrief/northstar/recruiter-summary.txt", "imported", null, "northstar-support-engineer"],
      ["debrief/northstar/recruiter.md", "imported", null, "northstar-support-engineer"],
      ["debrief/orbit/copy.md", "duplicate", "debrief/northstar/hiring-manager.md", null],
    ]);
  });

  it("of two identical new recordings, the reviewed one is shown, whatever its name (#656)", async () => {
    await workspace();
    await scanRecordings(dir);
    await writeFile(join(dir, "debrief/lumen-screen-2.md"), "The same call.");
    await writeFile(join(dir, "debrief/lumen-screen.md"), "The same call.");
    await mkdir(join(dir, ".sensei/debrief-reviews"), { recursive: true });
    await writeFile(join(dir, ".sensei/debrief-reviews/lumen-screen.md.json"), JSON.stringify({ path: "debrief/lumen-screen.md", score: 3 }));
    const state = Object.fromEntries((await scanRecordings(dir)).map((recording) => [recording.path, recording.state]));
    expect(state["debrief/lumen-screen.md"]).toBe("new");
    expect(state["debrief/lumen-screen-2.md"]).toBe("duplicate");
  });
  it("a fuller version of an imported recording counts as changed", async () => {
    await workspace();
    await scanRecordings(dir);
    await writeFile(join(dir, "debrief/northstar/recruiter.md"), "Recruiter: why are you looking? Full transcript now.");
    expect((await scanRecordings(dir)).find((recording) => recording.path.endsWith("recruiter.md"))!.state).toBe("changed");
  });
});

describe("job matching", () => {
  it("matches a recording's folder to exactly one job", () => {
    expect(matchJob("debrief/Northstar/call.md", ["northstar-support-engineer", "orbit-analyst"])).toBe("northstar-support-engineer");
    expect(matchJob("debrief/orbit/call.md", ["orbit-analyst", "orbit-analyst-2"])).toBeNull();
    // A flat recording is linked by its name (#244); a name that names no job links to none.
    expect(matchJob("debrief/review.md", ["review-lead"])).toBe("review-lead");
    expect(matchJob("debrief/granola-notes.md", ["review-lead"])).toBeNull();
  });
});
