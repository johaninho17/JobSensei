// Recruiter Edition (plan Q2): the recruiter's own settings: name and agency (for reports), the defaults every
// candidate inherits unless their Profile → Settings says otherwise, and privacy. Opened from the sidebar, ⌘, and
// the Candidates page. Only rendered when FEATURES.candidates is on.
import { agyBehaviorSchema, type AgyBehavior } from "../shared/agy-behavior";
import { AgyBehaviorSettings } from "./AgyBehaviorSettings";
import { AgyModels } from "./AgyModels";
import { BrowserSetting } from "./BrowserSetting";
import { toast } from "./app-shared";
import { useEffect, useState } from "react";
import { APP_RECRUITER_DEFAULTS, type RecruiterDefaults } from "../shared/candidates";
import { AGY_INSTRUCTION_LIMITS, instructionLines, type PdfTextSize } from "../shared/schemas";
import { PrivacyAndTerms } from "./Privacy";
import { useUnsavedEdits, whenSaved } from "./unsaved";

/** What's wrong with an instruction list before saving (the same limits the app enforces), or null. */
export function instructionProblem(lines: string[]): string | null {
  if (lines.length > AGY_INSTRUCTION_LIMITS.lines) return `Keep it to ${AGY_INSTRUCTION_LIMITS.lines} lines (now ${lines.length}).`;
  const long = lines.findIndex((line) => line.length > AGY_INSTRUCTION_LIMITS.characters);
  return long >= 0 ? `Line ${long + 1} is longer than ${AGY_INSTRUCTION_LIMITS.characters} characters.` : null;
}

export const PDF_SIZE_LABEL: Record<PdfTextSize, string> = { auto: "Automatic", large: "5% larger", largest: "10% larger" };
const message = (caught: unknown) => (caught instanceof Error ? caught.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : "Something went wrong.");

