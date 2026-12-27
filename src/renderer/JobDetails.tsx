// The pages of a job you look things up on (U229): its facts and your notes, its files, and correcting what the posting said.
import { useEffect, useState, type ReactNode } from "react";
import { overrideLabel } from "../shared/job-overrides";
import { PAY_SYMBOLS, normalPayText } from "../shared/pay";
import { locationLine } from "../shared/posting-fields";
import type { FileTreeNode, JobFolderSummary, JobTrackerUpdate } from "../shared/schemas";
import type { Submission } from "../shared/submission";
import { effectiveAppliedAt } from "../shared/tracker";
import { TrackerPill, displayJobName, formatJobDate, formatRelativeDate, messageOf, plural, toast } from "./app-shared";
import { Dialog } from "./Dialog";
import { DocInline } from "./DocInline";
import { DropArea } from "./DropArea";
import { Field } from "./Field";
import { TagEditor } from "./JobOrganize";
import { Problem } from "./States";
import { SubTabPanel, SubTabs } from "./SubTabs";
import { PropertyList } from "./Templates";
import { useUiState } from "./ui-state";
import { useUnsavedEdits, whenSaved } from "./unsaved";

/** The job's facts, and what the person notes about the application. */
export function JobDetails({ job, posting, onUpdate, onEdit, children }: { job: JobFolderSummary; /** The job has a posting; without one it has no facts to miss. */ posting: boolean; onUpdate: (update: JobTrackerUpdate) => Promise<unknown>; /** Opens EditJobDetails. */ onEdit: () => void; children?: ReactNode }) {
  const tracker = job.tracker;
  // Unsaved notes stay for the session (#452); the key holds the saved text, so a save elsewhere starts over from it.
  const [notes, setNotes] = useUiState(`job:${job.id}:notes:${tracker?.notes ?? ""}`, tracker?.notes ?? "");
  const history = [...(tracker?.history ?? [])].reverse();
  const role = job.role;
  const notStated = <span className="muted">Not in the posting</span>;
  const edited = (field: string) => job.editedFields.some((name) => name === field);
  const rows = ([
    ["Pay", posting || edited("pay") ? normalPayText(role?.pay) ?? notStated : null],
    ["Where", posting || edited("location") || edited("workMode") ? [locationLine(job.location, role?.workMode ?? null), role?.workArrangement && /\b(?:day|week|%|travel|hours?)\b/i.test(role.workArrangement) ? role.workArrangement : null].filter(Boolean).join(" · ") || notStated : null],
    ...(posting && role ? [
      ["Experience", role.experience ?? notStated],
      ["Travel", role.travel],
      ["Authorization", role.workAuthorization],
      ["Posting", role.source ? <a href={role.source} title={role.source}>{role.source.replace(/^https?:\/\/(www\.)?/, "").split("/")[0]}</a> : null],
    ] : []),
    ["Added", formatJobDate(job.createdAt)],
    ["You corrected", job.editedFields.length ? job.editedFields.map((field) => overrideLabel(field).toLowerCase()).join(", ") : null],
  ] as Array<[string, ReactNode]>).filter((entry) => Boolean(entry[1])).map(([label, value]) => ({ label, value }));
  return <div className="job-details">
    <section aria-label="Your notes">
      <Field label="Notes">{(props) => <textarea {...props} rows={4} value={notes} placeholder="Recruiter name, referral, what they said…" onChange={(event) => setNotes(event.target.value)} onBlur={() => { if (notes !== (tracker?.notes ?? "")) void onUpdate({ notes }); }} />}</Field>
      <Field label="Applied on">{(props) => <input {...props} type="date" value={effectiveAppliedAt(job) ?? ""} onChange={(event) => void onUpdate({ appliedAt: event.target.value || null })} />}</Field>
      <TagEditor tags={tracker?.tags ?? []} suggestions={[]} onChange={(tags) => void onUpdate({ tags })} />
      {children}
    </section>
    <section aria-label="Facts">
      <PropertyList rows={rows} />
      <button className="btn-quiet" onClick={onEdit}>Edit details</button>
      {history.length > 0 && <><h2>What happened</h2><ol className="tracker-history">{history.map((event) => <li key={event.at}><TrackerPill status={event.status} /><span className="muted">{new Date(event.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span></li>)}</ol></>}
    </section>
  </div>;
}

/** What was sent, kept with the job (Recruiter Edition): the files, the confirmation, and taking it back. */
export function SentFiles({ jobId, submission, onChanged }: { jobId: string; submission: Submission; onChanged: () => void }) {
  const [problem, setProblem] = useState("");
  const act = (task: Promise<unknown>) => { setProblem(""); void task.then(onChanged, (caught) => setProblem(messageOf(caught, "That didn't work."))); };
  return <section className="sent-files" aria-label="What was sent">
    <h2>What was sent</h2>
    <p>Sent {submission.date}{submission.platform ? ` via ${submission.platform}` : ""}, {plural(submission.files.length, "PDF")} kept{submission.screenshot ? ", confirmation saved" : ""}.</p>
    <div className="line-choices">
      <button className="btn-quiet" onClick={() => act(window.sensei.files.reveal(submission.files[0]?.split("/").slice(0, -1).join("/") ?? `jobs/${jobId}/submitted`))}>Show sent files</button>
      {!submission.screenshot && <button className="btn-quiet" onClick={() => act(window.sensei.candidates.addConfirmation(jobId))}>Add confirmation</button>}
      <button className="btn-quiet" onClick={() => act(window.sensei.candidates.undoApplied(jobId))}>Undo applied</button>
    </div>
    {problem && <Problem>{problem}</Problem>}
  </section>;
}

/** A job's files in three groups: the application, interview prep, and everything else. */
export function JobFiles({ jobId, files, onSelect }: { jobId: string; files: FileTreeNode[]; onSelect: (path: string) => void }) {
  const [view, setView] = useUiState<"application" | "interview" | "other">(`job:${jobId}:files-view`, "application");
  const group = (file: FileTreeNode) => file.relativePath.includes("/interviews/") ? "interview" : /evaluation|resume|cover_letter|original_jd/i.test(file.name) ? "application" : "other";
  const shown = files.filter((file) => group(file) === view);
  // A file opens below the list, inside the job page; "Open full view" still opens the standalone document (#21).
  const [openPath, setOpenPath] = useUiState<string | null>(`job:${jobId}:files-open`, null);
  const open = openPath && files.some((file) => file.relativePath === openPath) ? openPath : null;
  const [adding, setAdding] = useState(false);
  async function addFiles(paths?: string[]) {
    setAdding(true);
    try {
      const result = await window.sensei.files.addJobFiles(jobId, paths);
      if (result.added.length) { toast(`${result.added.length === 1 ? "File" : `${result.added.length} files`} added to this job.`); setView("other"); }
      if (result.skipped.length) toast(`Not added: ${result.skipped.map((item) => `${item.name} (${item.reason})`).join("; ")}`);
    } catch (caught) { toast(messageOf(caught, "Couldn't add the files.")); }
    finally { setAdding(false); }
  }
  return <>
    <SubTabs<"application" | "interview" | "other">
      idPrefix="files"
      label="Job files"
      value={view}
      onChange={(next) => whenSaved(() => setView(next))}
      tabs={(["application", "interview", "other"] as const).map((id) => ({ id, label: id === "application" ? "Application" : id === "interview" ? "Interview" : "Other", count: files.filter((file) => group(file) === id).length }))}
    />
    <SubTabPanel idPrefix="files" value={view}>
      <section className="panel"><ArtifactTable files={shown} onSelect={(path) => { if (path !== open) whenSaved(() => setOpenPath(path)); }} empty="No files in this group." /></section>
      {/* Add files to this job (#548): they land in its files folder, listed under Other. */}
      <DropArea label="Add files to this job" onFiles={(paths) => void addFiles(paths)} onChoose={() => void addFiles()} busy={adding} types="PDF, Word, Markdown or text: notes, the offer, emails you saved" />
      {open && <section className="panel files-preview" aria-label="File preview">
        <div className="files-preview-head"><strong>{open.split("/").pop()}</strong><span><button className="btn-link" onClick={() => onSelect(open)}>Open full view</button> <button className="btn-link" onClick={() => whenSaved(() => setOpenPath(null))}>Close</button></span></div>
        <DocInline path={open} label="file" />
      </section>}
    </SubTabPanel>
  </>;
}

function ArtifactTable({ files, onSelect, empty }: { files: FileTreeNode[]; onSelect: (path: string) => void; empty: string }) {
  if (!files.length) return <p className="dashboard-empty-copy">{empty}</p>;
  return <div className="artifact-table" role="table" aria-label="Workspace files"><div className="artifact-table-row is-heading" role="row"><span role="columnheader">Document</span><span role="columnheader">Type</span><span role="columnheader">Updated</span><span /></div>{files.map((file) => <button className="artifact-table-row" role="row" key={file.relativePath} onClick={() => onSelect(file.relativePath)}><span role="cell"><strong>{/^original_jd\./i.test(file.name) ? "Job posting" : displayJobName(file.name.replace(/\.[^.]+$/, ""))}</strong><small>{file.relativePath}</small></span><span role="cell">{fileTypeLabel(file)}</span><span role="cell">{file.modifiedAt ? formatRelativeDate(file.modifiedAt) : "—"}</span><span role="cell">Open</span></button>)}</div>;
}

function fileTypeLabel(file: FileTreeNode): string {
  if (file.name.toLowerCase().endsWith(".md")) return "Markdown";
  return file.fileType === "docx" ? "Document" : file.fileType ? file.fileType.toUpperCase() : "File";
}

/**
 * Edit details (#114): correct the company, title, location, work setup, or pay the app read from the posting. Saved to
 * the job's `.sensei/job-overrides.json`; a blank field goes back to what the posting says.
 */
export function EditJobDetails({ job, onClose, onSaved }: { job: JobFolderSummary; onClose: () => void; onSaved: (job: JobFolderSummary) => void }) {
  type Form = { company: string; title: string; location: string; workMode: string; min: string; max: string; currency: string; period: "year" | "month" | "hour" };
  const [form, setForm] = useState<Form | null>(null);
  // What the form opened with (the job's current details) and the corrections already saved: a field the user doesn't
  // change keeps its saved correction (or none), so the posting still decides it (#203).
  const [start, setStart] = useState<{ form: Form; saved: Awaited<ReturnType<typeof window.sensei.jobs.getOverrides>> } | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    void window.sensei.jobs.getOverrides(job.id).then((saved) => {
      const pay = saved.pay ?? job.role?.payRange ?? null;
      const initial: Form = {
        company: saved.company ?? job.company ?? "", title: saved.title ?? job.title ?? "", location: saved.location ?? job.location ?? "",
        workMode: saved.workMode ?? job.role?.workMode ?? "",
        min: pay?.min != null ? String(Math.round(pay.min)) : "", max: pay?.max != null ? String(Math.round(pay.max)) : "", currency: pay?.currency ?? "USD", period: pay?.period ?? "year",
      };
      setStart({ form: initial, saved });
      setForm(initial);
    }).catch((caught) => setProblem(messageOf(caught, "The details could not be read.")));
  }, [job.id]);
  useUnsavedEdits(Boolean(form && start) && JSON.stringify(form) !== JSON.stringify(start?.form), onClose);
  const close = () => whenSaved(onClose);
  if (!form) return problem ? <Dialog title="Edit details" onClose={onClose}><Problem>{problem}</Problem></Dialog> : null;
  const set = (key: keyof NonNullable<typeof form>) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });
  // Pay is typed as digits and shown formatted ("$120,000"), in the form's currency.
  const digits = (value: string) => value.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "");
  const money = (value: string) => value ? `${PAY_SYMBOLS[form.currency.toUpperCase()] ?? ""}${Number(value).toLocaleString("en-US")}${PAY_SYMBOLS[form.currency.toUpperCase()] ? "" : ` ${form.currency.toUpperCase()}`}` : "";
  const number = (value: string) => { const parsed = Number(value.replace(/[^0-9.]/g, "")); return value.trim() && Number.isFinite(parsed) ? parsed : null; };
  async function save() {
    if (!form || !start) return;
    setSaving(true);
    setProblem("");
    try {
      const min = number(form.min);
      const max = number(form.max);
      const changed = (key: keyof Form) => form[key] !== start.form[key];
      const payChanged = changed("min") || changed("max") || changed("currency") || changed("period");
      onSaved(await window.sensei.jobs.saveOverrides(job.id, {
        company: changed("company") ? form.company : start.saved.company ?? "",
        title: changed("title") ? form.title : start.saved.title ?? "",
        location: changed("location") ? form.location : start.saved.location ?? "",
        workMode: !changed("workMode") ? start.saved.workMode : form.workMode === "remote" || form.workMode === "hybrid" || form.workMode === "onsite" ? form.workMode : null,
        pay: !payChanged ? start.saved.pay : min !== null || max !== null ? { min, max, currency: form.currency || "USD", period: form.period } : null,
      }));
    } catch (caught) { setProblem(messageOf(caught, "The details could not be saved.")); } finally { setSaving(false); }
  }
  return <Dialog title="Edit details" size="m" className="job-details-form" onClose={close} onSubmit={() => void save()} actions={<>
      <button type="button" className="btn-quiet" disabled={saving} onClick={close}>Cancel</button>
      <button className="btn-primary" disabled={saving}>{saving ? "Saving…" : "Save details"}</button>
    </>}>
    <div className="job-details-grid">
      <label><span>Company</span><input value={form.company} onChange={set("company")} placeholder="Not in the posting" /></label>
      <label><span>Title</span><input value={form.title} onChange={set("title")} placeholder="Not in the posting" /></label>
      <label><span>Location</span><input value={form.location} onChange={set("location")} placeholder="Not in the posting" /></label>
      <label><span>Work setup</span><select value={form.workMode} onChange={set("workMode")}><option value="">Not in the posting</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="onsite">On-site</option></select></label>
      <label><span>Pay from</span><input inputMode="numeric" value={money(form.min)} onChange={(event) => setForm({ ...form, min: digits(event.target.value) })} placeholder="Not in the posting" /></label>
      <label><span>Pay to</span><input inputMode="numeric" value={money(form.max)} onChange={(event) => setForm({ ...form, max: digits(event.target.value) })} placeholder="Not in the posting" /></label>
      <label><span>Currency</span><select value={form.currency} onChange={set("currency")}>{[...new Set([...Object.keys(PAY_SYMBOLS), form.currency])].map((code) => <option key={code} value={code}>{code}</option>)}</select></label>
      <label><span>Per</span><select value={form.period} onChange={set("period")}><option value="year">Year</option><option value="month">Month</option><option value="hour">Hour</option></select></label>
    </div>
    {problem && <Problem>{problem}</Problem>}
  </Dialog>;
}

