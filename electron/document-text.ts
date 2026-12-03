// The one reader of a document's text (ledger U145): career files, secondary resumes, and LinkedIn exports all go
// through here, so every part of the app reads a file the same way. Returns undefined for a type it can't read or a
// file it can't open; never throws.
import { extname } from "node:path";
import mammoth from "mammoth";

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
