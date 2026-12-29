/**
 * Interviews → Past (#798): every interview that took place in one list, whatever tells about it: a round of a job, a
 * recording, a practice interview, or several of them. One interview is one row.
 */
import { localDay, parseDay } from "./dates";
import { jobCompany } from "./job-company";
import type { DebriefReview } from "./debrief-review";
import { interviewIsPast, interviewJobs, interviewSteps, interviewsOpen, roundDay, type InterviewStep } from "./interview-progress";
import { MOCKS_DIR, type MockSession } from "./mock-interview";
import type { MockReview } from "./mock-review";
import { SHORT_RECORDING_WORDS, isOfRound, recordingLabel, stageOf } from "./recordings";
import type { InterviewOverview, JobFolderSummary, RecordingInfo } from "./schemas";

export type Overviews = Record<string, InterviewOverview | null>;
type Reading<R> = { state: string; message: string | null; review: R | null };
export type RecordingReadings = Record<string, Reading<DebriefReview>>;
export type MockReadings = Record<string, Reading<MockReview>>;
export type SavedMock = { file: string; session: MockSession };

/** How it went: the answers' score, the verdict when none was scored, or in words why there is neither. */
export type PastResult = { kind: "score"; score: number } | { kind: "verdict"; verdict: MockReview["overall"]["verdict"] } | { kind: "words"; words: string; why: string | null };

export type PastInterview = {
  id: string;
  /** YYYY-MM-DD, or null when nothing says it. */
  day: string | null;
  /** The day is only the one its file was added. */
  dayAdded: boolean;
  jobId: string | null;
  /** With no job: what its file calls itself; null for practice with no company. */
  company: string | null;
  role: string | null;
  round: string;
  practice: boolean;
  /** False for a round of a finished job that was only prepared. */
  held: boolean;
  result: PastResult;
  /** The user's own words about it, from "What happened?". */
  note: string;
  fix: string | null;
  /** The round's page, when it has one. */
  roundId: string | null;
  /** Its recordings, the reviewed one first. */
  recordings: string[];
  mock: string | null;
};

/** Every job with an interview process, and each one over whose folder still has prep, however old its format. */
export function jobsWithInterviews(jobs: JobFolderSummary[]): JobFolderSummary[] {
  const known = new Set(interviewJobs(jobs).map((job) => job.id));
  return jobs.filter((job) => known.has(job.id) || (interviewIsPast(job) && job.interviewRoundCount > 0));
}

/** The app's own practice interview a transcript belongs to: its review stands beside it, not in the recording reader. */
export function mockOfRecording<T extends { file: string }>(path: string, mocks: T[]): T | null {
  return mocks.find((mock) => path === `${MOCKS_DIR}/${mock.file.replace(/\.json$/, ".md")}`) ?? null;
}

const words = (text: string, why: string | null = null): PastResult => ({ kind: "words", words: text, why });

/** A review's result, the same for a real interview and practice. A verdict stands only when no answer was scored (U137). */
function reviewed(review: { score: number; answers: unknown[]; overall: MockReview["overall"] | null }): PastResult {
  return review.answers.length ? { kind: "score", score: review.score } : review.overall ? { kind: "verdict", verdict: review.overall.verdict } : words("Not scored");
}

const waiting = (entry: Reading<unknown> | undefined): PastResult => entry?.state === "reviewing" ? words("Reading…")
  : entry?.state === "failed" ? words("Review didn't finish", entry.message)
  : entry?.state === "queued" || entry?.state === "none" || entry?.state === "waiting" ? words("Waiting to be read") : words("Not reviewed");

function recordingResult(recording: RecordingInfo, entry: RecordingReadings[string] | undefined): PastResult {
  if (entry?.review) { const result = reviewed(entry.review); return result.kind === "words" ? { ...result, why: entry.review.kindReason } : result; }
  if (recording.state === "skipped") return words("Not reviewed", "Skipped");
  if (recording.words < SHORT_RECORDING_WORDS) return words("Not reviewed", `${recording.words} words. Agy reads ${SHORT_RECORDING_WORDS} words or more.`);
  return waiting(entry);
}

