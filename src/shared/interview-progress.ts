import { clockWords, localDay, parseDay } from "./dates";
import type { InterviewEvent, InterviewOverview, InterviewRound, InterviewRoundKind, InterviewStage, JobFolderSummary } from "./schemas";
import { effectiveStatus, isArchived } from "./tracker";

/**
 * Where a job's interviews stand and what comes next, one owner for the job actions, the round stepper, and the
 * Interviews list. A round counts as done when its own status says so or when the user recorded that interview in the
 * tracker; one recorded interview finishes one round (`finishedRounds`). The next step always comes after the furthest round done; rounds before it that were skipped (a process that
 * started at the hiring manager) are never suggested.
 */

/** Interview stages in the order they usually happen. */
export const STAGE_RANK: Record<InterviewStage, number> = {
  recruiter_screen: 1,
  hiring_manager: 2,
  technical: 3,
  practical_evaluation: 3,
  technical_challenge: 3,
  take_home: 3,
  onsite: 4,
  final_panel: 4,
  executive: 5,
  unknown: 0,
};

/** The tracker's recorded round, as the stages it covers. */
const RECORDED_RANK: Record<InterviewRoundKind, number> = { recruiter: 1, hiring_manager: 2, practical: 3, final: 4, other: 0 };

/** The stage to prepare after a given rank when the posting names no process. */
const DEFAULT_NEXT: Array<{ rank: number; stage: InterviewStage }> = [
  { rank: 1, stage: "recruiter_screen" },
  { rank: 2, stage: "hiring_manager" },
  { rank: 3, stage: "practical_evaluation" },
  { rank: 4, stage: "final_panel" },
];

type Round = { id: string; stage: InterviewStage; status: string; scheduledDate?: string | null };
type Recorded = { round: InterviewRoundKind; date?: string | null };
type Step = { stage: InterviewStage; roundId?: string | null };

const DONE_STATUSES = new Set(["completed", "debriefed"]);

/**
 * The rounds that are done, each with the recorded interview that finished it (null when only its own status says so).
 * A job can have two rounds of one stage, such as a coding challenge and a practical round, so each recorded interview
 * goes to one round: the one on the same day, then one already finished, then the first listed. A round still to come
 * takes none.
 */
export function finishedRounds<T extends Recorded>(rounds: Round[], recorded: T[], today = localDay()): Map<string, T | null> {
  const done = new Map<string, T | null>(rounds.filter((round) => DONE_STATUSES.has(round.status)).map((round) => [round.id, null]));
  const day = (value: string | null | undefined) => roundDay(value ?? null);
  const sameDay = (round: Round, event: T) => Boolean(day(event.date)) && day(round.scheduledDate) === day(event.date);
  // Interviews that match a round's day are placed first, so another one can't take that round.
  const placed = new Set<T>();
  const place = (event: T, fits: (round: Round) => boolean) => {
    const open = rounds.filter((round) => STAGE_RANK[round.stage] > 0 && STAGE_RANK[round.stage] === RECORDED_RANK[event.round] && !done.get(round.id) && fits(round));
    const round = open.find((candidate) => done.has(candidate.id)) ?? open[0];
    if (round) { done.set(round.id, event); placed.add(event); }
  };
  for (const event of recorded) place(event, (round) => sameDay(round, event));
  for (const event of recorded) if (!placed.has(event)) place(event, (round) => done.has(round.id) || (day(round.scheduledDate) ?? today) <= today);
  return done;
}

export type NextInterviewStep =
  | { kind: "practice"; roundId: string; stage: InterviewStage }
  /** `roundId` when the round is already listed (its date was entered) but has no prep yet. */
  | { kind: "prepare"; stage: InterviewStage; roundId?: string }
  | { kind: "none" };

export function nextInterviewStep(input: { rounds: Round[]; knownProcess: Step[]; recorded: Recorded[] }, today = localDay()): NextInterviewStep {
  const { rounds, knownProcess, recorded } = input;
  const done = finishedRounds(rounds, recorded);
  const furthest = Math.max(0, ...rounds.filter((round) => done.has(round.id)).map((round) => STAGE_RANK[round.stage] ?? 0), ...recorded.map((event) => RECORDED_RANK[event.round] ?? 0));
  // A date the user entered decides which round is next (#587): the soonest still to come, whatever its stage. Without
  // one, the first round after the furthest one done, or a second one of that stage: practice it.
  const comes = (round: Round) => { const day = roundDay(round.scheduledDate ?? null); return day && day >= today ? day : "9999"; };
  const upcoming = rounds.filter((round) => !done.has(round.id) && (STAGE_RANK[round.stage] ?? 0) >= Math.max(1, furthest))
    .sort((a, b) => comes(a).localeCompare(comes(b)) || (STAGE_RANK[a.stage] ?? 0) - (STAGE_RANK[b.stage] ?? 0))[0];
  if (upcoming?.status === "planned") return { kind: "prepare", stage: upcoming.stage, roundId: upcoming.id };
  if (upcoming) return { kind: "practice", roundId: upcoming.id, stage: upcoming.stage };
  const prepared = new Set(rounds.map((round) => round.stage));
  // The posting's own process first, then the usual order; only stages after the furthest one done.
  const fromProcess = knownProcess.find((step) => (STAGE_RANK[step.stage] ?? 0) > furthest && !prepared.has(step.stage) && !rounds.some((round) => step.roundId && round.id === step.roundId));
  if (fromProcess) return { kind: "prepare", stage: fromProcess.stage };
  if (knownProcess.length && furthest >= Math.max(...knownProcess.map((step) => STAGE_RANK[step.stage] ?? 0))) return { kind: "none" };
  const fallback = DEFAULT_NEXT.find((step) => step.rank > furthest && !rounds.some((round) => (STAGE_RANK[round.stage] ?? 0) === step.rank));
  return fallback ? { kind: "prepare", stage: fallback.stage } : { kind: "none" };
}

