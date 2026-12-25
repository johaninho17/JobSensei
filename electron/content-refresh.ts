// The recordings in debrief/: what each file is, which job it matches, and the copies and skipped files the app leaves
// alone. Recordings are read and filed by electron/debrief-review.ts (U203); this file also keeps dated backups of the
// interview content files before the app changes them.
import { RECORDING_TEXT, jobAtCompany, recordingKind, wordCount, type RecordingType, type UsedIn } from "../src/shared/recordings";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { hasDebriefReview } from "./debrief-review-files";
import { readJson, writeJsonAtomic } from "./persistence";
import { toLogical } from "../src/shared/workspace-layout";
import { assertInsideWorkspace, workspaceFile } from "./workspace";

export const LEDGER_FILE = ".sensei/content-sources.json";
const BACKUP_ROOT = ".sensei/content-backups";
const KEEP_BACKUPS = 10;
export const MEMORY_DIR = "debrief/interview-memory";

const ledgerSchema = z.object({
  files: z.record(z.string(), z.object({
    hash: z.string(),
    size: z.number(),
    firstSeen: z.string(),
    status: z.enum(["imported", "skipped"]),
    importedAt: z.string().nullable().default(null),
    /** What the update took from it (#17): content areas with counts; shared when Agy didn't say which recording. */
    usedIn: z.array(z.object({ area: z.enum(["Story bank", "Interview voice", "Role memory", "Interview stories"]), count: z.number() })).default([]),
    usedInShared: z.boolean().default(false),
  })),
  /** When the user last opened the recordings list (U134): the Interviews badge counts only recordings added after it. */
  seenAt: z.string().nullable().default(null),
});
type Ledger = z.infer<typeof ledgerSchema>;

export type Recording = {
  path: string;
  size: number;
  /** new: never imported; changed: imported before, but the file changed (e.g. a fuller transcript). */
  state: "new" | "changed" | "imported" | "duplicate" | "skipped";
  duplicateOf: string | null;
  /** The job the recording's folder matches, when exactly one does. */
  jobId: string | null;
  /** For imported recordings: what the update took from it, and when (#17). */
  usedIn?: UsedIn[];
  usedInShared?: boolean;
  importedAt?: string | null;
  /** When the file was added to the folder (its creation time), for the date on the row and the badge (U134). */
  addedAt: string;
  words: number;
  kind: RecordingType;
};

const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

async function walk(root: string, dir: string): Promise<string[]> {
  const entries = await readdir(workspaceFile(root, dir), { withFileTypes: true }).catch(() => []);
  const out: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) { if (path !== MEMORY_DIR) out.push(...await walk(root, path)); }
    else if (RECORDING_TEXT.test(entry.name)) out.push(path);
  }
  return out;
}

