import { chmod, mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** How often a job was rated and a posting's text was read for its structure: the two slow parts of reading a job. */
const work = vi.hoisted(() => ({ rated: 0, postings: 0, onRate: null as null | (() => void) }));
vi.mock("../electron/fit-scoring", async (original) => {
  const real = await original<typeof import("../electron/fit-scoring")>();
  return { ...real, scoreEvaluation: (...args: Parameters<typeof real.scoreEvaluation>) => { work.rated += 1; work.onRate?.(); return real.scoreEvaluation(...args); } };
});
vi.mock("../src/shared/posting-reading", async (original) => {
  const real = await original<typeof import("../src/shared/posting-reading")>();
  return { ...real, postingReading: (...args: Parameters<typeof real.postingReading>) => { work.postings += 1; return real.postingReading(...args); } };
});

const CACHE = ".sensei/job-list-cache.json";
const pause = (ms = 60) => new Promise((done) => setTimeout(done, ms));

let root: string;
async function addJob(id: string, title: string): Promise<string> {
  const job = join(root, "jobs", id);
  await mkdir(join(job, ".sensei"), { recursive: true });
  await writeFile(join(job, ".sensei", "job.json"), JSON.stringify({ company: "Northstar Labs", title }));
  await writeFile(join(job, "original_jd.md"), `# ${title}\n\nCompany: Northstar Labs\n\n## Requirements\n\n- 3+ years with Python\n`);
  await writeFile(join(job, "evaluation.md"), "# Evaluation: Northstar Labs\n\nOverall score: 4.1/5\n");
  return job;
}

/** The app started again: no memory of the last run. */
async function start(): Promise<typeof import("../electron/job-folders")> {
  vi.resetModules();
  work.rated = 0;
  return import("../electron/job-folders");
}
/** One start; the job titles it shows and how many jobs it had to read. */
async function titlesAtStart(): Promise<{ titles: Array<string | null>; read: number }> {
  const jobs = await (await start()).listJobFolders(root);
  return { titles: jobs.map((job) => job.title).sort(), read: work.rated };
}

/** The saved cache with every title replaced and a matching checksum: if a start shows "From cache", it used the file. */
async function forgeCache(change: (saved: { code: string; jobs: Record<string, { summary: { title: string } }> }) => void = () => undefined): Promise<void> {
  const saved = JSON.parse(await readFile(join(root, CACHE), "utf8"));
  for (const job of Object.values(saved.jobs) as Array<{ summary: { title: string } }>) job.summary.title = "From cache";
  change(saved);
  saved.checksum = createHash("sha256").update(JSON.stringify(saved.jobs)).digest("hex");
  await writeFile(join(root, CACHE), JSON.stringify(saved));
}

beforeEach(async () => {
  work.onRate = null;
  root = await mkdtemp(join(tmpdir(), "sensei-list-cache-"));
  await addJob("alpha", "Solutions Engineer");
  await addJob("beta", "Support Engineer");
  await pause();
});
afterEach(async () => { await chmod(join(root, ".sensei"), 0o755).catch(() => undefined); await rm(root, { recursive: true, force: true }); });

describe("the job list at start (#729)", () => {
  it("reads each job once when several parts of the app ask at the same time", async () => {
    const { listJobFolders } = await start();
    const lists = await Promise.all([listJobFolders(root), listJobFolders(root), listJobFolders(root)]);
    expect(work.rated).toBe(2);
    expect(lists[1]).toEqual(lists[0]);
    expect(lists[2]).toEqual(lists[0]);
  });

  it("reads no job again at the next start, and shows the same list", async () => {
    const first = await (await start()).listJobFolders(root);
    const second = await (await start()).listJobFolders(root);
    expect(work.rated).toBe(0);
    expect(second).toEqual(first);
  });

  it("does not read a posting's text again when its saved record is current", async () => {
    await titlesAtStart();
    await rm(join(root, CACHE), { force: true });
    work.postings = 0;
    const jobs = await (await start()).listJobFolders(root);
    expect(jobs[0]?.role?.requiredCount).toBe(1);
    expect(work.postings).toBe(0);
  });

  it("shows changed, added, and deleted jobs at the next start", async () => {
    await titlesAtStart();
    await writeFile(join(root, "jobs", "alpha", ".sensei", "job.json"), JSON.stringify({ company: "Northstar Labs", title: "Sales Engineer" }));
    await addJob("gamma", "Data Engineer");
    await rm(join(root, "jobs", "beta"), { recursive: true });
    await pause();
    expect(await titlesAtStart()).toEqual({ titles: ["Data Engineer", "Sales Engineer"], read: 2 });
    expect(Object.keys(JSON.parse(await readFile(join(root, CACHE), "utf8")).jobs).sort()).toEqual(["alpha", "gamma"]);
  });

  it("sees a change that keeps the file's size and date, as a restored backup or a clock set back would", async () => {
    await titlesAtStart();
    const file = join(root, "jobs", "alpha", ".sensei", "job.json");
    const before = await stat(file);
    await writeFile(file, (await readFile(file, "utf8")).replace("Solutions", "Solution5"));
    await utimes(file, before.atime, before.mtime);
    expect((await titlesAtStart()).titles).toContain("Solution5 Engineer");
  });

  it("sees a PDF made again under the same name", async () => {
    const pdf = join(root, "jobs", "alpha", "pdfs", "Resume.pdf");
    await mkdir(join(root, "jobs", "alpha", "pdfs"));
    await writeFile(pdf, "one");
    await pause();
    await titlesAtStart();
    await writeFile(pdf, "two");
    const at = (await stat(pdf)).mtimeMs;
    const job = (await (await start()).listJobFolders(root)).find((item) => item.id === "alpha");
    expect(job?.pdfsAt).toBe(new Date(at).toISOString());
  });

  it("does not keep what it read when a file changes during the read", async () => {
    const { listJobFolders } = await start();
    const file = join(root, "jobs", "alpha", ".sensei", "job.json");
    const { writeFileSync } = await import("node:fs");
    work.onRate = () => { work.onRate = null; writeFileSync(file, JSON.stringify({ company: "Northstar Labs", title: "Changed meanwhile" })); };
    const during = listJobFolders(root);
    while (work.onRate) await pause(1);
    // Asked after the change, while the older read is still running or just done.
    expect((await listJobFolders(root)).map((job) => job.title)).toContain("Changed meanwhile");
    await during;
    expect((await listJobFolders(root)).map((job) => job.title)).toContain("Changed meanwhile");
    expect((await titlesAtStart()).titles).toContain("Changed meanwhile");
  });

  it("uses the saved list only for the same app code", async () => {
    await titlesAtStart();
    await forgeCache();
    expect(await titlesAtStart()).toEqual({ titles: ["From cache", "From cache"], read: 0 });
    await forgeCache((saved) => { saved.code = "another version"; });
    expect(await titlesAtStart()).toEqual({ titles: ["Solutions Engineer", "Support Engineer"], read: 2 });
  });

  it("knows another version by its code, whichever file changed", async () => {
    const { codeFingerprint } = await import("../electron/job-list-cache");
    const code = join(root, "code");
    await mkdir(join(code, "deeper"), { recursive: true });
    await writeFile(join(code, "fit-scoring.js"), "exports.credit = 1;");
    await writeFile(join(code, "deeper", "posting.js"), "exports.version = 1;");
    const first = await codeFingerprint([code]);
    expect(await codeFingerprint([code])).toBe(first);
    await writeFile(join(code, "deeper", "posting.js"), "exports.version = 2;");
    expect(await codeFingerprint([code])).not.toBe(first);
  });

  it("shows the full list with a damaged cache, and writes a good one again", async () => {
    await titlesAtStart();
    const good = await readFile(join(root, CACHE), "utf8");
    const all = { titles: ["Solutions Engineer", "Support Engineer"], read: 2 };
    for (const damaged of ["", "null", "[]", "{", good.slice(0, good.length / 2), good.replace("Solutions Engineer", "Wrong"), JSON.stringify({ ...JSON.parse(good), jobs: {} }), JSON.stringify({ ...JSON.parse(good), jobs: null })]) {
      await writeFile(join(root, CACHE), damaged);
      expect(await titlesAtStart()).toEqual(all);
    }
    expect(await titlesAtStart()).toEqual({ ...all, read: 0 });
  });

  it("shows the full list when the cache can't be written", async () => {
    // A folder where the file should be: neither readable nor replaceable, on every system.
    await mkdir(join(root, CACHE), { recursive: true });
    const all = { titles: ["Solutions Engineer", "Support Engineer"], read: 2 };
    expect(await titlesAtStart()).toEqual(all);
    expect(await titlesAtStart()).toEqual(all);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("does not keep a job whose file could not be read", async () => {
    const file = join(root, "jobs", "alpha", "evaluation.md");
    await chmod(file, 0o000);
    await pause();
    await titlesAtStart();
    expect(Object.keys(JSON.parse(await readFile(join(root, CACHE), "utf8")).jobs)).toEqual(["beta"]);
    await chmod(file, 0o644);
    await pause();
    expect((await (await start()).listJobFolders(root)).find((job) => job.id === "alpha")?.rating).toBe(4.1);
  });

  it("writes a posting or job record again when it was deleted or damaged", async () => {
    await titlesAtStart();
    const state = join(root, "jobs", "alpha", ".sensei");
    await rm(join(state, "job_record.json"));
    await writeFile(join(state, "posting.json"), "{ half");
    expect((await titlesAtStart()).titles).toEqual(["Solutions Engineer", "Support Engineer"]);
    expect(JSON.parse(await readFile(join(state, "job_record.json"), "utf8")).jobId).toBe("alpha");
    expect(JSON.parse(await readFile(join(state, "posting.json"), "utf8")).title).toBe("Solutions Engineer");
  });
});

describe("whether a file's stamp can be trusted", () => {
  const at = (ms: number, ns = 0n) => ({ text: "", changedNs: BigInt(ms) * 1_000_000n + ns });
  it("waits out the disk's own clock step, and never trusts a date in the future", async () => {
    const { settled } = await import("../electron/job-list-cache");
    const noon = Date.UTC(2026, 9, 1, 12);
    expect(settled([at(noon)], noon + 1_500)).toBe(false); // whole seconds: another change could look the same
    expect(settled([at(noon)], noon + 2_000)).toBe(true);
    expect(settled([at(noon, 123n)], noon + 5)).toBe(false);
    expect(settled([at(noon, 123n)], noon + 50)).toBe(true);
    expect(settled([at(noon, 123n)], noon - 60_000)).toBe(false);
    expect(settled([at(noon - 90_000), at(noon, 123n)], noon + 5)).toBe(false);
  });
});
