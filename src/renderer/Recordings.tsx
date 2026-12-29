// Recordings and notes of real interviews and practice (U203, U229): what a row says and opens, the job page's list, and
// the window that adds one. The list of all of them is on Interviews (InterviewsPage.tsx). A row says which interview it was and the first thing to do better; it opens for the whole reading.
import { useEffect, useState } from "react";
import { jobLabel } from "../shared/job-company";
import { SHORT_RECORDING_WORDS, isOfRound, isRecordingPath, recordingLabel, stageOf, type RecordingKind } from "../shared/recordings";
import { parseDay } from "../shared/dates";
import type { InterviewRound, JobFolderSummary, RecordingInfo } from "../shared/schemas";
import { effectiveStatus } from "../shared/tracker";
import { RecordingStatus, useDebriefReviews, type DebriefReviewMap } from "./DebriefReview";
import { Dialog } from "./Dialog";
import { DropArea } from "./DropArea";
import { Field } from "./Field";
import { GroupedList, type ListRow } from "./GroupedList";
import { Problem } from "./States";
import { jobCompany, messageOf, plural, toast } from "./app-shared";
import { useUiState } from "./ui-state";

/** What a recording says about itself, once the app reads it (#730). A file without a fact shows none. */
type Facts = { title?: string | null; date?: string; dateFrom?: "file" | "name" | "added"; who?: string | null; suggestedJobId?: string | null };
export type Recording = RecordingInfo & Facts;
type LinkRecording = (path: string, jobId: string | null) => Promise<void>;
const linkRecording = (): LinkRecording | undefined => (window.sensei.content as { linkRecording?: LinkRecording }).linkRecording;

export const dayOf = (date: Date) => date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
/** The day of the interview when the file says it; otherwise the day it was added, and it says so. */
export function recordingDay(recording: Pick<Recording, "date" | "dateFrom" | "addedAt">): string {
  return recording.date && recording.dateFrom !== "added" ? dayOf(parseDay(recording.date)) : `Added ${dayOf(new Date(recording.addedAt))}`;
}

const jobName = (job: JobFolderSummary) => [jobCompany(job), job.title].filter(Boolean).join(", ");
export const sentence = (text: string) => text && text[0]!.toUpperCase() + text.slice(1);

/** Which interview it was: the linked job, else the file's own title, else its name in words. */
/** When it took place, or when it was added while nothing says more. */
export const recordingDate = (recording: Recording): Date => recording.date ? parseDay(recording.date) : new Date(recording.addedAt);
/** Rows under the month they belong to, in the order given. */
export function byMonth<T>(rows: T[], when: (row: T) => Date): Array<{ id: string; title: string; rows: T[] }> {
  const months: Array<{ id: string; title: string; rows: T[] }> = [];
  for (const row of rows) {
    const title = when(row).toLocaleDateString("en-US", { month: "long", year: "numeric" });
    const month = months.find((candidate) => candidate.id === title);
    if (month) month.rows.push(row); else months.push({ id: title, title, rows: [row] });
  }
  return months;
}
export function recordingTitle(recording: Recording, job: JobFolderSummary | null): string {
  return job ? jobName(job) : recording.title || recordingLabel(recording.path, null).replace(" · ", ", ");
}

const WAITING: Partial<Record<string, string>> = { queued: "Waiting to be read", none: "Waiting to be read", reviewing: "Reading…", failed: "Not read" };

export const FIX_LABEL = "First thing to do better";
const fixOf = (entry: DebriefReviewMap[string] | undefined) => entry?.review?.overall?.topFixes[0];

/** What a row says about a recording, on its job's page and on Interviews alike. */
export function recordingFacts(recording: Recording, jobs: JobFolderSummary[], reviews: DebriefReviewMap) {
  const entry = reviews[recording.path];
  const short = recording.state !== "skipped" && recording.words < SHORT_RECORDING_WORDS;
  const said = stageOf((recording.path.split("/").pop() ?? "").replace(recording.jobId ?? "", ""))?.replace(/-/g, " ") ?? "";
  const fix = entry?.review?.overall?.topFixes[0];
  return {
    job: jobs.find((candidate) => candidate.id === recording.jobId) ?? null,
    suggested: recording.jobId ? null : jobs.find((candidate) => candidate.id === recording.suggestedJobId) ?? null,
    entry, short, fix,
    stage: said === "interview" ? "" : said,
    state: fix ?? (short ? "Short, not read" : recording.state === "skipped" ? "Skipped" : WAITING[entry?.state ?? ""] ?? ""),
  };
}

