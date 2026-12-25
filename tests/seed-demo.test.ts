import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The script works on ./data, so each case gets a folder of its own with a copy of the demo.
const script = resolve("scripts/seed-demo.mjs");
async function folder(files: Record<string, string> = {}): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "seed-demo-"));
  await cp(resolve("examples/demo-workspace"), join(root, "examples", "demo-workspace"), { recursive: true });
  for (const [path, text] of Object.entries(files)) { await mkdir(dirname(join(root, "data", path)), { recursive: true }); await writeFile(join(root, "data", path), text); }
  return root;
}
const run = (root: string, ...args: string[]) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" }).status;

describe("the demo never replaces someone's own files (#702)", () => {
  it.each(["resumes/Mine.docx", "resumes/Mine.pdf", "resumes/Mine.md", "context/broad/my-notes.txt", "context/structured/work.md", "jobs/acme-nurse/original_jd.md", "profile/story_bank.md"])("stops at %s", async (path) => {
    for (const args of [[], ["--clean"]]) {
      const root = await folder({ [path]: "my own" });
      expect(run(root, ...args)).toBe(1);
      expect(await readFile(join(root, "data", path), "utf8")).toBe("my own");
      expect(await readdir(join(root, "data"))).toEqual([path.split("/")[0]]);
    }
  });
  it("stops at another person's profile, and at a resume added to the demo", async () => {
    const other = await folder({ "profile/candidate.json": JSON.stringify({ identity: { fullName: "Robin Vale" } }) });
    expect(run(other, "--clean")).toBe(1);
    const mixed = await folder();
    expect(run(mixed)).toBe(0);
    await writeFile(join(mixed, "data", "resumes", "Mine.docx"), "my own");
    expect(run(mixed, "--clean")).toBe(1);
    expect(await readFile(join(mixed, "data", "resumes", "Mine.docx"), "utf8")).toBe("my own");
  });
  it("seeds an empty folder and resets the demo, with jobs added while trying it", async () => {
    const root = await folder();
    expect(run(root)).toBe(0);
    await mkdir(join(root, "data", "jobs", "tried"), { recursive: true });
    await writeFile(join(root, "data", "jobs", "tried", "original_jd.md"), "tried");
    expect(run(root, "--clean")).toBe(0);
    expect(await readdir(join(root, "data", "jobs"))).not.toContain("tried");
  });
});
