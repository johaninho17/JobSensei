// Recruiter Edition (plan Q1): the open candidate's own sections of Your facts, their base resume as written and their
// settings. Only rendered when FEATURES.candidates is on.
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "./app-shared";
import type { RecruiterDefaults } from "../shared/candidates";
import { instructionLines, type CandidateProfile } from "../shared/schemas";
import { instructionProblem } from "./RecruiterSettings";
import { Field } from "./Field";
import { useUnsavedEdits } from "./unsaved";
import { Loading, Problem } from "./States";

/** The base resume as written, with what JobSensei read from it and a way to replace it. */
export function BaseResumeTab({ path, read, viewer, onReplace }: { path: string | null; read: string[]; viewer: ReactNode; onReplace: () => void }) {
  return <div className="base-resume-tab">
    <div className="base-resume-head">
      <span>{path ? path.split("/").pop() : "No base resume yet."}</span>
      <button className="btn-quiet" onClick={onReplace}>{path ? "Replace resume" : "Choose resume"}</button>
    </div>
    {path ? <>
      {read.length > 0 && <details className="base-resume-read" open={read.some((line) => /^Note: Read from /.test(line))}><summary>What JobSensei read</summary><ul>{read.map((line) => <li key={line}>{line}</li>)}</ul></details>}
      {viewer}
    </> : <p className="muted">Word, Markdown or PDF. Every tailored resume keeps its layout and length.</p>}
  </div>;
}

type Choice = "default" | "on" | "off";
const choiceOf = (value: boolean | null | undefined): Choice => value === true ? "on" : value === false ? "off" : "default";
const valueOf = (choice: Choice): boolean | null => choice === "on" ? true : choice === "off" ? false : null;

/**
 * This candidate's own settings (plan Q2): where they differ from the recruiter's defaults, and exactly what Agy is
 * given for them. "Your default" follows Settings → Defaults for every candidate.
 */
export function CandidateSettingsTab({ profile, onSaved }: { profile: CandidateProfile | null; onSaved: (profile: CandidateProfile) => void }) {
  const [defaults, setDefaults] = useState<RecruiterDefaults | null>(null);
  const [summary, setSummary] = useState<Choice>(choiceOf(profile?.preferences.resume.includeSummary));
  const [instructions, setInstructions] = useState((profile?.preferences.agyInstructions ?? []).join("\n"));
  const [preview, setPreview] = useState<{ styleRules: string[]; instructions: string[]; baseResumeHasSummary: boolean | null } | null>(null);
  const [state, setState] = useState<"ready" | "saving" | "saved">("ready");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void window.sensei.candidates.recruiterSettings().then((settings) => setDefaults(settings.defaults), () => setDefaults(null));
    void window.sensei.profile.preview().then(setPreview, () => setPreview(null));
  }, []);
  const savedSummary = choiceOf(profile?.preferences.resume.includeSummary);
  const savedInstructions = (profile?.preferences.agyInstructions ?? []).join("\n");
  useUnsavedEdits(summary !== savedSummary || instructionLines(instructions).join("\n") !== savedInstructions, () => { setSummary(savedSummary); setInstructions(savedInstructions); });
  if (!profile) return <Loading>Reading the candidate's settings…</Loading>;
  const onOff = (value: boolean | undefined) => value === undefined ? "" : value ? " (on)" : " (off)";
  async function save() {
    if (!profile) return;
    const lines = instructionLines(instructions);
    const problem = instructionProblem(lines);
    if (problem) { setError(problem); return; }
    setState("saving"); setError(null);
    try {
      const next = await window.sensei.profile.updatePreferences({ ...profile.preferences, resume: { ...profile.preferences.resume, includeSummary: valueOf(summary) }, agyInstructions: lines });
      onSaved(next);
      setPreview(await window.sensei.profile.preview().catch(() => null));
      setState("saved");
      toast("Saved.");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Couldn't save."); setState("ready"); }
  }
  return <div className="candidate-settings">
    <p className="muted">Anything left on "Your default" follows Settings → Defaults for every candidate.</p>
    <Field label={`Tailor the resume summary${preview?.baseResumeHasSummary === false ? " (their base resume has none)" : ""}`}>{(props) => <select {...props} value={summary} onChange={(event) => { setSummary(event.target.value as Choice); setState("ready"); }}>
      <option value="default">Your default{onOff(defaults?.tailorSummary)}</option><option value="on">On</option><option value="off">Off</option>
    </select>}</Field>
    <Field label="Instructions for Agy, one per line" note="They win over your instructions for every candidate, and can't override the truth rules.">{(props) => <textarea {...props} rows={4} value={instructions} placeholder={"Lead with their B2B SaaS work.\nKeep the 2019–2020 career break out of bullets."} onChange={(event) => { setInstructions(event.target.value); setState("ready"); }} />}</Field>
    <div className="line-choices">
      <button className="btn-primary" disabled={state === "saving"} onClick={() => void save()}>{state === "saving" ? "Saving…" : "Save"}</button>
    </div>
    {error && <Problem>{error}</Problem>}
    <h3>What Agy sees for them</h3>
    {preview ? <>
      {preview.styleRules.length > 0 && <><h4>Voice and story</h4><ul className="settings-preview-list">{preview.styleRules.map((rule) => <li key={rule}>{rule}</li>)}</ul></>}
      <h4>Rules for every application</h4>
      <ul className="settings-preview-list">{preview.instructions.map((rule) => <li key={rule}>{rule}</li>)}</ul>
    </> : <p className="muted">Preview unavailable.</p>}
  </div>;
}
