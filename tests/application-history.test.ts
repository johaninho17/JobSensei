import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { forgetApplication, listDeletedApplications, listJobs } from "../electron/application-history";
import { updateJobTracker } from "../electron/tracker";
import { asJob } from "../src/shared/application-history";
import { findDuplicateJob } from "../src/shared/job-organize";
import { computeLearnings } from "../src/shared/learnings";
import { computeOverview } from "../src/shared/overview";

// Deleting a job must not forget the application (#648). Fictional companies only.
let root: string;
const file = () => join(root, ".sensei", "application-history.json");
const saved = async () => (JSON.parse(await readFile(file(), "utf8")) as { applications: Array<{ id: string }> }).applications;
async function addJob(id: string, company: string, tracker: Record<string, unknown> | null) {
  const folder = join(root, "jobs", id);
  await mkdir(join(folder, ".sensei"), { recursive: true });
  await writeFile(join(folder, ".sensei", "job.json"), JSON.stringify({ company, title: "Operations Lead" }));
  await writeFile(join(folder, "original_jd.md"), `# Operations Lead\n\nCompany: ${company}\nSource: https://jobs.example.com/${id}\n\nRun the daily operations of the team.\n`);
  if (tracker) await writeFile(join(folder, ".sensei", "tracker.json"), JSON.stringify(tracker));
}
const numbers = async () => {
  const jobs = await listJobs(root);
  const deleted = (await listDeletedApplications(root)).map(asJob);
  const { readyToSend, stale, ...view } = computeOverview(jobs, deleted, new Date(2026, 11, 24));
  const learn = computeLearnings([...jobs, ...deleted]);
  return { view, learn: { ...learn, reasons: learn.reasons.map(({ jobId, ...reason }) => reason) }, names: [...jobs, ...deleted].map((job) => `${job.company}: ${job.title}`).sort() };
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "sensei-history-"));
  await addJob("northstar", "Northstar Labs", { status: "rejected", appliedAt: "2026-11-03", notes: "Private note", history: [{ at: "2026-11-10T10:00:00Z", status: "interviewing" }], interviews: [{ round: "recruiter", date: "2026-11-10", note: "Private note" }], outcome: { result: "rejected", reason: "Wanted more years" } });
  await addJob("harbor", "Harbor Foods", { status: "applied", appliedAt: "2026-12-02" });
  await addJob("juniper", "Juniper Health", null);
});

