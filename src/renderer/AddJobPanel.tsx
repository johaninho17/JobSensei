// The add-job panel (#516, U183): the one way a posting becomes a job. A link, a paste or a file is staged and read back,
// and the user confirms the fields the reader found (title, company, location, work setup, pay) above a preview of
// the formatted posting before it joins the queue. Unsure fields stay empty and marked (U140), never guessed.
import { useEffect, useId, useRef, useState } from "react";
import { newQueueItem } from "../shared/job-queue";
import { TOO_SHORT_PASTE, looksLikePastedPosting, pasteProblem } from "../shared/paste-limits";
import { asJob } from "../shared/application-history";
import { findDuplicateJob } from "../shared/job-organize";
import { effectiveStatus } from "../shared/tracker";
import type { JobFolderSummary, JobQueue, RememberedApplication, StagedReading } from "../shared/schemas";
import { messageOf, plural, type QueueJob } from "./app-shared";
import { describeApplication } from "./OverviewView";
import { PostingSections } from "./PostingReading";
import { DropArea } from "./DropArea";
import { useUnsavedEdits } from "./unsaved";

export type AddJobPrefill = { kind: "link"; urls: string[] } | { kind: "paste"; text: string; html?: string } | { kind: "file"; paths: string[] };
type Way = "link" | "paste" | "file";
type Fields = { title: string; company: string; location: string; workSetup: string; pay: string };
type Draft = { id: string; url: string | null; source: string; reading: StagedReading; fields: Fields; open: boolean };

const SHORT_POSTING = 1500;
const LINK = /^https?:\/\/\S+$/i;

/** What the user should check before a posting joins the queue: the reader's own checks, shown as warnings. */
export function draftWarnings(fields: Fields, reading: StagedReading): string[] {
  const warnings = [...(reading.meta.warnings ?? [])];
  if (!fields.title.trim()) warnings.push("No title was read. Enter the role's title.");
  else if (fields.company.trim() && fields.title.trim().toLowerCase() === fields.company.trim().toLowerCase()) warnings.push("The title is the company name. Enter the role's title.");
  if (!fields.company.trim()) warnings.push("No company was read. Enter the employer's name.");
  const { requirements, duties } = reading.reading;
  if (!requirements && !duties) warnings.push("No requirements or duties were found, so the fit score has little to go on. Check this is the whole posting.");
  else if ((!requirements || !duties) && reading.reading.characters < SHORT_POSTING) warnings.push("This posting is short. Check it is the whole description.");
  return [...new Set(warnings)];
}

/** The card's line for a posting the user already has or applied to, deleted jobs included (#675); null when it's new. */
export function knownBefore(jobs: JobFolderSummary[], deletedJobs: RememberedApplication[], incoming: { url: string | null; company: string; title: string }): string | null {
  // An application first: a copy saved later must not hide that the user applied.
  const applications = [...jobs.filter((job) => effectiveStatus(job) !== "saved"), ...deletedJobs.map(asJob)];
  const found = findDuplicateJob(applications, incoming) ?? findDuplicateJob(jobs, incoming);
  if (!found) return null;
  const applied = effectiveStatus(found.job) !== "saved";
  const what = found.samePosting === false ? "an earlier posting of this role" : found.samePosting ? "this job" : "this role";
  return `${applied ? `You applied to ${what} before` : `You already have ${what}`}: ${describeApplication(found.job)}`;
}

/** A posting that was already a job when it was saved. */
export type ExistingJob = { jobId: string; label: string };

/** The toast after Add job: it says where the jobs went and never says Agy will start when the queue is paused. */
export function addedToast(count: number, ahead: number, how: "queued" | "saved", autoRun: boolean, existing: ExistingJob[] = [], /** Agy is not signed in, so nothing starts yet. */ needsSignIn = false, /** Agy has no quota left: when it is back (#735). */ quota: string | null = null): string {
  if (existing.length && !count) return `${existing.length === 1 ? `${existing[0]!.label} is` : `These ${existing.length} jobs are`} already in Jobs. Nothing was added.`;
  if (existing.length) return `${addedToast(count, ahead, how, autoRun, [], needsSignIn, quota)} ${existing.length === 1 ? `${existing[0]!.label} was` : `${existing.length} were`} already there.`;
  const jobs = count === 1 ? "Job" : `${count} jobs`;
  if (how === "saved") return `${jobs} saved to Jobs. Not sent to Agy.`;
  if (!autoRun) return `${jobs} saved to Jobs and waiting for Agy. The queue is paused; start it from Jobs.`;
  if (needsSignIn) return `${jobs} saved to Jobs. Agy starts once you sign in.`;
  if (quota) return `${jobs} saved to Jobs. ${quota}.`;
  return `${jobs} saved to Jobs and waiting for Agy. ${ahead ? `${plural(ahead, "job")} ahead.` : "Agy starts as soon as it is free."}`;
}

