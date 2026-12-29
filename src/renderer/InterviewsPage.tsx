// Interviews (#798, U236): what is coming up, the one thing to do better next time, and one list of everything done:
// recordings, practice, and rounds nobody recorded. Practice is a page of its own under it.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { clockWords, localDay, parseDay } from "../shared/dates";
import { dayWords } from "../shared/interview-progress";
import { OUTCOMES, comingUp, jobsWithInterviews, prepWords, unrecordedRounds, type ComingUp, type Overviews, type Unrecorded } from "../shared/interviews-page";
import { GENERAL_JOB_ID } from "../shared/mock-interview";
import type { JobFolderSummary } from "../shared/schemas";
import { effectiveStatus, isArchived } from "../shared/tracker";
import { jobCompany, toast } from "./app-shared";
import { useDebriefReviews, type DebriefReviewMap } from "./DebriefReview";
import { BetterCard, BetterRest, hasCoaching, useGetBetter } from "./GetBetter";
import { GroupedList, type ListRow } from "./GroupedList";
import { useToday } from "./InterviewView";
import { MockDetail, mockState, useMocks, type MockReviews, type SavedMock } from "./MockDetail";
import { MockInterviewView } from "./MockInterviewView";
import { AddRecording, FIX_LABEL, LinkSuggestion, RecordingDetail, byMonth, dayOf, recordingDate, recordingDay, recordingFacts, recordingTitle, useRecordings, type Recording } from "./Recordings";
import { KeptMark, MetMark, SourceMark } from "./StageMark";
import { EmptyLine, Loading, Problem } from "./States";
import { AppPage } from "./Templates";
import { useUiState } from "./ui-state";

export type InterviewsView = "home" | "practice";
/** What the Practice page starts with; `question` starts at once with only that one. */
type Pick = { jobId?: string; roundId?: string; role?: string; question?: string };

const FIRST_UP = 4;
const FIRST_DONE = 10;

export function InterviewsPage({ view, onView, loading, jobs, onOpenFile, onOpenInterview, onOpenJobs }: {
  view: InterviewsView;
  /** Opens the page or its Practice page; the frame's Back leads from one to the other. */
  onView: (view: InterviewsView) => void;
  /** The jobs are still being read, so the page would wrongly say there is nothing. */
  loading: boolean;
  jobs: JobFolderSummary[];
  onOpenFile: (path: string) => void;
  onOpenInterview: (jobId: string, roundId?: string) => void;
  onOpenJobs: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState<Pick>({});
  const practice = (next: Pick) => { setPick(next); onView("practice"); };
  if (view === "practice") return <Practice jobs={jobs} pick={pick} onStarted={() => setPick(({ question: _asked, ...rest }) => rest)} onBack={() => onView("home")} onOpenFile={onOpenFile} />;
  return <AppPage className="interviews-page" title="Interviews" actions={<>
    <button className="btn-quiet" onClick={() => setAdding(true)}>Add a recording</button>
    {FEATURES.mockInterview && <button className="btn-primary" onClick={() => practice({})}>Practice</button>}
  </>}>
    {loading ? null : <Home jobs={jobs} onPractice={practice} onAdd={() => setAdding(true)} onOpenFile={onOpenFile} onOpenInterview={onOpenInterview} onOpenJobs={onOpenJobs} />}
    {adding && <AddRecording jobs={jobs} onClose={() => setAdding(false)} />}
  </AppPage>;
}

/** Interviewing jobs, the last changed first, with the picked one there whatever its status. */
function Practice({ jobs, pick, onStarted, onBack, onOpenFile }: { jobs: JobFolderSummary[]; pick: Pick; onStarted: () => void; onBack: () => void; onOpenFile: (path: string) => void }) {
  const current = jobs.filter((job) => job.id === pick.jobId || (effectiveStatus(job) === "interviewing" && !isArchived(job))).sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt));
  return <AppPage className="interviews-page" title="Practice" actions={<button className="btn-quiet" onClick={onBack}>Back to Interviews</button>}>
    <MockInterviewView jobs={current} defaultJobId={pick.jobId} defaultRoundId={pick.roundId} defaultRole={pick.role} practice={pick.question ? { question: pick.question } : null} onPracticeStarted={onStarted} onToast={toast} onOpenFile={onOpenFile} />
  </AppPage>;
}

