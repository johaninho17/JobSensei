import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { compareReadings, currentReadings, formatCheck, savedFile, savedReadings } from "../electron/posting-check";
import { buildPostingRecord, POSTING_RECORD_FILE } from "../electron/posting-record";

// The fictional demo workspace (Alex Morgan) stands in for a real one.
const DEMO = join(__dirname, "..", "examples", "demo-workspace");
let dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true }))); dirs = []; });

async function demoCopy(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "posting-check-"));
  dirs.push(dir);
  await cp(join(DEMO, "jobs"), join(dir, "jobs"), { recursive: true });
  return dir;
}

async function listing(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    const path = join(entry.parentPath, entry.name);
    out.push(`${path}:${entry.isFile() ? (await stat(path)).mtimeMs : "dir"}`);
  }
  return out.sort();
}

describe("posting:check", () => {
  it("reads every demo posting and changes nothing in the workspace", async () => {
    const workspace = await demoCopy();
    const before = await listing(workspace);
    const now = await currentReadings(workspace);
    await savedReadings(workspace);
    expect(Object.keys(now).length).toBeGreaterThan(0);
    expect(await listing(workspace)).toEqual(before);
  });

  it("reports nothing changed when the saved record is the current reading", async () => {
    const workspace = await demoCopy();
    const [jobId] = await readdir(join(workspace, "jobs"));
    const posting = await readFile(join(workspace, "jobs", jobId, "original_jd.md"), "utf8");
    await mkdir(join(workspace, "jobs", jobId, ".sensei"), { recursive: true });
    await writeFile(join(workspace, "jobs", jobId, POSTING_RECORD_FILE), JSON.stringify(buildPostingRecord(posting)));
    const check = compareReadings(await savedReadings(workspace), await currentReadings(workspace));
    expect(check.changes.filter((change) => change.jobId === jobId)).toEqual([]);
    expect(check.unmatched).not.toContain(jobId);
  });

  it("shows a reader change between a saved file and now, by job and field", async () => {
    const workspace = await demoCopy();
    const now = await currentReadings(workspace);
    const [jobId] = Object.keys(now);
    const saved = savedFile(now);
    // An older reader that took the company as the title and read four more requirements.
    const earlier = { ...saved.postings, [jobId]: { ...now[jobId], title: now[jobId].company, requirements: now[jobId].requirements + 4 } };
    const check = compareReadings(earlier, now);
    expect(check.changes).toEqual([
      { jobId, field: "title", before: now[jobId].company, after: now[jobId].title },
      { jobId, field: "requirements", before: now[jobId].requirements + 4, after: now[jobId].requirements },
    ]);
    const report = formatCheck(check, "before.json");
    expect(report).toContain(jobId);
    expect(report).toMatch(/1 changed/);
  });

  it("counts postings with no requirements or duties read", () => {
    const reading = { title: "Solutions Consultant", company: "Northstar Labs", location: null, requirements: 0, duties: 3 };
    const check = compareReadings({}, { "northstar-solutions-consultant": reading });
    expect(check.unmatched).toEqual(["northstar-solutions-consultant"]);
    expect(check.noRequirements).toEqual(["northstar-solutions-consultant"]);
    expect(check.noDuties).toEqual([]);
  });

  it("is a builder tool, never one of the pipeline commands Agy is given", async () => {
    const scripts = JSON.parse(await readFile(join(__dirname, "..", "package.json"), "utf8")).scripts as Record<string, string>;
    expect(scripts["posting:check"]).toMatch(/node scripts\/posting-check\.mjs$/);
    // The rule write-pipeline-scripts.mjs uses to pick the commands Agy gets.
    expect(/\bnode (dist-electron\/electron\/[\w.-]+\.js)\s*$/.test(scripts["posting:check"])).toBe(false);
  });
});
