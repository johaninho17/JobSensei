// Recordings and notes of real interviews and practice (U203, U229): the list, one row each, and the window that adds
// one. A row says which interview it was and the first thing to do better; it opens for the whole reading.
import { useEffect, useState } from "react";
import { jobLabel } from "../shared/job-company";
import { SHORT_RECORDING_WORDS, isRecordingPath, recordingLabel, stageOf, type RecordingKind } from "../shared/recordings";
import { parseDay } from "../shared/dates";
import type { InterviewRound, JobFolderSummary, RecordingInfo } from "../shared/schemas";
import { effectiveStatus } from "../shared/tracker";
import { RecordingStatus, useDebriefReviews, type DebriefReviewMap } from "./DebriefReview";
import { Dialog } from "./Dialog";
import { DropArea } from "./DropArea";
import { Field } from "./Field";
import { GroupedList, type ListRow } from "./GroupedList";
import { EmptyLine, Loading, Problem } from "./States";
import { jobCompany, messageOf, plural, toast } from "./app-shared";
import { useUiState } from "./ui-state";

/** What a recording says about itself, once the app reads it (#730). A file without a fact shows none. */
type Facts = { title?: string | null; date?: string; dateFrom?: "file" | "name" | "added"; who?: string | null; suggestedJobId?: string | null };
type Recording = RecordingInfo & Facts;
type LinkRecording = (path: string, jobId: string | null) => Promise<void>;
const linkRecording = (): LinkRecording | undefined => (window.sensei.content as { linkRecording?: LinkRecording }).linkRecording;

const dayOf = (date: Date) => date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
/** The day of the interview when the file says it; otherwise the day it was added, and it says so. */
export function recordingDay(recording: Pick<Recording, "date" | "dateFrom" | "addedAt">): string {
  return recording.date && recording.dateFrom !== "added" ? dayOf(parseDay(recording.date)) : `Added ${dayOf(new Date(recording.addedAt))}`;
}

const jobName = (job: JobFolderSummary) => [jobCompany(job), job.title].filter(Boolean).join(", ");
const sentence = (text: string) => text && text[0]!.toUpperCase() + text.slice(1);

/** Which interview it was: the linked job, else the file's own title, else its name in words. */
/** When it took place, or when it was added while nothing says more. */
const recordingDate = (recording: Recording): Date => recording.date ? parseDay(recording.date) : new Date(recording.addedAt);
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

const FIX_LABEL = "First thing to do better";
const fixOf = (entry: DebriefReviewMap[string] | undefined) => entry?.review?.overall?.topFixes[0];

function recordingRow(recording: Recording, { jobs, reviews, inJob = false, onOpenFile, onChanged }: { jobs: JobFolderSummary[]; reviews: DebriefReviewMap; /** On the job's own page its name is known: the row leads with the round. */ inJob?: boolean; onOpenFile: (path: string) => void; onChanged: () => void }): ListRow {
  const job = jobs.find((candidate) => candidate.id === recording.jobId) ?? null;
  const suggested = recording.jobId ? null : jobs.find((candidate) => candidate.id === recording.suggestedJobId) ?? null;
  const entry = reviews[recording.path];
  const short = recording.state !== "skipped" && recording.words < SHORT_RECORDING_WORDS;
  const said = stageOf((recording.path.split("/").pop() ?? "").replace(recording.jobId ?? "", ""))?.replace(/-/g, " ") ?? "";
  const stage = said === "interview" ? "" : sentence(said);
  const fix = fixOf(entry);
  const link = async (jobId: string | null) => {
    try { await linkRecording()?.(recording.path, jobId); onChanged(); } catch (caught) { toast(messageOf(caught, "Couldn't link it.")); }
  };
  return {
    id: recording.path,
    title: inJob ? stage || recording.title || "Interview" : recordingTitle(recording, job),
    // The round is said once: a recording with no job and no title is named after it.
    place: recording.who || (inJob || !(job || recording.title) ? null : stage) || (recording.kind === "practice" ? "Practice" : recording.kind === "notes" ? "Notes" : null),
    facts: [recordingDay(recording)],
    quiet: !fix,
    state: fix ?? (short ? "Short, not read" : recording.state === "skipped" ? "Skipped" : WAITING[entry?.state ?? ""] ?? ""),
    actions: suggested && linkRecording() ? <button type="button" className="btn-quiet btn-small" title={jobName(suggested)} onClick={() => void link(suggested.id)}>Link to {jobCompany(suggested)}</button> : undefined,
    detail: <div className="recording-detail">
      {short ? <p className="muted">{plural(recording.words, "word")}, kept for you. Agy reads {SHORT_RECORDING_WORDS} words or more.</p> : <RecordingStatus path={recording.path} entry={entry} />}
      <div className="line-choices">
        <button type="button" className="btn-quiet btn-small" onClick={() => onOpenFile(recording.path)}>Open the file</button>
        {!inJob && linkRecording() && <label className="recording-job"><span>Job</span><select value={recording.jobId ?? ""} onChange={(event) => void link(event.target.value || null)}>
          <option value="">No job</option>
          {jobs.filter((candidate) => candidate.id === recording.jobId || candidate.id === recording.suggestedJobId || ["interviewing", "offer"].includes(effectiveStatus(candidate))).map((candidate) => <option key={candidate.id} value={candidate.id}>{jobName(candidate)}</option>)}
        </select></label>}
      </div>
    </div>,
  };
}

