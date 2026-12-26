// Undo of a move or an archive gives the job back exactly what it had (#718), and leaves a later change alone.
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readJobTracker, restoreJobTracker, updateJobTracker } from "../electron/tracker";

const made: string[] = [];
afterEach(async () => { await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });
async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "sensei-undo-"));
  made.push(root);
  await mkdir(join(root, "jobs", "northstar-nurse"), { recursive: true });
  return root;
}
const JOB = "northstar-nurse";

describe("restoring what a job had", () => {
  it("leaves a job nobody decided about with nothing saved, so it is New again", async () => {
    const root = await workspace();
    const archived = await updateJobTracker(root, JOB, { status: "saved", archivedAt: "2026-12-26" });
    expect(await restoreJobTracker(root, JOB, null, archived.updatedAt)).toBeNull();
    expect(await readJobTracker(join(root, "jobs", JOB))).toBeNull();
  });

  it("gives back the earlier record letter for letter, the archive date included", async () => {
    const root = await workspace();
    const before = await updateJobTracker(root, JOB, { status: "applied", archivedAt: "2026-11-02" }, new Date("2026-11-02T10:00:00Z"));
    const moved = await updateJobTracker(root, JOB, { archivedAt: null });
    expect(await restoreJobTracker(root, JOB, before, moved.updatedAt)).toEqual(before);
    expect(JSON.parse(await readFile(join(root, "jobs", JOB, ".sensei", "tracker.json"), "utf8"))).toEqual(before);
  });

  it("does nothing when the job changed since", async () => {
    const root = await workspace();
    const moved = await updateJobTracker(root, JOB, { status: "applied" }, new Date("2026-12-20T10:00:00Z"));
    const later = await updateJobTracker(root, JOB, { notes: "Call Friday" });
    expect(await restoreJobTracker(root, JOB, null, moved.updatedAt)).toBeUndefined();
    expect(await readJobTracker(join(root, "jobs", JOB))).toEqual(later);
  });
});
