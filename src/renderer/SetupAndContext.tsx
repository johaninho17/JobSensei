import { useEffect, useState } from "react";
import { LogisticsForm, PrivateNamesField, StoryFieldsForm, VoiceFileField } from "./ProfileFields";
import { type CandidateProfile, type WorkspaceSummary, type InterviewLogistics, type SavedProfile } from "../shared/schemas";
import { type Readiness, type ReadinessItem } from "../shared/readiness";
import { Section } from "./Section";
import { WorkspaceFolders } from "./WorkspaceFolders";
import { keptOnResumeNote, logisticsUpdate, parseNames, readLogistics, readStoryFields, storyUpdate, type StoryFields } from "../shared/profile-fields";
import { messageOf } from "./app-shared";
import { DocInline } from "./JobWorkspace";
import { useUnsavedEdits, whenSaved } from "./unsaved";
import { AppPage, ViewSwitch } from "./Templates";
import { useUiState } from "./ui-state";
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
  const field = (key: string, label: string, hint: string, multiline = false) => <label key={key} className="setup-field"><span>{label}</span>
    {multiline ? <textarea rows={2} value={values[key]} onChange={set(key)} placeholder={hint} /> : <input value={values[key]} onChange={set(key)} placeholder={hint} />}
  </label>;
  return <div className="setup-editor" onChange={() => setEdited(true)}>
    {action === "story" && <StoryFieldsForm values={values as unknown as StoryFields} onChange={(next) => setValues((current) => ({ ...current, ...next }))} />}
    {action === "logistics" && <LogisticsForm values={values as unknown as InterviewLogistics} onChange={(next) => setValues((current) => ({ ...current, ...next }))} />}
    {action === "private-names" && <PrivateNamesField value={values.names!} onChange={(names) => setValues((current) => ({ ...current, names }))} />}
    {action === "voice" && <VoiceFileField path={voicePath} value={values.voice!} onChange={(voice) => setValues((current) => ({ ...current, voice }))} />}
    {action === "facts" && <>
      {field("email", "Email", "alex@example.com")}
      {field("phone", "Phone", "(555) 010-0000")}
      {field("factLocation", "Location", "Denver, CO")}
      <label className="setup-field"><span>Links (one per line)</span><textarea rows={2} value={values.links} onChange={set("links")} placeholder={"https://linkedin.com/in/…\nhttps://portfolio.example.com"} /></label>
      {field("workAuthorization", "Work authorization", "US citizen; no sponsorship needed")}
      {field("compensation", "Pay expectation", "$90,000–$105,000 base")}
      {field("noticePeriod", "Start date or notice", "Two weeks' notice")}
      {field("workArrangement", "Work setup", "Hybrid or remote")}
      <label className="setup-field"><span>Other answers (one per line, "Question: answer")</span><textarea rows={3} value={values.extra} onChange={set("extra")} placeholder={"Willing to relocate: No\nHow did you hear about us: Recruiter"} /></label>
    </>}
    {action === "targets" && <>
      <p className="muted">Used by "Who is this for?" to suggest this candidate for a posting, with the reasons shown. Leave anything empty that doesn't matter; empty fields never count against a posting.</p>
      <label className="setup-field"><span>Roles they want (one per line)</span><textarea rows={3} value={values.roles} onChange={set("roles")} placeholder={"Support Engineer\nCustomer Success Manager"} /></label>
      <fieldset className="setup-field setup-choices"><legend>Work setup they'd take</legend>{(["remote", "hybrid", "onsite"] as const).map((mode) => <label key={mode}><input type="checkbox" checked={modes.includes(mode)} onChange={() => setModes((current) => current.includes(mode) ? current.filter((value) => value !== mode) : [...current, mode])} /> {mode === "onsite" ? "On-site" : mode[0]!.toUpperCase() + mode.slice(1)}</label>)}</fieldset>
      <label className="setup-field"><span>Places they can work (one per line; ignored for remote jobs)</span><textarea rows={2} value={values.locations} onChange={set("locations")} placeholder={"Denver\nColorado"} /></label>
      <label className="setup-field"><span>Level</span><select value={values.level} onChange={(event) => setValues((current) => ({ ...current, level: event.target.value }))}><option value="">Any</option>{["intern", "junior", "mid", "senior", "staff", "lead", "manager", "director", "executive"].map((level) => <option key={level} value={level}>{level[0]!.toUpperCase() + level.slice(1)}</option>)}</select></label>
      {field("salaryFloor", "Lowest yearly pay (US dollars)", "e.g. 90000")}
      <label className="setup-check"><input type="checkbox" checked={sponsorship} onChange={(event) => setSponsorship(event.target.checked)} /> Needs visa sponsorship</label>
      {field("weeklyTarget", "Applications per week (their package; optional)", "e.g. 10")}
      <label className="setup-check"><input type="checkbox" checked={approval} onChange={(event) => setApproval(event.target.checked)} /> The candidate approves each job before it is tailored</label>
      <label className="setup-field"><span>Companies to skip (one per line; the current employer on the resume is always skipped)</span><textarea rows={2} value={values.skip} onChange={set("skip")} placeholder={"A former employer\nA company they've already applied to"} /></label>
    </>}
    {problem && <Problem>{problem}</Problem>}
    <div className="onboarding-actions"><button className="btn-primary" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</button><button className="btn-quiet" onClick={onClose}>Cancel</button></div>
  </div>;
}