/** The day the file itself gives; the day it was added says nothing about the interview. */
const saidDay = (recording: RecordingInfo) => recording.date && recording.dateFrom !== "added" ? roundDay(recording.date) : null;
/** A recording's file name without its job, whose title may hold a round's words ("account manager"). */
const ownName = (recording: RecordingInfo) => (recording.path.split("/").pop() ?? "").replace(recording.jobId ?? "", "");
/** The round a recording's name says, or null when it says none. */
const saidRound = (recording: RecordingInfo) => { const said = stageOf(ownName(recording))?.replace(/-?summary$/, "") ?? ""; return said && said !== "interview" && said !== "intro" ? said : null; };
const isSummary = (recording: RecordingInfo) => /summary/i.test(ownName(recording));
const daysApart = (a: string, b: string) => Math.abs(parseDay(a).getTime() - parseDay(b).getTime()) / 86_400_000;

/** Several files of one interview, such as a transcript and its summary: same job, same round, same day. */
function sameInterview(a: RecordingInfo, b: RecordingInfo): boolean {
  if (!a.jobId || a.jobId !== b.jobId || a.kind === "practice" || b.kind === "practice") return false;
  const [dayA, dayB, roundA, roundB] = [saidDay(a), saidDay(b), saidRound(a), saidRound(b)];
  if (roundA && roundB && roundA !== roundB) return false;
  if (dayA && dayB) return dayA === dayB;
  return isSummary(a) !== isSummary(b) && roundA === roundB;
}

type Group = { files: RecordingInfo[]; day: string | null; name: RecordingInfo | null };

/** Each group of recordings with the round it is of. A round takes one group: the same day first, then the round its name says, then what is left. */
function matchRounds(groups: Group[], steps: InterviewStep[], took: Set<InterviewStep>, today: string): Map<Group, InterviewStep> {
  const found = new Map<Group, InterviewStep>();
  const taken = new Set<InterviewStep>();
  const day = (step: InterviewStep) => roundDay(step.date);
  const named = (group: Group, step: InterviewStep) => Boolean(group.name && isOfRound(ownName(group.name), step));
  const fits = (group: Group, step: InterviewStep) => !group.name || step.stage === "unknown" || named(group, step);
  // A date typed a few days off is still the same interview; two rounds of one kind are weeks apart.
  const near = (group: Group, step: InterviewStep) => { const at = day(step); return !group.day || !at || daysApart(group.day, at) <= 7; };
  const pass = (rule: (group: Group, step: InterviewStep) => boolean) => {
    for (const group of groups) {
      if (found.has(group)) continue;
      const step = steps.find((candidate) => !taken.has(candidate) && !((day(candidate) ?? "") > today) && rule(group, candidate));
      if (step) { found.set(group, step); taken.add(step); }
    }
  };
  pass((group, step) => Boolean(group.day) && group.day === day(step) && named(group, step));
  pass((group, step) => Boolean(group.day) && group.day === day(step) && fits(group, step));
  pass((group, step) => took.has(step) && named(group, step) && near(group, step));
  pass((group, step) => took.has(step) && fits(group, step) && near(group, step));
  // A prepared round nobody marked as done: its recording says it took place.
  pass((group, step) => named(group, step) && near(group, step));
  return found;
}

/** Marked as done, or its day has passed. */
const tookPlace = (step: InterviewStep, today: string) => { const day = roundDay(step.date); return step.state === "done" || Boolean(day && day < today); };
const capital = (text: string) => text && text[0]!.toUpperCase() + text.slice(1);

