import { BrowserWindow } from "electron";
import { readFile, stat } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { DEFAULT_PDF_TEXT_SIZE, exportedPdfSchema, type ComparedPages, type ExportedPdf, type PagePreview, type PdfTextSize } from "../src/shared/schemas";
import { markDifferences } from "../src/shared/compare-pages";
import { baseMarkdownFor } from "./resume-changes";
import { classifyApplicationArtifact, type ApplicationArtifactType } from "./application-artifacts";
import { pdfOutputName } from "./pdf-freshness";
import { READY_DIR, baseLetterPdf, readyPdfName } from "./ready-files";
import { assertInsideWorkspace } from "./workspace";
import { savePdfSet, withinTime } from "./pdf-set";
import { withWriteLock } from "./write-lock";
import { readCandidateProfile } from "./candidate-profile";
import { baselineMarkdown, loadCanonicalResumeBaseline } from "./canonical-resume";

const RESUME_PRINT_HEIGHT_PX = 1035;
const MAX_RESUME_OVERFLOW_RATIO = 1.12;
/** Usable height of each page when a resume runs to more than one page (Letter, .46in top and bottom margins). */
const RESUME_PAGE_CONTENT_PX = 968;
/** The longest base resume the app keeps as it is (ledger R3). */
const MAX_RESUME_PAGES = 4;
const MIN_RESUME_FONT_PX = 10.5;

type ResumeFit = {
  fontSizePx: number;
  pageFillRatio: number;
  overflowRatio: number;
};

const PDF_TEXT_SCALE: Record<PdfTextSize, number> = {
  auto: 1,
  large: 1.05,
  largest: 1.1,
};