const READINESS_STATE: Record<ReadinessItem["state"], string> = { done: "Done", missing: "To do", problem: "Needs a fix", later: "Comes later" };
const ACTION_LABEL: Partial<Record<ReadinessItem["action"], string>> = { profile: "Open Settings", resume: "Choose resume", agy: "Open Agy", context: "Open Sources", story: "Open Settings", logistics: "Open Settings", "private-names": "Open Settings", "other-resumes": "Add a resume", voice: "Open Settings" };

/** Setup: what JobSensei needs (required) and what makes it better (recommended), each with how to do it in the app. */
/**
 * The one status line above the Setup checklist (#566). `ready` lets jobs be added while Agy is installed but not
 * signed in (the queue waits for it), so "Ready" alone would contradict an Agy row still to do: that case names it.
 */
export function setupStatus(readiness: Readiness, recruiter: boolean): string {
  if (recruiter) return readiness.ready ? "Ready for jobs." : !readiness.agyInstalled && readiness.items.find((item) => item.id === "resume")?.state === "done" ? "Get Agy to start tailoring." : "Add the base resume to start tailoring.";
  if (!readiness.ready) return "Finish the required steps so JobSensei can send jobs to Agy.";
  const agy = readiness.items.find((item) => item.id === "agy");
  if (agy && agy.state !== "done") return "You can add jobs. Sign in to Agy to draft them.";
  return "Ready. The recommended steps make drafts and prep better.";
}

