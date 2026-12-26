// A PDF base resume is read into the same structure as its Word/Markdown version, in both editions (#356).
// The PDFs are made here from the fictional fixtures (tests/fixtures/resumes), so nothing real is involved.
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { loadCanonicalResumeBaseline } from "../electron/canonical-resume";
import { copyIntoResumes } from "../electron/resume-files";
import { checkBaseResume } from "../electron/setup-readiness";
import { RESUME_PROBLEM } from "../src/shared/readiness";

const fixtures = join(__dirname, "fixtures", "resumes");
const CP1252: Record<string, number> = { "—": 0x97, "–": 0x96, "•": 0x95, "’": 0x92, "‘": 0x91, "“": 0x93, "”": 0x94 };

function pdfString(text: string): string {
  const bytes = [...text].map((char) => String.fromCharCode(CP1252[char] ?? (char.charCodeAt(0) < 256 ? char.charCodeAt(0) : 63)));
  return `(${bytes.join("").replace(/([\\()])/g, "\\$1")})`;
}

/** A one-column resume PDF from a fixture's Markdown: bold runs in Helvetica-Bold, bullets as •, tabs as a right column. */
export function resumePdf(markdown: string): Buffer {
  const pages: string[][] = [[]];
  let ops = pages[0]!;
  let y = 770;
  const segment = (text: string, x: number, size: number) => {
    if (y < 50) { ops = []; pages.push(ops); y = 770; }
    const parts = text.split(/(\*\*[^*]+\*\*)/).filter(Boolean);
    ops.push(`BT ${x} ${y} Td`);
    for (const part of parts) {
      const bold = part.startsWith("**");
      ops.push(`/${bold ? "F2" : "F1"} ${size} Tf ${pdfString(bold ? part.slice(2, -2) : part)} Tj`);
    }
    ops.push("ET");
  };
  markdown.split("\n").forEach((raw, index) => {
    const line = raw.trimEnd();
    if (!line.trim()) { y -= 6; return; }
    const size = index === 0 ? 16 : 10;
    if (/^- /.test(line)) {
      let words = line.slice(2).split(" ");
      let first = true;
      while (words.length) {
        let text = "";
        while (words.length && (text + words[0]).length < 70) text += `${words.shift()} `;
        if (!text) text = `${words.shift()} `;
        if (first) segment("•", 50, size);
        segment(text.trim(), 60, size);
        first = false;
        y -= size * 1.35;
      }
      return;
    }
    const [left, right] = line.split("\t");
    segment(left!, 50, size);
    if (right) segment(right, 400, size);
    y -= size * 1.35;
  });
  const font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  // Objects: 1 catalog, 2 pages, 3-4 fonts, then a page and its content stream per page.
  const kids = pages.map((_page, index) => `${5 + index * 2} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
    font("Helvetica"),
    font("Helvetica-Bold"),
    ...pages.flatMap((page, index) => {
      const stream = page.join("\n");
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + index * 2} 0 R >>`,
        `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`,
      ];
    }),
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

const shape = (baseline: Awaited<ReturnType<typeof loadCanonicalResumeBaseline>>) => ({
  employers: baseline.employers.map((employer) => [employer.name, employer.title, employer.dateRange, employer.originalBulletCount]),
  skills: baseline.originalSkillsLines.length,
  education: baseline.educationLines.length,
  summary: Boolean(baseline.originalSummaryLines?.length),
});

