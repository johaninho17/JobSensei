import { jobLabel } from "../shared/job-company";
import { useEffect, useMemo, useState } from "react";
import { ContentNotice } from "./ContentNotice";
import { isArchived } from "../shared/tracker";
import { type InterviewOverview, type JobFolderSummary } from "../shared/schemas";
import { type JobAction } from "./job-actions";
import { useUiState } from "./ui-state";
import { openRoundView, useToday } from "./InterviewView";
import { activeInterviews, dayWords, interviewIsPast, interviewJobs, interviewSteps, interviewsOpen, roundAction, roundDay, stepWhen, type InterviewStep } from "../shared/interview-progress";
import { jobCompany, plural } from "./app-shared";
import { AppPage, ViewSwitch } from "./Templates";
import type { MockReview } from "../shared/mock-review";
import { EmptyLine } from "./States";

type InterviewsView = "active" | "past";

export function InterviewsHome({ allJobs, onSendPrompt, onOpen, onOpenMock }: { allJobs: JobFolderSummary[]; onSendPrompt: (action: Pick<JobAction, "prompt" | "label">) => void; onOpen: (jobId: string, roundId?: string) => void; /** Mock Interview, where mock findings are approved. */ onOpenMock?: () => void }) {
  // Get better and the recordings are their own page (PracticeHome.tsx). The view is kept for the session (#452).
  const [view, setView] = useUiState<InterviewsView>("interviews:view", "active");
  const processJobs = useMemo(() => interviewJobs(allJobs), [allJobs]);
  const [mockScores, setMockScores] = useUiState<Record<string, number[]>>("interviews:mock-scores", {});
  useEffect(() => {
    if (!FEATURES.mockInterview) return;
    const load = () => void Promise.all([window.sensei.mock.list(), window.sensei.mock.reviews()]).then(([mocks, reviews]) => {
      const out: Record<string, number[]> = {};
      for (const mock of [...mocks].reverse()) { const review: MockReview | null | undefined = reviews[mock.file]?.review; if (review) (out[mock.session.jobId] ??= []).push(review.score); }
      setMockScores(out);
    }).catch(() => setMockScores({}));
    load();
    return window.sensei.mock.onChanged(load);
  }, []);
  const [overviews, setOverviews] = useUiState<Record<string, InterviewOverview | null>>("interviews:overviews", {});
  useEffect(() => {
    let cancelled = false;
    void Promise.all(processJobs.map(async (job) => [job.id, await window.sensei.interviews.getOverview(job.id).catch(() => null)] as const))
      .then((entries) => { if (!cancelled) setOverviews(Object.fromEntries(entries)); });
    return () => { cancelled = true; };
  }, [processJobs]);
  const today = useToday();
  const rows = processJobs.map((job) => {
    const steps = interviewSteps(overviews[job.id] ?? null, job.tracker?.interviews ?? [], interviewsOpen(job), isArchived(job));
    // The round that's next, after the interviews the user recorded; once none is left, the last one.
    const step = steps.find((candidate) => candidate.state === "now") ?? steps.at(-1) ?? null;
    return { job, steps, step, day: step && step.state !== "done" ? roundDay(step.date) : null };
  }).sort((a, b) => Number(interviewIsPast(a.job)) - Number(interviewIsPast(b.job)) || (a.day ?? "9999").localeCompare(b.day ?? "9999") || Date.parse(b.job.modifiedAt) - Date.parse(a.job.modifiedAt));
  /** The one thing to do next for a process, by the same rule as the round's own main button. */
  const nextAction = (job: JobFolderSummary, step: InterviewStep | null) => {
    if (!step) return null;
    const open = (tab: "mock" | "debrief" | "questions") => () => { openRoundView(job.id, tab); onOpen(job.id, step.id); };
    switch (roundAction(step, FEATURES.mockInterview, today)) {
      case "prepare": return { label: `Prepare ${step.label.toLowerCase()}`, run: () => onSendPrompt({ prompt: `Prepare ${jobLabel(job, " ")} ${step.label.toLowerCase()} interview (job: ${job.id})`.replace(/\s+/g, " "), label: `Prepare ${step.label.toLowerCase()}` }) };
      case "debrief": return { label: "Debrief", run: open("debrief") };
      case "mock": return { label: "Mock interview", run: open("mock") };
      case "live": return { label: "Open prep", run: open("questions") };
      default: return null;
    }
  };
  /** Under the round's name: its date, or the interview before it while it is still to prepare. */
  const roundNote = (steps: InterviewStep[], step: InterviewStep) => {
    const before = steps[steps.indexOf(step) - 1];
    if (step.over || step.date || step.round?.status !== "planned" || before?.state !== "done") return stepWhen(step, today);
    return `Not prepared. ${before.label} done${before.date ? ` ${dayWords(before.date, today)}` : ""}`;
  };
  const renderRows = (list: typeof rows) => <>
    {list.length > 0 && <ul className="row-list process-list">{list.map(({ job, steps, step }) => {
      const scores = mockScores[job.id] ?? [];
      const latest = scores.at(-1);
      const action = nextAction(job, step);
      return <li key={job.id} className={`list-row process-row ${interviewIsPast(job) ? "is-closed" : ""}`}>
        <button className="process-main" onClick={() => onOpen(job.id, step?.round ? step.id : undefined)}>
          <span className="process-title"><strong>{jobCompany(job)}</strong><span>{job.title ?? "Role not recorded"}</span></span>
          <span className="process-round">{step ? <><strong>{step.label}</strong><span>{roundNote(steps, step)}</span></> : <strong>No rounds yet</strong>}</span>
          <span className="interview-row-steps" aria-label={plural(steps.length, "round")} title={steps.map((candidate) => `${candidate.label}: ${stepWhen(candidate, today)}`).join("\n")}>{steps.length > 1 && steps.map((candidate) => <i key={candidate.id} className={`${candidate.state === "done" ? "is-completed" : candidate.round ? `is-${candidate.round.status}` : ""} ${candidate === step ? "is-current" : ""}`} />)}</span>
          <span className="process-mock">{latest !== undefined && <span className={`mock-score ${latest >= 4 ? "is-good" : latest >= 3 ? "is-mid" : "is-low"}`} title={`Mock scores, oldest first: ${scores.map((value) => value.toFixed(1)).join(", ")}`}>Mock {latest.toFixed(1)}</span>}</span>
        </button>
        {!interviewIsPast(job) && <span className="process-side">{action && <button className="btn-quiet btn-small process-action" onClick={action.run}>{action.label}</button>}</span>}
      </li>;
    })}</ul>}
    {!list.length && <EmptyLine>Nothing here.</EmptyLine>}
  </>;
  // Current and Past split by the one rule of what is current (interview-progress.ts).
  const isCurrent = (job: JobFolderSummary) => activeInterviews([job]).length === 1;
  const current = rows.filter((row) => isCurrent(row.job)).length;
  return <AppPage className="interviews-home" title="Interviews" tip="One row per interview process: its next round, your mock scores, and the next thing to do."
    views={<ViewSwitch<InterviewsView> label="Interviews" value={view} onChange={setView}
      views={[{ id: "active", label: "Current", count: current }, { id: "past", label: "Past", count: rows.length - current }]} />}>
    <ContentNotice onOpenFindings={onOpenMock} />
    <div className="interviews-body">
      {view === "active" && renderRows(rows.filter((row) => isCurrent(row.job)))}
      {view === "past" && renderRows(rows.filter((row) => !isCurrent(row.job)))}
    </div>
  </AppPage>;
}
