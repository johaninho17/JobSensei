import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INSTALL_PROBLEM, agyInstalling, installAgy, installCommand, installProblem } from "../electron/agy-install";
import { resolveAgyExecutable } from "../electron/terminal";

const root = join(__dirname, "..");

describe("Agy is never in our installers (#646)", () => {
  it("nothing packages, downloads or looks for a bundled Agy", async () => {
    const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    expect(pkg.build.extraResources.map((entry: { to: string }) => entry.to)).not.toContain("bin");
    // A removed step must not stay behind in another command (`dist` still ran pack:binaries).
    for (const [, name] of JSON.stringify(pkg.scripts).matchAll(/npm run ([\w:-]+)/g)) expect(Object.keys(pkg.scripts)).toContain(name);
    const scripts = await readdir(join(root, "scripts"));
    const read = (path: string) => readFile(join(root, path), "utf8");
    const texts = await Promise.all([read(".github/workflows/release.yml"), read("electron/terminal.ts"), ...scripts.map((name) => read(join("scripts", name)))]);
    for (const text of [JSON.stringify(pkg), ...texts]) expect(text).not.toMatch(/build-resources|bundled-binaries|cli-auto-updater/);
  });
});

describe("Google's installer", () => {
  it("is the command Google documents, on each system", () => {
    expect(installCommand("darwin").args.join(" ")).toContain("curl -fsSL https://antigravity.google/cli/install.sh | bash");
    expect(installCommand("win32").args.join(" ")).toContain("irm https://antigravity.google/cli/install.ps1 | iex");
  });
  it("tells no internet apart from an installer that stopped", () => {
    expect(installProblem(6, "")).toBe(INSTALL_PROBLEM.offline);
    expect(installProblem(1, "irm : The remote name could not be resolved: 'antigravity.google'")).toBe(INSTALL_PROBLEM.offline);
    expect(installProblem(1, "checksum mismatch")).toBe(INSTALL_PROBLEM.failed);
  });
});

// A stand-in curl hands bash a small script, so nothing is downloaded. Skipped where a shared Agy would be found.
describe.skipIf(process.platform === "win32" || ["/usr/local/bin/agy", "/opt/homebrew/bin/agy"].some((path) => existsSync(path)))("getting Agy on a computer without it", () => {
  let home: string;
  const curl = async (script: string) => { await writeFile(join(home, "tools", "curl"), `#!/bin/sh\n${script}\n`); await chmod(join(home, "tools", "curl"), 0o755); };
  beforeEach(async () => {
    home = await realpath(await mkdtemp(join(tmpdir(), "sensei-get-agy-")));
    await mkdir(join(home, "tools"));
    vi.stubEnv("HOME", home);
    vi.stubEnv("PATH", `${join(home, "tools")}:/usr/bin:/bin`);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(async () => { vi.unstubAllEnvs(); vi.restoreAllMocks(); await rm(home, { recursive: true, force: true }); });

  it("installs it once, however often it is asked", async () => {
    await curl(`echo x >> "$HOME/calls"; echo 'sleep 0.2; mkdir -p "$HOME/.local/bin"; echo hi > "$HOME/.local/bin/agy"'`);
    expect(resolveAgyExecutable()).toBeNull();
    const both = Promise.all([installAgy(), installAgy()]);
    expect(agyInstalling()).toBe(true);
    await both;
    expect(agyInstalling()).toBe(false);
    expect(resolveAgyExecutable()).toBe(join(home, ".local", "bin", "agy"));
    // An Agy that is already here is left alone.
    await installAgy();
    expect(await readFile(join(home, "calls"), "utf8")).toBe("x\n");
  });
  it("says so when there is no internet, and can be tried again", async () => {
    await curl("exit 6");
    await expect(installAgy()).rejects.toThrow(INSTALL_PROBLEM.offline);
    await expect(installAgy()).rejects.toThrow(INSTALL_PROBLEM.offline);
  });
  it("doesn't call an installer that ended without an Agy a success", async () => {
    await curl("echo 'exit 0'");
    await expect(installAgy()).rejects.toThrow(INSTALL_PROBLEM.failed);
  });
});
