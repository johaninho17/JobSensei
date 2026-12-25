import { jobLabel } from "../shared/job-company";
import { useEffect, useMemo, useState } from "react";
import { ContentNotice } from "./ContentNotice";
import { SHORT_RECORDING_WORDS, isRecordingPath, type RecordingKind } from "../shared/recordings";
import { RecordingStatus, useDebriefReviews } from "./DebriefReview";
import { GetBetterView, useTrendInputs } from "./GetBetter";
import { type RecordingInfo, type InterviewOverview, type JobFolderSummary } from "../shared/schemas";
import { effectiveStatus, isArchived } from "../shared/tracker";
import { STAGE_LABELS, type Learnings } from "../shared/learnings";
import type { OverviewLayout } from "../shared/overview";
import { type JobAction } from "./job-actions";
import { Section } from "./Section";
import { useUiState } from "./ui-state";
import { openRoundView, useToday } from "./InterviewView";
import { activeInterviews, dayWords, interviewIsPast, interviewJobs, interviewSteps, interviewsOpen, roundAction, roundDay, stepWhen, type InterviewStep } from "../shared/interview-progress";
import { TrackerPill, jobCompany, messageOf, plural } from "./app-shared";
import { AppPage, ViewSwitch } from "./Templates";
import type { MockReview } from "../shared/mock-review";
import { reviewTrend } from "../shared/review-trend";
import { DropArea } from "./DropArea";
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

const VERDICT_LABEL: Record<string, string> = { "likely-pass": "Likely pass", borderline: "Borderline", "not-yet": "Not yet" };
const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : "±"}${Math.abs(value).toFixed(1)}`;

/**
 * How your answers score over time (U134, #289): every reviewed real interview and mock, oldest first, with the
 * average structure, specifics, and relevance; with four or more, how the latest three compare with the ones before.
 */
function ScoreTrend() {
  const inputs = useTrendInputs();
  const { rows, change } = useMemo(() => reviewTrend(inputs ?? []), [inputs]);
  if (!rows.length) return null;
  return <Section id="learn-scores" title="How your answers score" count={rows.length} defaultOpen={false}>
    {change && <p className="learn-note">Your latest {change.recent} against the {change.earlier} before: structure {signed(change.structure)}, specifics {signed(change.specifics)}, relevance {signed(change.relevance)}.</p>}
    <div className="score-trend-wrap"><table className="learn-table score-trend"><thead><tr><th>Date</th><th>Interview</th><th>Structure</th><th>Specifics</th><th>Relevance</th><th>Score</th><th>Verdict</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={`${row.source}${row.reviewedAt}${row.label}`}>
        <td className="tabular">{new Date(row.reviewedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</td>
        <td><span className="score-trend-label">{row.label}</span><small>{row.source === "real" ? "Real interview" : "Mock"} · {plural(row.answers, "answer")}</small></td>
        <td className="tabular">{row.structure.toFixed(1)}</td><td className="tabular">{row.specifics.toFixed(1)}</td><td className="tabular">{row.relevance.toFixed(1)}</td>
        <td className="tabular"><strong>{row.score.toFixed(1)}</strong></td><td>{row.verdict ? VERDICT_LABEL[row.verdict] ?? row.verdict : "—"}</td>
      </tr>)}</tbody></table></div>
  </Section>;
}

/**
 * What the search so far says: how far applications got, whether fit predicted interviews, the questions asked most
 * (role memory), delivery fixes, and which stories the prep used most. Computed from the workspace; nothing is saved.
 */
/** A role-memory section's list lines as a plain numbered list (#320): no Markdown block on the page. */

/** Learnings across applications; shown on the Overview page (#490). */
export function LearningsView({ learn, layout }: { learn: Learnings; layout: OverviewLayout }) {
  const percent = (part: number, whole: number) => whole ? ` · ${Math.round((part / whole) * 100)}%` : "";
  const money = (value: number | null) => value === null ? "—" : `$${Math.round(value / 1000)}k`;
  return <div className="learnings">
    <ScoreTrend />
    {!layout.empty && <Section id="learn-1" title="How far applications got" defaultOpen={true}>
      <dl className="learn-stats">
        <div><dt>Applied</dt><dd className="tabular">{learn.applied}</dd></div>
        <div><dt>Got an interview</dt><dd className="tabular">{learn.interviewed}<small>{percent(learn.interviewed, learn.applied)}</small></dd></div>
        {layout.funnel.filter((row) => row.stage !== "recruiter").map((row) => <div key={row.stage}><dt>Reached {STAGE_LABELS[row.stage].toLowerCase()}</dt><dd className="tabular">{row.count}<small>{percent(row.count, learn.interviewed)}</small></dd></div>)}
      </dl>
      {layout.unrecorded > 0 && <p className="learn-note">{plural(layout.unrecorded, "job")} with interview prep {layout.unrecorded === 1 ? "has" : "have"} no recorded interviews yet, so {layout.unrecorded === 1 ? "it isn't" : "they aren't"} counted here. Record them in each job's "What happened?" (Jobs ⋯ → Data health lists them).</p>}
    </Section>}
    {layout.fitByStage.length > 0 && <Section id="learn-2" title="Did fit predict how far you got?" defaultOpen={true}>
      <table className="learn-table"><thead><tr><th>Furthest stage</th><th>Jobs</th><th>Average fit</th></tr></thead>
        <tbody>{layout.fitByStage.map((row) => <tr key={row.stage}><td>{STAGE_LABELS[row.stage]}</td><td className="tabular">{row.jobs}</td><td className="tabular">{row.averageFit?.toFixed(2) ?? "—"}</td></tr>)}</tbody></table>
    </Section>}
    {(learn.bySetup.length > 0 || learn.pay.interviewed !== null) && <Section id="learn-3" title="Which jobs gave interviews" defaultOpen={false}>
      {learn.bySetup.length > 0 && <table className="learn-table"><thead><tr><th>Jobs</th><th>Applied</th><th>Got an interview</th></tr></thead>
        <tbody>{learn.bySetup.map((row) => <tr key={row.label}><td>{row.label}</td><td className="tabular">{row.applied}</td><td className="tabular">{row.interviewed}{percent(row.interviewed, row.applied)}</td></tr>)}</tbody></table>}
      {learn.bySettings.length > 0 && <table className="learn-table"><thead><tr><th>Agy settings the drafts were made under</th><th>Applied</th><th>Got an interview</th></tr></thead>
        <tbody>{learn.bySettings.map((row) => <tr key={row.band}><td>{row.label}</td><td className="tabular">{row.applied}</td><td className="tabular">{row.interviewed}{percent(row.interviewed, row.applied)}</td></tr>)}</tbody></table>}
      <p className="learn-note">Median posted pay: <strong className="tabular">{money(learn.pay.interviewed)}</strong> for jobs with an interview, <strong className="tabular">{money(learn.pay.notInterviewed)}</strong> for the rest.</p>
    </Section>}
    {learn.gapTerms.length > 0 && <Section id="learn-4" title="Gaps in applications that got no interview" defaultOpen={false}>
      <ul className="learn-fixes">{learn.gapTerms.map((row) => <li key={row.term}><span>{row.term}</span><small>{row.noInterview} with no interview · {row.interviewed} with one</small></li>)}</ul>
    </Section>}
    {learn.reasons.length > 0 && <Section id="learn-5" title="Why it ended, in your words" defaultOpen={false}>
      <ul className="learn-fixes">{learn.reasons.map((row) => <li key={row.jobId}><span>{row.company}: {row.reason}</span><small>{row.stage}</small></li>)}</ul>
    </Section>}
  </div>;
}