export function SetupHome({ readiness, profile, onProfileSaved, onRefresh, onAction, onReveal, onAddLinkedin, onToast, embedded = false }: { onToast: (message: string) => void; /** Shown as a tab of the Profile page (U78): no page title of its own. */ embedded?: boolean; readiness: Readiness | null; profile: CandidateProfile | null; onProfileSaved: (profile: CandidateProfile | null) => void; onRefresh: () => void; onAction: (action: ReadinessItem["action"]) => void; onReveal: (path: string) => void; onAddLinkedin: () => void }) {
  useEffect(() => { onRefresh(); }, []);
  const [editing, setEditing] = useState<ReadinessItem["action"] | null>(null);
  if (!readiness) return <section className="setup-home"><Loading>Checking your setup…</Loading></section>;
  const row = (item: ReadinessItem) => <li key={item.id} className={`setup-row is-${item.state}`}>
    <span className="setup-state">{READINESS_STATE[item.state]}</span>
    {/* A done step is one line; what it read and what it improves open on request (U82). */}
    {item.state === "done" ? <details className="setup-text setup-done"><summary><strong>{item.title}</strong> <span className="muted">{item.detail}</span></summary>{item.lines.length > 0 && <ul className="setup-lines">{item.lines.map((line) => <li key={line}>{line}</li>)}</ul>}<small>{item.improves}</small></details>
      // A to-do is one line: what it is and what's missing; why it helps is the row's tooltip (#240).
      : <div className="setup-text" title={item.improves}><strong>{item.title}</strong> <span className="muted">{item.detail}</span>{item.lines.length > 0 && <ul className="setup-lines">{item.lines.map((line) => <li key={line}>{line}</li>)}</ul>}</div>}
    <span className="setup-actions">
      {INLINE_SETUP.has(item.action) ? editing !== item.action && <button className={item.state === "done" ? "btn-link" : "btn-quiet"} onClick={() => whenSaved(() => setEditing(item.action))}>{item.state === "done" ? "Edit" : "Fill in"}</button>
        // Two ways to add other resumes share one Add menu (#240).
        : item.action === "other-resumes" && item.state !== "done" ? <details className="jobs-more add-menu"><summary className="btn-quiet">Add ▾</summary><div className="jobs-more-menu menu"><button className="menu-item" onClick={(event) => { (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); onAction(item.action); }}>A resume</button><button className="menu-item" onClick={(event) => { (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); onAddLinkedin(); }}>LinkedIn export</button></div></details>
        : item.state !== "done" && item.action !== "none" && ACTION_LABEL[item.action] && <button className={item.level === "required" ? "btn-primary" : "btn-quiet"} onClick={() => onAction(item.action)}>{ACTION_LABEL[item.action]}</button>}
      {item.path && /\.(?:md|txt|docx|pdf|json)$/i.test(item.path) && <button className="btn-link" onClick={() => onReveal(item.path!)}>Open</button>}
    </span>
    {editing === item.action && <div className="setup-row-editor"><SetupEditor action={item.action} profile={profile} onSaved={(next) => { onProfileSaved(next); onRefresh(); }} onClose={() => setEditing(null)} /></div>}
  </li>;
  const status = <>{setupStatus(readiness, FEATURES.candidates)} <button className="btn-link" onClick={onRefresh}>Check again</button></>;
  const body = <>
    {(["required", "recommended"] as const).map((level) => { const items = readiness.items.filter((item) => item.level === level); const done = items.filter((item) => item.state === "done").length; return <Section key={level} id={`setup-${level}`} title={level === "required" ? "Required" : "Recommended"} count={`${done} of ${items.length}`} defaultOpen={done < items.length}>
      {/* To-dos first, one line each; done steps fold into one line (#240). */}
      {items.some((item) => item.state !== "done") && <ol className="setup-list">{items.filter((item) => item.state !== "done").map(row)}</ol>}
      {done > 0 && <details className="setup-done-group"><summary>{done} done</summary><ol className="setup-list">{items.filter((item) => item.state === "done").map(row)}</ol></details>}
    </Section>; })}
    <WorkspaceFolders onToast={onToast} onChanged={onRefresh} />
  </>;
  // Embedded in Profile this is a one-line status, not a second page header (U82).
  return embedded || FEATURES.candidates ? <section className="setup-home"><p className="setup-status">{status}</p>{body}</section>
    : <AppPage className="setup-home" title="Setup" status={status}>{body}</AppPage>;
}

export type ContextView = "setup" | "sources" | "findings" | "answers" | "bullets" | "notes" | "resumes" | "jobs" | "stories";

/** Career context: subtabs for sources, resumes, job files, and the profile's story bank and interview voice. */
/**
 * Add career files from the app: pick a kind, then Add files or drop files here. Copies go to context/structured
 * (work records: projects, results, reviews) or context/broad (notes, old letters, anything else) and are checked for Agy.
 */
