// Agy's behavior settings (#35–#37, #422): how far wording may reach, fit credit and gate, lines reworked, score weights,
// and Job Search ranking. Shown on the Agy page (regular app) and in the recruiter's Settings → Agy (Recruiter Edition,
// ledger U62), so it lives in its own file and never pulls the rest of the Agy page into the Recruiter Edition.
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "./app-shared";
import { useUnsavedEdits } from "./unsaved";
import { CONNECTED, DEFAULT_AGY_BEHAVIOR, FRAMING_FLOOR, FRAMING_LABELS, FRAMING_STOPS, type FramingStop, agyBehaviorSchema, bandFor, effectiveBehavior, settingScore, type AgyBehavior, type BehaviorSetting } from "../shared/agy-behavior";
import { FIT_STRICTNESS, FIT_STRICTNESS_LABELS, strictnessCredit, type FitStrictness } from "../shared/fit-credit";
import { BEHAVIOR_EFFECTS, type BehaviorEffect } from "../shared/behavior-effects";
import { theirWords } from "../shared/whose";

const SETTING_ROWS: Array<{ id: BehaviorSetting; title: string; value: (behavior: AgyBehavior) => string; help: string }> = [
  { id: "framing", title: "How far wording may reach", value: (behavior) => FRAMING_LABELS[behavior.framing], help: `Lines that reach further than this are flagged after each run. No setting ever invents ${FRAMING_FLOOR}; at "beyond", every line past its evidence is listed so you can keep or reword it.` },
  { id: "fit-credit", title: "Credit for partial matches", value: (behavior) => `${FIT_STRICTNESS_LABELS[behavior.fit.strictness]}: strong ${behavior.fit.strong}, adjacent ${behavior.fit.adjacent}, unclear ${behavior.fit.unclear} (a direct match is 1)`, help: "How much a transferable or unclear match counts toward the fit score." },
  { id: "fit-gate", title: "Fit needed to apply", value: (behavior) => `${behavior.fit.gate} of 5`, help: "Jobs at or above this fit are marked worth applying to." },
  { id: "lines-reworked", title: "Resume lines reworked", value: (behavior) => behavior.linesReworked === 0 ? "None: bullets stay as written, skills lines are tailored" : `Up to ${behavior.linesReworked} bullets per resume`, help: "The most bullets that may be rewritten for a job. One is rewritten only when your evidence shows something the job asks for; earlier roles count too." },
];

/** What a setting changes, as labelled values beside it (#801). Only on the Agy page; the Recruiter Edition keeps its rows. */
function Effect({ effect, leniency }: { effect: BehaviorEffect; leniency?: number }) {
  return <dl className="behavior-effect">
    <div><dt>Changes</dt><dd>{effect.changes}</dd></div>
    {effect.leaves && <div><dt>Stays the same</dt><dd>{effect.leaves}</dd></div>}
    {leniency !== undefined && <div><dt>Leniency</dt><dd className="tabular">{leniency} of 10</dd></div>}
  </dl>;
}

/** A number box for one fit setting; out-of-range values are clamped on save by the schema. */
function NumberField({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void }) {
  return <label className="behavior-field"><span>{label}</span><input type="number" inputMode="decimal" min={min} max={max} step={step} value={value} onChange={(event) => { const next = Number(event.target.value); if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next))); }} /></label>;
}