/** Recordings the old Agy-written list says were imported (backticked `debrief/...` paths under "## Imported recordings"). */
export function importedFromList(interviewStories: string): string[] {
  const section = /##\s*Imported recordings([\s\S]*?)(?=\n##\s|$)/i.exec(interviewStories)?.[1] ?? "";
  // A tidy workspace's list names the recordings by their disk path; both spellings mean the same file.
  return [...section.matchAll(/`((?:debrief|interviews\/recordings)\/[^`]+)`/g)].map((match) => toLogical(match[1]!, 2));
}

async function readLedger(workspace: string): Promise<Ledger> {
  const parsed = ledgerSchema.safeParse(await readJson<unknown>(workspaceFile(workspace, LEDGER_FILE)));
  return parsed.success ? parsed.data : { files: {}, seenAt: null };
}

/** Every recording under debrief/, with what the app knows about it. The ledger is seeded once from the old list. */
export async function scanRecordings(workspacePath: string, jobIds: string[] = []): Promise<Recording[]> {
  const root = assertInsideWorkspace(workspacePath, workspacePath);
  const ledger = await readLedger(root);
  const paths = (await walk(root, "debrief")).sort();
  const now = new Date().toISOString();
  if (!Object.keys(ledger.files).length) {
    const listed = new Set(importedFromList(await readFile(workspaceFile(root, "context/structured/interview-stories.md"), "utf8").catch(() => "")));
    // A file the old list names counts as imported as it is now, and so does a companion file beside it that is no
    // newer than it (the AI summary saved with a transcript). Everything else starts as new.
    const modified = new Map(await Promise.all(paths.map(async (path) => [path, (await stat(workspaceFile(root, path))).mtimeMs] as const)));
    const folder = (path: string) => path.slice(0, path.lastIndexOf("/"));
    const companion = (path: string) => folder(path) !== "debrief" && [...listed].some((listedPath) => folder(listedPath) === folder(path) && (modified.get(path) ?? Infinity) <= (modified.get(listedPath) ?? -Infinity) + 60_000);
    for (const path of paths) {
      if (!listed.has(path) && !companion(path)) continue;
      const data = await readFile(workspaceFile(root, path));
      ledger.files[path] = { hash: sha(data), size: data.length, firstSeen: now, status: "imported", importedAt: null, usedIn: [], usedInShared: false };
    }
    if (Object.keys(ledger.files).length) await writeJsonAtomic(workspaceFile(root, LEDGER_FILE), ledger);
  }
  // A file with the same content as one already imported, or as an earlier file in this scan, is a duplicate.
  const hashed = await Promise.all(paths.map(async (path) => {
    const file = workspaceFile(root, path);
    const [data, info] = await Promise.all([readFile(file), stat(file)]);
    const text = data.toString("utf8");
    const added = info.birthtimeMs > 0 ? Math.min(info.birthtimeMs, info.mtimeMs) : info.mtimeMs;
    return { path, size: data.length, hash: sha(data), addedAt: new Date(added).toISOString(), words: wordCount(text), kind: recordingKind(path, text) };
  }));
  const owner = new Map<string, string>();
  for (const [path, entry] of Object.entries(ledger.files)) if (!owner.has(entry.hash)) owner.set(entry.hash, path);
  // Of identical files not imported yet, the reviewed one stands for them, whatever its name (#656).
  for (const { path, hash } of hashed) if (!owner.has(hash) && await hasDebriefReview(root, path)) owner.set(hash, path);
  const recordings: Recording[] = [];
  for (const { path, size, hash, addedAt, words, kind } of hashed) {
    const known = ledger.files[path];
    const first = owner.get(hash);
    const state: Recording["state"] = known?.status === "skipped" ? "skipped"
      : known && known.hash === hash ? "imported"
      : first && first !== path ? "duplicate"
      : known ? "changed" : "new";
    if (!owner.has(hash)) owner.set(hash, path);
    recordings.push({ path, size, addedAt, words, kind, state, duplicateOf: state === "duplicate" ? first! : null, jobId: matchJob(path, jobIds), ...(state === "imported" && known ? { usedIn: known.usedIn, usedInShared: known.usedInShared, importedAt: known.importedAt } : {}) });
  }
  return recordings;
}

/**
 * The job a recording belongs to (#244). Recordings sit directly in debrief/ and their name links them: a name that
 * starts with a job ID ("sprig-customer-success-engineer-recruiter.md") is that job; otherwise its first word is the
 * company ("arize-recruiter.md"), when only one job is at that company. An older recording in a folder
 * ("debrief/northstar/…") still matches by the folder's name.
 */
export function matchJob(path: string, jobIds: string[]): string | null {
  const parts = path.split("/");
  const slug = (value: string) => value.toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const byPrefix = (key: string) => { const matches = jobIds.filter((id) => id === key || jobAtCompany(id, key)); return matches.length === 1 ? matches[0]! : null; };
  if (parts.length > 2) return parts[1] ? byPrefix(slug(parts[1])) : null;
  const name = slug(parts[1] ?? "");
  if (!name) return null;
  const named = jobIds.filter((id) => name === id || name.startsWith(`${id}-`)).sort((a, b) => b.length - a.length)[0];
  return named ?? byPrefix(name.split("-")[0]!);
}

// ---- Content snapshot and change check -------------------------------------------------------------------

export async function recordingsSeenAt(workspacePath: string): Promise<string | null> {
  const ledger = await readLedger(assertInsideWorkspace(workspacePath, workspacePath));
  if (ledger.seenAt) return ledger.seenAt;
  const imports = Object.values(ledger.files).map((entry) => entry.importedAt ?? "").filter(Boolean).sort();
  return imports.at(-1) ?? null;
}

/** The user opened the recordings list: what's there now is no longer new (U134). */
export async function markRecordingsSeen(workspacePath: string, now = new Date()): Promise<void> {
  const root = assertInsideWorkspace(workspacePath, workspacePath);
  const ledger = await readLedger(root);
  await writeJsonAtomic(workspaceFile(root, LEDGER_FILE), { ...ledger, seenAt: now.toISOString() });
}

/** Copies one content file into a new content backup before the app changes it (a story added from a review, U174). */
export async function backupContentFile(workspacePath: string, file: string, now = new Date()): Promise<void> {
  const root = assertInsideWorkspace(workspacePath, workspacePath);
  const source = workspaceFile(root, file);
  if (!(await stat(source).catch(() => null))?.isFile()) return;
  const target = join(root, BACKUP_ROOT, now.toISOString().replace(/[:.]/g, "-"), file);
  await mkdir(join(target, ".."), { recursive: true });
  await copyFile(source, target);
  await pruneBackups(root);
}

/** Marks recordings skipped (not interview recordings, or not worth importing); they stop showing as new. */
export async function skipRecordings(workspacePath: string, paths: string[], now = new Date()): Promise<void> {
  const root = assertInsideWorkspace(workspacePath, workspacePath);
  const ledger = await readLedger(root);
  for (const path of paths) {
    if (!path.startsWith("debrief/") || path.includes("..")) continue;
    const data = await readFile(workspaceFile(root, path)).catch(() => null);
    if (data) ledger.files[path] = { hash: sha(data), size: data.length, firstSeen: now.toISOString(), status: "skipped", importedAt: null, usedIn: [], usedInShared: false };
  }
  await writeJsonAtomic(workspaceFile(root, LEDGER_FILE), ledger);
}

async function pruneBackups(root: string): Promise<void> {
  const names = (await readdir(workspaceFile(root, BACKUP_ROOT)).catch(() => [] as string[])).sort();
  for (const name of names.slice(0, Math.max(0, names.length - KEEP_BACKUPS))) await rm(join(root, BACKUP_ROOT, name), { recursive: true, force: true });
}