// The PDF reader loads on first use, which takes several seconds on slow Windows CI runners.
describe("PDF base resumes", { timeout: 30_000 }, () => {
  let folder: string;
  const edition = process.env.JOBSENSEI_EDITION;
  beforeAll(async () => { folder = await mkdtemp(join(tmpdir(), "pdf-resume-")); });
  afterAll(async () => { await rm(folder, { recursive: true, force: true }); });
  afterEach(() => { process.env.JOBSENSEI_EDITION = edition ?? ""; if (!edition) delete process.env.JOBSENSEI_EDITION; });

  for (const [file, edition] of [["half-page-retail.md", "solo"], ["one-page-summary-sales.md", "recruiter"], ["two-page-nursing.md", "solo"], ["experience-first-finance.md", "recruiter"]] as const) {
    it(`reads ${file} as a PDF with the same roles, dates, bullets, and sections (${edition === "solo" ? "regular app" : "Recruiter Edition"})`, async () => {
      if (edition === "recruiter") process.env.JOBSENSEI_EDITION = "recruiter"; else delete process.env.JOBSENSEI_EDITION;
      const markdown = await readFile(join(fixtures, file), "utf8");
      const pdf = file.replace(/\.md$/, ".pdf");
      await writeFile(join(folder, pdf), resumePdf(markdown));
      const fromMarkdown = await loadCanonicalResumeBaseline(fixtures, file);
      const fromPdf = await loadCanonicalResumeBaseline(folder, pdf);
      expect(shape(fromPdf)).toEqual(shape(fromMarkdown));
      expect(fromPdf.structureSource).toBe("pdf");
      expect(fromPdf.employers[0]!.originalBullets).toEqual(fromMarkdown.employers[0]!.originalBullets.map((bullet) => bullet.replace(/\*\*/g, "")));
      expect(fromPdf.footprint.experienceBulletCount).toBe(fromMarkdown.footprint.experienceBulletCount);
    });
  }

  it("keeps each one-line job and its brackets, and gives advice for a PDF (#610)", async () => {
    const top = "Renata Sample\nrenata@example.com\n\n**Skills**\nBudgeting, audit\n\n**Experience**\n";
    const end = "\n\n**Education**\nBSc Accounting, Example College\n";
    await writeFile(join(folder, "one-line.pdf"), resumePdf(`${top}Controller, Hollis Parts (a $240M manufacturer), 2011 - 2018\nAudit Senior, Fenwick & Rowe LLP, 2002 - 2011${end}`));
    const read = (await checkBaseResume(folder, "one-line.pdf")).read;
    expect(read?.jobs).toEqual([
      { title: "Controller", detail: "Hollis Parts (a $240M manufacturer) · 2011 - 2018" },
      { title: "Audit Senior", detail: "Fenwick & Rowe LLP · 2002 - 2011" },
    ]);
    await writeFile(join(folder, "doubt.pdf"), resumePdf(`${top}Controller, Hollis Parts, 2011 - 2018\nMoon Weaver, Fenwick, 2002 - 2011${end}`));
    const note = (await checkBaseResume(folder, "doubt.pdf")).read?.note;
    expect(note).toContain("save it as a PDF again");
    expect(note).not.toContain("Word");
  });

  it("keeps two contact lines two lines, and one line as it is (#715)", async () => {
    const rest = "\n\n**Skills**\nBudgeting, audit\n\n**Experience**\nController, Hollis Parts, 2011 - 2018\n\n**Education**\nBSc Accounting, Example College\n";
    const header = async (file: string, contact: string) => {
      await writeFile(join(folder, file), resumePdf(`Renata Sample\n${contact}${rest}`));
      return (await loadCanonicalResumeBaseline(folder, file)).headerLines;
    };
    expect(await header("two.pdf", "(555) 010-2233\nrenata@example.com")).toEqual(["Renata Sample", "(555) 010-2233", "renata@example.com"]);
    expect(await header("site.pdf", "renata@example.com\nlinkedin.com/in/renata-sample")).toEqual(["Renata Sample", "renata@example.com", "linkedin.com/in/renata-sample"]);
    expect(await header("single.pdf", "(555) 010-2233 | renata@example.com")).toEqual(["Renata Sample", "(555) 010-2233 | renata@example.com"]);
  });

  it("shows what was read from a PDF in the regular app's resume check", async () => {
    delete process.env.JOBSENSEI_EDITION;
    const markdown = await readFile(join(fixtures, "one-page-summary-sales.md"), "utf8");
    await writeFile(join(folder, "check.pdf"), resumePdf(markdown));
    const check = await checkBaseResume(folder, "check.pdf");
    expect(check.ok).toBe(true);
    if (check.ok) {
      expect(check.employers).toBe(3);
      expect(check.lines.some((line) => /Read from a PDF/.test(line))).toBe(true);
    }
  });

  it("is the resume read once chosen, whatever other resumes the folder holds (tester round 8)", async () => {
    const own = await mkdtemp(join(tmpdir(), "pdf-chosen-"));
    try {
      await writeFile(join(own, "alex.md"), await readFile(join(fixtures, "half-page-retail.md"), "utf8"));
      const chosen = resumePdf(await readFile(join(fixtures, "two-page-nursing.md"), "utf8"));
      await writeFile(join(own, "other.pdf"), chosen);
      await writeFile(join(own, "scan.pdf"), resumePdf(""));
      const expected = shape(await loadCanonicalResumeBaseline(fixtures, "two-page-nursing.md"));
      expect(shape(await loadCanonicalResumeBaseline(own, "other.pdf"))).toEqual(expected);
      const read = await checkBaseResume(own, "other.pdf");
      expect(read.ok && read.lines.some((line) => line.includes("alex.md"))).toBe(false);
      expect(await checkBaseResume(own, "scan.pdf")).toMatchObject({ ok: false, message: RESUME_PROBLEM.scan });
      // A PDF with the same name as the Word file gets a name of its own when it is chosen.
      await mkdir(join(own, "from"));
      await writeFile(join(own, "from", "alex.pdf"), chosen);
      expect(shape(await loadCanonicalResumeBaseline(own, relative(own, await copyIntoResumes(own, join(own, "from", "alex.pdf")))))).toEqual(expected);
    } finally { await rm(own, { recursive: true, force: true }); }
  });

  it("no fictional resume is doubted without cause", async () => {
    for (const file of (await readdir(fixtures)).filter((name) => name.endsWith(".md") && name !== "README.md")) expect((await checkBaseResume(fixtures, file)).read?.note, file).toBeNull();
  });
});
