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

const all = async (dir: string): Promise<Record<string, string>> => Object.fromEntries(await Promise.all((await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []))
  .filter((entry) => entry.isFile()).map(async (entry) => { const path = join(entry.parentPath, entry.name); return [path.slice(dir.length + 1).replaceAll("\\", "/"), await readFile(path, "utf8")]; })));

describe("the demo never deletes or overwrites a file (#702)", () => {
  const own = {
    "resumes/Mine.docx": "word", "resumes/Mine.pdf": "pdf", "context/broad/notes.txt": "notes", "career/broad/old.md": "tidy layout", "interviews/one.txt": "said",
    "archive/x.md": "x", "loose.txt": "loose", "candidates/robin/note.md": "r", ".sensei/state.json": "{}",
    // The demo's own files, edited, and a profile that can't be read.
    "resumes/Alex_Morgan_Resume.md": "edited by me", "profile/candidate.json": "{ broken",
  };
  it("seeding stops at a folder with anything in it", async () => {
    for (const [path, text] of Object.entries(own)) {
      const root = await folder({ [path]: text });
      expect([path, run(root)]).toEqual([path, 1]);
      expect(await all(join(root, "data"))).toEqual({ [path]: text });
    }
  });
  it("a reset puts everything aside, and starts the demo", async () => {
    const root = await folder(own);
    expect(run(root, "--clean")).toBe(0);
    const [aside] = await readdir(join(root, "data-backups"));
    expect(await all(join(root, "data-backups", aside!))).toEqual(own);
    expect(await all(join(root, "data"))).toEqual(await all(resolve("examples/demo-workspace")));
    await writeFile(join(root, "data", "resumes", "Alex_Morgan_Resume.md"), "again");
    expect(run(root, "--clean")).toBe(0);
    const saved = await Promise.all((await readdir(join(root, "data-backups"))).map((name) => readFile(join(root, "data-backups", name, "resumes", "Alex_Morgan_Resume.md"), "utf8")));
    expect(saved.sort()).toEqual(["again", "edited by me"]);
  });
  it("someone else's workspace stays where it is", async () => {
    const files = { "profile/candidate.json": JSON.stringify({ identity: { fullName: "Robin Vale" } }), "resumes/Mine.pdf": "pdf" };
    const root = await folder(files);
    expect([run(root), run(root, "--clean")]).toEqual([1, 1]);
    expect(await all(join(root, "data"))).toEqual(files);
  });
  it("fills an empty or missing folder, and Git ignores what is put aside", async () => {
    const root = await folder();
    expect(run(root)).toBe(0);
    expect(await all(join(root, "data"))).toEqual(await all(resolve("examples/demo-workspace")));
    expect(await readFile(".gitignore", "utf8")).toMatch(/^data-backups\/$/m);
  });
});
