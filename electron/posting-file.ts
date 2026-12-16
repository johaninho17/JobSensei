// Adding a job from a posting file (#507): a PDF, Word, HTML or text file the user picked or dropped is read with its
// structure kept (`documentMarkdown`) and staged like a paste, so the queue, the reader and Agy treat it the same.
import { readFile, stat } from "node:fs/promises";
import { basename, extname } from "node:path";
import { documentMarkdown } from "./document-text";
import { stagePastedJobDescription, type FetchedJobDescription } from "./jd-fetch";

export const POSTING_FILE_EXTENSIONS = [".pdf", ".docx", ".html", ".htm", ".md", ".txt", ".rtf"];
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export async function stagePostingFile(workspacePath: string, filePath: string, id: string, now = new Date()): Promise<Omit<FetchedJobDescription, "markdown">> {
  const extension = extname(filePath).toLowerCase();
  if (!POSTING_FILE_EXTENSIONS.includes(extension)) throw new Error("Add a posting as a PDF, Word, web page or text file.");
  const info = await stat(filePath).catch(() => null);
  if (!info?.isFile()) throw new Error("That file could not be opened.");
  if (info.size > MAX_FILE_BYTES) throw new Error("That file is too large to be a job posting.");
  const text = await documentMarkdown(filePath, await readFile(filePath));
  if (!text?.trim()) throw new Error("No text could be read from that file. If it is a scan, paste the posting instead.");
  return stagePastedJobDescription(workspacePath, text, id, now, undefined, `file: ${basename(filePath)}`);
}