/** The rounds of every job that has or had interviews; a job is missing until it is read. */
function useOverviews(jobs: JobFolderSummary[]): Overviews {
  const [overviews, setOverviews] = useUiState<Overviews>("interviews:page-overviews", {});
  const asked = useMemo(() => jobsWithInterviews(jobs), [jobs]);
  useEffect(() => {
    if (!asked.length) return;
    let cancelled = false;
    void Promise.all(asked.map(async (job) => [job.id, await window.sensei.interviews.getOverview(job.id).catch(() => null)] as const))
      .then((entries) => { if (!cancelled) setOverviews(Object.fromEntries(entries)); });
    return () => { cancelled = true; };
  }, [asked]);
  return overviews;
}

function Home({ jobs, onPractice, onAdd, onOpenFile, onOpenInterview, onOpenJobs }: { jobs: JobFolderSummary[]; onPractice: (pick: Pick) => void; onAdd: () => void; onOpenFile: (path: string) => void; onOpenInterview: (jobId: string, roundId?: string) => void; onOpenJobs: () => void }) {
  const today = useToday();
  const overviews = useOverviews(jobs);
  const better = useGetBetter();
  const [restOpen, setRestOpen] = useUiState("interviews:better-open", false);
  const [allUp, setAllUp] = useUiState("interviews:all-coming", false);
  const read = jobsWithInterviews(jobs).every((job) => job.id in overviews);
  const coming = comingUp(jobs, overviews, today);
  const coach = better.list && hasCoaching(better.list) ? better.list : null;
  return <>
    <div className={`iv-home${coach || better.problem ? " has-better" : ""}`}>
      <section className="iv-coming" aria-label="Coming up">
        <h2>Coming up</h2>
        {!read && !coming.length ? <Loading /> : !coming.length ? <EmptyLine action={<button className="btn-quiet btn-small" onClick={onOpenJobs}>Go to your jobs</button>}>No interviews coming up.</EmptyLine>
          : <ul>{(allUp ? coming : coming.slice(0, FIRST_UP)).map((entry) => <ComingCard key={`${entry.job.id}:${entry.step.id}`} entry={entry} today={today} onOpen={() => onOpenInterview(entry.job.id, entry.step.round?.id)} onPractice={() => onPractice({ jobId: entry.job.id, roundId: entry.step.round?.id })} />)}</ul>}
        {coming.length > FIRST_UP && <button className="btn-link" aria-expanded={allUp} onClick={() => setAllUp(!allUp)}>{allUp ? "Show fewer" : `Show all ${coming.length}`}</button>}
      </section>
      {better.problem ? <Problem>{better.problem}</Problem> : coach && <div className="iv-better">
        <BetterCard list={coach} titles={better.titles} open={restOpen} onToggle={() => setRestOpen(!restOpen)} />
        {restOpen && <BetterRest list={coach} titles={better.titles} />}
      </div>}
    </div>
    <Done jobs={jobs} overviews={overviews} ready={read} today={today} onPractice={onPractice} onAdd={onAdd} onOpenFile={onOpenFile} onOpenInterview={onOpenInterview} />
  </>;
}

function ComingCard({ entry: { job, step, day, when }, today, onOpen, onPractice }: { entry: ComingUp; today: string; onOpen: () => void; onPractice: () => void }) {
  const date = day ? parseDay(day) : null;
  const part = (options: Intl.DateTimeFormatOptions) => date!.toLocaleDateString(undefined, options);
  const prep = prepWords(step.round!);
  const time = step.round!.scheduledTime;
  return <li className="iv-next">
    <div className="iv-day">{date ? <><span className="sr-only">{day === today ? "Today, " : ""}{part({ weekday: "long", month: "long", day: "numeric" })}</span><span aria-hidden="true">{day === today ? "Today" : part({ weekday: "short" })}</span><strong aria-hidden="true">{part({ day: "numeric" })}</strong><span aria-hidden="true">{part({ month: "short" })}</span></> : <span>No date yet</span>}</div>
    <div className="iv-next-words">
      <button type="button" className="iv-next-open" onClick={onOpen}>{step.label}{time ? `, ${clockWords(time)}` : ""}</button>
      <p className="muted">{[jobCompany(job), job.title].filter(Boolean).join(", ")}</p>
      {when === "passed" ? <p className="iv-prep is-missing"><SourceMark source="check" />Nothing written down yet</p> : <p className={`iv-prep${prep.ready ? "" : " is-missing"}`}>{prep.ready ? <MetMark /> : <SourceMark source="check" />}{prep.words}</p>}
    </div>
    {when === "passed" ? <button className="btn-quiet" onClick={onOpen}>Say how it went</button>
      : prep.ready && FEATURES.mockInterview ? <button className="btn-quiet" aria-label={`Practice for ${jobCompany(job)}, ${step.label}`} onClick={onPractice}>Practice</button>
      : <button className="btn-quiet" aria-label={`Prepare for ${jobCompany(job)}, ${step.label}`} onClick={onOpen}>{prep.ready ? "Open" : "Prepare"}</button>}
  </li>;
}

