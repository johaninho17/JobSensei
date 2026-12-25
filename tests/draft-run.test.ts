import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { compareWithSent, draftPrompt, formatBench, prepareBuilderHome, prepareDraftCopy, runDraft, wordsChanged, type Spawn } from "../electron/draft-run";

// Fictional demo workspace only (Alex Morgan). No real Agy runs: a fake process stands in for it.
const ROOT = join(__dirname, "..");
const DEMO = join(ROOT, "examples", "demo-workspace");
let dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true }))); dirs = []; });
async function temp(): Promise<string> { const dir = await mkdtemp(join(tmpdir(), "draft-run-")); dirs.push(dir); return dir; }

async function demoWorkspace(): Promise<{ workspace: string; jobId: string }> {
  const workspace = join(await temp(), "workspace");
  await cp(DEMO, workspace, { recursive: true });
  const [jobId] = await readdir(join(workspace, "jobs"));
  await mkdir(join(workspace, ".sensei", "npm-cache"), { recursive: true });
  await writeFile(join(workspace, ".sensei", "npm-cache", "big.bin"), "cache");
  await mkdir(join(workspace, "jobs", "northstar-other-role"), { recursive: true });
  await writeFile(join(workspace, "jobs", "northstar-other-role", "original_jd.md"), "# Other role\n");
  await mkdir(join(workspace, "jobs", jobId, ".sensei"), { recursive: true });
  await writeFile(join(workspace, "jobs", jobId, ".sensei", "tracker.json"), JSON.stringify({ status: "applied" }));
  await writeFile(join(workspace, "jobs", jobId, ".sensei", "posting.json"), JSON.stringify({ company: "Parcelwren", title: "Carrier Integrations Engineer" }));
  return { workspace, jobId };
}

/** A fake `agy -p` that writes a draft and a validation report into the copy, then prints Agy's JSON result. */
function fakeAgy(result: { code: number; stdout: string; write?: (cwd: string) => Promise<void> }): { spawnFn: Spawn; calls: { args: string[]; cwd: string; env: NodeJS.ProcessEnv }[] } {
  const calls: { args: string[]; cwd: string; env: NodeJS.ProcessEnv }[] = [];
  const spawnFn = ((_: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }) => {
    calls.push({ args, cwd: options.cwd, env: options.env });
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
    void (async () => {
      await result.write?.(options.cwd);
      child.stdout.write(result.stdout);
      child.emit("close", result.code);
    })();
    return child;
  }) as unknown as Spawn;
  return { spawnFn, calls };
}

