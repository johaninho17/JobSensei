// On Windows a file that another program has open for a moment can't be replaced (#770). Saves wait for it.
import { mkdtemp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolvePendingInterviewDoc } from "../electron/interviews/interview-render";
import { writeBinaryAtomic, writeJsonAtomic, writeTextAtomic } from "../electron/persistence";

const disk = vi.hoisted(() => ({ refusals: 0, code: "EPERM", tries: 0 }));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return { ...real, rename: async (from: string, to: string) => {
    disk.tries += 1;
    if (disk.refusals > 0) { disk.refusals -= 1; throw Object.assign(new Error(`${disk.code}: operation not permitted, rename`), { code: disk.code }); }
    return real.rename(from, to);
  } };
});
beforeEach(() => { disk.refusals = 0; disk.code = "EPERM"; disk.tries = 0; });

const writers: Array<[string, (path: string) => Promise<void>]> = [
  ["JSON", (path) => writeJsonAtomic(path, "new")], ["text", (path) => writeTextAtomic(path, '"new"\n')], ["binary", (path) => writeBinaryAtomic(path, Buffer.from('"new"\n'))],
];
async function oldFile() {
  const folder = await mkdtemp(join(tmpdir(), "sensei-save-"));
  const path = join(folder, "active-context.json");
  await writeFile(path, "old");
  return { folder, path };
}

describe("a save while another program has the file open", () => {
  it.each(writers)("%s: succeeds once the file is free again", async (_name, write) => {
    for (const code of ["EPERM", "EACCES", "EBUSY"]) {
      const { folder, path } = await oldFile();
      Object.assign(disk, { refusals: 3, code });
      await write(path);
      expect(await readFile(path, "utf8")).toBe('"new"\n');
      expect(await readdir(folder)).toEqual(["active-context.json"]);
    }
  });

  it.each(writers)("%s: one that keeps failing leaves the old file whole, no temporary file, and says so within two seconds", async (_name, write) => {
    const { folder, path } = await oldFile();
    disk.refusals = Infinity;
    const start = Date.now();
    await expect(write(path)).rejects.toMatchObject({ code: "EPERM" });
    expect(Date.now() - start).toBeLessThan(2500);
    expect(await readFile(path, "utf8")).toBe("old");
    expect(await readdir(folder)).toEqual(["active-context.json"]);
  });

  it("doesn't wait for a fault that waiting can't cure", async () => {
    const { folder, path } = await oldFile();
    Object.assign(disk, { refusals: Infinity, code: "ENOSPC" });
    await expect(writeTextAtomic(path, "new")).rejects.toMatchObject({ code: "ENOSPC" });
    expect(disk.tries).toBe(1);
    expect(await readdir(folder)).toEqual(["active-context.json"]);
  });

  it("an interview document replaced by its new version waits too", async () => {
    const { folder } = await oldFile();
    const job = join(folder, "jobs", "northwind", "interviews");
    await mkdir(job, { recursive: true });
    await writeFile(join(job, "company_research.md"), "old");
    const pending = join(job, ".sensei", "pending");
    await mkdir(pending, { recursive: true });
    await writeFile(join(pending, "company_research.md"), "new");
    disk.refusals = 2;
    await resolvePendingInterviewDoc(folder, "northwind", "company_research.md", "replace");
    expect(await readFile(join(job, "company_research.md"), "utf8")).toBe("new");
  });
});

it("every save that replaces a file goes through electron/persistence.ts", () => {
  const files = readdirSync("electron", { recursive: true }).map(String).filter((name) => name.endsWith(".ts"));
  const text = (name: string) => readFileSync(join("electron", name), "utf8");
  // These move files or folders to a new place; none of them replaces a file the app saves.
  const moves = ["agy-home.ts", "application-history.ts", "job-rename.ts", "layout-migration.ts", "tidy-files.ts"];
  expect(files.filter((name) => /import \{[^}]*\brename\b[^}]*\} from "node:fs\/promises"/.test(text(name))).sort()).toEqual([...moves, "persistence.ts"].sort());
  expect(files.filter((name) => /\.tmp\b[^"'`]*[`"']/.test(text(name)) && /(?:writeFile|createWriteStream)\(\w*temp/i.test(text(name)))).toEqual(["persistence.ts"]);
  expect(text("persistence.ts").match(/\brename\(/g)).toHaveLength(1);
});