async function linkTo(recording: Recording, jobId: string | null, onChanged: () => void) {
  try { await linkRecording()?.(recording.path, jobId); onChanged(); } catch (caught) { toast(messageOf(caught, "Couldn't link it.")); }
}

/** Offers the job a recording's title names; it is linked only on a click (#730). */
export function LinkSuggestion({ recording, job, onChanged }: { recording: Recording; job: JobFolderSummary; onChanged: () => void }) {
  return linkRecording() ? <button type="button" className="btn-quiet btn-small" title={jobName(job)} onClick={() => void linkTo(recording, job.id, onChanged)}>Link to {jobCompany(job)}</button> : null;
}

/** The whole reading, the file, and the job it belongs to. */
export function RecordingDetail({ recording, jobs, entry, short, inJob = false, onOpenFile, onOpenJob, onChanged }: { recording: Recording; jobs: JobFolderSummary[]; entry: DebriefReviewMap[string] | undefined; short: boolean; inJob?: boolean; onOpenFile: (path: string) => void; onOpenJob?: (jobId: string) => void; onChanged: () => void }) {
  return <div className="recording-detail">
    {short ? <p className="muted">{plural(recording.words, "word")}, kept for you. Agy reads {SHORT_RECORDING_WORDS} words or more.</p> : <RecordingStatus path={recording.path} entry={entry} />}
    <div className="line-choices">
      <button type="button" className="btn-quiet btn-small" onClick={() => onOpenFile(recording.path)}>Open the file</button>
      {onOpenJob && recording.jobId && jobs.some((job) => job.id === recording.jobId) && <button type="button" className="btn-quiet btn-small" onClick={() => onOpenJob(recording.jobId!)}>Open the job</button>}
      {!inJob && linkRecording() && <label className="recording-job"><span>Job</span><select value={recording.jobId ?? ""} onChange={(event) => void linkTo(recording, event.target.value || null, onChanged)}>
        <option value="">No job</option>
        {jobs.filter((candidate) => candidate.id === recording.jobId || candidate.id === recording.suggestedJobId || ["interviewing", "offer"].includes(effectiveStatus(candidate))).map((candidate) => <option key={candidate.id} value={candidate.id}>{jobName(candidate)}</option>)}
      </select></label>}
    </div>
  </div>;
}

/** A row on the job's own page, where its name is known: the row leads with the round. */
function jobRecordingRow(recording: Recording, { job, reviews, onOpenFile, onChanged }: { job: JobFolderSummary; reviews: DebriefReviewMap; onOpenFile: (path: string) => void; onChanged: () => void }): ListRow {
  const facts = recordingFacts(recording, [job], reviews);
  return {
    id: recording.path,
    title: sentence(facts.stage) || recording.title || "Interview",
    place: recording.who || (recording.kind === "notes" ? "Notes" : null),
    facts: [recordingDay(recording)],
    quiet: !facts.fix,
    state: facts.state,
    detail: <RecordingDetail recording={recording} jobs={[job]} entry={facts.entry} short={facts.short} inJob onOpenFile={onOpenFile} onChanged={onChanged} />,
  };
}

export function useRecordings() {
  const [recordings, setRecordings] = useUiState<Recording[] | null>("recordings:list", null);
  const [problem, setProblem] = useState("");
  const load = () => void window.sensei.content.recordings().then((next) => { setRecordings(next.recordings); setProblem(""); }).catch((caught) => setProblem(messageOf(caught, "Couldn't read your recordings.")));
  useEffect(load, []);
  // A file added here or put in the folder by hand shows without a restart (#16).
  useEffect(() => window.sensei.workspace.onChanged((paths) => { if (!paths.length || paths.some(isRecordingPath)) load(); }), []);
  return { recordings, problem, load };
}

const newestFirst = (a: Recording, b: Recording) => (b.date ?? b.addedAt).localeCompare(a.date ?? a.addedAt) || b.addedAt.localeCompare(a.addedAt);