export function ContextAdder({ onAdd, onReveal }: { onAdd: (kind: "structured" | "broad", paths?: string[]) => void; onReveal: () => void }) {
  const [kind, setKind] = useState<"structured" | "broad">("structured");
  const help = { structured: "Work records: projects, results, performance reviews, a list of what you did at each job. The strongest evidence.", broad: "Notes and other documents: old cover letters, LinkedIn posts, project write-ups. Used for background and voice." } as const;
  return <DropArea label="Add career files" className="context-add" types="Word, PDF, Markdown or text"
    hint="Copies are added and checked for Agy; your originals stay where they are."
    onFiles={(paths) => onAdd(kind, paths)} onChoose={() => onAdd(kind)}>
    {/* The Recruiter Edition has one kind of candidate file: every file counts as evidence (recruiter plan R4). */}
    {!FEATURES.candidates && <div className="segmented" role="group" aria-label="Kind of file">
      <button aria-pressed={kind === "structured"} onClick={() => setKind("structured")}>Work records</button>
      <button aria-pressed={kind === "broad"} onClick={() => setKind("broad")}>Notes and documents</button>
    </div>}
    <p>{FEATURES.candidates ? "Older resumes, a LinkedIn export, notes, work samples: anything the candidate gave you. Every file counts as their evidence." : help[kind]}</p>
  </DropArea>;
}

export function ContextHome({ notice, setup, sources, findings, savedAnswers, bullets, notes, resumes, jobFiles, startView, onOpen }: { /** Questions and one line per list, shown under the Setup checklist only (#566); `show` opens another tab. */ notice: (show: (view: ContextView) => void) => React.ReactNode; /** Data findings and saved answers, each its own tab (#566): never listed in full on Setup. */ findings?: React.ReactNode; savedAnswers?: React.ReactNode; /** Reusable bullets (#567; was a Settings tab). */ bullets?: React.ReactNode; /** Setup as the Profile page's first tab (U78: Setup and Career context are one page). */ setup?: React.ReactNode; /** A tab to switch to when another page asks (Setup in the sidebar). */ startView?: "setup" | "sources" | null; sources: React.ReactNode; notes: React.ReactNode; resumes: React.ReactNode; jobFiles: React.ReactNode; onOpen: (path: string) => void }) {
  const [view, setView] = useUiState<ContextView>("profile:view", startView === "setup" && setup ? "setup" : "sources");
  useEffect(() => { if (startView && (startView !== "setup" || setup)) setView(startView); }, [startView, setup !== undefined]);
  return <AppPage className="context-home" title={setup ? "Profile" : "Career context"} tip={FEATURES.candidates ? "The candidate's resume, files, and your notes: what Agy may use when tailoring. Files are only read, never changed." : setup ? "Your setup and the sources Agy treats as facts about you. Source files are only read, never changed." : "The sources Agy treats as facts about you. Source files are only read, never changed."}
    views={<ViewSwitch<ContextView>
      label="Career context sections"
      value={view}
      onChange={(next) => whenSaved(() => setView(next))}
      views={[...(setup ? [{ id: "setup" as const, label: "Setup" }] : []), { id: "sources" as const, label: "Sources", group: "Career files" }, ...(findings ? [{ id: "findings" as const, label: "Findings", group: "Your data" }] : []), ...(savedAnswers ? [{ id: "answers" as const, label: "Saved answers", group: "Your data" }] : []), ...(bullets ? [{ id: "bullets" as const, label: "Reusable bullets", group: "Your data" }] : []), ...(notes ? [{ id: "notes" as const, label: "Recruiter notes", group: "Career files" }] : []), { id: "resumes" as const, label: "Resumes", group: "Career files" }, { id: "jobs" as const, label: "Job files", group: "Career files" }, ...(FEATURES.interviewProfile ? [{ id: "stories" as const, label: "Story bank", group: "Interview" }] : [])]}
    />}>
      {/* Setup is the checklist first, then questions and one line per list (#566). Without a Setup tab the lines lead every tab. */}
      {view === "setup" && setup && <>{setup}{notice(setView)}</>}
      {!setup && notice(setView)}
      {view === "sources" && sources}
      {view === "findings" && findings}
      {view === "answers" && savedAnswers}
      {view === "bullets" && bullets}
      {view === "notes" && notes}
      {view === "resumes" && resumes}
      {view === "jobs" && jobFiles}
      {FEATURES.interviewProfile && view === "stories" && <DocInline path="profile/story_bank.md" label="story bank" missing="No story bank yet. It is made on your first interview prep." />}
  </AppPage>;
}