describe("redraft and agy:bench runner", () => {
  it("copies only the named job, trimmed to its posting, with the current Agy runtime and without caches", async () => {
    const { workspace, jobId } = await demoWorkspace();
    const copy = join(await temp(), "copy");
    await prepareDraftCopy(workspace, jobId, copy);
    expect(await readdir(join(copy, "jobs"))).toEqual([jobId]);
    const kept = await readdir(join(copy, "jobs", jobId));
    expect(kept).toContain("original_jd.md");
    expect(kept.filter((name) => name.endsWith(".md") && name !== "original_jd.md")).toEqual([]);
    expect(existsSync(join(copy, "jobs", jobId, ".sensei", "tracker.json"))).toBe(false);
    expect(existsSync(join(copy, "jobs", jobId, ".sensei", "posting.json"))).toBe(true);
    expect(existsSync(join(copy, ".sensei", "npm-cache"))).toBe(false);
    expect(existsSync(join(copy, "AGENTS.md"))).toBe(true);
    // The user's workspace is untouched.
    expect(existsSync(join(workspace, "jobs", jobId, "cover_letter.md"))).toBe(true);
    expect(existsSync(join(workspace, "AGENTS.md"))).toBe(false);
  });

  it("points a copied context manifest at the copy, keeping the chosen files (#509)", async () => {
    const { workspace, jobId } = await demoWorkspace();
    await mkdir(join(workspace, ".sensei"), { recursive: true });
    await writeFile(join(workspace, ".sensei", "active-context.json"), JSON.stringify({ workspacePath: workspace, baseResumePath: "resumes/base.md", files: ["context/a.md"] }));
    const copy = join(await temp(), "copy");
    await prepareDraftCopy(workspace, jobId, copy);
    const manifest = JSON.parse(await readFile(join(copy, ".sensei", "active-context.json"), "utf8"));
    expect(manifest).toEqual({ workspacePath: resolve(copy), baseResumePath: "resumes/base.md", files: ["context/a.md"] });
    expect(JSON.parse(await readFile(join(workspace, ".sensei", "active-context.json"), "utf8")).workspacePath).toBe(workspace);
  });

  it("asks for the draft the way the app's Draft application action does", () => {
    expect(draftPrompt("parcelwren-integrations", "Parcelwren", "Carrier Integrations Engineer")).toBe("Draft the application for Parcelwren Carrier Integrations Engineer (job: parcelwren-integrations)");
    expect(draftPrompt("parcelwren-integrations", null, null)).toBe("Draft the application for parcelwren-integrations (job: parcelwren-integrations)");
  });

  it("prepares its own Agy home under the builder folder, never the app's", async () => {
    const { workspace, jobId } = await demoWorkspace();
    const copy = join(await temp(), "copy");
    await prepareDraftCopy(workspace, jobId, copy);
    const builder = await temp();
    const home = await prepareBuilderHome(builder, copy, ROOT);
    expect(home.startsWith(builder)).toBe(true);
    expect(existsSync(join(home, "bin", process.platform === "win32" ? "sensei.cmd" : "sensei"))).toBe(true);
  });

  it("runs one draft in the copy and reads its time, tokens, verdict, and new files", async () => {
    const { workspace, jobId } = await demoWorkspace();
    const copy = join(await temp(), "copy");
    await prepareDraftCopy(workspace, jobId, copy);
    const { spawnFn, calls } = fakeAgy({
      code: 0,
      stdout: JSON.stringify({ status: "success", response: "done", usage: { input_tokens: 10, output_tokens: 5, thinking_tokens: 40, total_tokens: 55 }, duration_seconds: 12.4567 }),
      write: async (cwd) => {
        await writeFile(join(cwd, "jobs", jobId, "cover_letter.md"), "A new letter.");
        await writeFile(join(cwd, "jobs", jobId, ".sensei", "validation_report.json"), JSON.stringify({ status: "passed", fitScore: 3.9, gateStatus: "accepted", ats: { status: "passed" }, settingsScore: { score: 4, band: "good" }, issues: [{ code: "A" }, { code: "B" }] }));
      },
    });
    const run = await runDraft({ agyPath: "agy", agyHome: "/builder/agy-home", copy, jobId, model: "model-a", spawnFn });
    expect(calls[0].cwd).toBe(copy);
    expect(calls[0].env.HOME).toBe("/builder/agy-home");
    expect(calls[0].args).toEqual(expect.arrayContaining(["-p", "--model", "model-a", "--output-format", "json"]));
    expect(calls[0].args).not.toContain("--sandbox");
    expect(run).toMatchObject({ status: "ok", seconds: 12.5, usage: { thinkingTokens: 40, totalTokens: 55 }, verdict: { status: "passed", fitScore: 3.9, ats: "passed", settingsScore: 4, issues: 2 } });
    expect(run.files).toEqual(expect.arrayContaining(["cover_letter.md", ".sensei/validation_report.json"]));
    expect(formatBench([run])).toMatch(/model-a\s+ok\s+12\.5\s+40\s+55\s+passed, fit 3\.9, 2 issues/);
  });

  it("marks a quota notice so the caller stops", async () => {
    const { workspace, jobId } = await demoWorkspace();
    const copy = join(await temp(), "copy");
    await prepareDraftCopy(workspace, jobId, copy);
    const { spawnFn } = fakeAgy({ code: 1, stdout: JSON.stringify({ status: "error", error: "RESOURCE_EXHAUSTED: quota exceeded" }) });
    const run = await runDraft({ agyPath: "agy", agyHome: "/h", copy, jobId, model: null, spawnFn });
    expect(run.status).toBe("quota");
    expect(run.verdict).toBeNull();
  });

  it("compares the redraft with what was sent", async () => {
    const sent = await temp();
    const redraft = await temp();
    await writeFile(join(sent, "Alex_Morgan_Northstar_Resume.md"), "Built onboarding tooling for partner banks");
    await writeFile(join(redraft, "Alex_Morgan_Northstar_Resume.md"), "Built onboarding tooling for partner fintechs");
    await writeFile(join(sent, "cover_letter.md"), "Dear team");
    await writeFile(join(redraft, "cover_letter.md"), "Dear team");
    const row = await compareWithSent(sent, redraft, "northstar");
    expect(row).toMatchObject({ resumeChanged: 17, letterChanged: 0, sent: null, redraft: null });
  });

  it("counts changed wording by words kept", () => {
    expect(wordsChanged("one two three four", "one two three four")).toBe(0);
    expect(wordsChanged("one two three four", "four three two one")).toBe(0);
    expect(wordsChanged("one two three four", "one two")).toBe(50);
    expect(wordsChanged("", "")).toBe(0);
  });

  it("keeps every builder tool out of the pipeline commands Agy is given", async () => {
    const scripts = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8")).scripts as Record<string, string>;
    for (const name of ["posting:check", "redraft", "agy:bench"]) {
      expect(scripts[name]).toMatch(/node scripts\/[\w-]+\.mjs$/);
      expect(/\bnode (dist-electron\/electron\/[\w.-]+\.js)\s*$/.test(scripts[name])).toBe(false);
    }
  });
});
