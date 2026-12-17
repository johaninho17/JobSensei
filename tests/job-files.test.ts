import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { addJobFiles } from "../electron/job-files";

let root = "";
afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); });

describe("adding files to a job (#548)", () => {
  it("copies files into the job's files folder and skips duplicates", async () => {
    root = await mkdtemp(join(tmpdir(), "job-files-"));
    await mkdir(join(root, "jobs", "northwind-support"), { recursive: true });
    const source = join(root, "offer-notes.md");
    await writeFile(source, "# Offer call\nFictional notes.");
    const first = await addJobFiles(root, "northwind-support", [source]);
    expect(first.added).toEqual(["jobs/northwind-support/files/offer-notes.md"]);
    const again = await addJobFiles(root, "northwind-support", [source]);
    expect(again.skipped[0]?.reason).toMatch(/already added/);
    expect(await readdir(join(root, "jobs", "northwind-support", "files"))).toEqual(["offer-notes.md"]);
  });
  it("refuses a bad or missing job", async () => {
    root = await mkdtemp(join(tmpdir(), "job-files-"));
    await expect(addJobFiles(root, "../escape", [])).rejects.toThrow(/invalid/);
    await expect(addJobFiles(root, "no-such-job", [])).rejects.toThrow(/no longer exists/);
  });
});