/** One job's recordings and notes on its Interview tab (#282), this round's first. Practice is in the Practice view. */
export function JobDebriefs({ job, round, onOpenFile }: { job: JobFolderSummary; round: InterviewRound | null; onOpenFile: (path: string) => void }) {
  const { recordings, load } = useRecordings();
  const reviews = useDebriefReviews();
  const [openId, setOpenId] = useState<string | null>(null);
  const own = (recordings ?? []).filter((recording) => recording.jobId === job.id && recording.kind !== "practice" && recording.state !== "duplicate");
  if (!own.length) return null;
  const sorted = [...own].sort((a, b) => Number(isOfRound(b.path, round)) - Number(isOfRound(a.path, round)) || newestFirst(a, b));
  return <GroupedList label="Recordings and notes of this job" storeKey={`job-recordings:${job.id}`} columns="recordings" openId={openId} onOpenRow={setOpenId} groups={[{ id: "recordings", title: "This job", tone: "look", label: sorted.some((recording) => fixOf(reviews[recording.path])) ? FIX_LABEL : undefined, rows: sorted.map((recording) => jobRecordingRow(recording, { job, reviews, onOpenFile, onChanged: load })) }]} />;
}

/** Adds recording files straight to one job, from its Interview tab: the picker opens at once. */
export async function addJobRecordings(jobId: string): Promise<void> {
  const result = await window.sensei.content.addRecordings("interview", jobId);
  if (result.added.length) toast(`Added ${plural(result.added.length, "recording")}.`);
}

/** Adds a recording or notes: paste, drop or choose. What is typed stays until it is added (#452). */
export function AddRecording({ jobs, onClose }: { jobs: JobFolderSummary[]; onClose: () => void }) {
  const [kind, setKind] = useUiState<RecordingKind>("interviews:add-kind", "interview");
  const [jobId, setJobId] = useUiState("interviews:add-job", "");
  const [pasted, setPasted] = useUiState("interviews:add-pasted", "");
  const [problem, setProblem] = useState("");
  // Only jobs that are Interviewing can be linked (#248); a job already picked stays listed.
  const sorted = jobs.filter((job) => effectiveStatus(job) === "interviewing" || job.id === jobId).sort((a, b) => jobCompany(a).localeCompare(jobCompany(b)));
  async function add(paths?: string[]) {
    try {
      const result = paths ? await window.sensei.content.importRecordingPaths(paths, kind, jobId || null) : await window.sensei.content.addRecordings(kind, jobId || null);
      if (!result.added.length && !result.skipped.length) return;
      if (result.skipped.length) setProblem(result.skipped.map((item) => `${item.name}: ${item.reason}.`).join(" "));
      // The next recording is of another interview: the job is not carried over.
      if (result.added.length) { toast(`Added ${plural(result.added.length, "recording")}.`); setJobId(""); }
      if (result.added.length && !result.skipped.length) onClose();
    } catch (caught) { setProblem(messageOf(caught, "Couldn't add those files.")); }
  }
  async function addPasted() {
    try {
      await window.sensei.content.importRecordingText(pasted, kind, jobId || null);
      setPasted("");
      setJobId("");
      toast("Added your notes.");
      onClose();
    } catch (caught) { setProblem(messageOf(caught, "Couldn't add those notes.")); }
  }
  return <Dialog title="Add a recording or notes" size="m" className="add-recording" onClose={onClose} onSubmit={() => { if (pasted.trim()) void addPasted(); }}
    actions={<><button type="button" className="btn-quiet" onClick={onClose}>Close</button><button className="btn-primary" disabled={!pasted.trim()}>Add</button></>}>
    <textarea value={pasted} onChange={(event) => setPasted(event.target.value)} rows={7} placeholder="Paste a transcript or your notes" aria-label="Transcript or notes" />
    <DropArea label="Recording files" types="Text, Word, PDF or subtitles" onFiles={(paths) => void add(paths)} onChoose={() => void add()} />
    <div className="add-recording-facts">
      <div className="segmented" role="group" aria-label="Kind of recording">
        <button type="button" aria-pressed={kind === "interview"} onClick={() => setKind("interview")}>Real interview</button>
        <button type="button" aria-pressed={kind === "practice"} onClick={() => setKind("practice")}>Practice</button>
      </div>
      {kind === "interview" && sorted.length > 0 && <Field label="Job (optional)">{(props) => <select {...props} value={jobId} onChange={(event) => setJobId(event.target.value)}>
        <option value="">No job</option>
        {sorted.map((job) => <option key={job.id} value={job.id}>{jobLabel(job)}</option>)}
      </select>}</Field>}
    </div>
    {problem && <Problem>{problem}</Problem>}
  </Dialog>;
}
