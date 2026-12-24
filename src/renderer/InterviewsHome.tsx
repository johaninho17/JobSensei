import { useEffect, useMemo, useState } from "react";
import { ContentNotice } from "./ContentNotice";
import { SHORT_RECORDING_WORDS, isRecordingPath, type RecordingKind } from "../shared/recordings";
import { RecordingStatus, useDebriefReviews } from "./DebriefReview";
import { GetBetterView } from "./GetBetter";
import { type RecordingInfo, type InterviewOverview, type JobFolderSummary } from "../shared/schemas";
import { effectiveStatus } from "../shared/tracker";
import { STAGE_LABELS, type Learnings } from "../shared/learnings";
import type { OverviewLayout } from "../shared/overview";
import { type JobAction } from "./job-actions";
import { Section } from "./Section";
import { useUiState } from "./ui-state";
import { openRoundView, useToday } from "./InterviewView";
import { activeInterviews, dayWords, interviewIsPast, interviewJobs, interviewSteps, interviewsOpen, roundAction, roundDay, stepWhen, type InterviewStep } from "../shared/interview-progress";
import { TrackerPill, displayJobName, messageOf, plural } from "./app-shared";
import { AppPage, ViewSwitch } from "./Templates";
import type { MockReview } from "../shared/mock-review";
import { reviewTrend, type TrendInput } from "../shared/review-trend";
import { DropArea } from "./DropArea";

/** The Interviews page subtab, kept for the session; other pages write it to open a subtab. */
export const INTERVIEWS_VIEW_KEY = "interviews:view";
type InterviewsView = "active" | "past" | "better" | "learned";

