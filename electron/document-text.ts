// The one reader of a document's text (ledger U145): career files, secondary resumes, and LinkedIn exports all go
// through here, so every part of the app reads a file the same way. Returns undefined for a type it can't read or a
// file it can't open; never throws.
import { extname } from "node:path";
import mammoth from "mammoth";
import { htmlToText, mainContent } from "./jd-fetch";

/** File types this reader understands (the same list career files may be added in: electron/context-import.ts). */
export const READABLE_EXTENSIONS = [".md", ".txt", ".json", ".csv", ".rtf", ".docx", ".pdf"];
const MAX_CHARS = 30_000;

/** Plain text from RTF: paragraphs become lines; control words, groups, and hex escapes go. */
export function rtfToText(rtf: string): string {
  return rtf
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info)\b(?:[^{}]|\{[^{}]*\})*\}/g, "")
    .replace(/\{\\\*[^{}]*\}/g, "")
    .replace(/\\par[d]?\b ?/g, "\n")
    .replace(/\\line\b ?/g, "\n")
    .replace(/\\tab\b ?/g, "\t")
    .replace(/\\'([0-9a-f]{2})/gi, (_match, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\u(-?\d+)\??/g, (_match, code: string) => String.fromCharCode((Number(code) + 65536) % 65536))
    .replace(/\\[a-z]+-?\d* ?/gi, "")
    .replace(/\\([{}\\])/g, "$1")
    .replace(/[{}]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function documentText(path: string, content: Buffer): Promise<string | undefined> {
  const extension = extname(path).toLowerCase();
  try {
    if (extension === ".md" || extension === ".txt" || extension === ".json" || extension === ".csv") return content.toString("utf8").slice(0, MAX_CHARS);
    if (extension === ".rtf") return rtfToText(content.toString("latin1")).slice(0, MAX_CHARS);
    if (extension === ".docx") return (await mammoth.extractRawText({ buffer: content })).value.slice(0, MAX_CHARS);
    if (extension === ".pdf") {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const pdf = await pdfjs.getDocument({ data: Uint8Array.from(content) }).promise;
      const pages: string[] = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const pageContent = await page.getTextContent();
        pages.push(pageContent.items.map((item) => ("str" in item ? item.str : "")).join(" "));
      }
      return pages.join("\n").slice(0, MAX_CHARS);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

type PdfItem = { str: string; x: number; y: number; size: number; width: number };

/**
 * A PDF's text with its lines, paragraphs and headings rebuilt from where the text sits (#507): items on one baseline
 * form a line, a gap wider than a line starts a paragraph, text clearly larger than the body is a heading, and a
 * bullet glyph starts a list item. Pages follow each other.
 */
export function pdfLines(pages: PdfItem[][]): string {
  const sizes = pages.flat().filter((item) => item.str.trim()).map((item) => Math.round(item.size * 10) / 10).sort((a, b) => a - b);
  const body = sizes[Math.floor(sizes.length / 2)] ?? 10;
  const out: string[] = [];
  for (const items of pages) {
    const lines: { y: number; size: number; text: string; right: number }[] = [];
    for (const item of items) {
      const line = lines.at(-1);
      if (line && Math.abs(line.y - item.y) <= Math.max(2, item.size * 0.4)) {
        // Runs a space apart are separate words; runs that touch are one word.
        const spaced = item.x - line.right > item.size * 0.15 && !/\s$/.test(line.text) && !/^\s/.test(item.str);
        line.text += `${spaced ? " " : ""}${item.str}`; line.size = Math.max(line.size, item.size); line.right = item.x + item.width;
      } else lines.push({ y: item.y, size: item.size, text: item.str, right: item.x + item.width });
    }
    let previous: { y: number; size: number } | null = null;
    for (const line of lines) {
      const text = line.text.replace(/\s+/g, " ").trim();
      if (!text) continue;
      const gap = previous ? previous.y - line.y : 0;
      if (previous && gap > Math.max(previous.size, line.size) * 1.9) out.push("");
      if (line.size >= body * 1.15 && text.length <= 90) out.push("", `## ${text}`, "");
      else out.push(text.replace(/^[•▪◦●○■–]\s*/, "- "));
      previous = line;
    }
    out.push("");
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * A posting file's text with its structure kept (#507), for adding a job from a file: Word through its formatted
 * output, PDF by text position, HTML through the link reader, text as written. Undefined for a type it can't read.
 */
export async function documentMarkdown(path: string, content: Buffer): Promise<string | undefined> {
  const extension = extname(path).toLowerCase();
  try {
    if (extension === ".docx") return htmlToText((await mammoth.convertToHtml({ buffer: content })).value).slice(0, MAX_CHARS);
    if (extension === ".html" || extension === ".htm") return htmlToText(mainContent(content.toString("utf8"))).slice(0, MAX_CHARS);
    if (extension === ".pdf") {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const pdf = await pdfjs.getDocument({ data: Uint8Array.from(content) }).promise;
      const pages: PdfItem[][] = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const pageContent = await page.getTextContent();
        pages.push(pageContent.items.flatMap((item) => "str" in item
          ? [{ str: item.str, x: item.transform[4] as number, y: item.transform[5] as number, size: Math.hypot(item.transform[2] as number, item.transform[3] as number) || (item.height as number) || 10, width: item.width as number }]
          : []));
      }
      return pdfLines(pages).slice(0, MAX_CHARS);
    }
  } catch {
    return undefined;
  }
  return documentText(path, content);
}
