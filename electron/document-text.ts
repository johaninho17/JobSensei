// The one reader of a document's text (ledger U145): career files, secondary resumes, and LinkedIn exports all go
// through here, so every part of the app reads a file the same way. Returns undefined for a type it can't read or a
// file it can't open; never throws.
import { extname } from "node:path";
import mammoth from "mammoth";
import { htmlToText, mainContent } from "./jd-fetch";
import { isPageMarkLine, PAGE_MARK } from "../src/shared/posting-fields";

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

const BULLET_GLYPH = /^[•▪◦●○■–‣⁃\uf0a7\uf0b7]$/;

/**
 * A PDF's text with its lines, paragraphs and headings rebuilt from where the text sits (#507): items on one baseline
 * form a line, a gap wider than a line starts a paragraph, text clearly larger than the body is a heading, and a
 * bullet glyph starts a list item. A line the page width wrapped goes on in the line before it, and a running header
 * or page number is kept once, without its page mark (#527, #529). Pages follow each other.
 */
export function pdfLines(pages: PdfItem[][]): string {
  const sizes = pages.flat().filter((item) => item.str.trim()).map((item) => Math.round(item.size * 10) / 10).sort((a, b) => a - b);
  const body = sizes[Math.floor(sizes.length / 2)] ?? 10;
  type Line = { y: number; size: number; text: string; x: number; textX: number | null; right: number };
  const pageLines = pages.map((items) => {
    const lines: Line[] = [];
    for (const item of items) {
      const line = lines.at(-1);
      const glyph = BULLET_GLYPH.test(item.str.trim());
      if (line && Math.abs(line.y - item.y) <= Math.max(2, item.size * 0.4)) {
        // Runs a space apart are separate words; runs that touch are one word.
        const spaced = item.x - line.right > item.size * 0.15 && !/\s$/.test(line.text) && !/^\s/.test(item.str);
        line.text += `${spaced ? " " : ""}${item.str}`; line.size = Math.max(line.size, item.size); line.right = item.x + item.width;
        if (line.textX === null && item.str.trim()) line.textX = item.x;
      } else lines.push({ y: item.y, size: item.size, text: item.str, x: item.x, textX: glyph || !item.str.trim() ? null : item.x, right: item.x + item.width });
    }
    return lines.filter((line) => line.text.trim());
  });
  // A header or footer printed on every page: the same words at a page's top or bottom on two pages or more.
  const edgeKey = (line: Line | undefined) => line ? line.text.replace(/\d+/g, "#").replace(/\s+/g, " ").trim().toLowerCase() : "";
  const edgeCount = new Map<string, number>();
  for (const lines of pageLines) for (const key of new Set([edgeKey(lines[0]), edgeKey(lines.at(-1))])) if (key) edgeCount.set(key, (edgeCount.get(key) ?? 0) + 1);
  const out: string[] = [];
  let kept = false;
  pageLines.forEach((lines, pageIndex) => {
    const maxRight = Math.max(0, ...lines.map((line) => line.right));
    let previous: (Line & { list: boolean; heading: boolean }) | null = null;
    lines.forEach((line, index) => {
      let text = line.text.replace(/\s+/g, " ").trim();
      const edge = index === 0 || index === lines.length - 1;
      const running = edge && pages.length > 1 && (edgeCount.get(edgeKey(line)) ?? 0) >= 2;
      if (edge && (/^\d{1,3}$/.test(text) || (running && kept) || (isPageMarkLine(text) && pageIndex > 0))) return;
      if (running || (isPageMarkLine(text) && index === 0)) { kept = true; text = text.replace(PAGE_MARK, "").trim(); if (!text) return; }
      const heading = line.size >= body * 1.15 && text.length <= 90;
      const list = /^[•▪◦●○■–‣⁃\uf0a7\uf0b7]\s*\S/.test(text);
      const gap = previous ? previous.y - line.y : 0;
      // The line before reached the right margin and this one sits under its words: the page wrapped it.
      const wrapped = !!previous && !previous.heading && !heading && !list && gap <= Math.max(previous.size, line.size) * 1.9
        && Math.abs(previous.size - line.size) <= 0.6 && previous.right >= maxRight - line.size * 4
        && line.x >= previous.x - 2 && line.x <= (previous.textX ?? previous.x) + line.size * 1.5;
      if (wrapped) out[out.length - 1] = `${out.at(-1)!} ${text}`;
      else {
        if (previous && gap > Math.max(previous.size, line.size) * 1.9) out.push("");
        if (heading) out.push("", `## ${text}`, "");
        else out.push(list ? text.replace(/^[•▪◦●○■–‣⁃\uf0a7\uf0b7]\s*/, "- ") : text);
      }
      previous = { ...line, list, heading };
    });
    out.push("");
  });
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
