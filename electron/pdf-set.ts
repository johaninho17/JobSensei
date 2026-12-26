// The PDFs of one press of the button are saved together (#771). Any PDF of a drafted job marks it applied
// (src/shared/tracker.ts), so a job whose letter is still missing must not show the resume's PDF as done.
import { randomUUID } from "node:crypto";
import { mkdir, readdir, stat, utimes, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { removeFile, replaceFile } from "./persistence";

/** A PDF that waits for the others of its set, beside its final name. The workspace watcher skips ".tmp-" files. */
const WAITING = ".tmp-set-";

/** The PDFs that count: none while a set is being saved and one of its PDFs isn't there yet. */
export function finishedPdfs(names: string[]): string[] {
  const missing = names.some((name) => { const end = name.indexOf(WAITING); return end > 0 && !names.includes(name.slice(0, end)); });
  return missing ? [] : names.filter((name) => /\.pdf$/i.test(name));
}

/** Saves all of them or, when one can't be saved, none that wasn't there before. */
export async function savePdfSet(pdfs: Array<{ path: string; data: Uint8Array; /** When its document was read: an edit made since then makes the PDF out of date. */ readAt: Date }>): Promise<void> {
  const set = pdfs.map((pdf) => ({ ...pdf, waiting: `${pdf.path}${WAITING}${randomUUID()}` }));
  const added: string[] = [];
  try {
    for (const { path, waiting, data, readAt } of set) { await mkdir(dirname(path), { recursive: true }); await writeFile(waiting, data); await utimes(waiting, readAt, readAt); }
    // Left behind when the app was closed in the middle of an earlier set.
    for (const folder of new Set(set.map(({ path }) => dirname(path)))) for (const name of await readdir(folder)) {
      const file = join(folder, name);
      if (name.includes(WAITING) && !set.some(({ waiting }) => waiting === file)) await removeFile(file);
    }
    for (const { path, waiting } of set) {
      const there = await stat(path).then(() => true, () => false);
      await replaceFile(waiting, path);
      if (!there) added.push(path);
    }
  } catch (error) {
    // The PDFs go before the waiting files, so the job doesn't count as applied in between.
    await (async () => { for (const file of [...added, ...set.map(({ waiting }) => waiting)]) await removeFile(file); })().catch(() => undefined);
    throw error;
  }
}

/** The result, or an error with these words when it takes longer than this. */
export async function withinTime<T>(work: Promise<T>, ms: number, tooLong: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(tooLong)), ms); })]); }
  finally { clearTimeout(timer); }
}
