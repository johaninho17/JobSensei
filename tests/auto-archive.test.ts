import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { listJobs } from "../electron/application-history";
import { archiveQuiet, noteJobChange, readAutoArchiveDays, saveAutoArchiveDays, undoArchive } from "../electron/auto-archive";
import { mergeBackfill } from "../electron/interviews/interview-backfill";
import { updateJobTracker } from "../electron/tracker";
import { computeOverview } from "../src/shared/overview";
import { jobTrackerSchema } from "../src/shared/schemas";
import { withToast } from "../src/renderer/move-toasts";
import { effectiveStatus, isArchived, liveApplicationCount } from "../src/shared/tracker";

// Applications with no reply archive themselves (#650). Fictional companies only.
let root: string;
const now = new Date(2026, 11, 24, 12);
async function addJob(id: string, tracker: Record<string, unknown> | null) {
  const folder = join(root, "jobs", id);
  await mkdir(join(folder, ".sensei"), { recursive: true });
  await writeFile(join(folder, ".sensei", "job.json"), JSON.stringify({ company: id, title: "Ward Clerk" }));
  await writeFile(join(folder, "original_jd.md"), "# Ward Clerk\n\nKeep the ward running.\n");
  if (tracker) await writeFile(join(folder, ".sensei", "tracker.json"), JSON.stringify(tracker));
}
const archivedIds = async () => (await listJobs(root)).filter(isArchived).map((job) => job.id).sort();

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "sensei-archive-"));
  const old = { status: "applied", appliedAt: "2026-11-01", updatedAt: "2026-11-01T10:00:00Z" };
  await addJob("quiet", old);
  await addJob("older", { ...old, appliedAt: "2026-10-01", updatedAt: "2026-10-01T10:00:00Z" });
  await addJob("recent", { ...old, appliedAt: "2026-12-10" });
  await addJob("touched", { ...old, updatedAt: "2026-12-20T10:00:00Z" });
  await addJob("interviewed", { ...old, interviews: [{ round: "recruiter", date: "2026-11-05" }] });
  await addJob("back-to-applied", { ...old, history: [{ at: "2026-11-02T10:00:00Z", status: "interviewing" }] });
  await addJob("prepared", old);
  await mkdir(join(root, "jobs", "prepared", "interviews", "recruiter"), { recursive: true });
  await writeFile(join(root, "jobs", "prepared", "interviews", "recruiter", "question_bank.json"), "{}");
  await addJob("starred", old);
  await addJob("saved", { status: "saved" });
});

describe("Applications with no reply archive themselves (#650)", () => {
  it("does nothing until the user says yes", async () => {
    expect(await readAutoArchiveDays(root)).toBeNull();
    expect(await archiveQuiet(root, [], now)).toEqual([]);
    expect(await archivedIds()).toEqual([]);
  });

  it("archives only applications nothing happened to, and changes no application number", async () => {
    const before = computeOverview(await listJobs(root), [], now);
    await saveAutoArchiveDays(root, 30);
    expect((await archiveQuiet(root, ["starred"], now)).map((entry) => entry.jobId).sort()).toEqual(["older", "quiet"]);
    const jobs = await listJobs(root);
    expect(jobs.find((job) => job.id === "quiet")!.tracker!.status).toBe("applied");
    const after = computeOverview(jobs, [], now);
    expect([after.applied, after.months, after.byFit]).toEqual([before.applied, before.months, before.byFit]);
    expect(liveApplicationCount(jobs)).toBe(before.active - 2);
  });

  it("uses the chosen number of days", async () => {
    await saveAutoArchiveDays(root, 60);
    expect((await archiveQuiet(root, [], now)).map((entry) => entry.jobId)).toEqual(["older"]);
    await expect(saveAutoArchiveDays(root, 1)).rejects.toThrow();
  });

  it("Undo brings back what the user hasn't changed since, with its days starting again", async () => {
    await saveAutoArchiveDays(root, 30);
    const archived = await archiveQuiet(root, ["starred"], now);
    await updateJobTracker(root, "older", { notes: "Keep this one put away" });
    await undoArchive(root, archived);
    expect(await archivedIds()).toEqual(["older"]);
    expect((await archiveQuiet(root, ["starred"], new Date())).length).toBe(0);
  });

  it("counts edited details and added files as a change, and never pins a job that isn't applied", async () => {
    await saveAutoArchiveDays(root, 30);
    await addJob("not-applied", null);
    await noteJobChange(root, "quiet", now);
    await noteJobChange(root, "not-applied", now);
    expect((await archiveQuiet(root, ["starred"], now)).map((entry) => entry.jobId)).toEqual(["older"]);
    const jobs = await listJobs(root);
    expect(jobs.find((job) => job.id === "not-applied")!.tracker).toBeNull();
    expect(effectiveStatus(jobs.find((job) => job.id === "quiet")!)).toBe("applied");
  });

  it("keeps the message with its Undo however many others follow", () => {
    let toasts: Array<{ id: number; keep?: boolean }> = [{ id: 0, keep: true }];
    for (let id = 1; id <= 5; id++) toasts = withToast(toasts, { id });
    expect(toasts.map((toast) => toast.id)).toEqual([0, 3, 4, 5]);
  });

  it("news brings an archived job back", async () => {
    await saveAutoArchiveDays(root, 30);
    await archiveQuiet(root, ["starred"], now);
    await updateJobTracker(root, "quiet", { notes: "A note is not news" });
    expect(await archivedIds()).toEqual(["older", "quiet"]);
    await updateJobTracker(root, "quiet", { status: "interviewing" });
    await updateJobTracker(root, "older", { interviews: [{ round: "recruiter", date: "2026-12-23", note: "", source: "user" }] });
    expect(await archivedIds()).toEqual([]);
    const { tracker } = mergeBackfill(jobTrackerSchema.parse({ status: "applied", archivedAt: "2026-12-24" }), { jobId: "x", interviews: [{ round: "recruiter", date: "2026-12-23", note: "", source: "recording" }], outcome: null } as unknown as Parameters<typeof mergeBackfill>[1]);
    expect(tracker.archivedAt).toBeNull();
  });
});