export function InterviewsHome({ allJobs, onSendPrompt, onOpen, onOpenFile, onOpenMock }: { allJobs: JobFolderSummary[]; onSendPrompt: (action: Pick<JobAction, "prompt" | "label">) => void; onOpen: (jobId: string, roundId?: string) => void; onOpenFile: (path: string) => void; /** Mock Interview, where mock findings are approved. */ onOpenMock?: () => void }) {
  // Current processes, past ones, Get better (U204), and recordings (#270). Kept for the session (#452); another page opens a
  // subtab by writing this key before it shows the page (the Agy page and the content notice open "learned").
  const [view, setView] = useUiState<InterviewsView>(INTERVIEWS_VIEW_KEY, "active");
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
    const steps = interviewSteps(overviews[job.id] ?? null, job.tracker?.interviews ?? [], interviewsOpen(job));
    // The round that's next, after the interviews the user recorded; once none is left, the last one.
    const step = steps.find((candidate) => candidate.state === "now") ?? steps.at(-1) ?? null;
    return { job, steps, step, day: step && step.state !== "done" ? roundDay(step.date) : null };
  }).sort((a, b) => Number(interviewIsPast(a.job)) - Number(interviewIsPast(b.job)) || (a.day ?? "9999").localeCompare(b.day ?? "9999") || Date.parse(b.job.modifiedAt) - Date.parse(a.job.modifiedAt));
  /** The one thing to do next for a process, by the same rule as the round's own main button. */
  const nextAction = (job: JobFolderSummary, step: InterviewStep | null) => {
    if (!step) return null;
    const open = (tab: "mock" | "debrief" | "questions") => () => { openRoundView(job.id, tab); onOpen(job.id, step.id); };
    switch (roundAction(step, FEATURES.mockInterview, today)) {
      case "prepare": return { label: `Prepare ${step.label.toLowerCase()}`, run: () => onSendPrompt({ prompt: `Prepare ${job.company ?? displayJobName(job.name)} ${job.title ?? ""} ${step.label.toLowerCase()} interview (job: ${job.id})`.replace(/\s+/g, " "), label: `Prepare ${step.label.toLowerCase()}` }) };
      case "debrief": return { label: "Debrief", run: open("debrief") };
      case "mock": return { label: "Mock interview", run: open("mock") };
      case "live": return { label: "Open prep", run: open("questions") };
      default: return null;
    }
  };
  /** Under the round's name: its date, or the interview before it while it is still to prepare. */
  const roundNote = (steps: InterviewStep[], step: InterviewStep) => {
    const before = steps[steps.indexOf(step) - 1];
    if (step.date || step.round?.status !== "planned" || before?.state !== "done") return stepWhen(step, today);
    return `Not prepared. ${before.label} done${before.date ? ` ${dayWords(before.date, today)}` : ""}`;
  };
  const renderRows = (list: typeof rows) => <>
    {list.length > 0 && <ul className="row-list process-list">{list.map(({ job, steps, step }) => {
      const scores = mockScores[job.id] ?? [];
      const latest = scores.at(-1);
      const action = nextAction(job, step);
      return <li key={job.id} className={`list-row process-row ${interviewIsPast(job) ? "is-closed" : ""}`}>
        <button className="process-main" onClick={() => onOpen(job.id, step?.round ? step.id : undefined)}>
          <span className="process-title"><strong>{job.company ?? displayJobName(job.name)}</strong><span>{job.title ?? "Role not recorded"}</span></span>
          <span className="process-round">{step ? <><strong>{step.label}</strong><span>{roundNote(steps, step)}</span></> : <strong>No rounds yet</strong>}</span>
          <span className="interview-row-steps" aria-label={plural(steps.length, "round")} title={steps.map((candidate) => `${candidate.label}: ${stepWhen(candidate, today)}`).join("\n")}>{steps.map((candidate) => <i key={candidate.id} className={`${candidate.state === "done" ? "is-completed" : candidate.round ? `is-${candidate.round.status}` : ""} ${candidate === step ? "is-current" : ""}`} />)}</span>
          {latest !== undefined && <span className="process-mock" title={`Mock scores, oldest first: ${scores.map((value) => value.toFixed(1)).join(", ")}`}><span className={`mock-score ${latest >= 4 ? "is-good" : latest >= 3 ? "is-mid" : "is-low"}`}>Mock {latest.toFixed(1)}</span>{scores.length > 1 && <span className="muted">{scores.slice(-4).map((value) => value.toFixed(1)).join(" → ")}</span>}</span>}
        </button>
        {!interviewIsPast(job) && action && <button className="btn-quiet btn-small process-action" onClick={action.run}>{action.label}</button>}
      </li>;
    })}</ul>}
    {!list.length && <p className="doc-inline-empty">Nothing here.</p>}
  </>;
  // Current and Past split by the rule the sidebar number counts with, so the two never disagree.
  const isCurrent = (job: JobFolderSummary) => activeInterviews([job]).length === 1;
  const current = rows.filter((row) => isCurrent(row.job)).length;
  return <AppPage className="interviews-home" title="Interviews" tip="One row per interview process: its next round, your mock scores, and the next thing to do."
    views={<ViewSwitch<InterviewsView> label="Interviews" value={view} onChange={setView}
      views={[{ id: "active", label: "Current", count: current }, { id: "past", label: "Past", count: rows.length - current }, { id: "better", label: "Get better" }, { id: "learned", label: "Recordings" }]} />}>
    <ContentNotice onOpenFindings={onOpenMock} />
    <div className="interviews-body">
      {view === "active" && renderRows(rows.filter((row) => isCurrent(row.job)))}
      {view === "past" && renderRows(rows.filter((row) => !isCurrent(row.job)))}
      {view === "better" && <GetBetterView />}
      {view === "learned" && <div className="learned">
        <YourContent jobs={allJobs} onOpenFile={onOpenFile} />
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
  const [inputs, setInputs] = useState<TrendInput[] | null>(null);
  useEffect(() => {
    const load = () => void Promise.all([
      FEATURES.mockInterview ? Promise.all([window.sensei.mock.list(), window.sensei.mock.reviews()]) : Promise.resolve(null),
      FEATURES.contentRefresh ? window.sensei.content.debriefReviews() : Promise.resolve({} as Awaited<ReturnType<typeof window.sensei.content.debriefReviews>>),
    ]).then(([mock, real]) => {
      const mocks: TrendInput[] = mock ? mock[0].flatMap((entry) => { const review = mock[1][entry.file]?.review; return review ? [{ reviewedAt: review.reviewedAt, source: "mock" as const, label: `${entry.session.company ?? "Mock"} · ${entry.session.roundLabel}`, answers: review.answers, verdict: review.overall.verdict }] : []; }) : [];
      const reals: TrendInput[] = Object.entries(real).flatMap(([path, entry]) => entry.review ? [{ reviewedAt: entry.review.reviewedAt, source: "real" as const, label: (path.split("/").pop() ?? path).replace(/\.[^.]+$/, ""), answers: entry.review.answers, verdict: entry.review.overall?.verdict ?? null }] : []);
      setInputs([...mocks, ...reals]);
    }).catch(() => setInputs([]));
    load();
    const offMock = FEATURES.mockInterview ? window.sensei.mock.onChanged(load) : () => undefined;
    const offReal = FEATURES.contentRefresh ? window.sensei.content.onDebriefReviewsChanged(load) : () => undefined;
    return () => { offMock(); offReal(); };
  }, []);
  const { rows, change } = useMemo(() => reviewTrend(inputs ?? []), [inputs]);
  if (!rows.length) return null;
  return <Section id="learn-scores" title="How your answers score" count={rows.length} defaultOpen={true}>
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

const RECORDING_KIND: Record<RecordingInfo["kind"], string> = { interview: "Interview", practice: "Practice", notes: "Notes" };
const addedOn = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", ...(new Date(iso).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
/**
 * Your recordings (U203, U204). Every recording added is read on its own, one at a time; what it changed in Get better,
 * your interview facts, and your story bank shows in one line with Undo.
 */
function YourContent({ jobs, onOpenFile }: { jobs: JobFolderSummary[]; onOpenFile: (path: string) => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof window.sensei.content.recordings>> | null>(null);
  const [message, setMessage] = useState("");
  const load = () => window.sensei.content.recordings().then(setData).catch((caught) => setMessage(messageOf(caught, "Couldn't read your recordings.")));
  useEffect(() => { void load(); }, []);
  // Files placed in the recordings folder by hand show up without a restart (#16).
  useEffect(() => window.sensei.workspace.onChanged((paths) => { if (!paths.length || paths.some(isRecordingPath)) void load(); }), []);
  const reviews = useDebriefReviews();
  const jobName = (id: string | null) => { const job = id ? jobs.find((candidate) => candidate.id === id) : null; return job ? `${job.company ?? displayJobName(job.name)}${job.title ? `, ${job.title}` : ""}` : null; };
  const recordings = [...(data?.recordings ?? [])].filter((recording) => recording.state !== "duplicate").sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  const flagged = (data?.recordings ?? []).filter((recording) => recording.state === "duplicate");
  const working = Object.values(reviews).filter((entry) => entry.state === "queued" || entry.state === "reviewing" || entry.state === "none").length;
  const why = (recording: RecordingInfo) => recording.state === "skipped" ? "Skipped" : recording.words < SHORT_RECORDING_WORDS ? `Too short to read (${recording.words} words)` : null;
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
        <span><strong>{recording.path.split("/").pop()}</strong><small>{addedOn(recording.addedAt)} · {jobName(recording.jobId) ?? "Not linked to a job"}</small></span>
        <button className="btn-link" onClick={() => onOpenFile(recording.path)}>Open</button>
        <div className="recording-review">{why(recording) ? <span className="muted debrief-review-state">{why(recording)}</span> : <RecordingStatus path={recording.path} entry={reviews[recording.path]} />}</div>
      </li>)}</ul> : <p className="muted">No recordings yet.</p>}
      {flagged.length > 0 && <p className="learn-note">{flagged.map((recording) => `${recording.path.replace(/^debrief\//, "")} is an exact copy of ${recording.duplicateOf?.replace(/^debrief\//, "")}`).join("; ")}. Copies are read once; if one is filed under the wrong company, move or delete it.</p>}
    </section>
  </div>;
}

