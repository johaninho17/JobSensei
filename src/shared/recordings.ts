// What a recording is (interview, practice, notes), how long, and where an added one goes. The app reads every recording
// on its own (U203: electron/debrief-review.ts).

export type RecordingState = "new" | "changed" | "imported" | "duplicate" | "skipped";

export type RecordingType = "interview" | "practice" | "notes";

/** Under this many words a recording is likely too short to learn from (a test session, a stub): it folds under the list
 * and isn't read (U134, #287). */
export const SHORT_RECORDING_WORDS = 300;

const TURN = /^\s*(?:[-*]\s+)?\**(Speaker \d+|[A-Z][\w'.-]*(?: [\w'.-]+){0,2})\**\s*(?:\(?\d{1,2}:\d{2}(?::\d{2})?\)?\s*$|\**:\**\s)/;

/** What a recording is (U134): practice by its name, an interview when it has turns between two main speakers, else
 * notes. Turns: six or more lines that start with a speaker ("Speaker 1  00:04", "Interviewer: …", "**Unknown speaker:**"), with
 * the two most frequent speakers saying most of them (so "Date: …" and "Location: …" lines don't count). */
export function recordingKind(path: string, text: string): RecordingType {
  if (isPracticeRecording(path)) return "practice";
  const speakers = new Map<string, number>();
  let turns = 0;
  for (const line of text.split(/\r?\n/)) {
    const name = TURN.exec(line)?.[1];
    if (!name) continue;
    turns += 1;
    speakers.set(name.toLowerCase(), (speakers.get(name.toLowerCase()) ?? 0) + 1);
  }
  const top = [...speakers.values()].sort((a, b) => b - a);
  return turns >= 6 && top.length >= 2 && (top[0]! + top[1]!) / turns >= 0.7 ? "interview" : "notes";
}

export const wordCount = (text: string): number => (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

/** Where an old Learn update put a recording's content (#17), kept in the recordings ledger for history. */
export type UsedIn = { area: "Story bank" | "Interview voice" | "Role memory" | "Interview stories"; count: number };

/** Kinds of recording a user adds in Interviews → Your content. Practice interviews go to their own folder, which the
 * review treats as practice (.agents/workflows/jobsensei-debrief-review.md). */
export type RecordingKind = "interview" | "practice";

/** Where an added recording goes: always `debrief/` itself, no subfolders (#244). The file's name links it to its job. */
export function recordingFolder(_kind: RecordingKind, _jobId: string | null): string {
  return "debrief";
}

/**
 * The name an added recording gets (#244): `<job-or-company>-<stage>[-n].<ext>` for an interview, `mock-<name>` for
 * practice. `prefix` is the company, or the job ID when the company has more than one job, so the name alone links it.
 */
export function recordingName(original: string, kind: RecordingKind, prefix: string | null, stage: string | null): string {
  const dot = original.lastIndexOf(".");
  const ext = dot > 0 ? original.slice(dot).toLowerCase() : "";
  const stem = (dot > 0 ? original.slice(0, dot) : original).toLowerCase().replace(/\(\d+\)/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (kind === "practice") return `${stem.startsWith("mock") ? stem : `mock-${stem || "interview"}`}${ext}`;
  const head = prefix ? prefix.toLowerCase().replace(/[^a-z0-9]+/g, "-") : null;
  const rest = head && stem.startsWith(`${head}-`) ? stem.slice(head.length + 1) : stem;
  return `${[head, stage ?? (rest || "interview")].filter(Boolean).join("-")}${ext}`;
}

/** A practice interview (a mock with an AI interviewer or a friend): named mock (or under an older mock-interviews/ folder),
 * simulation, or practice. It belongs to no job (review workflow step 6). */
export function isPracticeRecording(path: string): boolean {
  const normal = path.replace(/\\/g, "/");
  return /(^|\/)mock-interviews\//.test(normal) || /\b(mock|simulation|practice)\b/i.test((normal.split("/").pop() ?? "").replace(/_/g, " "));
}

/**
 * The text formats a saved recording is in (#338). The recording list, the debrief review, and Learn read only these;
 * a recording added as a PDF, Word, RTF, JSON, or CSV file is saved as Markdown text on import (electron/recording-import.ts).
 */
export const RECORDING_TEXT = /\.(?:md|txt|vtt|srt)$/i;

/** A changed path (logical or tidy-layout disk path) is a recording, so the Interviews badge and list refresh. */
export function isRecordingPath(path: string): boolean {
  return /^(?:debrief|interviews\/recordings)\//.test(path.replace(/\\/g, "/")) && !/^debrief\/interview-memory\//.test(path);
}

const STAGE_WORDS: Array<[RegExp, string]> = [
  [/recruit|\bscreen\b|phone/i, "recruiter"],
  [/hiring[\s_-]*manager|\bhm\b|\bmanager\b/i, "hiring-manager"],
  [/technical|\btech\b|coding|practical|\bcase\b/i, "technical"],
  [/panel|onsite|on-site|final/i, "panel"],
  [/\bintro\b/i, "intro"],
];

/** The stage words in a name, in interview order ("recruiter-hiring-manager"); "interview" when it only says so. */
export function stageOf(name: string): string | null {
  const words = name.replace(/[_]+/g, " ");
  const found = STAGE_WORDS.filter(([pattern]) => pattern.test(words)).map(([, stage]) => stage);
  const stages = [...new Set(found)].join("-");
  const summary = /\bsummary\b/i.test(words) ? "-summary" : "";
  if (stages) return stages + summary;
  return /interview|intrerview|transcript/i.test(words) ? `interview${summary}` : null;
}

/** What a recording is called where its file name would mean little: "Company · Hiring manager", else the file name
 * in words ("Mock 1"). The
 * job ID in the name is left out before reading the stage, so a role such as "account manager" isn't read as a round. */
export function recordingLabel(path: string, company: string | null, jobId: string | null = null): string {
  const name = path.split("/").pop()!.replace(/\.[a-z0-9]+$/i, "");
  // "hiring-manager-summary" reads "Hiring manager summary".
  const said = stageOf(jobId && name.startsWith(`${jobId}-`) ? name.slice(jobId.length + 1) : name)?.replace(/-/g, " ") ?? null;
  const words = said ?? (company ? null : name.replace(/[-_]+/g, " ").trim());
  return [company, words && words[0]!.toUpperCase() + words.slice(1)].filter(Boolean).join(" · ") || name;
}

/** Whether a job ID is at this company: "product-board-ai-cse" matches "productboard" and "product-board" (#244). */
export function jobAtCompany(jobId: string, company: string): boolean {
  const key = company.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!key) return false;
  const segments = jobId.split("-");
  for (let n = 1; n <= Math.min(3, segments.length); n += 1) if (segments.slice(0, n).join("") === key) return true;
  return false;
}
