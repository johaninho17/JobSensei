import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { documentMarkdown, pdfLines } from "../electron/document-text";
import { STAGED_JDS_DIR } from "../electron/jd-fetch";
import { stagePostingFile } from "../electron/posting-file";
import { readingSections } from "../electron/posting-record";

// Adding a job from a posting file (#507). Fictional postings only (Northstar Labs).

/** A one-page PDF whose lines sit where `lines` puts them (text, font size, baseline). */
function pdf(lines: [string, number, number][]): Buffer {
  const stream = lines.map(([text, size, y]) => `BT /F1 ${size} Tf 72 ${y} Td (${text.replace(/[()\\]/g, "\\$&")}) Tj ET`).join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => { offsets.push(body.length); body += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

const page: [string, number, number][] = [
  ["Solutions Engineer", 20, 740],
  ["Northstar Labs, Austin, TX", 10, 716],
  ["What you will do", 14, 680],
  ["- Run discovery calls with customer teams", 10, 662],
  ["- Build demos on the Northstar platform", 10, 648],
  ["What we look for", 14, 612],
  ["- 3+ years in a customer-facing technical role", 10, 594],
  ["- Working knowledge of REST APIs and SQL", 10, 580],
  ["About Northstar Labs", 14, 544],
  ["Northstar Labs builds route planning software for regional freight carriers and their dispatch teams.", 10, 526],
];

describe("a posting from a file", () => {
  it("rebuilds a PDF's headings, lists and paragraphs from where the text sits", async () => {
    const text = (await documentMarkdown("posting.pdf", pdf(page)))!;
    expect(text.split("\n")).toEqual(expect.arrayContaining(["## Solutions Engineer", "## What you will do", "- Run discovery calls with customer teams", "## About Northstar Labs"]));
    const sections = readingSections(text);
    expect(sections.find((section) => section.kind === "responsibilities")!.blocks).toEqual([{ type: "list", items: ["Run discovery calls with customer teams", "Build demos on the Northstar platform"] }]);
    expect(sections.find((section) => section.kind === "requirements")!.items).toBe(2);
  });

  it("joins runs on one line into words by their spacing", () => {
    const run = (str: string, x: number) => ({ str, x, y: 700, size: 10, width: str.length * 5 });
    expect(pdfLines([[run("Solu", 72), run("tions", 92), run("Engineer", 120)]])).toBe("Solutions Engineer");
  });

  it("stages a posting file like a paste, naming the file as its source", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-file-"));
    const file = join(root, "northstar-posting.pdf");
    await writeFile(file, pdf([...page, ...Array.from({ length: 6 }, (_, index): [string, number, number] => [`Northstar Labs serves carriers across the region with planning tools, item ${index + 1}.`, 10, 500 - index * 14])]));
    const meta = await stagePostingFile(root, file, "paste-file001");
    expect(meta).toMatchObject({ title: "Solutions Engineer", url: "file: northstar-posting.pdf" });
    expect(await readFile(join(root, STAGED_JDS_DIR, "paste-file001.md"), "utf8")).toContain("- Build demos on the Northstar platform");
  });

  it("refuses a type it can't read and a file with no text", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-file-"));
    await writeFile(join(root, "photo.png"), "x");
    await expect(stagePostingFile(root, join(root, "photo.png"), "paste-file002")).rejects.toThrow(/PDF, Word/);
    await writeFile(join(root, "empty.txt"), "   ");
    await expect(stagePostingFile(root, join(root, "empty.txt"), "paste-file003")).rejects.toThrow(/No text/);
  });
});
