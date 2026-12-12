import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { capabilitiesIn } from "../src/shared/capabilities";
import { bulletBankSchema } from "../src/shared/schemas";
import { bulletBankRelativePath } from "./bullet-bank";
import { readJson, writeJsonAtomic } from "./persistence";
import { countInterviewRounds } from "./job-folders";
import { reachedInterview as sharedReachedInterview } from "../src/shared/tracker";
import type { TrackerStatus } from "../src/shared/schemas";

/**
 * Proven lines (R6, #355; owner of the rule): resume lines from jobs that reached an interview, wording that has already
 * been in front of a hiring team and got a call back. The app banks a job's tailored lines once, when the job moves to
 * Interviewing (or an interview is recorded), each with its evidence IDs and capabilities. A later draft gets them only
 * when every evidence ID behind a line is routed to the new job, so grounding still holds, and each requirement lists
 * the banked lines that share its capabilities, beside its closest rows (#352).
 */
export type ProvenLine = { text: string; evidenceIds: string[]; employer: string | null; from: string; capabilities: string[] };
type BankedLine = { text: string; evidenceIds: string[]; capabilities: string[]; from: string; bankedAt: string };
type ProvenBank = { schemaVersion: 1; lines: BankedLine[]; jobs: string[] };

export const PROVEN_LINES_FILE = ".sensei/proven_lines.json";
/** Statuses that mean a hiring team answered the application with an interview. */

const norm = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

async function readBank(workspace: string): Promise<ProvenBank> {
  const saved = await readJson<ProvenBank>(join(workspace, PROVEN_LINES_FILE)).catch(() => null);
  return saved && Array.isArray(saved.lines) && Array.isArray(saved.jobs) ? saved : { schemaVersion: 1, lines: [], jobs: [] };
}

/** The shared rule (`reachedInterview`, tracker.ts, #490): recorded interviews, prepared rounds, or ever Interviewing or Offer. */
async function reachedInterview(workspace: string, jobId: string): Promise<boolean> {
  const tracker = await readJson<{ status?: TrackerStatus; history?: Array<{ status?: TrackerStatus }>; interviews?: unknown[] }>(join(workspace, "jobs", jobId, ".sensei", "tracker.json")).catch(() => null);
  const rounds = await countInterviewRounds(join(workspace, "jobs", jobId));
  return sharedReachedInterview({ interviewRoundLabel: null, interviewRoundCount: rounds, tracker: tracker ? { status: tracker.status ?? "saved", history: tracker.history, interviews: tracker.interviews } : null });
}

/**
 * Banks the tailored lines of jobs that reached an interview and aren't banked yet: one job, or every job (a backfill
 * that runs when a snapshot is built). A job is banked once; the file is written only when something changed.
 */
export async function bankProvenLines(workspace: string, jobId?: string, now = new Date()): Promise<number> {
  const bank = await readBank(workspace);
  const banked = new Set(bank.jobs);
  const jobsRoot = join(workspace, "jobs");
  const ids = jobId ? [jobId] : (await readdir(jobsRoot, { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  const known = new Set(bank.lines.map((line) => norm(line.text)));
  let added = 0;
  let newJobs = 0;
  for (const id of ids) {
    if (banked.has(id) || !/^[a-z0-9][a-z0-9-]*$/i.test(id) || !(await reachedInterview(workspace, id))) continue;
    const evidence = await readJson<{ resume?: { claimMappings?: Array<{ publicText?: string; claimType?: string; evidenceIds?: string[] }> } }>(join(jobsRoot, id, ".sensei", "application_evidence.json")).catch(() => null);
    // A job with no saved draft evidence has nothing to bank yet; it is tried again later.
    if (!evidence?.resume?.claimMappings) continue;
    for (const mapping of evidence.resume.claimMappings) {
      const evidenceIds = mapping.evidenceIds ?? [];
      if (!mapping.publicText || !["candidate", "framed"].includes(mapping.claimType ?? "") || !evidenceIds.length) continue;
      const key = norm(mapping.publicText);
      if (known.has(key)) continue;
      known.add(key);
      bank.lines.push({ text: mapping.publicText, evidenceIds, capabilities: capabilitiesIn(mapping.publicText), from: id, bankedAt: now.toISOString() });
      added += 1;
    }
    bank.jobs.push(id);
    banked.add(id);
    newJobs += 1;
  }
  if (newJobs) await writeJsonAtomic(join(workspace, PROVEN_LINES_FILE), bank);
  return added;
}

/** Where a line from the candidate's own bullet bank (Settings → Bullets) comes from (#404). */
export const BULLET_BANK_SOURCE = "bullet-bank";

/**
 * The lines a new draft (or interview prep) may reuse: the candidate's own bullet bank first (#404), then lines banked
 * from jobs that reached an interview. Every evidence ID behind a line is routed to the job, so grounding still holds;
 * a bank bullet with no evidence IDs is never offered.
 */
export async function provenLinesFor(workspace: string, routedIds: Set<string>, employerOf: (evidenceId: string) => string | null, limit = 12): Promise<ProvenLine[]> {
  await bankProvenLines(workspace).catch(() => 0);
  const [bank, bullets] = await Promise.all([readBank(workspace), readJson<unknown>(join(workspace, bulletBankRelativePath)).then((saved) => bulletBankSchema.safeParse(saved).data?.bullets ?? [], () => [])]);
  const seen = new Set<string>();
  const fresh = (text: string) => { const key = norm(text); if (!key || seen.has(key)) return false; seen.add(key); return true; };
  const routed = (ids: string[]) => ids.length > 0 && ids.every((id) => routedIds.has(id));
  const own = bullets
    .filter((bullet) => routed(bullet.evidenceIds) && fresh(bullet.text))
    .map((bullet) => ({ text: bullet.text, evidenceIds: bullet.evidenceIds, employer: bullet.employerName || employerOf(bullet.evidenceIds[0]!), from: BULLET_BANK_SOURCE, capabilities: capabilitiesIn(bullet.text) }));
  const earned = bank.lines
    .filter((line) => routed(line.evidenceIds) && fresh(line.text))
    .map((line) => ({ text: line.text, evidenceIds: line.evidenceIds, employer: employerOf(line.evidenceIds[0]!), from: line.from, capabilities: line.capabilities }));
  return [...own, ...earned].slice(0, limit);
}

/** The proven lines that share the most capabilities with a requirement (#355); none when it names no capability. */
export function provenForRequirement(requirement: string, lines: ProvenLine[], limit = 2): string[] {
  const wanted = new Set(capabilitiesIn(requirement));
  if (!wanted.size) return [];
  return lines
    .map((line) => ({ text: line.text, shared: line.capabilities.filter((id) => wanted.has(id)).length }))
    .filter((item) => item.shared > 0)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, limit)
    .map((item) => item.text);
}
