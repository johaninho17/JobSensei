import { jobLabel } from "../shared/job-company";
import { useEffect, useMemo, useState } from "react";
import { ContentNotice } from "./ContentNotice";
import { parseDay } from "../shared/dates";
import { SHORT_RECORDING_WORDS, isRecordingPath, recordingLabel, type RecordingKind } from "../shared/recordings";
import { RecordingStatus, useLoadedDebriefReviews, type DebriefReviewMap } from "./DebriefReview";
import { PastInterviews, usePastInterviews } from "./PastInterviews";
import { MockReviewView, Score } from "./MockInterviewView";
import { jobsWithInterviews, mockOfRecording, type MockReadings, type SavedMock } from "../shared/interviews-page";
import { GetBetterView, useTrendInputs } from "./GetBetter";
import { type RecordingInfo, type InterviewOverview, type JobFolderSummary } from "../shared/schemas";
import { effectiveStatus, isArchived, statusGroupOf } from "../shared/tracker";
import { StagePill } from "./StagePill";
import { STAGE_LABELS, type Learnings } from "../shared/learnings";
import type { OverviewLayout } from "../shared/overview";
import { type JobAction } from "./job-actions";
import { Section } from "./Section";
import { useSharedUiState, useUiState } from "./ui-state";
import { INTERVIEWS_VIEW_KEY, INTERVIEW_PARTS, type InterviewsView } from "./page-parts";
import { openRoundView, useToday } from "./InterviewView";
import { activeInterviews, dayWords, interviewSteps, interviewsOpen, roundAction, roundDay, stepWhen, type InterviewStep } from "../shared/interview-progress";
import { jobCompany, messageOf, plural, shortDay, toast } from "./app-shared";
import { AppPage, CompanyMark, ViewSwitch } from "./Templates";
import { reviewTrend } from "../shared/review-trend";
import { DropArea } from "./DropArea";

/** What a recording is called: the title the file gives itself, else its file name in words (#730). */
export const recordingTitle = (recording: Pick<RecordingInfo, "path" | "title" | "jobId">): string => recording.title || recordingLabel(recording.path, null, recording.jobId);
/** The day of the interview when the file says it; otherwise the day it was added, and it says so (#730). */
export const recordingDay = (recording: Pick<RecordingInfo, "date" | "dateFrom" | "addedAt">): string => recording.date && recording.dateFrom !== "added" ? shortDay(parseDay(recording.date)) : `Added ${shortDay(recording.addedAt)}`;
const recordingTime = (recording: RecordingInfo): number => (recording.date ? parseDay(recording.date) : new Date(recording.addedAt)).getTime();

const NO_MOCKS: { list: SavedMock[]; readings: MockReadings } = { list: [], readings: {} };