/** Interviews → Your content → Add recordings (#16): pick the kind and the job, then Add files or drop them. */
function RecordingAdder({ jobs, onAdded }: { jobs: JobFolderSummary[]; onAdded: (message: string) => void }) {
  // A half-pasted debrief, its kind and job stay until it is added (#452).
  const [kind, setKind] = useUiState<RecordingKind>("interviews:add-kind", "interview");
  const [jobId, setJobId] = useUiState("interviews:add-job", "");
  const [pasted, setPasted] = useUiState("interviews:add-pasted", "");
  // Only jobs that are Interviewing can be linked (#248); a job already picked stays listed.
  const sorted = jobs.filter((job) => effectiveStatus(job) === "interviewing" || job.id === jobId).sort((a, b) => (a.company ?? a.name).localeCompare(b.company ?? b.name));
  async function add(paths?: string[]) {
    try {
      const result = paths ? await window.sensei.content.importRecordingPaths(paths, kind, jobId || null) : await window.sensei.content.addRecordings(kind, jobId || null);
      if (!result.added.length && !result.skipped.length) return;
      const skipped = result.skipped.filter((item) => !item.reason.startsWith("already added"));
      onAdded([result.added.length ? `Added ${plural(result.added.length, "file")}.` : "", ...skipped.map((item) => `${item.name}: ${item.reason}.`)].filter(Boolean).join(" "));
    } catch (caught) { onAdded(messageOf(caught, "Couldn't add those files.")); }
  }
  async function addPasted() {
    try {
      await window.sensei.content.importRecordingText(pasted, kind, jobId || null);
      setPasted("");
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
    {kind === "interview" && sorted.length > 0 && <details className="debrief-job"><summary>{jobId ? `Linked to ${(() => { const job = sorted.find((candidate) => candidate.id === jobId); return job?.company ?? jobId; })()}` : "Link to a job (optional)"}</summary><label className="search-field"><span>Job</span><select value={jobId} onChange={(event) => setJobId(event.target.value)}>
      <option value="">No job</option>
      {sorted.map((job) => <option key={job.id} value={job.id}>{job.company ?? displayJobName(job.name)}{job.title ? `, ${job.title}` : ""}</option>)}
    </select></label></details>}
    <div className="context-add-actions">
      <button className="btn-primary" disabled={!pasted.trim()} onClick={() => void addPasted()}>Add notes</button>
    </div>
  </DropArea>;
}