export { pdfOutputName };

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function inlineMarkdown(value: string): string {
  let result = escapeHtml(value);
  result = result.replace(/`([^`]+)`/g, "<code>$1</code>");
  result = result.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  result = result.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  result = result.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
  return result;
}

function markdownToHtml(markdown: string, artifactType: ApplicationArtifactType): string {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const output: string[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let listType: "ul" | "ol" | null = null;
  const closeList = () => { if (listType) { output.push(`</${listType}>`); listType = null; } };
  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      if (inCode) { output.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`); codeLines = []; inCode = false; }
      else { closeList(); inCode = true; }
      continue;
    }
    if (inCode) { codeLines.push(line); continue; }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    const bullet = /^\s*[-*+]\s+(.+)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    const quote = /^\s*>\s?(.+)$/.exec(line);
    const rule = /^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line);
    const plain = line.replace(/[*_`#]/g, "").trim();
    if (heading) { closeList(); output.push(`<h${heading[1].length}>${inlineMarkdown(heading[2])}</h${heading[1].length}>`); }
    else if (bullet || numbered) {
      const nextType = bullet ? "ul" : "ol";
      if (listType !== nextType) { closeList(); listType = nextType; output.push(`<${listType}>`); }
      output.push(`<li>${inlineMarkdown((bullet ?? numbered)![1])}</li>`);
    } else if (quote) { closeList(); output.push(`<blockquote>${inlineMarkdown(quote[1])}</blockquote>`); }
    else if (rule) { closeList(); output.push("<hr>"); }
    else if (!line.trim()) { closeList(); }
    else if (artifactType === "resume" && /^(?:skills(?:\s*&\s*languages)?|professional experience|education)$/i.test(plain)) {
      closeList();
      output.push(`<h2>${inlineMarkdown(line)}</h2>`);
    } else if (artifactType === "resume" && line.includes("\t")) {
      closeList();
      const [left, ...right] = line.split("\t");
      output.push(`<p class="resume-meta"><span>${inlineMarkdown(left ?? "")}</span><span>${inlineMarkdown(right.join(" ").trim())}</span></p>`);
    }
    else { closeList(); output.push(`<p>${inlineMarkdown(line)}</p>`); }
  }
  if (inCode) output.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  closeList();
  return output.join("\n");
}

function layoutCss(type: ApplicationArtifactType, textScale: number): string {
  const shared = "html{background:#fff}*{box-sizing:border-box}body{color:#171b18;margin:0}a{color:inherit;text-decoration:none}strong{font-weight:700}";
  if (type === "resume") {
    return `${shared} @page{size:Letter;margin:0}body{--resume-font-size:11.5px;--resume-line-height:1.32;--resume-section-gap:12px;--resume-heading-gap:6px;--resume-paragraph-gap:6px;--resume-list-gap:7px;--resume-bullet-gap:4px;--resume-name-scale:1.5;--resume-section-scale:1.12;--resume-meta-scale:1;font-family:Aptos,Arial,sans-serif;font-size:var(--resume-font-size);line-height:var(--resume-line-height);padding:.46in .5in}body>p:first-child{text-align:center;font-size:calc(var(--resume-font-size) * var(--resume-name-scale));letter-spacing:.04em;margin:0 0 4px}body>p:nth-child(2){text-align:center;white-space:nowrap;margin:0 0 3px}body>p:nth-child(3){text-align:center;margin:0 0 3px}body>p>strong:first-child{font-weight:700}h1{text-align:center;font-size:calc(var(--resume-font-size) * var(--resume-name-scale));letter-spacing:.04em;margin:0 0 4px}h2{font-size:calc(var(--resume-font-size) * var(--resume-section-scale));letter-spacing:.01em;border:0;margin:var(--resume-section-gap) 0 var(--resume-heading-gap);padding:0}h3{font-size:calc(var(--resume-font-size) * 1.04);margin:8px 0 1px}h4,h5,h6{font-size:var(--resume-font-size);margin:6px 0 1px}p{margin:2px 0 var(--resume-paragraph-gap)}.resume-meta{display:flex;align-items:baseline;justify-content:space-between;gap:14px;margin-top:8px;font-size:calc(var(--resume-font-size) * var(--resume-meta-scale))}.resume-meta>span:first-child{min-width:0}.resume-meta>span:last-child{flex:none;text-align:right}ul,ol{margin:4px 0 var(--resume-list-gap);padding-left:20px}li{margin:0 0 var(--resume-bullet-gap)}hr{display:none}code{font-family:inherit}blockquote{margin:5px 0;padding-left:8px;border-left:2px solid #777}`;
  }
  if (type === "cover-letter") {
    return `${shared} body{font-family:Aptos,Arial,sans-serif;font-size:${12.5 * textScale}px;line-height:1.5;padding:.65in .72in}h1{font-size:${17 * textScale}px;margin:0 0 16px}h2,h3,h4,h5,h6{font-size:${12.5 * textScale}px;margin:11px 0 5px}p{margin:0 0 14px}ul,ol{margin:7px 0 12px;padding-left:21px}hr{border:0;border-top:1px solid #b7bdb8;margin:14px 0}`;
  }
  return `${shared} body{font-family:Aptos,Arial,sans-serif;font-size:${11 * textScale}px;line-height:1.45;padding:.58in}h1{font-size:${22 * textScale}px}h2{font-size:${17 * textScale}px}h3{font-size:${14 * textScale}px}p,li{font-size:${11 * textScale}px}ul,ol{padding-left:22px}pre{padding:10px;background:#f0f2ef;white-space:pre-wrap;font:${9 * textScale}px monospace}blockquote{border-left:3px solid #7a8c76;padding-left:12px;color:#4e5d50}hr{border:0;border-top:1px solid #c6ccc7}`;
}

async function pdfPageCount(pdf: Uint8Array): Promise<number> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = pdfjs.getDocument({ data: Uint8Array.from(pdf) });
  const document = await loadingTask.promise;
  try { return document.numPages; }
  finally { await loadingTask.destroy(); }
}

/** Usable height for a resume of this many pages (one page keeps the original single-page measure). */
function resumeHeightPx(pages: number): number {
  return pages <= 1 ? RESUME_PRINT_HEIGHT_PX : pages * RESUME_PAGE_CONTENT_PX;
}

/** A multi-page resume prints with page margins so page two starts below the edge like page one. */
function multiPageCss(pages: number): string {
  return pages > 1 ? "@page{size:Letter;margin:.46in 0}body{padding:0 .5in!important}li,p{break-inside:avoid}h2,h3,h4{break-after:avoid}" : "";
}

/**
 * How many pages the base resume needs at the smallest readable size (ledger R3: each candidate keeps their own
 * length). A one-page base stays one page; a two-page base may use two. Measured in the export window itself.
 */