/** A job whose process is over (rejected, withdrawn, or archived): shown under Past, not counted as active. */
export function interviewIsPast(job: JobFolderSummary): boolean {
  return isArchived(job);
}

/**
 * The jobs with an interview process, current and past together: one with interview prep, one with an interview the user
 * recorded (#590), or one that is Interviewing with its first round still to prepare.
 */
export function interviewJobs(jobs: JobFolderSummary[]): JobFolderSummary[] {
  return jobs.filter((job) => Boolean(job.interviewRoundLabel || job.tracker?.interviews?.length) || interviewsOpen(job));
}

/**
 * The interviews on the Jobs page (#7): the jobs above that
 * are not finished.
 */
export function activeInterviews(jobs: JobFolderSummary[]): JobFolderSummary[] {
  return interviewJobs(jobs).filter((job) => !interviewIsPast(job));
}

/** What a recorded interview is called on the interview pages and in "What happened?". */
export const RECORDED_LABELS: Record<InterviewRoundKind, string> = { recruiter: "Recruiter", hiring_manager: "Hiring manager", practical: "Practical", final: "Final panel", other: "Other" };
const RECORDED_STAGE: Record<InterviewRoundKind, InterviewStage> = { recruiter: "recruiter_screen", hiring_manager: "hiring_manager", practical: "practical_evaluation", final: "final_panel", other: "unknown" };

/**
 * The rounds the app prepares, by rank. A round listed before its prep exists gets the ID its prep will use
 * (`INTERVIEW_STAGES` in electron/interviews/interview-context.ts; a test checks the two match), so preparing it keeps its date.
 */
export const PLANNED_ROUNDS: Record<number, { id: string; stage: InterviewStage; label: string }> = {
  1: { id: "01-recruiter-screen", stage: "recruiter_screen", label: "Recruiter screen" },
  2: { id: "02-hiring-manager", stage: "hiring_manager", label: "Hiring manager" },
  3: { id: "03-practical-evaluation", stage: "practical_evaluation", label: "Practical evaluation" },
  4: { id: "04-final-panel", stage: "final_panel", label: "Final panel" },
};

/**
 * One interview in a job's process. `round` is its page: a prepared round, or the next one still to prepare. An
 * interview the user recorded without prep has no page.
 */
export type InterviewStep = { id: string; label: string; stage: InterviewStage; state: "done" | "now" | "later"; date: string | null; round: InterviewRound | null; /** Not done and the job is finished: nothing is coming. */ over?: boolean; /** How it went, in the user's words ("What happened?"). */ note?: string };

/**
 * A job's interviews in order, the one source for the Jobs page, the job page, and the round page (#587): the
 * rounds on disk, the interviews the user recorded in "What happened?", and, while `open`, the next round to prepare.
 * Once the job is `over` (archived, rejected, or withdrawn), no round is next.
 */
export function interviewSteps(overview: Pick<InterviewOverview, "rounds" | "knownProcess"> | null, recorded: InterviewEvent[], open: boolean, over = false): InterviewStep[] {
  const rounds = overview?.rounds ?? [];
  const next = nextInterviewStep({ rounds, knownProcess: overview?.knownProcess ?? [], recorded });
  const nowId = over ? null : next.kind === "practice" ? next.roundId : next.kind === "prepare" ? next.roundId ?? null : null;
  const finished = finishedRounds(rounds, recorded);
  const left = recorded.filter((event) => ![...finished.values()].includes(event));
  const steps: InterviewStep[] = rounds.map((round) => {
    return { id: round.id, label: round.label, stage: round.stage, state: finished.has(round.id) ? "done" : round.id === nowId ? "now" : "later", date: finished.get(round.id)?.date ?? round.scheduledDate, round, over: over && !finished.has(round.id), ...(finished.get(round.id)?.note ? { note: finished.get(round.id)!.note } : {}) };
  });
  // Recorded without prep: before the first round of its stage still to do, or of a later one. "Other" says no stage, so
  // it follows the last done.
  left.forEach((event, index) => {
    const rank = RECORDED_RANK[event.round];
    const later = rank ? steps.findIndex((step) => (STAGE_RANK[step.stage] ?? 0) > rank || (STAGE_RANK[step.stage] === rank && step.state !== "done")) : steps.findIndex((step) => step.state !== "done");
    steps.splice(later < 0 ? steps.length : later, 0, { id: `recorded-${index}`, label: event.round === "other" ? "Interview" : RECORDED_LABELS[event.round], stage: RECORDED_STAGE[event.round], state: "done", date: event.date, round: null, ...(event.note ? { note: event.note } : {}) });
  });
  if (open && next.kind === "prepare" && !nowId) {
    const planned = PLANNED_ROUNDS[Math.min(4, STAGE_RANK[next.stage] ?? 0)];
    // Prep covers four stages, so an executive round uses the final panel's, unless that interview is already done.
    if (planned && !rounds.some((round) => round.id === planned.id) && !steps.some((step) => step.state === "done" && (STAGE_RANK[step.stage] ?? 0) >= STAGE_RANK[planned.stage])) steps.push({ ...planned, state: "now", date: null, round: plannedRound(planned) });
  }
  return steps;
}

