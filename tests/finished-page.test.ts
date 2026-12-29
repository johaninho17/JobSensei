// The finished page on a job (#799) comes from the code that makes the PDF, and looking at it changes nothing. Fictional people only.
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { exportMarkdownPdf, previewPdf } from "../electron/pdf-export";
import { pagesTooLong } from "../src/renderer/two-texts";
import { listFolds, pageFolds } from "../src/renderer/shell-layout";

const printed = vi.hoisted(() => ({ pages: 1, html: [] as string[] }));
/** A PDF of blank pages, enough to count them. */
const blankPdf = (pages: number) => {
  const kids = Array.from({ length: pages }, (_, index) => `${index + 3} 0 R`).join(" ");
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`, ...Array.from({ length: pages }, () => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>")];
  return Buffer.from(`%PDF-1.4\n${objects.map((body, index) => `${index + 1} 0 obj\n${body}\nendobj\n`).join("")}trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\n%%EOF`);
};
vi.mock("electron", () => ({ BrowserWindow: class {
  webContents = { printToPDF: async () => blankPdf(printed.pages) };
  loadURL = async (url: string) => { printed.html.push(url); };
  destroy = () => undefined;
} }));

let root = "";
const letter = "jobs/northwind/cover_letter.md";
const files = async () => (await readdir(root, { recursive: true })).sort();
beforeEach(async () => {
  printed.pages = 1;
  printed.html = [];
  root = await mkdtemp(join(tmpdir(), "sensei-finished-page-"));
  await mkdir(join(root, "jobs", "northwind"), { recursive: true });
  await writeFile(join(root, letter), "Dear team,\n\nI fix things.\n\nAlex Morgan");
});

it("is drawn from the same page as the PDF, and saves nothing", async () => {
  const before = await files();
  const page = await previewPdf(root, letter);
  expect(page).toMatchObject({ pages: 1, tooLong: false, allowedPages: 1 });
  expect(page.dataUrl.startsWith("data:application/pdf;base64,")).toBe(true);
  expect(await files()).toEqual(before);
  await exportMarkdownPdf(root, letter);
  expect(printed.html[1]).toBe(printed.html[0]);
  expect(await files()).not.toEqual(before);
});

it("shows a document that is too long and says so, though its PDF is refused", async () => {
  printed.pages = 3;
  const page = await previewPdf(root, letter);
  expect(page).toMatchObject({ pages: 3, tooLong: true, allowedPages: 1 });
  expect(pagesTooLong("letter", page)).toBe("The letter takes 3 pages and may take 1. Shorten it before you make the PDF.");
  await expect(exportMarkdownPdf(root, letter)).rejects.toThrow(/3 pages/);
});

it("gets the whole width before the requests shrink it (#805)", async () => {
  // 924: a 1440 window with the Agy panel open, where the list stayed beside a page at 70 %.
  expect(listFolds(924)).toBe(false);
  expect(pageFolds(924)).toBe(true);
  // 1361: the same window with the panel closed. The page is at full size, so nothing changes.
  expect(pageFolds(1361)).toBe(false);
  const source = (name: string) => readFile(join(__dirname, "..", "src", "renderer", name), "utf8");
  expect(await source("JobWorkspace.tsx")).toContain("page={onPage}");
  // Folded, the list stays mounted, so it comes back as it was.
  expect(await source("TwoTexts.tsx")).toContain("hidden={!listOn}");
});