const fieldsOf = (reading: StagedReading): Fields => ({
  title: reading.meta.title ?? reading.reading.title ?? "",
  company: reading.meta.company ?? reading.reading.company ?? "",
  location: reading.meta.location ?? reading.reading.location ?? "",
  workSetup: reading.reading.workSetup ?? "",
  pay: reading.reading.pay ?? "",
});

export function AddJobPanel({ jobs, deletedJobs, queue, prefill, onClose, onQueueJob, onConfirmNotApplied, onAdded }: {
  jobs: JobFolderSummary[];
  /** Applications whose job was deleted. */
  deletedJobs: RememberedApplication[];
  queue: JobQueue;
  prefill: AddJobPrefill | null;
  onClose: () => void;
  onQueueJob: QueueJob;
  /** Asks before adding a role the user applied to in a job they deleted (#648); queueing asks this itself. */
  onConfirmNotApplied: (incoming: { url: string | null; company: string; title: string }) => Promise<boolean>;
  /** `saved`: the jobs were saved to Jobs without going to Agy; `queued`: they joined the queue. */
  onAdded: (count: number, ahead: number, how: "queued" | "saved", existing: ExistingJob[]) => void;
}) {
  const [way, setWay] = useState<Way>(prefill?.kind ?? "link");
  const [input, setInput] = useState(prefill?.kind === "link" ? prefill.urls.join("\n") : prefill?.kind === "paste" ? prefill.text : "");
  const pastedHtml = useRef<{ text: string; html: string } | null>(prefill?.kind === "paste" && prefill.html ? { text: prefill.text, html: prefill.html } : null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [reading, setReading] = useState(false);
  const [adding, setAdding] = useState<"queue" | "save" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Every page keeps this panel open, but opening another candidate reloads the window (#717).
  useUnsavedEdits(FEATURES.candidates && (Boolean(input.trim()) || drafts.length > 0), () => { setInput(""); setDrafts([]); });
  const companies = useId();
  const panelRef = useRef<HTMLElement>(null);
  const value = input.trim();
  const links = value.split(/\s+/).filter(Boolean);
  const allLinks = links.length > 0 && links.every((link) => LINK.test(link) && link.length <= 400);

  useEffect(() => {
    panelRef.current?.querySelector<HTMLElement>("textarea, button")?.focus();
    const key = (event: KeyboardEvent) => { if (event.key === "Escape" && !adding) onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [adding]);
  // A link, posting or file handed over from elsewhere (a paste on the window, the Agy chat, a dropped file) is read at once.
  useEffect(() => {
    if (prefill?.kind === "file") void readFiles(prefill.paths);
    else if (prefill) void read();
  }, []);

  /** Stages one posting, reads it back, and adds it to the panel as a draft to confirm. */
  async function stage(source: string, url: string | null, run: (id: string) => Promise<unknown>) {
    const id = newQueueItem({ kind: "paste", label: null }, new Date()).id;
    await run(id);
    const staged = await window.sensei.jobs.readStaged(id);
    setDrafts((current) => [...current, { id, url, source, reading: staged, fields: fieldsOf(staged), open: current.length === 0 }]);
  }

  async function read() {
    if (reading) return;
    setProblem(null);
    setReading(true);
    const failed: string[] = [];
    try {
      if (allLinks) {
        const known = new Set(drafts.map((draft) => draft.url));
        const fresh = [...new Set(links)].filter((link) => !known.has(link) && !queue.items.some((item) => item.url === link && item.status !== "done"));
        for (const url of fresh) {
          try { await stage(url, url, (id) => window.sensei.jobs.stageLink(url, id)); }
          catch (caught) { failed.push(url); setProblem(messageOf(caught, "This posting couldn't be read. Paste the job description instead.")); }
        }
        setInput(failed.join("\n"));
        if (failed.length > 1) setProblem(`${failed.length} links couldn't be read; they're left in the box. Paste those job descriptions instead.`);
      } else if (looksLikePastedPosting(value)) {
        const html = pastedHtml.current && pastedHtml.current.text.trim() === value ? pastedHtml.current.html : undefined;
        await stage("Pasted posting", null, (id) => window.sensei.jobs.stagePastedJd(value, id, html));
        pastedHtml.current = null;
        setInput("");
      } else if (pasteProblem(value) === TOO_SHORT_PASTE) setProblem(TOO_SHORT_PASTE);
      else setProblem(way === "link" ? "Paste a full job link (https://…), one per line." : "Paste the whole job description, or switch to Link.");
    } catch (caught) {
      setProblem(messageOf(caught, "That doesn't look like a job description."));
    } finally {
      setReading(false);
    }
  }

  async function readFiles(paths: string[]) {
    setProblem(null);
    setReading(true);
    try {
      for (const path of paths) {
        const name = path.split(/[\\/]/).pop() ?? path;
        try { await stage(name, null, (id) => window.sensei.jobs.stagePostingFile(path, id)); }
        catch (caught) { setProblem(`${name}: ${messageOf(caught, "couldn't be read.")}`); }
      }
    } finally {
      setReading(false);
    }
  }

  const update = (id: string, patch: Partial<Draft>) => setDrafts((current) => current.map((draft) => draft.id === id ? { ...draft, ...patch } : draft));
  const setField = (draft: Draft, field: keyof Fields, text: string) => update(draft.id, { fields: { ...draft.fields, [field]: text } });
  const missing = drafts.filter((draft) => !draft.fields.title.trim() || !draft.fields.company.trim());

  /** Queues every draft for Agy, or with `save` saves each as a job in Jobs (status Saved) without drafting it. */
  async function addAll(save = false) {
    if (!drafts.length || missing.length || adding) return;
    setAdding(save ? "save" : "queue");
    setProblem(null);
    let added = 0;
    let ahead = 0;
    const existing: ExistingJob[] = [];
    try {
      for (const draft of drafts) {
        try {
          await window.sensei.jobs.setStagedFacts(draft.id, draft.fields);
          // Queued jobs are saved too, so they show in Jobs at once as Saved while they wait for Agy (U207). They obey
          // the queue's pause (not `manual`): a paused queue never sends them. The duplicate check runs before the save.
          if (save && !(await onConfirmNotApplied({ url: draft.url, company: draft.fields.company.trim(), title: draft.fields.title.trim() }))) throw new Error("Not added");
          if (!save) ahead = await onQueueJob({ kind: "staged", id: draft.id, url: draft.url, company: draft.fields.company.trim(), title: draft.fields.title.trim() }, false);
          const saved = await window.sensei.jobs.saveStaged(draft.id);
          // Save job on a posting that is already a job adds nothing, so it says so (a queued one is drafted either way).
          if (save && saved.alreadySaved) existing.push({ jobId: saved.jobId, label: `${draft.fields.company.trim()}, ${draft.fields.title.trim()}` });
          else added += 1;
          setDrafts((current) => current.filter((candidate) => candidate.id !== draft.id));
        } catch (caught) {
          if (caught instanceof Error && caught.message.startsWith("Not added")) { setDrafts((current) => current.filter((candidate) => candidate.id !== draft.id)); continue; }
          setProblem(messageOf(caught, "Couldn't add this job."));
          break;
        }
      }
      if (added || existing.length) onAdded(added, ahead, save ? "saved" : "queued", existing);
    } finally {
      setAdding(null);
    }
  }

  // Close only once nothing would be lost: read drafts that were not added stay until they are added or removed.
  const companyNames = [...new Set(jobs.map((job) => job.company).filter((name): name is string => Boolean(name)))].sort((a, b) => a.localeCompare(b));
  return <div className="side-panel-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !drafts.length && !adding) onClose(); }}>
    <aside ref={panelRef} className="side-panel add-job-panel" role="dialog" aria-modal="true" aria-labelledby="add-job-title">
      <header className="side-panel-head">
        <h2 id="add-job-title">Add job</h2>
        <button className="btn-quiet" onClick={onClose} disabled={Boolean(adding)} aria-label="Close Add job">✕</button>
      </header>
      <div className="side-panel-body">
        <div className="segmented" role="tablist" aria-label="How to add the posting">
          {(["link", "paste", "file"] as const).map((option) => <button key={option} role="tab" aria-selected={way === option} aria-pressed={way === option} onClick={() => { setWay(option); setProblem(null); }}>{option === "link" ? "Link" : option === "paste" ? "Paste" : "File"}</button>)}
        </div>
        {way !== "file" ? <form className="add-job-read" onSubmit={(event) => { event.preventDefault(); void read(); }}>
          <label htmlFor="add-job-input" className="sr-only">{way === "link" ? "Job links" : "Job description"}</label>
          <textarea id="add-job-input" rows={way === "link" ? 3 : 10} value={input} placeholder={way === "link" ? "Paste a job link, or several (one per line)" : "Paste the whole job description"}
            onChange={(event) => { setInput(event.target.value); setProblem(null); }}
            onPaste={(event) => { const html = event.clipboardData.getData("text/html"); pastedHtml.current = html ? { text: event.clipboardData.getData("text/plain"), html } : null; }} />
          <button className="btn-quiet" disabled={!value || reading}>{reading ? "Reading…" : allLinks && links.length > 1 ? `Read ${links.length} links` : "Read posting"}</button>
        </form> : <DropArea label="Add a posting file" types="PDF, Word, web page or text" chooseLabel="Choose file" busy={reading}
          onFiles={(paths) => void readFiles(paths)}
          onChoose={() => void window.sensei.jobs.choosePostingFile().then((path) => { if (path) void readFiles([path]); })} />}
        {problem && <p className="form-problem" role="alert">{problem}</p>}

        <datalist id={companies}>{companyNames.map((name) => <option key={name} value={name} />)}</datalist>
        {drafts.map((draft) => {
          const warnings = draftWarnings(draft.fields, draft.reading);
          const known = knownBefore(jobs, deletedJobs, { url: draft.url, company: draft.fields.company.trim(), title: draft.fields.title.trim() });
          const unsure = new Set(draft.reading.meta.unsure ?? []);
          const field = (key: keyof Fields, label: string, hint?: string) => <label className={`add-job-field${unsure.has(key) && !draft.fields[key].trim() ? " is-unsure" : ""}`}>
            <span>{label}{unsure.has(key) && !draft.fields[key].trim() ? <em> · not found</em> : null}</span>
            <input value={draft.fields[key]} list={key === "company" ? companies : undefined} placeholder={hint} onChange={(event) => setField(draft, key, event.target.value)} />
          </label>;
          return <section key={draft.id} className="add-job-draft" aria-label={`${draft.fields.company || "Unknown company"}, ${draft.fields.title || "untitled role"}`}>
            <header className="add-job-draft-head">
              <span className="muted">{draft.source}</span>
              <button className="btn-link" onClick={() => setDrafts((current) => current.filter((candidate) => candidate.id !== draft.id))}>Remove</button>
            </header>
            {known && <p className="add-job-known" role="status">{known}</p>}
            <div className="add-job-fields">
              {field("title", "Title")}
              {field("company", "Company")}
              {field("location", "Location", "Not stated")}
              {field("workSetup", "Work setup", "Not stated")}
              {field("pay", "Pay", "Not posted")}
            </div>
            {warnings.length > 0 && <ul className="add-job-warnings">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
            <details open={draft.open} onToggle={(event) => update(draft.id, { open: (event.target as HTMLDetailsElement).open })}>
              <summary>Preview</summary>
              <div className="add-job-preview">
                <h3>{draft.fields.title || "Untitled role"}</h3>
                <p className="muted">{[draft.fields.company, draft.fields.location, draft.fields.workSetup, draft.fields.pay].filter((part) => part.trim()).join(" · ")}</p>
                {draft.reading.reading.sections.length ? <PostingSections sections={draft.reading.reading.sections} /> : <p className="muted">No sections were read from this posting.</p>}
              </div>
            </details>
          </section>;
        })}
      </div>
      <footer className="side-panel-foot">
        {/* Adding a job never changes the queue's pause: the switch lives on the Jobs page, where the queue is shown. */}
        {!queue.autoRun && <p className="muted add-job-paused">The queue is paused. Drafts start when you start the queue from Jobs.</p>}
        {missing.length > 0 && <p className="muted">Enter a title and company for every job.</p>}
        <div className="add-job-actions">
          <button className="btn-quiet" disabled={!drafts.length || missing.length > 0 || Boolean(adding)} onClick={() => void addAll(true)}>{adding === "save" ? "Saving…" : drafts.length > 1 ? `Save ${drafts.length} jobs` : "Save job"}</button>
          <button className="btn-primary" disabled={!drafts.length || missing.length > 0 || Boolean(adding)} onClick={() => void addAll()}>{adding === "queue" ? "Adding…" : drafts.length > 1 ? `Save ${drafts.length} jobs and draft with Agy` : "Save and draft with Agy"}</button>
        </div>
      </footer>
    </aside>
  </div>;
}
