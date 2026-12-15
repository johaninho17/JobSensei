// Builder tool behind `npm run posting:check` (scripts/posting-check.mjs): re-reads every saved posting with the
// current reader and reports what a reader change did to each job. Read-only: it never writes inside the workspace.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildPostingRecord, POSTING_PARSER_VERSION, POSTING_RECORD_FILE } from "./posting-record";

/** The fields a reader change is judged by. */
export interface PostingReading {
  title: string | null;
  company: string | null;
  location: string | null;
  requirements: number;
  duties: number;
}
export type PostingReadings = Record<string, PostingReading>;
export const READING_FIELDS = ["title", "company", "location", "requirements", "duties"] as const satisfies readonly (keyof PostingReading)[];

/** What `--save` writes and `--against` reads. */
export interface SavedReadings {
  savedAt: string;
  parserVersion: number;
  postings: PostingReadings;
}

export interface PostingChange {
  jobId: string;
  field: (typeof READING_FIELDS)[number];
  before: string | number | null;
  after: string | number | null;
}

export interface PostingCheck {
  read: number;
  /** Jobs with no earlier reading to compare with (no saved record, or missing from the `--against` file). */
  unmatched: string[];
  changes: PostingChange[];
  noRequirements: string[];
  noDuties: string[];
}

async function jobFolders(workspace: string): Promise<string[]> {
  const entries = await readdir(join(workspace, "jobs"), { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).map((entry) => entry.name).sort();
}

async function postingText(jobPath: string): Promise<string> {
  return readFile(join(jobPath, "original_jd.md"), "utf8").catch(() => readFile(join(jobPath, "original_jd.txt"), "utf8")).catch(() => "");
}

function readingOf(record: { title?: unknown; company?: unknown; location?: unknown; requiredItems?: unknown; responsibilities?: unknown }): PostingReading {
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  const count = (value: unknown) => (Array.isArray(value) ? value.length : 0);
  return { title: text(record.title), company: text(record.company), location: text(record.location), requirements: count(record.requiredItems), duties: count(record.responsibilities) };
}

/** Each job's posting as the current reader reads it. */
export async function currentReadings(workspace: string): Promise<PostingReadings> {
  const readings: PostingReadings = {};
  for (const jobId of await jobFolders(workspace)) {
    const posting = await postingText(join(workspace, "jobs", jobId));
    if (posting.trim()) readings[jobId] = readingOf(buildPostingRecord(posting));
  }
  return readings;
}

/** Each job's saved `.sensei/posting.json`, read leniently so records from any parser version count. */
export async function savedReadings(workspace: string): Promise<PostingReadings> {
  const readings: PostingReadings = {};
  for (const jobId of await jobFolders(workspace)) {
    const raw = await readFile(join(workspace, "jobs", jobId, POSTING_RECORD_FILE), "utf8").catch(() => "");
    try {
      const record = JSON.parse(raw) as unknown;
      if (record && typeof record === "object") readings[jobId] = readingOf(record as Record<string, unknown>);
    } catch {
      // No saved record, or an unreadable one: nothing to compare with.
    }
  }
  return readings;
}

export function compareReadings(before: PostingReadings, after: PostingReadings): PostingCheck {
  const ids = Object.keys(after).sort();
  const changes: PostingChange[] = [];
  const unmatched: string[] = [];
  for (const jobId of ids) {
    const old = before[jobId];
    if (!old) { unmatched.push(jobId); continue; }
    for (const field of READING_FIELDS) {
      if (old[field] !== after[jobId][field]) changes.push({ jobId, field, before: old[field], after: after[jobId][field] });
    }
  }
  return {
    read: ids.length,
    unmatched,
    changes,
    noRequirements: ids.filter((id) => after[id].requirements === 0),
    noDuties: ids.filter((id) => after[id].duties === 0),
  };
}

/** A heading the reader doesn't know (kind `other`), with how many postings use it and a few of them. */
export interface UnreadHeading { heading: string; postings: number; items: number; jobs: string[] }

/** Every unknown heading across the saved postings, most used first: the input for new heading words. */
export async function unreadHeadings(workspace: string): Promise<UnreadHeading[]> {
  const found = new Map<string, UnreadHeading>();
  for (const jobId of await jobFolders(workspace)) {
    const posting = await postingText(join(workspace, "jobs", jobId));
    if (!posting.trim()) continue;
    const seen = new Set<string>();
    for (const section of buildPostingRecord(posting).sections) {
      const key = section.heading.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
      if (!section.heading || section.kind !== "other" || seen.has(key)) continue;
      seen.add(key);
      const entry = found.get(key) ?? { heading: section.heading, postings: 0, items: 0, jobs: [] };
      entry.postings += 1;
      entry.items += section.items;
      if (entry.jobs.length < 3) entry.jobs.push(jobId);
      found.set(key, entry);
    }
  }
  return [...found.values()].sort((a, b) => b.postings - a.postings || b.items - a.items || a.heading.localeCompare(b.heading));
}

export function formatUnreadHeadings(headings: UnreadHeading[], limit = 60): string {
  const lines = [`${headings.length} headings the reader doesn't know (postings, list items under them, examples):`, ""];
  for (const entry of headings.slice(0, limit)) lines.push(`${String(entry.postings).padStart(4)} ${String(entry.items).padStart(4)}  ${entry.heading}  (${entry.jobs.join(", ")})`);
  if (headings.length > limit) lines.push(`… and ${headings.length - limit} more (--limit to show them).`);
  return lines.join("\n");
}

export function savedFile(postings: PostingReadings, now = new Date()): SavedReadings {
  return { savedAt: now.toISOString(), parserVersion: POSTING_PARSER_VERSION, postings };
}

function shown(value: string | number | null): string {
  return value === null ? "none" : typeof value === "number" ? String(value) : `"${value}"`;
}

/** The report: one block per changed job, then the totals. */
export function formatCheck(check: PostingCheck, against: string): string {
  const lines: string[] = [`Reader v${POSTING_PARSER_VERSION} compared with ${against}.`, ""];
  let job = "";
  for (const change of check.changes) {
    if (change.jobId !== job) { job = change.jobId; lines.push(job); }
    lines.push(`  ${change.field.padEnd(13)}${shown(change.before)} -> ${shown(change.after)}`);
  }
  if (check.changes.length) lines.push("");
  const changedJobs = new Set(check.changes.map((change) => change.jobId)).size;
  lines.push(`${check.read} postings read, ${changedJobs} changed, ${check.unmatched.length} with nothing to compare.`);
  lines.push(`No requirements read: ${check.noRequirements.length}${check.noRequirements.length ? ` (${check.noRequirements.join(", ")})` : ""}.`);
  lines.push(`No duties read: ${check.noDuties.length}${check.noDuties.length ? ` (${check.noDuties.join(", ")})` : ""}.`);
  return lines.join("\n");
}