/** Every interview done, newest first; those without a day stand last. `today` is the user's own day. */
export function pastInterviews({ jobs, overviews, recordings, readings, mocks, mockReadings, today }: { jobs: JobFolderSummary[]; overviews: Overviews; recordings: RecordingInfo[]; readings: RecordingReadings; mocks: SavedMock[]; mockReadings: MockReadings; today: string }): PastInterview[] {
  const byId = new Map(jobs.map((job) => [job.id, job]));
  const rows: Array<PastInterview & { at: string }> = [];

  for (const { file, session } of mocks) {
    const entry = mockReadings[file];
    rows.push({
      id: `mock:${file}`, at: session.startedAt, day: localDay(new Date(session.startedAt)), dayAdded: false, jobId: byId.has(session.jobId) ? session.jobId : null, company: session.company, role: session.title,
      round: session.roundLabel, practice: true, held: true, result: entry?.review ? reviewed(entry.review) : waiting(entry), note: "", fix: entry?.review?.overall.topFixes[0] ?? null,
      roundId: byId.has(session.jobId) ? session.roundId : null, recordings: [], mock: file,
    });
  }

  const groups: Group[] = [];
  for (const recording of recordings) {
    // A copy is its original's row, a practice transcript its mock's, and a file that is no interview stays in Recordings.
    if (recording.state === "duplicate" || mockOfRecording(recording.path, mocks) || readings[recording.path]?.review?.kind === "not-interview") continue;
    const group = groups.find((candidate) => candidate.files.every((file) => sameInterview(file, recording)));
    if (group) group.files.push(recording); else groups.push({ files: [recording], day: null, name: null });
  }
  for (const group of groups) {
    const worth = (recording: RecordingInfo) => { const review = readings[recording.path]?.review; return review?.answers.length ? 2 : review?.overall ? 1 : 0; };
    group.files.sort((a, b) => worth(b) - worth(a) || b.words - a.words);
    group.day = group.files.map(saidDay).find(Boolean) ?? null;
    group.name = group.files.find(saidRound) ?? null;
  }

  const row = (job: JobFolderSummary | null, step: InterviewStep | null, group: Group | null) => {
    const file = group?.files[0] ?? null;
    const review = file ? readings[file.path]?.review ?? null : null;
    const said = group?.name ? saidRound(group.name)!.replace(/-/g, " ") : "";
    const took = Boolean(step && tookPlace(step, today));
    // A day still to come on a job that is over is no interview's day.
    const day = group?.day ?? (step && (file || took) ? roundDay(step.date) : null) ?? (file ? localDay(new Date(file.addedAt)) : null);
    rows.push({
      id: file ? file.path : `round:${job!.id}:${step?.id ?? ""}`, at: day ?? "", day, dayAdded: Boolean(file && !group!.day && !(step && roundDay(step.date))),
      jobId: job?.id ?? null, company: job ? jobCompany(job) : file!.title || recordingLabel(file!.path, null), role: job?.title ?? null,
      round: step?.label ?? (capital(said) || "Interview"), practice: file?.kind === "practice", held: Boolean(file || took),
      result: file ? recordingResult(file, readings[file.path]) : took ? words("Not recorded") : words("Prepared only", "Nothing says it took place"),
      note: step?.note ?? "", fix: review?.overall?.topFixes[0] ?? null, roundId: step?.round ? step.id : null, recordings: group?.files.map((entry) => entry.path) ?? [], mock: null,
    });
  };

  const left = new Set(groups);
  for (const job of jobsWithInterviews(jobs)) {
    if (!(job.id in overviews)) continue;
    const over = interviewIsPast(job);
    const steps = interviewSteps(overviews[job.id] ?? null, job.tracker?.interviews ?? [], interviewsOpen(job), over);
    const took = new Set(steps.filter((step) => tookPlace(step, today)));
    const own = groups.filter((group) => group.files[0]!.jobId === job.id && group.files[0]!.kind !== "practice");
    const matched = matchRounds(own, steps, took, today);
    for (const group of own) { left.delete(group); row(job, matched.get(group) ?? null, group); }
    const shown = new Set(matched.values());
    // The rounds nothing was recorded of; once the job is over, those only prepared too, so their pages stay in reach.
    for (const step of steps) if (!shown.has(step) && (took.has(step) || (over && step.round?.status !== "planned"))) row(job, step, null);
    if (over && !steps.length && !own.length) row(job, null, null);
  }
  for (const group of left) row(byId.get(group.files[0]!.jobId ?? "") ?? null, null, group);

  return rows.sort((a, b) => (b.day ?? "").localeCompare(a.day ?? "") || b.at.localeCompare(a.at) || a.id.localeCompare(b.id)).map(({ at: _at, ...entry }) => entry);
}

