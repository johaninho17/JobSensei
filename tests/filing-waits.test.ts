import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { draftRunning } from "../electron/run-status";

// #278: background filing never edits career records while a draft is running (it would stop the draft at finalize).
describe("filing waits for a running draft", () => {
  async function workspace(timing: Record<string, unknown>) {
    const root = await mkdtemp(join(tmpdir(), "sensei-filing-"));
    await mkdir(join(root, "jobs", "northwind-se", ".sensei"), { recursive: true });
    await writeFile(join(root, "jobs/northwind-se/.sensei/run_timing.json"), JSON.stringify(timing));
    await writeFile(join(root, "jobs/northwind-se/.sensei/job.json"), JSON.stringify({ company: "Northwind", title: "Solutions Engineer" }));
    return root;
  }
  const now = Date.parse("2026-12-01T12:00:00Z");

  it("sees a started, unfinished draft as running, and a finished or stale one as not", async () => {
    expect(await draftRunning(await workspace({ startedAt: "2026-12-01T11:58:00Z" }), now)).toBe(true);
    expect(await draftRunning(await workspace({ startedAt: "2026-12-01T11:58:00Z", finalizedAt: "2026-12-01T11:59:30Z" }), now)).toBe(false);
    expect(await draftRunning(await workspace({ startedAt: "2026-12-01T10:00:00Z" }), now)).toBe(false);
  });

  it("the filing run checks for a running draft before it writes", () => {
    const ipc = readFileSync("electron/profile-questions-ipc.ts", "utf8");
    expect(ipc.indexOf("if (await draftRunning(workspace)) { fileSoon(); return; }")).toBeGreaterThan(-1);
    expect(ipc.indexOf("await draftRunning(workspace)")).toBeLessThan(ipc.indexOf("fileAnswers(workspace"));
  });
});
