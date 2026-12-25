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
  return { view, learn: computeLearnings([...jobs, ...deleted]), names: [...jobs, ...deleted].map((job) => `${job.company}: ${job.title}`).sort() };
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

  it("knows a deleted application when its posting is added again, until it is forgotten", async () => {
    await listJobs(root);
    await expect(forgetApplication(root, "harbor")).rejects.toThrow("still in Jobs");
    await rm(join(root, "jobs", "harbor"), { recursive: true });
    const deleted = await listDeletedApplications(root);
    expect(findDuplicateJob(deleted.map(asJob), { company: "Harbor Foods", title: "Operations Lead" })?.job.id).toBe("harbor");
    await forgetApplication(root, "harbor");
    expect(await listDeletedApplications(root)).toEqual([]);
    expect((await saved()).map((entry) => entry.id)).toEqual(["northstar"]);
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