async function measureResumePages(window: BrowserWindow, markdown: string): Promise<number> {
  for (let pages = 1; pages <= MAX_RESUME_PAGES; pages += 1) {
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>${layoutCss("resume", 1)}${multiPageCss(pages)}</style></head><body>${markdownToHtml(markdown, "resume")}</body></html>`;
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    const height = await window.webContents.executeJavaScript(`(() => { document.body.style.setProperty('--resume-font-size', '${MIN_RESUME_FONT_PX}px'); return Math.ceil(document.body.getBoundingClientRect().height); })()`) as number;
    if (height <= resumeHeightPx(pages) * 0.965) return pages;
  }
  return MAX_RESUME_PAGES;
}

/** The base resume as the app reads it (its own bullets), to measure its length; null when there is none. */
async function baseResumeMarkdown(workspacePath: string, baseResumePath: string | null | undefined): Promise<string | null> {
  if (!baseResumePath) return null;
  try {
    return baselineMarkdown(await loadCanonicalResumeBaseline(workspacePath, baseResumePath));
  } catch { return null; }
}

async function fitResume(window: BrowserWindow, textScale: number, pages: number): Promise<ResumeFit> {
  return window.webContents.executeJavaScript(`(() => {
    const body = document.body;
    if (!body) return { fontSizePx: 0, pageFillRatio: 0, overflowRatio: 0 };
    const maxHeight = ${resumeHeightPx(pages)};
    const targetHeight = maxHeight * 0.965;
    // CSS pixels print at 0.75pt. A 16px ceiling therefore produces readable
    // 12pt body copy on sparse resumes instead of leaving half a page unused.
    const minSize = ${MIN_RESUME_FONT_PX};
    const maxSize = 16;
    const apply = (size, spacing) => {
      body.style.setProperty('--resume-font-size', size + 'px');
      body.style.setProperty('--resume-line-height', (1.32 + spacing * 0.12).toFixed(3));
      body.style.setProperty('--resume-section-gap', (12 + spacing * 6).toFixed(2) + 'px');
      body.style.setProperty('--resume-heading-gap', (6 + spacing * 2).toFixed(2) + 'px');
      body.style.setProperty('--resume-paragraph-gap', (6 + spacing * 2.5).toFixed(2) + 'px');
      body.style.setProperty('--resume-list-gap', (7 + spacing * 2.5).toFixed(2) + 'px');
      body.style.setProperty('--resume-bullet-gap', (4 + spacing * 1.5).toFixed(2) + 'px');
      body.style.setProperty('--resume-name-scale', (1.5 + spacing * 0.1).toFixed(3));
      body.style.setProperty('--resume-section-scale', (1.12 + spacing * 0.04).toFixed(3));
      body.style.setProperty('--resume-meta-scale', (1 + spacing * 0.035).toFixed(3));
    };
    const contentHeight = () => Math.ceil(body.getBoundingClientRect().height);
    const fits = (size, spacing) => {
      apply(size, spacing);
      const contact = body.querySelector('p:nth-child(2)');
      const contactFits = !contact || contact.scrollWidth <= contact.clientWidth + 1;
      return contactFits && contentHeight() <= targetHeight;
    };
    const largestFittingFont = (spacing) => {
      let low = minSize;
      let high = maxSize;
      let best = minSize;
      for (let index = 0; index < 12; index += 1) {
        const middle = (low + high) / 2;
        if (fits(middle, spacing)) {
          best = middle;
          low = middle;
        } else high = middle;
      }
      return best;
    };
    // Prioritize readable text size, then spend remaining room on rhythm.
    const fontSize = largestFittingFont(0) * ${textScale};
    let low = 0;
    let high = 1;
    let bestSpacing = 0;
    for (let index = 0; index < 10; index += 1) {
      const middle = (low + high) / 2;
      if (fits(fontSize, middle)) {
        bestSpacing = middle;
        low = middle;
      } else high = middle;
    }
    apply(fontSize, bestSpacing);
    const renderedHeight = contentHeight();
    return {
      fontSizePx: Number(fontSize.toFixed(2)),
      pageFillRatio: Number((Math.min(renderedHeight, maxHeight) / maxHeight).toFixed(3)),
      overflowRatio: Number((renderedHeight / maxHeight).toFixed(3))
    };
  })()`);
}

/** A resume passes at the base resume's page count (ledger R3); one page over with a small overflow is a warning. */
export function pdfValidationStatus(
  artifactType: ApplicationArtifactType,
  pageCount: number,
  overflowRatio = 1,
  basePages = 1,
): ExportedPdf["validationStatus"] {
  if (artifactType !== "resume" && artifactType !== "cover-letter") return "passed";
  const allowed = artifactType === "resume" ? basePages : 1;
  if (pageCount <= allowed) return "passed";
  if (artifactType === "resume" && pageCount === allowed + 1 && overflowRatio <= MAX_RESUME_OVERFLOW_RATIO) return "warning";
  return "failed";
}

/** Longer than any page takes on a slow computer; a window that never answers ends in a message (#771). */
const RENDER_LIMIT_MS = 30_000;

export async function exportMarkdownPdf(workspacePath: string, relativePath: string, textSize: PdfTextSize = DEFAULT_PDF_TEXT_SIZE): Promise<ExportedPdf> {
  return (await exportMarkdownPdfs(workspacePath, [relativePath], textSize))[0]!;
}

/** The PDFs of one press of the button: all are made first and then saved together, so a job never has only some. */
export async function exportMarkdownPdfs(workspacePath: string, relativePaths: string[], textSize: PdfTextSize = DEFAULT_PDF_TEXT_SIZE): Promise<ExportedPdf[]> {
  const made: Array<Awaited<ReturnType<typeof renderPdf>>> = [];
  for (const path of relativePaths) made.push(await renderPdf(workspacePath, path, textSize));
  const [root, jobId] = (relativePaths[0] ?? "").split("/");
  await withWriteLock(root === "jobs" ? `pdfs:${jobId}` : "pdfs", () => savePdfSet(made));
  return made.map((pdf) => pdf.exported);
}

/**
 * The page as its PDF will look (#799): the same rendering, given back instead of saved. Nothing is written and no
 * status changes. A document that is too long is shown too, so the person sees what to shorten.
 */
export async function previewPdf(workspacePath: string, relativePath: string, textSize: PdfTextSize = DEFAULT_PDF_TEXT_SIZE): Promise<PagePreview> {
  const { data, exported, basePages } = await renderPdf(workspacePath, relativePath, textSize);
  return { dataUrl: `data:application/pdf;base64,${Buffer.from(data).toString("base64")}`, pages: exported.pageCount, tooLong: exported.validationStatus === "failed", allowedPages: exported.artifactType === "resume" ? basePages : 1 };
}

/** One document's body as a PDF, in the one layout every page of the app and every PDF has. */
async function printPage(window: BrowserWindow, body: string, artifactType: ApplicationArtifactType, textScale: number, basePages: number, extraCss = ""): Promise<{ pdf: Uint8Array; resumeFit: ResumeFit | null }> {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${layoutCss(artifactType, textScale)}${artifactType === "resume" ? multiPageCss(basePages) : ""}${extraCss}</style></head><body>${body}</body></html>`;
  await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  const resumeFit = artifactType === "resume" ? await fitResume(window, textScale, basePages) : null;
  return { pdf: await window.webContents.printToPDF({ printBackground: true, pageSize: "Letter", margins: { top: 0, bottom: 0, left: 0, right: 0 } }), resumeFit };
}

/** The base document's finished page and the job's, each with the words the other lacks marked (#839). Saves nothing. */
export async function comparePages(workspacePath: string, relativePath: string, textSize: PdfTextSize = DEFAULT_PDF_TEXT_SIZE): Promise<ComparedPages | null> {
  const path = assertInsideWorkspace(workspacePath, resolve(workspacePath, relativePath));
  const [root, jobId, name] = relative(workspacePath, path).split(sep);
  if (root !== "jobs" || !jobId || !name || extname(name).toLowerCase() !== ".md") throw new Error("Only a job's resume or cover letter can be compared.");
  const type = classifyApplicationArtifact(path);
  if (type !== "resume" && type !== "cover-letter") throw new Error("Only a job's resume or cover letter can be compared.");
  const base = await baseMarkdownFor(workspacePath, jobId, type);
  if (!base) return null;
  const marked = markDifferences(markdownToHtml(base, type), markdownToHtml(await readFile(path, "utf8"), type), type === "cover-letter");
  const scale = PDF_TEXT_SCALE[textSize];
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const mark = (color: string) => `mark{color:inherit;background:${color}}`;
  const url = (pdf: Uint8Array) => `data:application/pdf;base64,${Buffer.from(pdf).toString("base64")}`;
  try {
    return await withinTime((async () => {
      const basePages = type === "resume" ? await measureResumePages(window, base) : 1;
      const before = await printPage(window, marked.base, type, scale, basePages, mark("#f8d5ce"));
      const after = await printPage(window, marked.draft, type, scale, basePages, mark("#c9ead5"));
      return { base: url(before.pdf), draft: url(after.pdf), changed: marked.changed };
    })(), RENDER_LIMIT_MS, "Drawing the two pages took too long. Try again.");
  } finally { window.destroy(); }
}

async function renderPdf(workspacePath: string, relativePath: string, textSize: PdfTextSize): Promise<{ path: string; data: Uint8Array; readAt: Date; exported: ExportedPdf; basePages: number }> {
  const isResumeSource = relativePath.startsWith("resumes/");
  const isBaseLetter = relativePath.startsWith("cover-letters/");
  const isReady = relativePath.startsWith(`${READY_DIR}/`);
  if ((!relativePath.startsWith("jobs/") && !isResumeSource && !isBaseLetter && !isReady) || extname(relativePath).toLowerCase() !== ".md") throw new Error("Only Markdown files inside a job workspace or resumes directory can be exported.");
  const sourcePath = assertInsideWorkspace(workspacePath, resolve(workspacePath, relativePath));
  const sourceInfo = await stat(sourcePath);
  if (!sourceInfo.isFile()) throw new Error("The selected Markdown path is not a file.");
  const parts = relative(workspacePath, sourcePath).split(sep);
  const jobId = parts[1];
  const artifactType: ApplicationArtifactType = isResumeSource ? "resume" : isBaseLetter ? "cover-letter" : classifyApplicationArtifact(sourcePath);
  const profile = await readCandidateProfile(workspacePath);
  if (!isResumeSource && !isBaseLetter && !isReady && (!jobId || parts[0] !== "jobs")) throw new Error("Markdown file is not inside data/jobs.");
  const outputPath = isResumeSource
    ? assertInsideWorkspace(workspacePath, join(dirname(sourcePath), `${basename(sourcePath, ".md")}.pdf`))
    : isBaseLetter ? assertInsideWorkspace(workspacePath, join(workspacePath, baseLetterPdf(profile?.identity.artifactPrefix)))
    : isReady ? assertInsideWorkspace(workspacePath, join(dirname(sourcePath), readyPdfName(sourcePath, artifactType, profile?.identity.artifactPrefix)))
    : assertInsideWorkspace(workspacePath, join(workspacePath, "jobs", jobId, "pdfs", pdfOutputName(sourcePath, artifactType, profile?.identity.artifactPrefix)));
  const readAt = new Date();
  const markdown = await readFile(sourcePath, "utf8");
  const textScale = PDF_TEXT_SCALE[textSize];
  // Export is the user's approval action: no check blocks it, and one page too many is said, not refused (#823).
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const render = async () => {
    let basePages = 1;
    // A tailored resume gets as many pages as the candidate's base resume needs; the base itself is measured as is.
    if (artifactType === "resume") {
      const base = isResumeSource ? markdown : await baseResumeMarkdown(workspacePath, profile?.sources.baseResumePath);
      basePages = base ? await measureResumePages(window, base) : 1;
    }
    const { pdf, resumeFit } = await printPage(window, markdownToHtml(markdown, artifactType), artifactType, textScale, basePages);
    const pageCount = await pdfPageCount(pdf);
    const validationStatus = pdfValidationStatus(artifactType, pageCount, resumeFit?.overflowRatio, basePages);
    const exported = exportedPdfSchema.parse({
      relativePath: relative(workspacePath, outputPath).replaceAll("\\", "/"),
      name: basename(outputPath),
      artifactType,
      pageCount,
      pageFillRatio: resumeFit?.pageFillRatio ?? null,
      validationStatus,
    });
    return { path: outputPath, data: pdf, readAt, exported, basePages };
  };
  const what = artifactType === "resume" ? "resume" : artifactType === "cover-letter" ? "cover letter" : "document";
  try { return await withinTime(render(), RENDER_LIMIT_MS, `Making the PDF of the ${what} took too long. Try again.`); }
  finally { window.destroy(); }
}