/** Whether a recording was read, in the words of the Recordings table (#800); `why` says what stands behind it. */
export type RecordingRead = { state: "read" | "reading" | "not-read" | "failed"; words: string; why: string | null };
export type RecordingRow = {
  path: string;
  day: string | null;
  /** The day is only the one its file was added. */
  dayAdded: boolean;
  /** Its job's, or its practice interview's; null when nothing links it. */
  company: string | null;
  role: string | null;
  jobId: string | null;
  kind: "Real" | "Practice" | "Notes";
  /** The round, or what the file calls itself. */
  title: string;
  read: RecordingRead;
  result: PastResult | null;
  mock: string | null;
};

const notRead = (why: string | null): RecordingRead => ({ state: "not-read", words: "Not read", why });

function recordingRead(recording: RecordingInfo, entry: Reading<{ kind?: string; kindReason?: string; overall: unknown; update?: unknown }> | undefined, isMock: boolean): RecordingRead {
  if (entry?.state === "reviewing") return { state: "reading", words: "Being read", why: null };
  if (entry?.state === "failed") return { state: "failed", words: "Didn't finish", why: entry.message };
  if (entry?.review) return entry.review.overall || entry.review.update ? { state: "read", words: "Read", why: null } : notRead(entry.review.kind === "not-interview" ? "Not an interview" : entry.review.kindReason ?? null);
  if (!isMock && recording.state === "skipped") return notRead("Skipped");
  if (!isMock && recording.words < SHORT_RECORDING_WORDS) return notRead(`${recording.words} ${recording.words === 1 ? "word" : "words"}. Agy reads ${SHORT_RECORDING_WORDS} words or more.`);
  return notRead(entry ? "Waiting to be read" : null);
}

/** Interviews → Recordings: one row per file, newest first; exact copies are left to the page's own line. */
export function recordingRows({ jobs, recordings, readings, mocks, mockReadings }: { jobs: JobFolderSummary[]; recordings: RecordingInfo[]; readings: RecordingReadings; mocks: SavedMock[]; mockReadings: MockReadings }): RecordingRow[] {
  const at = (recording: RecordingInfo) => (recording.date ? parseDay(recording.date) : new Date(recording.addedAt)).getTime();
  return recordings.filter((recording) => recording.state !== "duplicate").sort((a, b) => at(b) - at(a)).map((recording) => {
    const mock = mockOfRecording(recording.path, mocks);
    const job = jobs.find((candidate) => candidate.id === (recording.jobId ?? mock?.session.jobId)) ?? null;
    const entry = mock ? mockReadings[mock.file] : readings[recording.path];
    const read = recordingRead(recording, entry, Boolean(mock));
    const said = Boolean(recording.date) && recording.dateFrom !== "added";
    return {
      path: recording.path, day: said ? recording.date : localDay(new Date(recording.addedAt)), dayAdded: !said,
      company: job ? jobCompany(job) : mock?.session.company ?? null, role: job ? job.title ?? null : mock?.session.title ?? null, jobId: job?.id ?? null,
      kind: recording.kind === "practice" ? "Practice" : recording.kind === "notes" ? "Notes" : "Real",
      title: mock?.session.roundLabel ?? (recording.title || recordingLabel(recording.path, null, recording.jobId)),
      read, result: read.state === "read" && entry?.review ? reviewed(entry.review) : null, mock: mock?.file ?? null,
    };
  });
}