export function InterviewsHome({ onSignIn, allJobs, onSendPrompt, onOpen, onOpenFile, onOpenMock }: { /** Get Agy, or sign in to it. */ onSignIn: () => void; allJobs: JobFolderSummary[]; onSendPrompt: (action: Pick<JobAction, "prompt" | "label">) => void; onOpen: (jobId: string, roundId?: string) => void; onOpenFile: (path: string) => void; /** Mock Interview, where mock findings are approved. */ onOpenMock?: () => void }) {
  // Current processes, past ones, Get better (U204), and recordings (#270). Kept for the session (#452); another page opens a
  // subtab by writing this key before it shows the page (the Agy page and the content notice open "learned").
  const [view, setView] = useSharedUiState<InterviewsView>(INTERVIEWS_VIEW_KEY, "active");
  const processJobs = useMemo(() => jobsWithInterviews(allJobs), [allJobs]);
  const [mocks, setMocks] = useUiState<{ list: SavedMock[]; readings: MockReadings } | null>("interviews:mocks", FEATURES.mockInterview ? null : NO_MOCKS);
  useEffect(() => {
    if (!FEATURES.mockInterview) return;
    const load = () => void Promise.all([window.sensei.mock.list(), window.sensei.mock.reviews()]).then(([list, readings]) => setMocks({ list, readings })).catch(() => setMocks(NO_MOCKS));
    load();
    return window.sensei.mock.onChanged(load);
  }, []);
  // Each job's scores, oldest first.
  const mockScores = useMemo(() => {
    const out: Record<string, number[]> = {};
    for (const { file, session } of [...(mocks?.list ?? [])].reverse()) { const review = mocks?.readings[file]?.review; if (review) (out[session.jobId] ??= []).push(review.score); }
    return out;
  }, [mocks]);
  const [overviews, setOverviews] = useUiState<Record<string, InterviewOverview | null>>("interviews:overviews", {});
  useEffect(() => {
    let cancelled = false;
    void Promise.all(processJobs.map(async (job) => [job.id, await window.sensei.interviews.getOverview(job.id).catch(() => null)] as const))
      .then((entries) => { if (!cancelled) setOverviews(Object.fromEntries(entries)); });
    return () => { cancelled = true; };
  }, [processJobs]);
  const today = useToday();
  const readings = useLoadedDebriefReviews();
  const past = usePastInterviews({ jobs: allJobs, overviews: processJobs.every((job) => job.id in overviews) ? overviews : null, readings, mocks, today });
  // Current is the rule the sidebar number counts with, so the two never disagree.
  const rows = activeInterviews(allJobs).map((job) => {
    const steps = interviewSteps(overviews[job.id] ?? null, job.tracker?.interviews ?? [], interviewsOpen(job), isArchived(job));
    // The round that's next, after the interviews the user recorded; once none is left, the last one.
    const step = steps.find((candidate) => candidate.state === "now") ?? steps.at(-1) ?? null;
    return { job, steps, step, day: step && step.state !== "done" ? roundDay(step.date) : null };
  }).sort((a, b) => (a.day ?? "9999").localeCompare(b.day ?? "9999") || Date.parse(b.job.modifiedAt) - Date.parse(a.job.modifiedAt));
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
  const current = <>
    {rows.length > 0 && <div className="job-list process-list" role="table" aria-label="Current interviews">
      <div className="job-list-head process-row" role="row">
        <span role="columnheader">Company</span><span role="columnheader">Status</span><span role="columnheader">Next round</span><span role="columnheader">Rounds</span><span role="columnheader">Mock score</span><span role="columnheader"><span className="sr-only">Next step</span></span>
      </div>
      {rows.map(({ job, steps, step }) => {
        const scores = mockScores[job.id] ?? [];
        const latest = scores.at(-1);
        const action = nextAction(job, step);
        const open = () => onOpen(job.id, step?.round ? step.id : undefined);
        return <div key={job.id} role="row" tabIndex={0} className="job-row process-row" onClick={open} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); open(); } }}>
          <span role="cell" className="past-company"><CompanyMark name={jobCompany(job)} /><span><strong>{jobCompany(job)}</strong><small>{job.title ?? "Role not recorded"}</small></span></span>
          <span role="cell"><StagePill stage={statusGroupOf(job)} /></span>
          <span role="cell" className="process-round">{step ? <><strong>{step.label}</strong><small>{roundNote(steps, step)}</small></> : <strong>No rounds yet</strong>}</span>
          <span role="cell"><span className="interview-row-steps" role="img" aria-label={plural(steps.length, "round")} title={steps.map((candidate) => `${candidate.label}: ${stepWhen(candidate, today)}`).join("\n")}>{steps.map((candidate) => <i key={candidate.id} className={`${candidate.state === "done" ? "is-completed" : candidate.round ? `is-${candidate.round.status}` : ""} ${candidate === step ? "is-current" : ""}`} />)}</span></span>
          <span role="cell" className="process-mock">{latest !== undefined ? <><span className="process-mock-word">Mock </span><Score value={latest} title={`Mock scores, oldest first: ${scores.map((value) => value.toFixed(1)).join(", ")}`} /></> : <span className="muted">—</span>}</span>
          <span role="cell" className="process-side" onClick={(event) => event.stopPropagation()}>{action && <button className="btn-quiet btn-small process-action" onClick={action.run}>{action.label}</button>}</span>
        </div>;
      })}
    </div>}
    {!rows.length && <p className="doc-inline-empty">Nothing here.</p>}
  </>;
  return <AppPage className="interviews-home" title="Interviews" tip="Current: one row per interview process, with its next round. Past: every interview and practice you have done."
    views={<ViewSwitch<InterviewsView> label="Interviews" value={view} onChange={setView}
      views={INTERVIEW_PARTS.map((part) => ({ ...part, count: part.id === "active" ? rows.length : part.id === "past" ? past?.length ?? null : null }))} />}>
    {/* Get better asks about the findings itself, so the line would say them twice (U208). */}
    {view !== "better" && <ContentNotice onOpenFindings={onOpenMock} onSignIn={onSignIn} />}
    <div className="interviews-body">
      {view === "active" && current}
      {view === "past" && past && <PastInterviews rows={past} jobs={allJobs} readings={readings ?? {}} mockReadings={mocks?.readings ?? {}} onOpen={onOpen} onOpenFile={onOpenFile} />}
      {view === "better" && <GetBetterView onTryMock={onOpenMock} onAddRecording={() => setView("learned")} />}
      {view === "learned" && <div className="learned">
        <YourContent jobs={allJobs} reviews={readings ?? {}} mocks={mocks ?? NO_MOCKS} onOpenFile={onOpenFile} />
      </div>}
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
        <td><Score value={row.score} /></td><td>{row.verdict ? VERDICT_LABEL[row.verdict] ?? row.verdict : "—"}</td>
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
        <div><dt><StagePill stage="applied" /></dt><dd className="tabular">{learn.applied}</dd></div>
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

