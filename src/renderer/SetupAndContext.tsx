// Your facts → What is missing and Your files (U229): the setup steps, each filled in where it stands, and the files Agy
// may use as facts. src/shared/readiness.ts owns the steps.
import { useEffect, useState, type ReactNode } from "react";
import { LogisticsForm, PrivateNamesField, StoryFieldsForm, VoiceFileField } from "./ProfileFields";
import { type CandidateProfile, type InterviewLogistics, type SavedProfile } from "../shared/schemas";
import { type Readiness, type ReadinessItem } from "../shared/readiness";
import { Section } from "./Section";
import { WorkspaceFolders } from "./WorkspaceFolders";
import { keptOnResumeNote, logisticsUpdate, parseNames, readLogistics, readStoryFields, storyUpdate, type StoryFields } from "../shared/profile-fields";
import { messageOf } from "./app-shared";
import { DocInline } from "./DocInline";
import { useUnsavedEdits, whenSaved } from "./unsaved";
import { Field } from "./Field";
import { GroupedList, type ListRow } from "./GroupedList";
import { MenuButton } from "./Menu";
import { DropArea } from "./DropArea";
import { Loading, Problem } from "./States";

/** Setup items that are filled in right in the row instead of in Settings. */
const INLINE_SETUP: ReadonlySet<ReadinessItem["action"]> = new Set(["story", "logistics", "private-names", "voice", "targets", "facts"]);
const VOICE_TEMPLATE = [
  "# Application voice profile",
  "- Plain words and short sentences; no buzzwords.",
  "- Sound like a person explaining their own work to a colleague.",
  "- Lead with what you did, then why it mattered.",
  "- Warm and direct: confident, without overselling.",
  "",
].join("\n");

/**
 * A small editor for one Setup item, saved straight to the profile (or the voice file). Each field says where it is
 * used, so nothing is filled in without the user knowing why.
 */
