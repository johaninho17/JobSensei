/**
 * What stands on the Interviews page (#798, U236): the interviews still to come, and the rounds that took place without a
 * recording. Both follow the rounds of the job's own page (`interviewSteps`).
 */
import { activeInterviews, interviewIsPast, interviewJobs, interviewSteps, interviewsOpen, roundDay, type InterviewStep } from "./interview-progress";
import { isOfRound, stageOf } from "./recordings";
import type { InterviewOverview, InterviewRound, JobFolderSummary } from "./schemas";

export type Overviews = Record<string, InterviewOverview | null>;

/** Every job with an interview process, and each one over whose folder still has prep, however old its format. */
export function jobsWithInterviews(jobs: JobFolderSummary[]): JobFolderSummary[] {
  const known = new Set(interviewJobs(jobs).map((job) => job.id));
  return jobs.filter((job) => known.has(job.id) || (interviewIsPast(job) && job.interviewRoundCount > 0));
}

/** `when`: its day is today or later, it has none yet, or it has passed and nobody said how it went. */
export type ComingUp = { job: JobFolderSummary; step: InterviewStep; day: string | null; when: "ahead" | "undated" | "passed" };

const ORDER = { ahead: 0, passed: 1, undated: 2 } as const;

/** Dated rounds first, the soonest on top; then those whose day has passed; then the next round of a job without a date. */
export function comingUp(jobs: JobFolderSummary[], overviews: Overviews, today: string): ComingUp[] {
  return activeInterviews(jobs).filter((job) => job.id in overviews).flatMap((job) => {
    const open = interviewsOpen(job);
    return interviewSteps(overviews[job.id] ?? null, job.tracker?.interviews ?? [], open).flatMap((step): ComingUp[] => {
      if (step.state === "done" || !step.round) return [];
      const day = roundDay(step.date);
      if (day && day >= today) return [{ job, step, day, when: "ahead" }];
      if (!open) return [];
      if (day) return [{ job, step, day, when: "passed" }];
      return step.state === "now" ? [{ job, step, day: null, when: "undated" }] : [];
    });
  }).sort((a, b) => ORDER[a.when] - ORDER[b.when] || (a.day ?? "").localeCompare(b.day ?? "") || (a.step.round?.scheduledTime ?? "").localeCompare(b.step.round?.scheduledTime ?? ""));
}

/** What a round has, in words, from its own files. */
export function prepWords(round: InterviewRound): { ready: boolean; words: string } {
  if (round.status === "planned") return { ready: false, words: "Not prepared" };
  const questions = round.dashboardBrief?.priorityQuestions.length ?? 0;
  if (questions) return { ready: true, words: `${questions} question${questions === 1 ? "" : "s"} ready` };
  if (round.artifactPaths.questionBank) return { ready: true, words: "Questions ready" };
  if (round.artifactPaths.challengeBrief || round.artifactPaths.practiceLabs) return { ready: true, words: "Exercise ready" };
  return { ready: true, words: "Prep notes ready, no questions yet" };
}

type LinkedRecording = { path: string; jobId: string | null; state: string; kind?: string; date?: string };
/** `step` is null for a job that ended before any round took place: only its prep is left. */
export type Unrecorded = { job: JobFolderSummary; step: InterviewStep | null; /** The day it took place, when known. */ day: string | null };

/** The past rounds no recording shows, so every one stays in reach: one row each, or one for a job that was only prepared. */
export function unrecordedRounds(jobs: JobFolderSummary[], overviews: Overviews, recordings: LinkedRecording[], today: string): Unrecorded[] {
  return jobsWithInterviews(jobs).filter((job) => job.id in overviews).flatMap((job) => {
    const over = interviewIsPast(job);
    const own = recordings.filter((recording) => recording.jobId === job.id && recording.state !== "duplicate" && recording.kind !== "practice");
    const took = interviewSteps(overviews[job.id] ?? null, job.tracker?.interviews ?? [], false, over).filter((step) => {
      const day = roundDay(step.date);
      return step.state === "done" || Boolean(over && day && day < today);
    });
    const left = new Set(own);
    const unmatched = (steps: InterviewStep[], fits: (step: InterviewStep, recording: LinkedRecording) => boolean) => steps.filter((step) => {
      const found = [...left].find((recording) => fits(step, recording));
      if (found) left.delete(found);
      return !found;
    });
    // By its day, then by the round its name says; a recording whose name says no round is taken for one still without.
    const byDay = unmatched(took, (step, recording) => Boolean(step.date && recording.date) && roundDay(step.date) === roundDay(recording.date!));
    const byName = unmatched(byDay, (step, recording) => isOfRound(recording.path, step));
    const rest = unmatched(byName, (_step, recording) => { const said = stageOf((recording.path.split("/").pop() ?? "").replace(job.id, "")); return !said || said.startsWith("interview"); });
    const row = (step: InterviewStep | null): Unrecorded => ({ job, step, day: step ? roundDay(step.date) : null });
    return took.length ? rest.map(row) : over && !own.length ? [row(null)] : [];
  });
}

/** How an interview or a practice went, from its review's verdict. */
export const OUTCOMES = {
  "likely-pass": { id: "well", words: "Went well" },
  borderline: { id: "mixed", words: "Mixed" },
  "not-yet": { id: "weak", words: "Weak" },
} as const;
