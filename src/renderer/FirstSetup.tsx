// First setup (U210, #576): three steps on one page, from the first launch to the first job. Resume, Agy, first job.
// Readiness (electron/setup-readiness.ts) decides what is done; this page keeps only which step the user is looking at.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CandidateProfile } from "../shared/schemas";
import type { Readiness, ResumeRead, TypedSection } from "../shared/readiness";
import { artifactPrefixFrom, setupSteps, type SetupStep } from "../shared/first-setup";
import { messageOf, plural } from "./app-shared";
import { DropArea } from "./DropArea";
import { PrivacyDialog } from "./Privacy";

const AGY = "Agy is the AI that writes your resumes and letters.";
const TYPED: Record<TypedSection, { ask: string; hint: string }> = {
  skills: { ask: "Your resume has no Skills section. What are you good at?", hint: "For example: food safety, ordering, Spanish. Your file isn't changed." },
  education: { ask: "Your resume has no Education section. What should it say?", hint: "For example: a school, a diploma, or a course, with the year. Your file isn't changed." },
};
const TYPED_SECTIONS: TypedSection[] = ["skills", "education"];

export function FirstSetup({ profile, readiness, hasJobs, signingIn, onSigningIn, onChooseResume, onProfile, onRefresh, onAddJob }: {
  profile: CandidateProfile | null;
  readiness: Readiness | null;
  /** A user who already has jobs lands here when their resume goes missing: the job step isn't theirs. */
  hasJobs: boolean;
  /** Agy's own screen is open beside this page. */
  signingIn: boolean;
  onSigningIn: (open: boolean) => void;
  /** Opens the file picker, or takes the path of a dropped file. */
  onChooseResume: (path?: string) => Promise<void>;
  onProfile: (profile: CandidateProfile) => Promise<void>;
  onRefresh: () => Promise<Readiness | null>;
  onAddJob: () => void;
}) {
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [agyLater, setAgyLater] = useState(false);
  const [name, setName] = useState("");
  const [typed, setTyped] = useState("");
  /** The tick box "I have no education to list" (#610), until it is saved. */
  const [noEducation, setNoEducation] = useState(false);
  /** Sections typed earlier, open for editing (#598). */
  const [edited, setEdited] = useState<ResumeRead["typed"]>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ field: "name" | "typed" | "education" | "page"; text: string } | null>(null);
  const item = (id: string) => readiness?.items.find((entry) => entry.id === id) ?? null;
  const resume = item("resume");
  const read = readiness?.resume ?? null;
  const agyDone = item("agy")?.state === "done";
  const agyMissing = readiness?.agyInstalled === false;
  const steps = setupSteps({ hasProfile: Boolean(profile), resumeDone: resume?.state === "done", reviewing, agyDone, agyLater });
  const view = steps.open !== "resume" ? steps.open === "agy" ? agyMissing ? "missing" : signingIn ? "signing-in" : "agy" : "job" : !read || choosing ? "choose" : read.missing ?? "read";

  // The name is read from the resume and can be corrected; a saved name is kept when another resume is chosen.
  useEffect(() => { setName(profile?.identity.fullName ?? read?.name ?? ""); }, [profile?.identity.fullName, resume?.path, read?.name]);
  useEffect(() => { setTyped(""); setProblem(null); setNoEducation(false); }, [resume?.path, read?.missing]);
  useEffect(() => { setEdited({}); }, [resume?.path, read?.typed.skills, read?.typed.education, reviewing]);
  // While Agy isn't signed in, look again every 3 seconds, so the step closes by itself soon after the sign-in.
  useEffect(() => {
    if (steps.open !== "agy") return;
    const timer = window.setInterval(() => void onRefresh(), 3000);
    return () => window.clearInterval(timer);
  }, [steps.open]);
  useEffect(() => { if (signingIn && steps.open !== "agy") onSigningIn(false); }, [signingIn, steps.open]);
  useEffect(() => () => onSigningIn(false), []);
  // Moving to another step or view moves the keyboard there too, except on the first showing and into Agy's screen.
  const shown = useRef<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!readiness) return;
    if (shown.current !== null && shown.current !== view && view !== "signing-in") heading.current?.focus();
    shown.current = view;
  }, [view, Boolean(readiness)]);

  async function run(work: () => Promise<void>, fallback: string) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try { await work(); } catch (caught) { setProblem({ field: "page", text: messageOf(caught, fallback) }); } finally { setBusy(false); }
  }
  const choose = (path?: string) => run(async () => { await onChooseResume(path); setChoosing(false); }, "Couldn't add that file.");
  /** Step 1 is done once the user has seen what was read: the name is saved and the file prefix made from it. */
  async function saveName() {
    const fullName = name.trim();
    if (!profile) { await onProfile(await window.sensei.profile.create({ fullName, artifactPrefix: artifactPrefixFrom(fullName) })); return; }
    if (fullName === profile.identity.fullName) return;
    // The prefix follows the name only while it was made from it; one set in Settings stays, and so do existing jobs' files.
    const follows = !hasJobs && profile.identity.artifactPrefix === artifactPrefixFrom(profile.identity.fullName);
    await onProfile(await window.sensei.profile.updateDetails({ identity: { fullName, ...(follows ? { artifactPrefix: artifactPrefixFrom(fullName) } : {}) } }));
  }
  function confirmResume() {
    const missing = read?.missing;
    const nothing = missing === "education" && noEducation;
    if (edited.education?.trim() === "" && read?.typed.education === null) { setProblem({ field: "education", text: "Type what this section should say." }); document.getElementById("setup-edit-education")?.focus(); return; }
    if (!name.trim()) { setProblem({ field: "name", text: "Type your name." }); document.getElementById("setup-name")?.focus(); return; }
    if (missing && !nothing && !typed.trim()) { setProblem({ field: "typed", text: missing === "skills" ? "Type at least one skill." : "Type what this section should say." }); document.getElementById("setup-typed")?.focus(); return; }
    void run(async () => {
      const changed = TYPED_SECTIONS.filter((section) => edited[section] !== undefined && edited[section] !== read?.typed[section]);
      for (const section of changed) await window.sensei.firstSetup.saveResumeSection(section, edited[section] ?? null);
      if (changed.length && !missing) await onRefresh();
      if (missing) {
        await window.sensei.firstSetup.saveResumeSection(missing, nothing ? null : typed);
        if ((await onRefresh())?.resume?.missing) return;
      }
      await saveName();
      setReviewing(false);
    }, "Couldn't save that.");
  }
  const signIn = () => run(async () => {
    setAgyLater(false);
    // Agy may have been added, or have stopped, since the app started.
    const state = await window.sensei.terminal.status();
    if (!state.running || !state.agy) await window.sensei.terminal.restart();
    onSigningIn(true);
  }, "Agy didn't start. Try again.");
  const later = () => { setProblem(null); setAgyLater(true); onSigningIn(false); };

  const error = (field: "name" | "typed" | "education") => problem?.field === field ? <p className="inline-error" id={`setup-${field}-error`} role="alert">{problem.text}</p> : null;
  const valueOf = (section: TypedSection) => edited[section] === undefined ? read?.typed[section] : edited[section];
  const nameField = <div className="first-setup-field">
    <label htmlFor="setup-name">Your name</label>
    <input id="setup-name" autoComplete="name" maxLength={120} value={name} aria-invalid={problem?.field === "name"} aria-describedby={problem?.field === "name" ? "setup-name-error" : undefined} onChange={(event) => setName(event.target.value)} />
    {error("name")}
  </div>;
  const nothingToList = (checked: boolean, onChange: (checked: boolean) => void) => <label className="first-setup-none"><input type="checkbox" checked={checked} onChange={(event) => { setProblem(null); onChange(event.target.checked); }} />I have no education to list</label>;
  const another = <button type="button" className="btn-link" disabled={busy} onClick={() => setChoosing(true)}>Choose another resume</button>;
  const resumeBody = view === "choose" ? <>
    {resume?.state === "problem" && !choosing && <p className="inline-error" role="alert">{resume.detail.replace(/ in (?:Profile → )?Setup\.$/, ".")}</p>}
    <DropArea className="first-setup-drop" label="Your resume" prompt="Drop your resume here" types="Word or PDF" chooseLabel="Choose your resume" busy={busy} onFiles={(paths) => void choose(paths[0])} onChoose={() => void choose()} />
    {choosing && <div className="first-setup-actions"><button type="button" className="btn-link" onClick={() => setChoosing(false)}>Keep this resume</button></div>}
  </> : read && <form className="first-setup-form" noValidate onSubmit={(event) => { event.preventDefault(); confirmResume(); }}>
    {!read.missing && <p>Here is what JobSensei read.</p>}
    {nameField}
    <ReadBack read={read} />
    {TYPED_SECTIONS.filter((section) => read.typed[section] !== undefined).map((section) => <div className="first-setup-field" key={section}>
      <label htmlFor={`setup-edit-${section}`}>{section === "skills" ? "Skills you typed" : read.typed.education === null ? "Education" : "Education you typed"}</label>
      <textarea id={`setup-edit-${section}`} rows={2} maxLength={2000} disabled={valueOf(section) === null} value={valueOf(section) ?? ""} aria-invalid={section === "education" && problem?.field === "education"} aria-describedby={section === "education" && problem?.field === "education" ? "setup-education-error" : undefined} onChange={(event) => setEdited((current) => ({ ...current, [section]: event.target.value }))} />
      {section === "education" && nothingToList(valueOf(section) === null, (none) => setEdited((current) => ({ ...current, education: none ? null : read.typed.education ?? "" })))}
      {section === "education" && error("education")}
    </div>)}
    {read.missing && <div className="first-setup-field">
      <label htmlFor="setup-typed">{TYPED[read.missing].ask}</label>
      <small id="setup-typed-hint">{TYPED[read.missing].hint}</small>
      <textarea id="setup-typed" rows={2} maxLength={2000} disabled={read.missing === "education" && noEducation} value={typed} aria-invalid={problem?.field === "typed"} aria-describedby={`setup-typed-hint${problem?.field === "typed" ? " setup-typed-error" : ""}`} onChange={(event) => setTyped(event.target.value)} />
      {read.missing === "education" && nothingToList(noEducation, setNoEducation)}
      {error("typed")}
    </div>}
    <div className="first-setup-actions"><button className="btn-primary" disabled={busy}>{busy ? "Saving…" : read.missing ? "Save and continue" : "Looks right"}</button>{another}</div>
  </form>;

  const laterButton = <button className="btn-link" onClick={later}>Do this later</button>;
  const agyBody = view === "missing" ? <>
    <p>{AGY} It comes with JobSensei, but it is missing on this computer.</p>
    <p>Download JobSensei again and install it over this one. Your resume and jobs stay.</p>
    <div className="first-setup-actions"><button className="btn-primary" onClick={() => void run(() => window.sensei.firstSetup.downloadApp(), "Couldn't open the download page.")}>Download JobSensei</button><button className="btn-quiet" disabled={busy} onClick={() => void run(async () => { const next = await onRefresh(); if (next?.agyInstalled === false) setProblem({ field: "page", text: "Agy is still missing." }); }, "Couldn't check.")}>Check again</button>{laterButton}</div>
  </> : view === "signing-in" ? <>
    <ol className="first-setup-how" aria-label="How to sign in">
      <li>On Agy's screen, choose with ↑ and ↓ and press Enter. Any colors are fine.</li>
      <li>Choose <strong>Continue with Google</strong>. Your browser opens.</li>
      <li>Sign in there, come back, and answer anything Agy still asks.</li>
    </ol>
    <p className="first-setup-wait" role="status">Waiting for you to sign in</p>
    <div className="first-setup-actions"><button className="btn-quiet" disabled={busy} onClick={() => void run(async () => { await window.sensei.terminal.restart(); onSigningIn(true); }, "Agy didn't start. Try again.")}>Start over</button>{laterButton}</div>
  </> : <>
    <p>{AGY} It's made by Google, so you sign in with a Google account. It's free, up to a weekly limit.</p>
    <div className="first-setup-actions"><button className="btn-primary" disabled={busy} onClick={() => void signIn()}>Sign in to Agy</button>{laterButton}</div>
  </>;

  const step = (id: SetupStep, number: number, title: string, options: { done: boolean; summary?: string; side?: ReactNode; body: ReactNode }) => {
    const open = steps.open === id;
    return <li className={`first-setup-step${options.done ? " is-done" : ""}${open ? " is-open" : ""}`} aria-current={open ? "step" : undefined}>
      <span className="first-setup-dot" aria-hidden="true">{options.done ? "✓" : number}</span>
      <div><h2 ref={open ? heading : undefined} tabIndex={-1}>{title}{options.done && <span className="sr-only"> (done)</span>}</h2>{!open && options.summary && <p className="muted">{options.summary}</p>}</div>
      {!open && options.side}
      {open && <div className="first-setup-body">{readiness ? options.body : <p className="muted">Checking your setup…</p>}{problem?.field === "page" && <p className="inline-error" role="alert">{problem.text}</p>}</div>}
    </li>;
  };
  const agySkipped = !agyDone && steps.open === "job";
  return <section className="onboarding first-setup" aria-labelledby="onboarding-title">
    <h1 id="onboarding-title">Get JobSensei ready</h1>
    <p className="first-setup-lead">Your files stay on this computer. Only what Agy reads to write for you is sent out. <button className="btn-link" onClick={() => setPrivacyOpen(true)}>Privacy and terms</button></p>
    {privacyOpen && <PrivacyDialog onClose={() => setPrivacyOpen(false)} />}
    <ol className="first-setup-steps">
      {step("resume", 1, "Your resume", { done: steps.resumeDone, summary: steps.resumeDone && read ? `${profile?.identity.fullName ?? name} · ${plural(read.jobs.length, "job")}, skills${read.education ? ", education" : ""}` : undefined, side: steps.resumeDone && <button className="btn-link" onClick={() => { onSigningIn(false); setReviewing(true); }}>Change</button>, body: resumeBody })}
      {step("agy", 2, agyDone ? "Signed in to Agy" : agyMissing ? "Agy is missing" : "Sign in to Agy", { done: agyDone, summary: agySkipped && !agyMissing ? "Not signed in yet" : undefined, side: agySkipped && <button className="btn-quiet" disabled={busy} onClick={() => setAgyLater(false)}>{agyMissing ? "Fix" : "Sign in"}</button>, body: agyBody })}
      {!hasJobs && step("job", 3, "Add your first job", { done: false, body: <>
        <p>Use a link, the text of the posting, or a file.{agyDone ? "" : " Agy starts on it after you sign in."}</p>
        <div className="first-setup-actions"><button className="btn-primary" onClick={onAddJob}>Add a job</button></div>
      </> })}
    </ol>
  </section>;
}

function ReadBack({ read }: { read: ResumeRead }) {
  return <dl className="first-setup-read">
    <div><dt>Jobs</dt><dd><ul>{read.jobs.map((job, index) => <li key={index}>{job.title}{job.detail && <span>{job.detail}</span>}</li>)}</ul>{read.note && <p className="first-setup-note" role="status">{read.note}</p>}</dd></div>
    {read.skills && read.typed.skills === undefined && <div><dt>Skills</dt><dd>{read.skills}</dd></div>}
    {read.education && read.typed.education === undefined && <div><dt>Education</dt><dd>{read.education}</dd></div>}
  </dl>;
}
