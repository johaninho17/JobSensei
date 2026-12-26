// A job counts as applied once every PDF asked for is on the disk, never after the first of two (#771). Fictional people only.
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { listJobFolders } from "../electron/job-folders";
import { savePdfSet, withinTime } from "../electron/pdf-set";
import { effectiveStatus } from "../src/shared/tracker";

const disk = vi.hoisted(() => ({ before: null as null | ((to: string) => Promise<void>) }));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return { ...real, rename: async (from: string, to: string) => { if (/\.pdf$/.test(to)) await disk.before?.(to); return real.rename(from, to); } };
});
let root = "";
let pdfs = "";
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "sensei-pdf-set-"));
  pdfs = join(root, "jobs", "northwind", "pdfs");
  await mkdir(pdfs, { recursive: true });
  await writeFile(join(root, "jobs", "northwind", "Alex_Morgan_Northwind_Resume.md"), "# Alex Morgan");
  await writeFile(join(root, "jobs", "northwind", "cover_letter.md"), "Hello");
});
afterEach(() => { disk.before = null; });

const status = async () => effectiveStatus((await listJobFolders(root))[0]!);
const both = () => ["Alex_Morgan_Resume.pdf", "cover_letter.pdf"].map((name) => ({ path: join(pdfs, name), data: Buffer.from("new"), readAt: new Date() }));

it("the job stays as it was until the last PDF is written", async () => {
  const seen: string[] = [];
  disk.before = async () => { seen.push(await status()); };
  await savePdfSet(both());
  expect(seen).toEqual(["saved", "saved"]);
  expect(await status()).toBe("applied");
  expect((await readdir(pdfs)).sort()).toEqual(["Alex_Morgan_Resume.pdf", "cover_letter.pdf"]);
});

it("a letter that can't be saved leaves no new PDF, no temporary file, and the job as it was", async () => {
  disk.before = async (to) => { if (to.endsWith("cover_letter.pdf")) throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); };
  await expect(savePdfSet(both())).rejects.toThrow("ENOSPC");
  expect(await readdir(pdfs)).toEqual([]);
  expect(await status()).toBe("saved");
});

it("an old job with only a resume PDF stays applied, also while a PDF is made again", async () => {
  await writeFile(join(pdfs, "Alex_Morgan_Resume.pdf"), "old");
  expect(await status()).toBe("applied");
  const seen: string[] = [];
  disk.before = async () => { seen.push(await status()); };
  await savePdfSet(both().slice(0, 1));
  expect(seen).toEqual(["applied"]);
  expect(await readFile(join(pdfs, "Alex_Morgan_Resume.pdf"), "utf8")).toBe("new");
});

it("what a closed app left behind goes with the next PDF", async () => {
  await writeFile(join(pdfs, "Alex_Morgan_Resume.pdf"), "old");
  await writeFile(join(pdfs, "cover_letter.pdf.tmp-set-1"), "half");
  expect(await status()).toBe("saved");
  await savePdfSet(both().slice(0, 1));
  expect(await readdir(pdfs)).toEqual(["Alex_Morgan_Resume.pdf"]);
  expect(await status()).toBe("applied");
});

it("a PDF that never finishes ends in words, not in silence", async () => {
  await expect(withinTime(new Promise(() => undefined), 20, "The cover letter took too long.")).rejects.toThrow("The cover letter took too long.");
  expect(await withinTime(Promise.resolve("done"), 1000, "late")).toBe("done");
});