const Outcome = ({ verdict }: { verdict: keyof typeof OUTCOMES | null | undefined }) => verdict ? <span className={`outcome is-${OUTCOMES[verdict].id}`}>{OUTCOMES[verdict].words}</span> : null;
const lower = (text: string) => text && text[0]!.toLowerCase() + text.slice(1);
const doneTitle = (kind: "recording" | "practice" | "round", word: string, round: string): ReactNode => <><KeptMark kind={kind} />{[word, lower(round)].filter(Boolean).join(", ")}</>;

/** `at` is null when nobody said the day; such a row stands after the dated ones. */
type DoneRow = { at: Date | null; row: ListRow };
type RowActions = { jobs: JobFolderSummary[]; onPractice: (pick: Pick) => void; onOpenFile: (path: string) => void; onOpenInterview: (jobId: string, roundId?: string) => void };

function recordingRow(recording: Recording, reviews: DebriefReviewMap, reload: () => void, { jobs, onOpenFile, onOpenInterview }: RowActions): DoneRow {
  const facts = recordingFacts(recording, jobs, reviews);
  const practice = recording.kind === "practice";
  return { at: recordingDate(recording), row: {
    id: recording.path,
    title: doneTitle(practice ? "practice" : "recording", practice ? "Practice" : recording.kind === "notes" ? "Notes" : "Recording", facts.stage),
    place: [facts.job ? jobCompany(facts.job) : recordingTitle(recording, null), recording.who].filter(Boolean).join(", "),
    facts: [recordingDay(recording), <Outcome key="outcome" verdict={facts.entry?.review?.overall?.verdict} />],
    quiet: !facts.fix,
    state: facts.state,
    actions: facts.suggested ? <LinkSuggestion recording={recording} job={facts.suggested} onChanged={reload} /> : undefined,
    detail: <RecordingDetail recording={recording} jobs={jobs} entry={facts.entry} short={facts.short} onOpenFile={onOpenFile} onOpenJob={onOpenInterview} onChanged={reload} />,
  } };
}

function mockRow({ file, session }: SavedMock, reviews: MockReviews, reload: () => void, { jobs, onPractice, onOpenFile, onOpenInterview }: RowActions): DoneRow {
  const entry = reviews[file];
  const fix = entry?.review?.overall.topFixes[0];
  const general = session.jobId === GENERAL_JOB_ID;
  return { at: new Date(session.startedAt), row: {
    id: `mock:${file}`,
    title: doneTitle("practice", "Practice", session.roundLabel),
    place: session.company ?? session.title ?? "No company",
    facts: [dayOf(new Date(session.startedAt)), <Outcome key="outcome" verdict={entry?.review?.overall.verdict} />],
    quiet: !fix,
    state: fix ?? mockState(session, entry),
    detail: <MockDetail file={file} entry={entry} onToast={toast} onOpenFile={onOpenFile} onRemoved={reload}
      onOpenJob={jobs.some((job) => job.id === session.jobId) ? () => onOpenInterview(session.jobId, session.roundId) : undefined}
      onPractice={general || jobs.some((job) => job.id === session.jobId) ? (question) => onPractice({ jobId: session.jobId, roundId: session.roundId, role: general ? session.title ?? "" : undefined, question }) : null} />,
  } };
}

