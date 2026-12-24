import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_JOB_SEARCH_SETTINGS } from "../src/shared/job-search";

// Nothing here may reach the computer's real schedules: the system commands are stubbed and HOME is a scratch folder.
const calls = vi.hoisted(() => [] as string[][]);
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  execFile: (command: string, args: string[], _options: unknown, done: (error: null, out: string, err: string) => void) => { calls.push([command, ...args]); done(null, "", ""); },
}));
const { ensureSchedule } = await import("../electron/search-schedule");

describe("a test run leaves no search schedule behind", () => {
  let home = "";
  beforeEach(async () => { calls.length = 0; home = await mkdtemp(join(tmpdir(), "sensei-home-")); vi.stubEnv("HOME", home); });
  afterEach(async () => { vi.unstubAllEnvs(); await rm(home, { recursive: true, force: true }); });

  const schedule = { ...DEFAULT_JOB_SEARCH_SETTINGS.schedule, enabled: true };
  const target = (userData: string) => ({ runtime: "/app/electron", runner: "/app/runner.js", workspace: "/work/data", userData });

  it("installs nothing for app data in the temporary folder", async () => {
    const result = await ensureSchedule(target(join(home, "user-data")), schedule);
    expect(result.changed).toBeNull();
    expect(await readdir(home)).toEqual([]);
    expect(calls.flat()).not.toContain("bootstrap");
    expect(calls.flat()).not.toContain("/Create");
  });

  it.runIf(process.platform === "darwin")("still installs one for the user's own app data", async () => {
    const result = await ensureSchedule(target("/Users/someone/Library/Application Support/jobsensei"), schedule);
    expect(result.changed).toBe("installed");
    expect(calls.flat()).toContain("bootstrap");
    expect(await readdir(join(home, "Library", "LaunchAgents"))).toHaveLength(1);
  });
});
