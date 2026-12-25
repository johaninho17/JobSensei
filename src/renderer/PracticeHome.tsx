// About you → Get better (U204, U229): what every interview and mock says to work on, and the recordings it comes from.
import { useEffect, useMemo, useState } from "react";
import { ContentNotice } from "./ContentNotice";
import { SHORT_RECORDING_WORDS, isRecordingPath, type RecordingKind } from "../shared/recordings";
import { RecordingStatus, useDebriefReviews } from "./DebriefReview";
import { GetBetterView } from "./GetBetter";
import { jobLabel } from "../shared/job-company";
import { type RecordingInfo, type JobFolderSummary } from "../shared/schemas";
import { effectiveStatus, isArchived } from "../shared/tracker";
import { useUiState } from "./ui-state";
import { jobCompany, messageOf, plural } from "./app-shared";
import { AppPage, ViewSwitch } from "./Templates";
import { DropArea } from "./DropArea";
import { PastInterviews } from "./PastInterviews";

/** The open view, kept for the session; another page writes it to open the recordings. */
export const PRACTICE_VIEW_KEY = "practice:view";
type PracticeView = "better" | "recordings" | "past";

export function PracticeHome({ jobs, onOpenFile, onOpenInterview, onOpenMock }: { jobs: JobFolderSummary[]; onOpenInterview: (jobId: string, roundId?: string) => void; onOpenFile: (path: string) => void; /** Mock Interview, where mock findings are approved. */ onOpenMock?: () => void }) {
  const [view, setView] = useUiState<PracticeView>(PRACTICE_VIEW_KEY, "better");
  return <AppPage className="practice-home" title="Get better"
    views={<ViewSwitch<PracticeView> label="Get better" value={view} onChange={setView} views={[{ id: "better", label: "What to work on" }, { id: "recordings", label: "Recordings" }, { id: "past", label: "Past interviews" }]} />}>
    {/* What to work on asks about the findings itself, so the line would say them twice (U208). */}
    {view === "recordings" && <ContentNotice onOpenFindings={onOpenMock} />}
    {view === "better" ? <GetBetterView onTryMock={onOpenMock} onAddRecording={() => setView("recordings")} /> : view === "past" ? <PastInterviews jobs={jobs} onOpen={onOpenInterview} /> : <div className="learned"><YourContent jobs={jobs} onOpenFile={onOpenFile} /></div>}
  </AppPage>;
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
  const jobName = (id: string | null) => { const job = id ? jobs.find((candidate) => candidate.id === id) : null; return job ? `${jobCompany(job)}${job.title ? `, ${job.title}` : ""}` : null; };
  const recordings = [...(data?.recordings ?? [])].filter((recording) => recording.state !== "duplicate").sort((a, b) => b.addedAt.localeCompare(a.addedAt));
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
        <span><strong>{recording.path.split("/").pop()}</strong><small>{addedOn(recording.addedAt)} · {jobName(recording.jobId) ?? "Not linked to a job"}</small></span>
        <button className="btn-link" onClick={() => onOpenFile(recording.path)}>Open</button>
        <div className="recording-review">{why(recording) ? <span className="muted debrief-review-state">{why(recording)}</span> : <RecordingStatus path={recording.path} entry={reviews[recording.path]} />}</div>
      </li>)}</ul> : <p className="muted">No recordings yet.</p>}
      {flagged.length > 0 && <p className="learn-note">{flagged.map((recording) => `${recording.path.replace(/^debrief\//, "")} is an exact copy of ${recording.duplicateOf?.replace(/^debrief\//, "")}`).join("; ")}. Copies are read once; if one is filed under the wrong company, move or delete it.</p>}
    </section>
  </div>;
}

/** Get better → Recordings → Add recordings (#16): pick the kind and the job, then Add files or drop them. */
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
    {kind === "interview" && sorted.length > 0 && <details className="debrief-job"><summary>{jobId ? `Linked to ${(() => { const job = sorted.find((candidate) => candidate.id === jobId); return job ? jobLabel(job) : jobId; })()}` : "Link to a job (optional)"}</summary><label className="search-field"><span>Job</span><select value={jobId} onChange={(event) => setJobId(event.target.value)}>
      <option value="">No job</option>
      {sorted.map((job) => <option key={job.id} value={job.id}>{jobCompany(job)}{job.title ? `, ${job.title}` : ""}</option>)}
    </select></label></details>}
    <div className="context-add-actions">
      <button className="btn-primary" disabled={!pasted.trim()} onClick={() => void addPasted()}>Add notes</button>
    </div>
  </DropArea>;
}
