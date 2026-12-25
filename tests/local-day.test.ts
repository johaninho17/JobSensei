import { mkdtemp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { updateJobTracker } from "../electron/tracker";
import { formatJobDate } from "../src/renderer/app-shared";
import { mockFileBase } from "../src/shared/mock-interview";
import { backupName } from "../electron/pdf-file-actions";
import { localDay, parseDay } from "../src/shared/dates";
import { reachedInterview, undoMove } from "../src/shared/tracker";

const shown = (year: number, month: number, day: number) => new Date(year, month - 1, day)
  .toLocaleDateString(undefined, { month: "short", day: "numeric", year: year === new Date().getFullYear() ? undefined : "numeric" });

// One zone behind UTC and one ahead (#577). Each moment falls on a different UTC day than the local one.
describe.each([
  { zone: "America/New_York", evening: "2026-12-23T01:00:00Z" },
  { zone: "Pacific/Auckland", evening: "2026-12-21T20:00:00Z" },
])("calendar days in $zone", ({ zone, evening }) => {
  const before = process.env.TZ;
  beforeAll(() => { process.env.TZ = zone; });
  afterAll(() => { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; });

  it("shows a stored date as that same day", () => {
    expect(formatJobDate("2026-12-22")).toBe(shown(2026, 12, 22));
  });

  it("stamps the applied date with the user's local day", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-day-"));
    await mkdir(join(root, "jobs", "northstar-analyst"), { recursive: true });
    await writeFile(join(root, "jobs", "northstar-analyst", "original_jd.md"), "# Support Analyst\n");
    const tracker = await updateJobTracker(root, "northstar-analyst", { status: "applied" }, new Date(evening));
    expect(tracker.appliedAt).toBe("2026-12-22");
  });

  it("names a mock interview, a backup and an old answer by the user's day", () => {
    expect(mockFileBase("Northstar Labs", "01-recruiter-screen", evening)).toBe("mock-northstar-labs-recruiter-screen-2026-12-22");
    expect(backupName(null, new Date(evening))).toBe("JobSensei_backup_2026-12-22.zip");
    expect(localDay(parseDay("2026-12-22"))).toBe("2026-12-22");
  });
});

describe("dates the app stamps", () => {
  // The UTC day is tomorrow in the evening west of UTC. Only a job board's own posted date keeps the day it gave.
  it("come from src/shared/dates.ts, never from cutting a timestamp", async () => {
    const files = (await Promise.all(["src", "electron"].map(async (folder) => (await readdir(folder, { recursive: true })).map((name) => join(folder, name))))).flat().filter((name) => /\.tsx?$/.test(name));
    expect(files.length).toBeGreaterThan(100);
    const cut = /toISOString\(\)\.slice\(0, ?10\)|[a-z]At\??\.slice\(0, ?10\)/;
    const found: string[] = [];
    for (const name of files) for (const line of (await readFile(name, "utf8")).split("\n")) if (cut.test(line) && !/ats-feeds\.ts$/.test(name) && !line.includes("postedAt:")) found.push(`${name}: ${line.trim()}`);
    expect(found).toEqual([]);
  });

  it("never takes the UTC day for Archive", async () => {
    for (const file of ["JobsHome", "JobWorkspace"]) {
      expect(await readFile(join(process.cwd(), "src/renderer", `${file}.tsx`), "utf8")).not.toContain("toISOString().slice(0, 10)");
    }
  });
});

// Undo of a move to Applied puts the earlier date back (#577). Local times (no Z): on Windows the zone set above can
// still apply after it is removed.
describe("Undo of a status move", () => {
  const workspace = async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-undo-"));
    await mkdir(join(root, "jobs", "northstar-analyst"), { recursive: true });
    await writeFile(join(root, "jobs", "northstar-analyst", "original_jd.md"), "# Support Analyst\n");
    return (input: unknown, at = "2026-12-22T12:00:00") => updateJobTracker(root, "northstar-analyst", input, new Date(at));
  };
  const job = <T,>(tracker: T) => ({ tracker, hasApplicationMaterials: false, interviewRoundLabel: null, createdAt: "2026-12-01T12:00:00" });

  it("leaves no date on a job that had none, so a later application gets its own", async () => {
    const save = await workspace();
    const before = await save({ status: "saved" });
    const moved = await save({ status: "applied" });
    expect((await save(undoMove(job(before), moved))).appliedAt).toBeNull();
    expect((await save({ status: "applied" }, "2027-01-02T12:00:00")).appliedAt).toBe("2027-01-02");
  });

  it("puts back a date the user typed, and keeps one typed after the move", async () => {
    const save = await workspace();
    const before = await save({ status: "saved", appliedAt: "2026-11-30" });
    const moved = await save({ status: "applied", appliedAt: "2026-12-22" });
    expect((await save(undoMove(job(before), moved))).appliedAt).toBe("2026-11-30");
    const again = await save({ status: "applied", appliedAt: "2026-12-22" });
    const typed = await save({ appliedAt: "2026-12-05" });
    expect((await save(undoMove(job(before), again, typed))).appliedAt).toBe("2026-12-05");
  });

  it("does not stamp today when the job was Applied with no date", async () => {
    const save = await workspace();
    await save({ status: "applied" });
    const before = await save({ appliedAt: null });
    const moved = await save({ status: "offer" });
    expect((await save(undoMove(job(before), moved))).appliedAt).toBeNull();
  });

  it("leaves no trace of a mistaken Interviewing, and keeps a real one (#651)", async () => {
    const save = await workspace();
    const before = await save({ status: "applied", appliedAt: "2026-12-01" });
    const moved = await save({ status: "interviewing" });
    const undone = await save(undoMove(job(before), moved));
    expect(undone.status).toBe("applied");
    expect(undone.history).toEqual(before.history);
    expect(reachedInterview({ tracker: undone })).toBe(false);
    // Changed by hand later, not undone: it did reach interviews.
    await save({ status: "interviewing" });
    expect(reachedInterview({ tracker: await save({ status: "applied" }) })).toBe(true);
  });

  it("works on a job whose first change was the mistake", async () => {
    const save = await workspace();
    const moved = await save({ status: "interviewing" });
    const undone = await save(undoMove(job(null), moved));
    expect([undone.status, undone.history]).toEqual(["saved", []]);
  });
});
