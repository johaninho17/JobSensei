// Settings → Interview → Mock interviews (#256): the Gemini API key, saved at once to this computer's keychain (not with
// the rest of Settings, and never shown again). Owner: electron/gemini-key.ts.
import { useEffect, useState } from "react";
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
  return <div className="settings-group">
    <h3 className="settings-group-title" id="settings-mock-interviews">Mock interviews</h3>
    <p className="settings-group-desc">A free Gemini API key from Google AI Studio runs spoken mock interviews. On the free tier, Google may use the conversations to improve its products.</p>
    {status.saved ? <div className="gemini-key-row"><span className="doc-state is-ready">Key saved</span><button type="button" className="btn-link" onClick={() => void remove()}>Remove</button></div>
      : <form className="gemini-key-row" onSubmit={(event) => { event.preventDefault(); if (key.trim()) void save(); }}>
        <input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(event) => setKey(event.target.value)} placeholder="Paste your Gemini API key" aria-labelledby="settings-mock-interviews" />
        <button type="submit" className="btn-quiet btn-small" disabled={busy || !key.trim()}>{busy ? "Checking…" : "Save"}</button>
      </form>}
    {problem && <p className="inline-error" role="alert">{problem}</p>}
  </div>;
}