export function AgyBehaviorSettings({ saved, onSave }: { saved: AgyBehavior; onSave: (next: AgyBehavior) => Promise<void> }) {
  const [draft, setDraft] = useState<AgyBehavior>(saved);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  useEffect(() => { setDraft(saved); }, [JSON.stringify(saved)]);
  // What Agy would do with this draft: connected settings from the draft, the app's rule for the rest.
  const behavior = effectiveBehavior(draft);
  const score = settingScore(behavior);
  const band = bandFor(score.score);
  const parsedDraft = agyBehaviorSchema.safeParse(draft);
  const valid = parsedDraft.success;
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  useUnsavedEdits(changed, () => setDraft(saved));
  const weightTotal = Object.values(draft.fit.weights).reduce((sum, value) => sum + value, 0);
  const setWeight = (key: keyof AgyBehavior["fit"]["weights"], value: number) => { setDraft((current) => ({ ...current, fit: { ...current.fit, weights: { ...current.fit.weights, [key]: Math.round(value) } } })); setState("idle"); };
  const setFit = (key: keyof AgyBehavior["fit"], value: number) => { setDraft((current) => ({ ...current, fit: { ...current.fit, [key]: value } })); setState("idle"); };
  // Typing a number makes the credit Custom, starting from what the chosen strictness gave (#422).
  const setCredit = (key: "strong" | "adjacent" | "unclear", value: number) => { setDraft((current) => ({ ...current, fit: { ...current.fit, ...strictnessCredit(current.fit.strictness, current.fit), strictness: "custom", [key]: value } })); setState("idle"); };
  const save = async (next: AgyBehavior) => {
    setState("saving");
    try { await onSave(agyBehaviorSchema.parse(next)); setState("saved"); toast("Saved. Jobs drafted from now on use these settings."); } catch { setState("error"); }
  };
  const editors: Partial<Record<BehaviorSetting, ReactNode>> = {
    framing: <div className="behavior-fields"><label className="behavior-field"><span>Setting</span><select value={draft.framing} onChange={(event) => { setDraft((current) => ({ ...current, framing: event.target.value as FramingStop })); setState("idle"); }}>{FRAMING_STOPS.map((stop) => <option key={stop} value={stop}>{theirWords(FRAMING_LABELS[stop])}</option>)}</select></label></div>,
    "fit-credit": <div className="behavior-fields">
      <label className="behavior-field"><span>Strictness</span><select value={draft.fit.strictness} onChange={(event) => { const strictness = event.target.value as FitStrictness; setDraft((current) => ({ ...current, fit: { ...current.fit, strictness, ...strictnessCredit(strictness, current.fit) } })); setState("idle"); }}>{FIT_STRICTNESS.map((value) => <option key={value} value={value}>{FIT_STRICTNESS_LABELS[value]}</option>)}</select></label>
      <NumberField label="Strong match" value={behavior.fit.strong} min={0} max={1} step={0.05} onChange={(value) => setCredit("strong", value)} />
      <NumberField label="Adjacent match" value={behavior.fit.adjacent} min={0} max={1} step={0.05} onChange={(value) => setCredit("adjacent", value)} />
      <NumberField label="Unclear" value={behavior.fit.unclear} min={0} max={1} step={0.05} onChange={(value) => setCredit("unclear", value)} />
    </div>,
    "fit-gate": <div className="behavior-fields"><NumberField label="Fit needed (of 5)" value={draft.fit.gate} min={1} max={5} step={0.1} onChange={(value) => setFit("gate", value)} /></div>,
    "lines-reworked": <div className="behavior-fields"><NumberField label="Lines, at most" value={draft.linesReworked} min={0} max={12} step={1} onChange={(value) => { setDraft((current) => ({ ...current, linesReworked: Math.round(value) })); setState("idle"); }} /></div>,
  };
  return <>
    <p className={`settings-score-big is-${score.band}`}><strong className="tabular">{score.score}</strong> of 100 · {band.label}</p>
    {FEATURES.agyPage ? <ul className="behavior-list">{SETTING_ROWS.map((row) => <li key={row.id}>
      <div className="behavior-head"><strong>{row.title}</strong><span className="agy-where">{CONNECTED.has(row.id) ? "Your setting" : "App rule"}</span></div>
      {CONNECTED.has(row.id) && editors[row.id]}
      <Effect effect={BEHAVIOR_EFFECTS[row.id](behavior)} leniency={score.parts[row.id]} />
      <details className="behavior-about"><summary aria-label={`About ${row.title.toLowerCase()}`}>About this setting</summary><p>{`${row.value(behavior)}. ${row.help}`}</p></details>
    </li>)}</ul> : <ul className="agy-actions">{SETTING_ROWS.map((row) => <li key={row.id}>
      <div><strong>{row.title}</strong><p>{theirWords(`${row.value(behavior)}. ${row.help}`)}</p>{CONNECTED.has(row.id) && editors[row.id]}</div>
      <span className="agy-where">{score.parts[row.id]} of 10</span>
      <span className="agy-where">{CONNECTED.has(row.id) ? "Your setting" : "App rule"}</span>
    </li>)}</ul>}
    <section className="behavior-weights" aria-labelledby="behavior-weights-title">
      <h2 id="behavior-weights-title">Fit score weights</h2>
      {FEATURES.agyPage && <Effect effect={BEHAVIOR_EFFECTS.weights(behavior)} />}
      <div className="behavior-fields">
        <NumberField label="Core work" value={draft.fit.weights.core} min={1} max={100} step={1} onChange={(value) => setWeight("core", value)} />
        <NumberField label="Technical" value={draft.fit.weights.technical} min={0} max={100} step={1} onChange={(value) => setWeight("technical", value)} />
        <NumberField label="Scope" value={draft.fit.weights.scope} min={0} max={100} step={1} onChange={(value) => setWeight("scope", value)} />
        <NumberField label="Outcomes" value={draft.fit.weights.outcomes} min={0} max={100} step={1} onChange={(value) => setWeight("outcomes", value)} />
        <NumberField label="Domain" value={draft.fit.weights.domain} min={0} max={100} step={1} onChange={(value) => setWeight("domain", value)} />
        <NumberField label="Learning" value={draft.fit.weights.learning} min={0} max={100} step={1} onChange={(value) => setWeight("learning", value)} />
      </div>
      <p className={weightTotal === 100 ? "muted" : "behavior-error"} role="status">Total {weightTotal} of 100{weightTotal === 100 ? "" : `: ${weightTotal > 100 ? "take away" : "add"} ${Math.abs(100 - weightTotal)} before saving`}.</p>
    </section>
    {FEATURES.jobSearch && <section className="behavior-ranking" aria-labelledby="behavior-ranking-title">
      <h2 id="behavior-ranking-title">How Job Search ranks matches</h2>
      {FEATURES.agyPage && <Effect effect={BEHAVIOR_EFFECTS.ranking(behavior)} />}
      {RANKING_SLIDERS.map((slider) => <label key={slider.key} className="behavior-slider"><span>{slider.label} <strong className="tabular">{draft.search[slider.key].toFixed(2).replace(/0$/, "")}</strong></span>
        <input type="range" min={0} max={slider.max} step={0.05} value={draft.search[slider.key]} aria-describedby={`rank-${slider.key}`} onChange={(event) => { const value = Number(event.target.value); setDraft((current) => ({ ...current, search: { ...current.search, [slider.key]: value } })); setState("idle"); }} />
        <small id={`rank-${slider.key}`} className="muted">{slider.help}</small>
      </label>)}
    </section>}
    <div className="behavior-actions">
      <button className="btn-primary" disabled={!changed || !valid || state === "saving"} onClick={() => void save(draft)}>{state === "saving" ? "Saving…" : "Save settings"}</button>
      <button className="btn-quiet" disabled={state === "saving" || JSON.stringify(draft) === JSON.stringify(DEFAULT_AGY_BEHAVIOR)} onClick={() => { setDraft(DEFAULT_AGY_BEHAVIOR); void save(DEFAULT_AGY_BEHAVIOR); }}>Back to the app's defaults</button>
      <span className="muted" role="status">{state === "error" ? "Couldn't save. Try again." : changed ? "Not saved yet." : ""}</span>
    </div>
  </>;
}

const RANKING_SLIDERS: Array<{ key: keyof AgyBehavior["search"]; label: string; max: number; help: string }> = [
  { key: "fit", label: "Fit", max: 2, help: "How much the fit score counts (1 = as rated, 0 = ignore it)." },
  { key: "freshness", label: "Newly posted", max: 1, help: "Points for a posting from today, falling to none at 30 days." },
  { key: "pay", label: "Pay", max: 1, help: "Points for pay: all of them at $250K a year or more, in proportion below; none when the posting has no pay." },
  { key: "likeInterviewed", label: "Like a job where you got an interview", max: 1, help: "Points for a job similar to one that got you a real interview (0.25 before this setting existed)." },
];