describe("Applications are remembered (#648)", () => {
  it("fills itself from the jobs already there, without notes or jobs not applied to", async () => {
    await listJobs(root);
    expect((await saved()).map((entry) => entry.id)).toEqual(["harbor", "northstar"]);
    expect(await readFile(file(), "utf8")).not.toContain("Private note");
  });

  it("changes no number and loses no name when applied jobs are deleted", async () => {
    const before = await numbers();
    expect(before.view).toMatchObject({ applied: 2, interviewed: 1, active: 1 });
    // The folders go without the app being told, as when they are removed in Finder.
    await rm(join(root, "jobs", "northstar"), { recursive: true });
    await rm(join(root, "jobs", "harbor"), { recursive: true });
    expect(await numbers()).toEqual(before);
    expect((await listDeletedApplications(root)).map((entry) => entry.id)).toEqual(["harbor", "northstar"]);
  });

  it("counts a job once when it comes back from the Trash or its folder is renamed", async () => {
    const before = await numbers();
    const jobs = join(root, "jobs");
    await rename(join(jobs, "harbor"), join(root, "trash"));
    await listJobs(root);
    await rename(join(root, "trash"), join(jobs, "harbor"));
    expect(await listDeletedApplications(root)).toEqual([]);
    await rename(join(jobs, "harbor"), join(jobs, "harbor-old"));
    expect((await numbers()).view).toEqual(before.view);
    expect((await saved()).map((entry) => entry.id)).toEqual(["harbor-old", "northstar"]);
  });

  it("follows a status change and its Undo", async () => {
    await listJobs(root);
    await updateJobTracker(root, "juniper", { status: "applied" });
    await listJobs(root);
    expect((await saved()).map((entry) => entry.id)).toContain("juniper");
    await updateJobTracker(root, "juniper", { status: "saved", appliedAt: null });
    await listJobs(root);
    expect((await saved()).map((entry) => entry.id)).not.toContain("juniper");
  });

  it("says who set the status; one the app worked out follows its files until the job is deleted", async () => {
    const pdfs = join(root, "jobs", "juniper", "pdfs");
    const inRecord = async () => ((await saved()) as Array<{ id: string; statusFrom: string }>).filter((entry) => entry.id !== "northstar").map((entry) => `${entry.id} ${entry.statusFrom}`);
    const make = async () => { await mkdir(pdfs, { recursive: true }); await writeFile(join(root, "jobs", "juniper", "cover_letter.md"), "Hello"); await writeFile(join(pdfs, "letter.pdf"), "x"); };
    await make();
    await listJobs(root);
    expect(await inRecord()).toEqual(["harbor user", "juniper app"]);
    await rm(pdfs, { recursive: true });
    await listJobs(root);
    expect(await inRecord()).toEqual(["harbor user"]);
    await make();
    await addJob("prepped", "Lakeside Clinic", null);
    await mkdir(join(root, "jobs", "prepped", "interviews"), { recursive: true });
    await writeFile(join(root, "jobs", "prepped", "interviews", "interview.json"), JSON.stringify({ rounds: [{ id: "r1", label: "Recruiter" }], currentRoundId: "r1" }));
    const before = await numbers();
    for (const id of ["juniper", "prepped"]) await rm(join(root, "jobs", id), { recursive: true });
    expect(await inRecord()).toEqual(["harbor user", "juniper app", "prepped app"]);
    const after = await numbers();
    expect([after.view, after.names]).toEqual([before.view, before.names]);
  });

  it("knows a deleted application when its posting is added again, until it is forgotten", async () => {
    await listJobs(root);
    await rm(join(root, "jobs", "harbor"), { recursive: true });
    const deleted = await listDeletedApplications(root);
    expect(findDuplicateJob(deleted.map(asJob), { company: "Harbor Foods", title: "Operations Lead" })?.job.name).toBe("harbor");
    await forgetApplication(root, "harbor", deleted[0]!.deletedAt!);
    expect(await listDeletedApplications(root)).toEqual([]);
    expect((await saved()).map((entry) => entry.id)).toEqual(["northstar"]);
  });

  it("keeps the deleted application when its posting is added again in the same folder", async () => {
    const before = await numbers();
    await rm(join(root, "jobs", "harbor"), { recursive: true });
    await listJobs(root);
    // Added again: the new job gets the old folder's name and is not applied to yet.
    await addJob("harbor", "Harbor Foods", null);
    expect((await numbers()).view).toEqual(before.view);
    expect((await listDeletedApplications(root)).map((entry) => entry.id)).toEqual(["harbor"]);
    // Applied to again on another day: two applications. Undo takes back only the new one.
    await updateJobTracker(root, "harbor", { status: "applied", appliedAt: "2026-12-20" });
    expect((await numbers()).view.applied).toBe(before.view.applied + 1);
    await updateJobTracker(root, "harbor", { status: "saved", appliedAt: null });
    expect((await numbers()).view).toEqual(before.view);
    await updateJobTracker(root, "harbor", { status: "applied", appliedAt: "2026-12-20" });
    await listJobs(root);
    await rm(join(root, "jobs", "harbor"), { recursive: true });
    const both = await listDeletedApplications(root);
    expect(both.map((entry) => entry.tracker!.appliedAt).sort()).toEqual(["2026-12-02", "2026-12-20"]);
    await forgetApplication(root, "harbor", both.find((entry) => entry.tracker!.appliedAt === "2026-12-20")!.deletedAt!);
    expect((await numbers()).view).toEqual(before.view);
  });

  it("counts a job restored as a copy once, and once more after it is deleted again", async () => {
    const before = await numbers();
    for (let round = 0; round < 2; round++) {
      await rm(join(root, "jobs", "harbor"), { recursive: true });
      expect((await numbers()).view).toEqual(before.view);
      await addJob("harbor", "Harbor Foods", { status: "applied", appliedAt: "2026-12-02" });
      expect(await listDeletedApplications(root)).toEqual([]);
      expect((await numbers()).view).toEqual(before.view);
    }
    await rm(join(root, "jobs", "harbor"), { recursive: true });
    expect((await listDeletedApplications(root)).length).toBe(1);
  });

  it("keeps the good entries when one can't be read", async () => {
    await listJobs(root);
    await rm(join(root, "jobs", "harbor"), { recursive: true });
    await listJobs(root);
    await writeFile(file(), JSON.stringify({ applications: [...await saved(), { id: "odd" }] }));
    expect((await listDeletedApplications(root)).map((entry) => entry.id)).toEqual(["harbor"]);
    expect((await listDeletedApplications(root)).map((entry) => entry.id)).toEqual(["harbor"]);
  });

  it("keeps a record it can't read instead of writing over it", async () => {
    await listJobs(root);
    await writeFile(file(), "{ broken");
    await listJobs(root);
    expect((await saved()).length).toBe(2);
    const kept = (await readdir(join(root, ".sensei"))).find((name) => name.includes("unreadable"))!;
    expect(await readFile(join(root, ".sensei", kept), "utf8")).toBe("{ broken");
  });
});
