import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startsAgain } from "../scripts/drive-start.mjs";

const fault = (code: string) => `Sensei startup initialization error: Error: ${code}, copyfile\n`;
const first = { failed: true, stepRan: false, start: 1, log: fault("ENOTSUP") };

describe("npm run drive starting again (#655)", () => {
  it("starts again for the two known start errors, at most twice", () => {
    expect(startsAgain(first)).toBe(true);
    expect(startsAgain({ ...first, start: 2, log: fault("EISDIR") })).toBe(true);
    expect(startsAgain({ ...first, start: 3 })).toBe(false);
  });

  it("fails at once for any other error, after a step ran, or when nothing failed", () => {
    expect(startsAgain({ ...first, log: fault("EACCES") })).toBe(false);
    expect(startsAgain({ ...first, log: "" })).toBe(false);
    expect(startsAgain({ ...first, stepRan: true })).toBe(false);
    expect(startsAgain({ ...first, failed: false })).toBe(false);
  });
});

describe("driving an installed app (#748)", () => {
  it("never opens it, or takes a picture of the screen, outside GitHub's computers", () => {
    const env = { ...process.env, GITHUB_ACTIONS: "", DRIVE_INSTALLED: process.execPath };
    const drive = spawnSync(process.execPath, [resolve("scripts/drive-app.mjs"), "page Jobs"], { env, encoding: "utf8", timeout: 30_000 });
    expect(drive.status).toBe(2);
    expect(drive.stderr).toContain("only on GitHub's computers");
    const screen = spawnSync(process.execPath, [resolve("scripts/screen.mjs"), "never.png"], { env, encoding: "utf8", timeout: 30_000 });
    expect(screen.status).not.toBe(0);
    expect(screen.stderr).toContain("only on GitHub's computers");
  });
});

describe("npm run drive itself, on a start that fails (#655)", () => {
  let root = "";
  // The few built files the driver reads, made up in a folder of the test's own.
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "sensei-drive-test-"));
    const built = async (path: string, text: string) => { await mkdir(join(root, "dist-electron", path, ".."), { recursive: true }); await writeFile(join(root, "dist-electron", path), text); };
    await mkdir(join(root, "examples", "demo-workspace"), { recursive: true });
    await built("src/shared/edition.js", 'exports.EDITION_MARKER = ".sensei/edition.json"; exports.parseEdition = (value) => value || "app";');
    await built("src/shared/candidates.js", 'const any = { parse: (value) => value }; Object.assign(exports, { CANDIDATES_DIR: "candidates", RECRUITER_SETTINGS_PATH: ".sensei/recruiter.json", ROSTER_PATH: ".sensei/roster.json", candidateIdFor: () => "alex-demo", recruiterSettingsSchema: any, rosterSchema: any });');
    await built("electron/terminal.js", 'exports.resolveAgyExecutable = () => require("node:path").join(process.env.HOME, ".local", "bin", "agy");');
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  const error = (code: string) => `Sensei startup initialization error: Error: ${code}, open 'AGENTS.md'\n`;
  async function drive(edition: "" | "recruiter", starts: string[], step = "wait 1") {
    const count = join(root, "starts");
    await rm(count, { force: true });
    const env = { ...process.env, JOBSENSEI_EDITION: edition, NODE_OPTIONS: `--import ${pathToFileURL(resolve("tests/drive-fake.mjs")).href}`, FAKE_COUNT: count, FAKE_STARTS: JSON.stringify(starts), DRIVE_WORKSPACE: "", DRIVE_START: "" };
    const run = spawnSync(process.execPath, [resolve("scripts/drive-app.mjs"), "--out", join(root, "out"), step], { cwd: root, env, encoding: "utf8", timeout: 30_000 });
    return { code: run.status, text: `${run.stdout}${run.stderr}`, starts: (await readFile(count, "utf8")).length, steps: run.stdout.match(/^> /gm)?.length ?? 0 };
  }

  for (const edition of ["", "recruiter"] as const) describe(edition || "the app", () => {
    it("starts again and runs the steps once", async () => {
      const run = await drive(edition, [error("ENOTSUP")]);
      expect(run, run.text).toMatchObject({ code: 0, starts: 2, steps: 1 });
      expect(run.text).toContain("Starting it again, 2 of 3");
    });
    it("gives up after two new starts and runs no step", async () => {
      const run = await drive(edition, [error("EISDIR"), error("EISDIR"), error("EISDIR")]);
      expect(run, run.text).toMatchObject({ code: 1, starts: 3, steps: 0 });
    });
    it("fails at once on another start error, and never starts again after a step", async () => {
      const other = await drive(edition, [error("EACCES")]);
      expect(other, other.text).toMatchObject({ code: 1, starts: 1, steps: 0 });
      const stepped = await drive(edition, [], "no-such-step");
      expect(stepped, stepped.text).toMatchObject({ code: 1, starts: 1, steps: 1 });
    });
  });
});