function roundRow({ job, step, day }: Unrecorded, today: string, { onOpenInterview }: RowActions): DoneRow {
  return { at: day ? parseDay(day) : null, row: {
    id: `round:${job.id}:${step?.id ?? "prep"}`,
    title: doneTitle("round", "Interview", step && step.label !== "Interview" ? step.label : ""),
    place: jobCompany(job),
    facts: [day ? dayWords(day, today).replace(/^\w+ /, "") : "", null],
    quiet: true,
    state: step ? "No recording" : "Prepared only",
    onOpen: () => onOpenInterview(job.id, step?.round?.id),
  } };
}

/** Everything done, newest first, whatever it left behind. */
export function doneRows({ recordings, reviews, mocks, mockReviews, rounds, today, reload, actions }: { recordings: Recording[]; reviews: DebriefReviewMap; mocks: SavedMock[]; mockReviews: MockReviews; rounds: Unrecorded[]; today: string; reload: { recordings: () => void; mocks: () => void }; actions: RowActions }): DoneRow[] {
  // A mock's transcript lies among the recordings too: the mock's own row has its review, so the file gets none.
  const transcripts = new Set(mocks.map((mock) => mock.file.replace(/\.json$/, "")));
  const isTranscript = (path: string) => /(?:^|\/)mocks\//.test(path) && transcripts.has(path.split("/").pop()!.replace(/\.[a-z0-9]+$/i, ""));
  return [
    ...recordings.filter((recording) => recording.state !== "duplicate" && !isTranscript(recording.path)).map((recording) => recordingRow(recording, reviews, reload.recordings, actions)),
    ...mocks.map((mock) => mockRow(mock, mockReviews, reload.mocks, actions)),
    ...rounds.map((round) => roundRow(round, today, actions)),
  // By the day, as the rows say it; on one day the later one first where the time is known.
  ].sort((a, b) => !a.at || !b.at ? Number(!a.at) - Number(!b.at) : localDay(b.at).localeCompare(localDay(a.at)) || b.at.getTime() - a.at.getTime());
}

function Done({ jobs, overviews, ready, today, onPractice, onAdd, onOpenFile, onOpenInterview }: { jobs: JobFolderSummary[]; overviews: Overviews; ready: boolean; today: string; onPractice: (pick: Pick) => void; onAdd: () => void; onOpenFile: (path: string) => void; onOpenInterview: (jobId: string, roundId?: string) => void }) {
  const { recordings, problem, load } = useRecordings();
  const reviews = useDebriefReviews();
  const { mocks, reviews: mockReviews, load: loadMocks } = useMocks();
  const [openId, setOpenId] = useState<string | null>(null);
  const [all, setAll] = useUiState("interviews:all-done", false);
  if (problem) return <Problem>{problem}</Problem>;
  if (!recordings || !mocks || !ready) return <Loading>Reading your interviews…</Loading>;
  const rows = doneRows({ recordings, reviews, mocks, mockReviews, rounds: unrecordedRounds(jobs, overviews, recordings, today), today, reload: { recordings: load, mocks: loadMocks }, actions: { jobs, onPractice, onOpenFile, onOpenInterview } });
  const copies = recordings.filter((recording) => recording.state === "duplicate");
  const shown = all ? rows : rows.slice(0, FIRST_DONE);
  const undated = shown.filter((entry) => !entry.at);
  const months = [...byMonth(shown.filter((entry) => entry.at), (entry) => entry.at!), ...(undated.length ? [{ id: "undated", title: "No date", rows: undated }] : [])];
  return <section className="iv-done" aria-label="Done">
    <h2>Done</h2>
    {rows.length ? <GroupedList label="Recordings and practice" storeKey="interviews-done" columns="done" openId={openId} onOpenRow={setOpenId}
      groups={months.map((month, index) => ({ id: month.id, title: month.title, label: index === 0 ? FIX_LABEL : undefined, rows: month.rows.map((entry) => entry.row) }))} />
      : <EmptyLine action={<button className="btn-quiet btn-small" onClick={onAdd}>Add a recording</button>}>No recordings or practice yet.</EmptyLine>}
    {rows.length > FIRST_DONE && <button className="btn-link iv-more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>}
    {copies.length > 0 && <ul className="recording-copies muted">{copies.map((recording) => <li key={recording.path}>{recording.path.split("/").pop()} is an exact copy of {recording.duplicateOf?.split("/").pop()}.</li>)}</ul>}
  </section>;
}