function useRecordings() {
  const [recordings, setRecordings] = useUiState<Recording[] | null>("recordings:list", null);
  const [problem, setProblem] = useState("");
  const load = () => void window.sensei.content.recordings().then((next) => { setRecordings(next.recordings); setProblem(""); }).catch((caught) => setProblem(messageOf(caught, "Couldn't read your recordings.")));
  useEffect(load, []);
  // A file added here or put in the folder by hand shows without a restart (#16).
  useEffect(() => window.sensei.workspace.onChanged((paths) => { if (!paths.length || paths.some(isRecordingPath)) load(); }), []);
  return { recordings, problem, load };
}

const newestFirst = (a: Recording, b: Recording) => (b.date ?? b.addedAt).localeCompare(a.date ?? a.addedAt) || b.addedAt.localeCompare(a.addedAt);

/** Every recording, the latest interview first. Exact copies are named once, under the list. */
export function RecordingsList({ jobs, onOpenFile }: { jobs: JobFolderSummary[]; onOpenFile: (path: string) => void }) {
  const { recordings, problem, load } = useRecordings();
  const reviews = useDebriefReviews();
  const [openId, setOpenId] = useState<string | null>(null);
  if (problem) return <Problem>{problem}</Problem>;
  if (!recordings) return <Loading>Reading your recordings…</Loading>;
  const copies = recordings.filter((recording) => recording.state === "duplicate");
  const own = recordings.filter((recording) => recording.state !== "duplicate").sort(newestFirst);
  if (!own.length) return <EmptyLine>No recordings yet.</EmptyLine>;
  const months = byMonth(own, recordingDate);
  // The column is named once, where its first entry stands.
  const named = months.findIndex((month) => month.rows.some((recording) => fixOf(reviews[recording.path])));
  return <>
    <GroupedList label="Recordings" storeKey="recordings" columns="recordings" openId={openId} onOpenRow={setOpenId} groups={months.map((month, index) => ({ ...month, tone: "look" as const, label: index === named ? FIX_LABEL : undefined, rows: month.rows.map((recording) => recordingRow(recording, { jobs, reviews, onOpenFile, onChanged: load })) }))} />
    {copies.length > 0 && <ul className="recording-copies muted">{copies.map((recording) => <li key={recording.path}>{recording.path.split("/").pop()} is an exact copy of {recording.duplicateOf?.split("/").pop()}.</li>)}</ul>}
  </>;
}

/** Words in a recording's file name that say which round it was. */
const ROUND_WORDS: Array<[RegExp, RegExp]> = [
  [/recruit|screen/i, /recruit|screen|phone/i],
  [/hiring|manager/i, /hiring|manager|\bhm\b/i],
  [/practical|technical|challenge|case/i, /practical|technical|tech|challenge|case|assessment/i],
  [/final|panel|onsite/i, /final|panel|onsite|on-site/i],
];
/** Whether a recording's file name says it is of this round. */
export function isOfRound(path: string, round: Pick<InterviewRound, "id" | "label"> | null): boolean {
  const words = round && ROUND_WORDS.find(([pattern]) => pattern.test(`${round.id} ${round.label}`))?.[1];
  return Boolean(words && words.test(path.split("/").pop() ?? ""));
}

/** One job's recordings and notes on its Interview tab (#282), this round's first. Practice is in the Practice view. */
export function JobDebriefs({ job, round, onOpenFile }: { job: JobFolderSummary; round: InterviewRound | null; onOpenFile: (path: string) => void }) {
  const { recordings, load } = useRecordings();
  const reviews = useDebriefReviews();
  const [openId, setOpenId] = useState<string | null>(null);
  const own = (recordings ?? []).filter((recording) => recording.jobId === job.id && recording.kind !== "practice" && recording.state !== "duplicate");
  if (!own.length) return null;
  const sorted = [...own].sort((a, b) => Number(isOfRound(b.path, round)) - Number(isOfRound(a.path, round)) || newestFirst(a, b));
  return <GroupedList label="Recordings and notes of this job" storeKey={`job-recordings:${job.id}`} columns="recordings" openId={openId} onOpenRow={setOpenId} groups={[{ id: "recordings", title: "This job", tone: "look", label: sorted.some((recording) => fixOf(reviews[recording.path])) ? FIX_LABEL : undefined, rows: sorted.map((recording) => recordingRow(recording, { jobs: [job], reviews, inJob: true, onOpenFile, onChanged: load })) }]} />;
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
