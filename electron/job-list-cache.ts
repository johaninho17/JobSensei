/**
 * The job list's saved cache (#729): `.sensei/job-list-cache.json` keeps each job's summary between starts, so a start
 * rereads only the jobs whose files changed. It is only ever a shortcut. A saved summary is used when every file it was
 * read from still carries the same stamp and the app's code is the same; anything else (deleted, damaged, unwritable,
 * another version, a restored copy) means the job is read again. `job-folders.ts` owns what a summary reads.
 */
import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { JobFolderSummary } from "../src/shared/schemas";
import { writeTextAtomic } from "./persistence";

export const JOB_LIST_CACHE_FILE = ".sensei/job-list-cache.json";

export type CachedJob = { key: string; summary: JobFolderSummary };

/** One file's stamp: size, inode, and its change times. The change time (ctime) moves even when a tool sets the old date back. */
export type FileStamp = { text: string; changedNs: bigint };

const ABSENT: FileStamp = { text: "-", changedNs: 0n };

export async function fileStamp(path: string): Promise<FileStamp> {
  return stat(path, { bigint: true }).then(
    (info) => ({ text: `${info.size}.${info.ino}.${info.mtimeNs}.${info.ctimeNs}.${info.birthtimeNs}`, changedNs: info.ctimeNs > info.mtimeNs ? info.ctimeNs : info.mtimeNs }),
    () => ABSENT,
  );
}

const SECOND = 1_000_000_000n;
/** Disks that keep whole seconds (or two) can give two changes the same time; the others are exact to well under this. */
const COARSE = 2n * SECOND;
const FINE = 20_000_000n;

/**
 * Whether a later change to these files is sure to show in their stamps. A file changed just before it was read is not
 * settled: another change in the same tick would look the same, so the job is read again next time. Neither is a file
 * dated in the future (the clock was set back).
 */
export function settled(stamps: FileStamp[], readAtMs: number): boolean {
  const readAt = BigInt(Math.floor(readAtMs)) * 1_000_000n;
  return stamps.every(({ changedNs }) => readAt - changedNs >= (changedNs % SECOND === 0n ? COARSE : FINE));
}

/** The code files under a folder. Walked by hand: inside the installed app's archive only the plain folder read is sure to work. */
async function codeFiles(folder: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(join(folder, prefix), { withFileTypes: true });
  const found = await Promise.all(entries.map((entry) => entry.isDirectory() ? codeFiles(folder, `${prefix}${entry.name}/`) : /\.(?:js|ts|json)$/.test(entry.name) ? [`${prefix}${entry.name}`] : []));
  return found.flat();
}

/** Every code file under these folders, as one hash. */
export async function codeFingerprint(folders: string[]): Promise<string> {
  const hash = createHash("sha256");
  for (const folder of folders) {
    const names = (await codeFiles(folder)).sort();
    const files = await Promise.all(names.map((name) => readFile(join(folder, name))));
    names.forEach((name, index) => hash.update(`${name}\n${files[index]!.length}\n`).update(files[index]!));
  }
  return hash.digest("hex");
}

/**
 * The running app's own code: the main process and the shared rules it rates and reads postings with. Taken from the
 * files themselves, so a change to the rating or the posting reader can't be forgotten in a version number.
 */
let running: Promise<string | null> | null = null;
const runningCode = () => running ??= codeFingerprint([__dirname, resolve(__dirname, "../src/shared")]).catch(() => null);

const checksum = (jobs: unknown) => createHash("sha256").update(JSON.stringify(jobs)).digest("hex");

/** The saved summaries by job ID; empty when there is no cache this app can trust. */
export async function loadJobListCache(workspacePath: string): Promise<Map<string, CachedJob>> {
  try {
    const [raw, code] = await Promise.all([readFile(join(workspacePath, JOB_LIST_CACHE_FILE), "utf8"), runningCode()]);
    const saved = JSON.parse(raw) as { code?: unknown; checksum?: unknown; jobs?: Record<string, CachedJob> };
    if (!code || saved.code !== code || !saved.jobs || saved.checksum !== checksum(saved.jobs)) return new Map();
    return new Map(Object.entries(saved.jobs));
  } catch { return new Map(); }
}

/** Saves the summaries whole and atomically: two app windows can overwrite each other's file, never mix them. */
export async function saveJobListCache(workspacePath: string, entries: Map<string, CachedJob>): Promise<void> {
  const code = await runningCode();
  if (!code) return;
  const jobs = Object.fromEntries(entries);
  await writeTextAtomic(join(workspacePath, JOB_LIST_CACHE_FILE), `${JSON.stringify({ code, checksum: checksum(jobs), jobs })}\n`);
}