export function RecruiterSettingsDialog({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const [name, setName] = useState("");
  const [agency, setAgency] = useState("");
  const [defaults, setDefaults] = useState<RecruiterDefaults>(APP_RECRUITER_DEFAULTS);
  const [instructions, setInstructions] = useState("");
  const [tab, setTab] = useState<"recruiter" | "agy" | "privacy">("recruiter");
  const [agy, setAgy] = useState<AgyBehavior>(() => agyBehaviorSchema.parse({}));
  const [state, setState] = useState<"loading" | "ready" | "saving" | "saved">("loading");
  const [error, setError] = useState<string | null>(null);
  // What is saved, to tell whether the form holds anything else.
  const form = { name, agency, defaults, instructions };
  const [saved, setSaved] = useState(form);
  useUnsavedEdits(state !== "loading" && JSON.stringify(form) !== JSON.stringify(saved), () => { setName(saved.name); setAgency(saved.agency); setDefaults(saved.defaults); setInstructions(saved.instructions); });
  const close = () => whenSaved(onClose);
  useEffect(() => {
    void window.sensei.candidates.recruiterSettings().then((settings) => {
      setSaved({ name: settings.recruiterName ?? "", agency: settings.agency ?? "", defaults: settings.defaults, instructions: settings.agyInstructions.join("\n") });
      setName(settings.recruiterName ?? ""); setAgency(settings.agency ?? ""); setDefaults(settings.defaults); setInstructions(settings.agyInstructions.join("\n")); setAgy(agyBehaviorSchema.parse(settings.agy ?? {})); setState("ready");
    }, (caught) => { setError(message(caught)); setState("ready"); });
  }, []);
  async function save() {
    setState("saving"); setError(null);
    const problem = instructionProblem(instructionLines(instructions));
    if (problem) { setError(problem); setState("ready"); return; }
    try { await window.sensei.candidates.saveRecruiterSettings({ recruiterName: name.trim() || null, agency: agency.trim() || null, defaults, agyInstructions: instructionLines(instructions) }); setSaved(form); setState("saved"); toast("Saved."); onSaved?.(); }
    catch (caught) { setError(message(caught)); setState("ready"); }
  }
  async function saveAgy(next: AgyBehavior) {
    const saved = await window.sensei.candidates.saveRecruiterSettings({ agy: next });
    setAgy(agyBehaviorSchema.parse(saved.agy ?? {}));
  }
  // The Agy part holds its own text and goes away with its tab; this form keeps its text behind the others.
  const go = (next: typeof tab) => { if (tab === "agy" && next !== tab) whenSaved(() => setTab(next)); else setTab(next); };
  const set = (patch: Partial<RecruiterDefaults>) => { setDefaults((current) => ({ ...current, ...patch })); setState("ready"); };
  return <div className="search-overlay" role="presentation" onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
    <div className="company-dialog recruiter-settings" role="dialog" aria-modal="true" aria-labelledby="recruiter-settings-title">
      <h2 id="recruiter-settings-title">Settings</h2>
      <nav className="candidates-nav recruiter-settings-tabs" aria-label="Settings sections">
        <button aria-current={tab === "recruiter" ? "page" : undefined} onClick={() => go("recruiter")}>You and your defaults</button>
        <button aria-current={tab === "agy" ? "page" : undefined} onClick={() => go("agy")}>Agy</button>
        <button aria-current={tab === "privacy" ? "page" : undefined} onClick={() => go("privacy")}>Privacy and data</button>
      </nav>
      {tab === "recruiter" && <div className="recruiter-settings-body">
        <section>
          <h3>You</h3>
          <label><span>Your name <small>shown on reports and client updates</small></span><input value={name} maxLength={120} onChange={(event) => { setName(event.target.value); setState("ready"); }} /></label>
          <label><span>Agency <small>optional</small></span><input value={agency} maxLength={120} onChange={(event) => { setAgency(event.target.value); setState("ready"); }} /></label>
        </section>
        <section>
          <h3>Defaults for every candidate</h3>
          <p className="muted">A candidate follows these unless their Profile → Settings says otherwise.</p>
          <label className="settings-toggle-row"><input type="checkbox" checked={defaults.tailorSummary} onChange={(event) => set({ tailorSummary: event.target.checked })} /><span><strong>Tailor the resume summary</strong><small>Only for resumes that already have a summary; otherwise it stays as written.</small></span></label>
          <label><span>Instructions for Agy <small>one per line; for every candidate. A candidate's own instructions win, and nothing here can override the truth rules (no invented facts).</small></span><textarea rows={4} value={instructions} placeholder={"Use US spelling.\nKeep each bullet to one line.\nNever mention salary or reasons for leaving."} onChange={(event) => { setInstructions(event.target.value); setState("ready"); }} /></label>
          <label><span>PDF text size</span><select value={defaults.pdfTextSize} onChange={(event) => set({ pdfTextSize: event.target.value as PdfTextSize })}>{(Object.keys(PDF_SIZE_LABEL) as PdfTextSize[]).map((size) => <option key={size} value={size}>{PDF_SIZE_LABEL[size]}</option>)}</select></label>
        </section>
      </div>}
      {/* How Agy drafts and which model it uses, for every candidate (ledger U62); each part saves on its own. */}
      {tab === "agy" && <div className="recruiter-settings-body">
        <AgyBehaviorSettings saved={agy} onSave={saveAgy} />
        <AgyModels saved={agy} onSave={saveAgy} />
      </div>}
      {tab === "privacy" && <div className="recruiter-settings-body"><BrowserSetting /><PrivacyAndTerms /></div>}
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="onboarding-actions">
        {tab === "recruiter" && <button className="btn-primary" disabled={state === "loading" || state === "saving"} onClick={() => void save()}>{state === "saving" ? "Saving…" : "Save"}</button>}
        <button className="btn-quiet" onClick={close}>Close</button>
      </div>
    </div>
  </div>;
}