function SetupEditor({ action, profile, onSaved, onClose }: { action: ReadinessItem["action"]; profile: CandidateProfile | null; onSaved: (profile: CandidateProfile | null) => void; onClose: () => void }) {
  // The same reading and saving as Settings (src/shared/profile-fields.ts owns both).
  const logistics = readLogistics(profile);
  const [values, setValues] = useState<Record<string, string>>(() => ({
    ...readStoryFields(profile),
    ...logistics,
    names: (profile?.truth.confidentialNames ?? []).join("\n"),
    voice: "",
    roles: (profile?.preferences.targets.roles ?? []).join("\n"),
    locations: (profile?.preferences.targets.locations ?? []).join("\n"),
    level: profile?.preferences.targets.level ?? "",
    salaryFloor: profile?.preferences.targets.salaryFloor ? String(profile.preferences.targets.salaryFloor) : "",
    skip: (profile?.preferences.targets.skipCompanies ?? []).join("\n"),
    weeklyTarget: profile?.preferences.targets.weeklyTarget ? String(profile.preferences.targets.weeklyTarget) : "",
    email: profile?.identity.email ?? "", phone: profile?.identity.phone ?? "", links: (profile?.identity.links ?? []).join("\n"),
    factLocation: profile?.identity.location ?? profile?.preferences.interview.location ?? "",
    extra: (profile?.preferences.applicationFacts.extra ?? []).map((fact) => `${fact.label}: ${fact.value}`).join("\n"),
  }));
  const [modes, setModes] = useState<string[]>(() => profile?.preferences.targets.workModes ?? []);
  const [sponsorship, setSponsorship] = useState(() => profile?.preferences.targets.needsSponsorship ?? false);
  const [approval, setApproval] = useState(() => profile?.preferences.targets.approval ?? false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  // Anything typed or ticked in this form; leaving it asks first (U219).
  const [edited, setEdited] = useState(false);
  useUnsavedEdits(edited, onClose);
  const voicePath = profile?.sources.applicationVoicePath ?? "context/application_voice_profile.md";
  useEffect(() => {
    if (action !== "voice") return;
    void window.sensei.files.preview(voicePath).then((preview) => setValues((current) => ({ ...current, voice: preview.content?.trim() ? preview.content : VOICE_TEMPLATE }))).catch(() => setValues((current) => ({ ...current, voice: VOICE_TEMPLATE })));
  }, [action, voicePath]);
  const set = (key: string) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((current) => ({ ...current, [key]: event.target.value }));
  async function save() {
    if (!profile && action !== "voice") return;
    setSaving(true);
    setProblem("");
    try {
      let next: CandidateProfile | null = profile;
      if (action === "story") {
        const story = storyUpdate(values as unknown as StoryFields);
        next = await window.sensei.profile.updateDetails({ transitionSummary: story.transitionSummary });
        next = await window.sensei.profile.updatePreferences({ ...next.preferences, coverLetter: { ...next.preferences.coverLetter, narrativePillars: story.narrativePillars } });
      } else if (action === "logistics") {
        next = await window.sensei.profile.updateDetails({ interviewLogistics: logisticsUpdate(values as unknown as InterviewLogistics) });
      } else if (action === "private-names") {
        next = await window.sensei.profile.updateDetails({ confidentialNames: parseNames(values.names!) });
      } else if (action === "voice") {
        await window.sensei.profile.saveVoice(values.voice!);
      } else if (action === "facts" && profile) {
        next = await window.sensei.candidates.saveFacts({
          email: values.email, phone: values.phone, location: values.factLocation,
          links: values.links!.split("\n").map((line) => line.trim()).filter(Boolean),
          workAuthorization: values.workAuthorization, compensation: values.compensation, noticePeriod: values.noticePeriod, workArrangement: values.workArrangement,
          extra: values.extra!.split("\n").map((line) => { const at = line.indexOf(":"); return at > 0 ? { label: line.slice(0, at).trim(), value: line.slice(at + 1).trim() } : null; }).filter((fact): fact is { label: string; value: string } => Boolean(fact?.label && fact.value)),
        });
      } else if (action === "targets" && profile) {
        const lines = (value: string) => [...new Set(value.split(/\n|,/).map((line) => line.trim()).filter(Boolean))].slice(0, 12);
        const floor = Number(values.salaryFloor!.replace(/[^0-9.]/g, ""));
        next = await window.sensei.profile.updatePreferences({ ...profile.preferences, targets: { roles: lines(values.roles!), locations: lines(values.locations!), workModes: modes as CandidateProfile["preferences"]["targets"]["workModes"], level: (values.level || null) as CandidateProfile["preferences"]["targets"]["level"], salaryFloor: values.salaryFloor!.trim() && floor > 0 ? Math.round(floor) : null, needsSponsorship: sponsorship, skipCompanies: lines(values.skip!).slice(0, 40), weeklyTarget: Number(values.weeklyTarget) >= 1 ? Math.min(500, Math.round(Number(values.weeklyTarget))) : null, approval } });
      }
      const kept = keptOnResumeNote((next as SavedProfile | null)?.keptOnResume, next?.identity ?? {});
      onSaved(next);
      // The form stays open with the note; Close or another Save leaves it.
      if (kept) { setEdited(false); setProblem(kept); return; }
      onClose();
    } catch (caught) {
      setProblem(messageOf(caught, "Couldn't save that."));
    } finally { setSaving(false); }
  }
  const field = (key: string, label: string, hint: string, rows = 0) => <Field key={key} label={label}>{(props) => rows ? <textarea {...props} rows={rows} value={values[key]} onChange={set(key)} placeholder={hint} /> : <input {...props} value={values[key]} onChange={set(key)} placeholder={hint} />}</Field>;
  return <div className="setup-editor" onChange={() => setEdited(true)}>
    {action === "story" && <StoryFieldsForm values={values as unknown as StoryFields} onChange={(next) => setValues((current) => ({ ...current, ...next }))} />}
    {action === "logistics" && <LogisticsForm values={values as unknown as InterviewLogistics} onChange={(next) => setValues((current) => ({ ...current, ...next }))} />}
    {action === "private-names" && <PrivateNamesField value={values.names!} onChange={(names) => setValues((current) => ({ ...current, names }))} />}
    {action === "voice" && <VoiceFileField path={voicePath} value={values.voice!} onChange={(voice) => setValues((current) => ({ ...current, voice }))} />}
    {action === "facts" && <>
      {field("email", "Email", "alex@example.com")}
      {field("phone", "Phone", "(555) 010-0000")}
      {field("factLocation", "Location", "Denver, CO")}
      {field("links", "Links (one per line)", "https://linkedin.com/in/…\nhttps://portfolio.example.com", 2)}
      {field("workAuthorization", "Work authorization", "US citizen; no sponsorship needed")}
      {field("compensation", "Pay expectation", "$90,000–$105,000 base")}
      {field("noticePeriod", "Start date or notice", "Two weeks' notice")}
      {field("workArrangement", "Work setup", "Hybrid or remote")}
      {field("extra", 'Other answers (one per line, "Question: answer")', "Willing to relocate: No\nHow did you hear about us: Recruiter", 3)}
    </>}
    {action === "targets" && <>
      {field("roles", "Roles they want (one per line)", "Support Engineer\nCustomer Success Manager", 3)}
      <fieldset className="setup-field setup-choices"><legend>Work setup they'd take</legend>{(["remote", "hybrid", "onsite"] as const).map((mode) => <label key={mode}><input type="checkbox" checked={modes.includes(mode)} onChange={() => setModes((current) => current.includes(mode) ? current.filter((value) => value !== mode) : [...current, mode])} /> {mode === "onsite" ? "On-site" : mode[0]!.toUpperCase() + mode.slice(1)}</label>)}</fieldset>
      {field("locations", "Places they can work (one per line; ignored for remote jobs)", "Denver\nColorado", 2)}
      <Field label="Level">{(props) => <select {...props} value={values.level} onChange={(event) => setValues((current) => ({ ...current, level: event.target.value }))}><option value="">Any</option>{["intern", "junior", "mid", "senior", "staff", "lead", "manager", "director", "executive"].map((level) => <option key={level} value={level}>{level[0]!.toUpperCase() + level.slice(1)}</option>)}</select>}</Field>
      {field("salaryFloor", "Lowest yearly pay (US dollars)", "e.g. 90000")}
      <label className="setup-check"><input type="checkbox" checked={sponsorship} onChange={(event) => setSponsorship(event.target.checked)} /> Needs visa sponsorship</label>
      {field("weeklyTarget", "Applications per week (their package; optional)", "e.g. 10")}
      <label className="setup-check"><input type="checkbox" checked={approval} onChange={(event) => setApproval(event.target.checked)} /> The candidate approves each job before it is tailored</label>
      {field("skip", "Companies to skip (one per line; the current employer on the resume is always skipped)", "A former employer\nA company they've already applied to", 2)}
    </>}
    {problem && <Problem>{problem}</Problem>}
    <div className="line-choices"><button className="btn-primary" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</button><button className="btn-quiet" onClick={onClose}>Cancel</button></div>
  </div>;
}

const ACTION_LABEL: Partial<Record<ReadinessItem["action"], string>> = { profile: "Open Settings", resume: "Choose resume", agy: "Open Agy", context: "Add files", "other-resumes": "Add a resume" };

/**
 * The one line above the setup steps while something is needed (#566). `ready` lets jobs be added while Agy is installed but not
 * signed in (the queue waits for it), so "Ready" alone would contradict an Agy row still to do: that case names it.
 */
export function setupStatus(readiness: Readiness, recruiter: boolean): string {
  if (recruiter) return readiness.ready ? "Ready for jobs." : !readiness.agyInstalled && readiness.items.find((item) => item.id === "resume")?.state === "done" ? "Get Agy to start tailoring." : "Add the base resume to start tailoring.";
  if (!readiness.ready) return "Finish the required steps so JobSensei can send jobs to Agy.";
  const agy = readiness.items.find((item) => item.id === "agy");
  if (agy && agy.state !== "done") return "You can add jobs. Sign in to Agy to draft them.";
  return "Ready. The recommended steps make drafts and prep better.";
}

/** The setup steps: what the app needs, then what makes drafts better, then what is filled in. A step opens where it stands. */
export function SetupSteps({ readiness, profile, onProfileSaved, onRefresh, onAction, onReveal, onAddLinkedin }: { readiness: Readiness | null; profile: CandidateProfile | null; onProfileSaved: (profile: CandidateProfile | null) => void; onRefresh: () => void; onAction: (action: ReadinessItem["action"]) => void; onReveal: (path: string) => void; onAddLinkedin: () => void }) {
  useEffect(() => { onRefresh(); }, []);
  const [openId, setOpenId] = useState<string | null>(null);
  if (!readiness) return <Loading>Checking your setup…</Loading>;
  const row = (item: ReadinessItem): ListRow => {
    const done = item.state === "done";
    const inline = INLINE_SETUP.has(item.action);
    const openable = Boolean(item.path && /\.(?:md|txt|docx|pdf|json)$/i.test(item.path));
    return {
      id: item.id,
      title: item.title,
      more: item.detail || undefined,
      state: item.state === "problem" ? "Needs a fix" : undefined,
      detail: inline || item.lines.length > 0 || (done && openable) ? <div className="setup-detail">
        {item.lines.length > 0 && <ul>{item.lines.map((line) => <li key={line}>{line}</li>)}</ul>}
        {inline && <SetupEditor action={item.action} profile={profile} onSaved={(next) => { onProfileSaved(next); onRefresh(); }} onClose={() => setOpenId(null)} />}
        {openable && <div className="line-choices"><button className="btn-link" onClick={() => onReveal(item.path!)}>Open the file</button></div>}
      </div> : undefined,
      actions: done || inline || !ACTION_LABEL[item.action] ? undefined
        // Two ways to add other resumes share one menu (#240).
        : item.action === "other-resumes" ? <MenuButton label="Add a resume" buttonProps={{ className: "btn-quiet btn-small" }} choices={[{ id: "resume", label: "A resume", run: () => onAction(item.action) }, { id: "linkedin", label: "LinkedIn export", run: onAddLinkedin }]}>Add ▾</MenuButton>
        : <button className={`${item.level === "required" ? "btn-primary" : "btn-quiet"} btn-small`} onClick={() => onAction(item.action)}>{ACTION_LABEL[item.action]}</button>,
    };
  };
  // A step that comes by itself later asks nothing of the person now.
  const open = readiness.items.filter((item) => item.state !== "done" && item.state !== "later");
  const agyWaits = !FEATURES.candidates && open.some((item) => item.id === "agy");
  return <div className="setup-steps">
    {(!readiness.ready || agyWaits) && <p className="setup-status" role="status">{setupStatus(readiness, FEATURES.candidates)} <button className="btn-link" onClick={onRefresh}>Check again</button></p>}
    <GroupedList label="What is missing" storeKey="setup" openId={openId} onOpenRow={(id) => whenSaved(() => setOpenId(id))} groups={[
      { id: "required", title: "Needed first", tone: "needs", rows: open.filter((item) => item.level === "required").map(row) },
      { id: "recommended", title: "Makes drafts better", rows: open.filter((item) => item.level === "recommended").map(row) },
      { id: "done", title: "Filled in", first: 0, rows: readiness.items.filter((item) => item.state === "done").map(row) },
    ]} />
  </div>;
}

/** Career files added since the person last looked, and whether Agy uses them. */
export function NewFiles({ paths, used, onOpen, onReviewed }: { paths: string[]; used: string[]; onOpen: (path: string) => void; onReviewed: () => void }) {
  if (!paths.length) return null;
  return <div className="new-files">
    <GroupedList label="New career files" storeKey="new-files" groups={[{ id: "new", title: "New files", first: 8, rows: paths.map((path) => ({ id: path, title: path.replace(/^context\//, ""), state: used.includes(path) ? "Used by Agy" : "Not used yet", onOpen: () => onOpen(path) })) }]} />
    <button className="btn-link" onClick={onReviewed}>Mark as reviewed</button>
  </div>;
}

/** Adds career files: pick a kind, then choose or drop. Copies go to context/structured (work records) or context/broad (anything else). */
export function ContextAdder({ onAdd }: { onAdd: (kind: "structured" | "broad", paths?: string[]) => void }) {
  const [kind, setKind] = useState<"structured" | "broad">("structured");
  const hint = FEATURES.candidates ? "Older resumes, a LinkedIn export, notes, work samples" : kind === "structured" ? "Projects, results, reviews: the strongest evidence" : "Old letters, posts, write-ups";
  return <DropArea label="Add career files" className="context-add" types="Word, PDF, Markdown or text" hint={hint} onFiles={(paths) => onAdd(kind, paths)} onChoose={() => onAdd(kind)}>
    {/* The Recruiter Edition has one kind of candidate file: every file counts as evidence (recruiter plan R4). */}
    {!FEATURES.candidates && <div className="segmented" role="group" aria-label="Kind of file">
      <button aria-pressed={kind === "structured"} onClick={() => setKind("structured")}>Work records</button>
      <button aria-pressed={kind === "broad"} onClick={() => setKind("broad")}>Notes and documents</button>
    </div>}
  </DropArea>;
}

/** The base resume every draft starts from, and older ones that add facts. */
export function ResumeFiles({ base, others, onOpen, onChoose, onRemove }: { base: string | null; others: string[]; onOpen: (path: string) => void; onChoose: (role: "base" | "secondary" | "linkedin") => void; onRemove: (path: string) => void }) {
  const name = (path: string) => path.split("/").pop() ?? path;
  return <div className="resume-files">
    <GroupedList label="Resumes" storeKey="resumes" groups={[
      { id: "base", title: "Base resume", rows: base && !FEATURES.candidates ? [{ id: base, title: name(base), onOpen: () => onOpen(base), actions: <button className="btn-quiet btn-small" onClick={() => onChoose("base")}>Change</button> }] : [] },
      { id: "others", title: "Other resumes", rows: others.map((path) => ({ id: path, title: name(path), onOpen: () => onOpen(path), actions: <button className="btn-link" aria-label={`Remove ${name(path)}`} onClick={() => onRemove(path)}>Remove</button> })) },
    ]} />
    <div className="line-choices">
      {!base && !FEATURES.candidates && <button className="btn-primary" onClick={() => onChoose("base")}>Choose resume</button>}
      <button className="btn-quiet" onClick={() => onChoose("secondary")}>Add a resume</button>
      <button className="btn-quiet" onClick={() => onChoose("linkedin")}>Add a LinkedIn export</button>
    </div>
  </div>;
}

/** The files behind every draft: resumes, career files with the ones Agy may use checked, job files, and the folders. */
export function YourFiles({ resumes, career, jobFiles, jobFileCount, onClearJobFiles, onToast, onFoldersChanged }: { /** Its own section in the Recruiter Edition. */ resumes?: ReactNode; career: ReactNode; jobFiles: ReactNode; jobFileCount: number; onClearJobFiles: () => void; onToast: (message: string) => void; onFoldersChanged: () => void }) {
  return <div className="your-files">
    {resumes && <Section id="files-resumes" title="Resumes">{resumes}</Section>}
    {FEATURES.candidates ? <><p className="muted">Agy uses the checked ones as facts.</p>{career}</> : <Section id="files-career" title="Career files" note="Agy uses the checked ones as facts.">{career}</Section>}
    {!FEATURES.candidates && <Section id="files-jobs" title="Job files" count={jobFileCount || null} defaultOpen={false} note="Agy reads the checked ones with every job.">
      {jobFileCount > 0 && <button className="btn-link" onClick={onClearJobFiles}>Clear job files ({jobFileCount})</button>}
      {jobFiles}
    </Section>}
    <WorkspaceFolders onToast={onToast} onChanged={onFoldersChanged} />
  </div>;
}
