import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import { randomUUID } from "node:crypto";
import { basename, dirname, join } from "node:path";

/**
 * A text file's contents, unpacked when it was saved compressed (gzip, as evidence snapshots are), so every reader
 * works with compressed and older uncompressed files alike.
 */
export async function readTextFile(path: string): Promise<string> {
  const bytes = await readFile(path);
  return (bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes).toString("utf8");
}

/** Saves JSON compressed (gzip) under its usual name; read it back with `readTextFile` / `readJson`. */
export async function writeCompressedJsonAtomic<T>(path: string, value: T): Promise<void> {
  await writeBinaryAtomic(path, gzipSync(Buffer.from(JSON.stringify(value), "utf8"), { level: 6 }));
}

export async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readTextFile(path)) as T;
  } catch {
    return null;
  }
}

/** Windows refuses to replace or remove a file while another program, such as a virus scanner, has it open (#770). */
const IN_USE = new Set(["EPERM", "EACCES", "EBUSY"]);
/** How long to wait before each new try: about a second and a half in all. */
const WAITS_MS = [20, 50, 100, 200, 400, 800];

async function whenFree(act: () => Promise<void>): Promise<void> {
  for (const wait of WAITS_MS) {
    try { return await act(); } catch (error) {
      if (!IN_USE.has((error as NodeJS.ErrnoException).code ?? "")) throw error;
    }
    await new Promise((done) => setTimeout(done, wait));
  }
  return act();
}

/** Puts a finished file in the place of another, waiting while that one is in use. The only way a save replaces a file. */
export const replaceFile = (from: string, to: string): Promise<void> => whenFree(() => rename(from, to));
/** Removes a file, waiting while it is in use; one that isn't there is fine. */
export const removeFile = (path: string): Promise<void> => whenFree(() => rm(path, { force: true }));

/** The new content is written beside the file first, so a save that fails leaves the old file whole. */
async function writeAtomic(path: string, value: string | Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tempPath = `${path}.tmp-${process.pid}-${randomUUID()}`;
  try {
    await writeFile(tempPath, value);
    await replaceFile(tempPath, path);
  } catch (error) {
    await removeFile(tempPath).catch(() => undefined);
    throw error;
  }
}

export const writeJsonAtomic = <T>(path: string, value: T): Promise<void> => writeAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
export const writeTextAtomic = (path: string, value: string): Promise<void> => writeAtomic(path, value);
export const writeBinaryAtomic = (path: string, value: Uint8Array): Promise<void> => writeAtomic(path, value);
