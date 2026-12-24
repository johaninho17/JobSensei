// Settings → Interview → Mock interviews (#256): the Gemini API key, saved at once to this computer's keychain (not with
// the rest of Settings, and never shown again). Owner: electron/gemini-key.ts.
import { useEffect, useState } from "react";
import { SettingsRow } from "./Templates";
import { toast } from "./app-shared";

const errorText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

export function GeminiKeySetting() {
  const [status, setStatus] = useState<{ saved: boolean; usable: boolean } | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => { void window.sensei.mock.keyStatus().then(setStatus).catch(() => setStatus(null)); }, []);
  if (!status) return null;
  async function save() {
    setBusy(true);
    setProblem("");
    try { setStatus(await window.sensei.mock.setKey(key)); setKey(""); toast("Gemini key saved."); }
    catch (reason) { setProblem(errorText(reason)); }
    finally { setBusy(false); }
  }
  async function remove() {
    setStatus(await window.sensei.mock.clearKey());
    toast("Gemini key removed.");
  }
  return <SettingsRow title="Gemini key for mock interviews" note={problem ? <span className="inline-error" role="alert">{problem}</span> : "Free from Google AI Studio"}
    tip="It runs spoken mock interviews and stays in this computer's keychain. On the free tier, Google may use the conversations to improve its products."
    control={status.saved ? <><span className="doc-state is-ready">Key saved</span><button type="button" className="btn-link" onClick={() => void remove()}>Remove</button></>
      : <form className="gemini-key-row" onSubmit={(event) => { event.preventDefault(); if (key.trim()) void save(); }}>
        <input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(event) => setKey(event.target.value)} placeholder="Paste your key" aria-label="Gemini API key" />
        <button type="submit" className="btn-quiet" disabled={busy || !key.trim()}>{busy ? "Checking…" : "Save key"}</button>
      </form>} />;
}