const RECORDING_KIND: Record<RecordingInfo["kind"], string> = { interview: "Interview", practice: "Practice", notes: "Notes" };
/**
 * Your recordings (U203, U204). Every recording added is read on its own, one at a time; what it changed in Get better,
 * your interview facts, and your story bank shows in one line with Undo.
 */
function YourContent({ jobs, reviews, mocks, onOpenFile }: { jobs: JobFolderSummary[]; reviews: DebriefReviewMap; mocks: { list: SavedMock[]; readings: MockReadings }; onOpenFile: (path: string) => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof window.sensei.content.recordings>> | null>(null);
  const [message, setMessage] = useState("");
  const load = () => window.sensei.content.recordings().then(setData).catch((caught) => setMessage(messageOf(caught, "Couldn't read your recordings.")));
  useEffect(() => { void load(); }, []);
  // Files placed in the recordings folder by hand show up without a restart (#16).
  useEffect(() => window.sensei.workspace.onChanged((paths) => { if (!paths.length || paths.some(isRecordingPath)) void load(); }), []);
  const jobName = (id: string | null) => { const job = id ? jobs.find((candidate) => candidate.id === id) : null; return job ? `${jobCompany(job)}${job.title ? `, ${job.title}` : ""}` : null; };
  // The row whose chosen job is being changed.
  const [changing, setChanging] = useState<string | null>(null);
  const link = (recording: RecordingInfo, jobId: string | null) => window.sensei.content.linkRecording(recording.path, jobId).then(() => { setChanging(null); return load(); }).catch((caught) => setMessage(messageOf(caught, "Couldn't link that recording.")));
  const picker = (recording: RecordingInfo, label: string) => <select aria-label={label} value="" onChange={(event) => void link(recording, event.target.value === "none" ? null : event.target.value)}>
    <option value="" disabled>{label}</option>
    <option value="none">No job</option>
    {[...jobs].sort((a, b) => jobLabel(a).localeCompare(jobLabel(b))).map((job) => <option key={job.id} value={job.id}>{jobLabel(job)}</option>)}
  </select>;
  const recordings = [...(data?.recordings ?? [])].filter((recording) => recording.state !== "duplicate").sort((a, b) => recordingTime(b) - recordingTime(a));
  const flagged = (data?.recordings ?? []).filter((recording) => recording.state === "duplicate");
  const working = Object.values(reviews).filter((entry) => entry.state === "queued" || entry.state === "reviewing" || entry.state === "none").length;
  const why = (recording: RecordingInfo) => recording.state === "skipped" ? "Skipped" : recording.words < SHORT_RECORDING_WORDS ? `Kept, not read: ${plural(recording.words, "word")}. Agy reads ${SHORT_RECORDING_WORDS} words or more.` : null;
  return <div className="your-content">
    <section className="panel">
      <h3>Add a recording</h3>
      <RecordingAdder jobs={jobs} onAdded={(text) => { setMessage(text); void load(); }} />
      {message && <p role="status" className="export-note">{message}</p>}
    </section>
    <section className="panel">
      <h3>Recordings{recordings.length ? <span className="muted"> {recordings.length}</span> : null}</h3>
      {working > 0 && <p className="muted" role="status">Reading {plural(working, "recording")}, one at a time.</p>}
      {recordings.length ? <ul className="recording-list">{recordings.map((recording) => <li key={recording.path}>
        <span className="setup-state">{RECORDING_KIND[recording.kind]}</span>
        <span><strong title={recording.path}>{recordingTitle(recording)}</strong><small>{recordingDay(recording)} · {changing === recording.path ? picker(recording, "Job for this recording")
          : recording.chosen ? <button className="btn-link" title="Change the job" onClick={() => setChanging(recording.path)}>{jobName(recording.jobId) ?? "Not linked to a job"}</button>
          : jobName(recording.jobId ?? mockOfRecording(recording.path, mocks.list)?.session.jobId ?? null) ?? "Not linked to a job"}{changing !== recording.path && jobName(recording.suggestedJobId) && <> · <button className="btn-link" onClick={() => void link(recording, recording.suggestedJobId)}>Link to {jobName(recording.suggestedJobId)}</button> · {picker(recording, "Another job or none")}</>}</small></span>
        <button className="btn-link" onClick={() => onOpenFile(recording.path)}>Open</button>
        <div className="recording-review">{mockOfRecording(recording.path, mocks.list) ? <MockStatus file={mockOfRecording(recording.path, mocks.list)!.file} entry={mocks.readings[mockOfRecording(recording.path, mocks.list)!.file]} /> : why(recording) ? <span className="muted debrief-review-state">{why(recording)}</span> : <RecordingStatus path={recording.path} entry={reviews[recording.path]} />}</div>
      </li>)}</ul> : <p className="muted">No recordings yet.</p>}
      {flagged.length > 0 && <p className="learn-note">{flagged.map((recording) => `${recording.path.replace(/^debrief\//, "")} is an exact copy of ${recording.duplicateOf?.replace(/^debrief\//, "")}`).join("; ")}. Copies are read once; if one is filed under the wrong company, move or delete it.</p>}
    </section>
  </div>;
}

/** A practice interview's own review, where its transcript is listed: the recording reader never reads those (#798). */
function MockStatus({ file, entry }: { file: string; entry: MockReadings[string] | undefined }) {
  if (entry?.review) return <div className="debrief-review"><MockReviewView file={file} review={entry.review} onToast={toast} onPractice={null} /></div>;
  if (entry?.state === "reviewing") return <span className="muted debrief-review-state" role="status">Reading…</span>;
  if (entry?.state === "failed") return <span className="debrief-review-state"><span className="muted">{entry.message}</span> <button className="btn-link" onClick={() => void window.sensei.mock.review(file)}>Try again</button></span>;
  return <span className="muted debrief-review-state">Waiting to be read</span>;
}

/** Interviews → Your content → Add recordings (#16): pick the kind and the job, then Add files or drop them. */
function RecordingAdder({ jobs, onAdded }: { jobs: JobFolderSummary[]; onAdded: (message: string) => void }) {
  // A half-pasted debrief, its kind and job stay until it is added (#452).
  const [kind, setKind] = useUiState<RecordingKind>("interviews:add-kind", "interview");
  const [jobId, setJobId] = useUiState("interviews:add-job", "");
  const [pasted, setPasted] = useUiState("interviews:add-pasted", "");
  // Only jobs that are Interviewing can be linked (#248); a job already picked stays listed.
  const sorted = jobs.filter((job) => effectiveStatus(job) === "interviewing" || job.id === jobId).sort((a, b) => jobCompany(a).localeCompare(jobCompany(b)));
  async function add(paths?: string[]) {
    try {
      const result = paths ? await window.sensei.content.importRecordingPaths(paths, kind, jobId || null) : await window.sensei.content.addRecordings(kind, jobId || null);
      if (!result.added.length && !result.skipped.length) return;
      // The next recording is of another interview.
      if (result.added.length) setJobId("");
      const skipped = result.skipped.filter((item) => !item.reason.startsWith("already added"));
      onAdded([result.added.length ? `Added ${plural(result.added.length, "file")}.` : "", ...skipped.map((item) => `${item.name}: ${item.reason}.`)].filter(Boolean).join(" "));
    } catch (caught) { onAdded(messageOf(caught, "Couldn't add those files.")); }
  }
  async function addPasted() {
    try {
      await window.sensei.content.importRecordingText(pasted, kind, jobId || null);
      setPasted("");
      setJobId("");
      onAdded("Added your notes.");
    } catch (caught) { onAdded(messageOf(caught, "Couldn't add those notes.").replace(/^Error invoking remote method '[^']+': (Error: )?/, "")); }
  }
  return <DropArea label="Add recordings" className="context-add" types="Transcripts, captions, notes: text, Word, PDF or subtitles"
    onFiles={(paths) => void add(paths)} onChoose={() => void add()}>
    <div className="segmented" role="group" aria-label="Kind of recording">
      <button aria-pressed={kind === "interview"} onClick={() => setKind("interview")}>Real interview</button>
      <button aria-pressed={kind === "practice"} onClick={() => setKind("practice")}>Practice interview</button>
    </div>
    <textarea className="debrief-paste" value={pasted} onChange={(event) => setPasted(event.target.value)} rows={4} placeholder="Paste notes or a transcript" aria-label="Paste notes or a transcript" />
    {kind === "interview" && sorted.length > 0 && <details className="debrief-job"><summary>{jobId ? `Linked to ${(() => { const job = sorted.find((candidate) => candidate.id === jobId); return job ? jobLabel(job) : jobId; })()}` : "Link to a job (optional)"}</summary><label className="search-field"><span>Job</span><select value={jobId} onChange={(event) => setJobId(event.target.value)}>
      <option value="">No job</option>
      {sorted.map((job) => <option key={job.id} value={job.id}>{jobCompany(job)}{job.title ? `, ${job.title}` : ""}</option>)}
    </select></label></details>}
    <div className="context-add-actions">
      <button className="btn-primary" disabled={!pasted.trim()} onClick={() => void addPasted()}>Add notes</button>
    </div>
  </DropArea>;
}
