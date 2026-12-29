// What a recording is (interview, practice, notes), how long, and where an added one goes. The app reads every recording
// on its own (U203: electron/debrief-review.ts).

/** What the app knows about each recording, and the job chosen for it (electron/content-refresh.ts). */
export const RECORDINGS_LEDGER = ".sensei/content-sources.json";

export type RecordingState = "new" | "changed" | "imported" | "duplicate" | "skipped";

export type RecordingType = "interview" | "practice" | "notes";

/** Under this many words a recording is likely too short to learn from (a test session, a stub): it folds under the list
 * and isn't read (U134, #287). */
export const SHORT_RECORDING_WORDS = 300;

const TURN = /^\s*(?:[-*]\s+)?(?:\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s+)?\**(Speaker \d+|[A-Z][\w'.-]*(?: [\w'.-]+){0,2})\**\s*(?:\(?\d{1,2}:\d{2}(?::\d{2})?\)?\s*$|\**:\**(?:\s|$))/;

/** What a recording is (U134): practice by its name, an interview when it has turns between two main speakers, else
 * notes. Turns: six or more lines that start with a speaker ("Speaker 1  00:04", "Interviewer: …", "**Unknown speaker:**"), with
 * the two most frequent speakers saying most of them (so "Date: …" and "Location: …" lines don't count). */
export function recordingKind(path: string, text: string): RecordingType {
  if (isPracticeRecording(path)) return "practice";
  const speakers = recordingSpeakers(text);
  const turns = speakers.reduce((sum, speaker) => sum + speaker.turns, 0);
  return turns >= 6 && speakers.length >= 2 && (speakers[0]!.turns + speakers[1]!.turns) / turns >= 0.7 ? "interview" : "notes";
}

/** Who speaks in a transcript and how often, most turns first. */
export function recordingSpeakers(text: string): Array<{ name: string; turns: number }> {
  const speakers = new Map<string, { name: string; turns: number }>();
  for (const line of text.split(/\r?\n/)) {
    const name = TURN.exec(line)?.[1];
    if (!name) continue;
    const known = speakers.get(name.toLowerCase());
    if (known) known.turns += 1; else speakers.set(name.toLowerCase(), { name, turns: 1 });
  }
  return [...speakers.values()].sort((a, b) => b.turns - a.turns);
}

/** What a recording is once it has been read (#730): the reading's kind wins over the one guessed from its layout. An
 * answer assistant's log and a file that isn't an interview are notes; practice stays practice, which only its name says. */
export function settledKind(guess: RecordingType, reviewed: "interview" | "notes" | "assistant-log" | "not-interview" | null): RecordingType {
  return guess === "practice" || !reviewed ? guess : reviewed === "interview" ? "interview" : "notes";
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
 * With no job picked the whole name stays: its words may be the only place that says the company (#730).
 */
export function recordingName(original: string, kind: RecordingKind, prefix: string | null, stage: string | null): string {
  const dot = original.lastIndexOf(".");
  const ext = dot > 0 ? original.slice(dot).toLowerCase() : "";
  const stem = (dot > 0 ? original.slice(0, dot) : original).toLowerCase().replace(/\(\d+\)/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (kind === "practice") return `${stem.startsWith("mock") ? stem : `mock-${stem || "interview"}`}${ext}`;
  const head = prefix ? prefix.toLowerCase().replace(/[^a-z0-9]+/g, "-") : null;
  const rest = head && stem.startsWith(`${head}-`) ? stem.slice(head.length + 1) : stem;
  if (!head) return `${stem || "interview"}${ext}`;
  return `${head}-${stage ?? (rest || "interview")}${ext}`;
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

/** Whether a name says nothing after the company but the round, a date, or a number: the pattern the app itself gives
 * (`<company>-<stage>[-<date>][-n]`), so its first word is the company. */
export function isRoundName(name: string): boolean {
  const rest = name.toLowerCase().replace(/\.[a-z0-9]+$/, "").split(/[^a-z0-9]+/).filter(Boolean).slice(1);
  return rest.every((word) => /^\d+$|^(?:recruit\w*|screen|phone|call|hiring|manager|hm|technical|tech|coding|practical|case|panel|onsite|on|site|final|intro|interview|transcript|summary|notes?|round|debrief|part)$/.test(word));
}

/** What a recording is called where its file name would mean little: "Company · Hiring manager", else the title the file
 * gives itself (#730), else the file name in words ("Mock 1"). The
 * job ID in the name is left out before reading the stage, so a role such as "account manager" isn't read as a round. */
export function recordingLabel(path: string, company: string | null, jobId: string | null = null, title: string | null = null): string {
  if (!company && title) return title;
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

/** Words in a debrief's file name that say which round it was. */
export const ROUND_WORDS: Array<[RegExp, RegExp]> = [
  [/recruit|screen/i, /recruit|screen|phone/i],
  [/hiring|manager/i, /hiring|manager|\bhm\b/i],
  [/practical|technical|challenge|case/i, /practical|technical|tech|challenge|case|assessment/i],
  [/final|panel|onsite/i, /final|panel|onsite|on-site/i],
];

/** Whether a recording's name says it was this round. */
export function isOfRound(path: string, round: { id: string; label: string } | null): boolean {
  const words = round && ROUND_WORDS.find(([pattern]) => pattern.test(`${round.id} ${round.label}`))?.[1];
  return Boolean(words && words.test(path.split("/").pop() ?? ""));
}