/** The interviews that can still be added by hand, before any prep (#693). */
export function addableRounds(steps: InterviewStep[]): Array<{ id: string; label: string }> {
  return Object.values(PLANNED_ROUNDS).filter((planned) => !steps.some((step) => step.id === planned.id || step.stage === planned.stage)).map(({ id, label }) => ({ id, label }));
}

function plannedRound(planned: { id: string; stage: InterviewStage; label: string }): InterviewRound {
  return {
    ...planned, sequence: Number(planned.id.slice(0, 2)), interviewer: null, format: null, assessmentMode: null, scheduledDate: null, scheduledTime: null, status: "planned", legacy: false,
    artifactPaths: { research: null, prep: null, questionBank: null, challengeBrief: null, practiceLabs: null, debriefAnalysis: null }, debriefSourcePaths: [], dashboardBrief: null,
  };
}

/** True while a job can still have a next round. */
export function interviewsOpen(job: JobFolderSummary): boolean {
  return effectiveStatus(job) === "interviewing" && !isArchived(job);
}

/** The step a page opens on: the one asked for, the next one, the round last opened, or the last with a page. */
export function openingStep(steps: InterviewStep[], requestedId?: string | null, currentRoundId?: string | null): InterviewStep | null {
  const pages = steps.filter((step) => step.round);
  return pages.find((step) => step.id === requestedId) ?? pages.find((step) => step.state === "now") ?? pages.find((step) => step.id === currentRoundId) ?? pages.at(-1) ?? null;
}

/** The day in a stored round date, or null when it is only words ("next week"). A timestamp gives the user's own day. */
export function roundDay(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  const date = parseDay(value);
  return Number.isNaN(date.getTime()) ? null : localDay(date);
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayNumber = (day: string) => { const date = parseDay(day); return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000; };

/** "Tue Dec 29"; with the year once it is more than half a year away. Words Agy saved instead of a date stay as they are. */
export function dayWords(value: string, today = localDay()): string {
  const day = roundDay(value);
  if (!day) return value;
  const date = parseDay(day);
  const far = Math.abs(dayNumber(day) - dayNumber(today)) > 182;
  return `${DAYS[date.getDay()]} ${MONTHS[date.getMonth()]} ${date.getDate()}${far ? `, ${date.getFullYear()}` : ""}`;
}

/** The line under a step: when it was, when it is, or whether it is prepared. */
export function stepWhen(step: InterviewStep, today = localDay()): string {
  if (step.over) { const day = roundDay(step.date); return day && day < today ? dayWords(day, today) : "Closed"; }
  if (!step.date) return step.state === "done" ? (step.round?.status === "debriefed" ? "Debriefed" : "Done") : step.round?.status === "planned" ? "Not prepared" : "Prep ready";
  const day = roundDay(step.date);
  const time = step.state === "done" || !day ? null : step.round?.scheduledTime;
  const words = `${dayWords(step.date, today)}${time ? ` at ${clockWords(time)}` : ""}`;
  if (step.state === "done" || !day) return words;
  const away = dayNumber(day) - dayNumber(today);
  return away === 0 ? (time ? `Today at ${clockWords(time)}` : "Today") : away === 1 ? `${words}, tomorrow` : away > 1 ? `${words}, in ${away} days` : words;
}

/** A round goes in a calendar while it is still ahead: dated today or later, not done, and the job not finished (#626). */
export function canAddToCalendar(step: InterviewStep, today = localDay()): boolean {
  const day = roundDay(step.date);
  return Boolean(step.round && step.state !== "done" && !step.over && day && day >= today);
}

export type RoundAction = "prepare" | "mock" | "live" | "debrief" | "none";

/** The one main thing to do on a round (#587): mock before the day or with no date, live mode on the day, then debrief. */
export function roundAction(step: InterviewStep, mock: boolean, today = localDay()): RoundAction {
  if (!step.round) return "none";
  if (step.state === "done") return step.round.status === "debriefed" ? "none" : "debrief";
  if (step.over) { const day = roundDay(step.date); return day && day < today ? "debrief" : "none"; }
  if (step.round.status === "planned") return "prepare";
  const day = roundDay(step.date);
  if (day && day < today) return "debrief";
  return day === today || !mock ? "live" : "mock";
}
