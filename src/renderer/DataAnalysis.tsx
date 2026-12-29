// Your data, on the Profile page (#200): findings about the career records, each one a choice. The app builds the brief
// and checks Agy's findings (electron/data-analysis.ts); nothing changes without the user's pick.
import { readCareerFiles, SignInFirst, type Waits } from "./read-career-files";
import { useEffect, useState } from "react";
import { readableQuote, type AnalysisView, type FixRow, type StoredFinding } from "../shared/data-analysis";

const KIND_LABEL: Record<StoredFinding["kind"], string> = { thin: "Thin", stale: "Out of date", conflict: "Conflict", duplicate: "Duplicate", import: "New file" };
const errorText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

function useAnalysis() {
  const [view, setView] = useState<AnalysisView | null>(null);
  const load = () => void window.sensei.analysis.get().then(setView).catch(() => setView(null));
  useEffect(() => { load(); return window.sensei.analysis.onChanged(load); }, []);
  return [view, load] as const;
}

/**
 * Your data as one line on Profile → Setup (#566): how many findings wait, and a button to the Findings tab.
 * The list itself never prints on Setup.
 */
export function DataAnalysisLine({ onOpen }: { onOpen: () => void }) {
  const [view] = useAnalysis();
  if (!view) return null;
  const open = view.findings.filter((finding) => finding.status === "open").length;
  return <p className="empty-line data-analysis-line"><span><strong>Your data</strong> · {view.running ? "Checking your career records…" : view.error ? "The last check failed." : open ? `${open} ${open === 1 ? "finding" : "findings"} to review.` : view.ranAt ? "Nothing to fix." : "Not checked yet."}</span><button className="btn-quiet btn-small" onClick={onOpen}>{open ? "Review" : "Open"}</button></p>;
}

/** Your data in full, as its own Profile tab (#566). */
export function DataAnalysis({ onToast, onSignIn }: { onToast: (message: string) => void; onSignIn: () => void }) {
  const [waits, setWaits] = useState<Waits | null>(null);
  const [view, load] = useAnalysis();
  const [problem, setProblem] = useState("");
  if (!view) return null;
  const open = view.findings.filter((finding) => finding.status === "open");
  async function run() {
    setProblem("");
    try { const read = await readCareerFiles(window.sensei); setWaits(read === "started" ? null : read); } catch (reason) { setProblem(errorText(reason)); }
  }
  // Nothing to show: one line with the check, not a card (#324).
  const checkButton = <button className="btn-quiet btn-small" disabled={view.running} onClick={() => void run()}>{view.running ? "Checking…" : view.ranAt ? "Check again" : "Check my data"}</button>;
  if (waits) return <SignInFirst state={waits} onSignIn={onSignIn} />;
  if (!open.length && !view.error && !problem) return <p className="empty-line data-analysis-line"><span><strong>Your data</strong> · {view.running ? "Checking your career records…" : view.ranAt ? `Nothing to fix from the last check (${new Date(view.ranAt).toLocaleDateString([], { month: "short", day: "numeric" })}).` : "Not checked yet."}</span>{checkButton}</p>;
  return <section className="panel data-analysis" aria-labelledby="data-analysis-title">
    <div className="da-head">
      <h2 id="data-analysis-title">Your data{open.length > 0 && <span className="da-count">{open.length}</span>}</h2>
      {checkButton}
    </div>
    {view.error && !view.running && <p className="inline-error" role="alert">The last check failed: {view.error}</p>}
    {problem && <p className="inline-error" role="alert">{problem}</p>}
    {open.length > 0 && <ul className="da-list">{open.map((finding) => <FindingCard key={finding.key} finding={finding} onDone={(message) => { onToast(message); load(); }} />)}</ul>}
  </section>;
}

function FindingCard({ finding, onDone }: { finding: StoredFinding; onDone: (message: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [row, setRow] = useState<FixRow | null>(finding.fix.row);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const file = finding.file.replace(/^context\/structured\//, "");
  async function decide(decision: "accept" | "edit" | "ask" | "refuse") {
    setBusy(true);
    setProblem("");
    try {
      await window.sensei.analysis.decide(finding.id, decision, decision === "edit" ? row : null);
      onDone(decision === "refuse" ? "Won't suggest that again." : decision === "ask" ? "Added to Questions for you." : `Updated ${file}.`);
    } catch (reason) { setProblem(errorText(reason)); } finally { setBusy(false); }
  }
  const { action } = finding.fix;
  return <li className="da-item">
    <p className="da-issue"><span className={`da-kind is-${finding.kind}`}>{KIND_LABEL[finding.kind]}</span>{finding.issue}</p>
    <ul className="da-basis">{finding.basis.map((basis, index) => <li key={index}><q>{readableQuote(basis.quote)}</q> <span className="muted">{basis.file.split("/").pop()}</span></li>)}</ul>
    {action === "ask" ? <p className="da-fix"><strong>Ask:</strong> {finding.fix.question}</p>
      : editing && row ? <div className="da-edit">
        {(["year", "project", "claim", "scope"] as const).map((field) => <label key={field} className="search-field"><span>{field[0]!.toUpperCase() + field.slice(1)}</span>
          {field === "claim" ? <textarea rows={3} value={row[field]} onChange={(event) => setRow({ ...row, [field]: event.target.value })} /> : <input value={row[field]} onChange={(event) => setRow({ ...row, [field]: event.target.value })} />}</label>)}
      </div>
      : <p className="da-fix"><strong>{action === "update" ? "Update" : action === "add" ? "Add" : "Remove"}</strong> in {file}{action !== "remove" && row ? <>: {[row.year, row.project].filter(Boolean).join(" · ")}{row.year || row.project ? " — " : ""}{row.claim}</> : `: ${finding.subject}`}</p>}
    <div className="da-actions">
      {action === "ask" ? <button className="btn-quiet btn-small" disabled={busy} onClick={() => void decide("ask")}>Ask me</button>
        : editing ? <button className="btn-quiet btn-small" disabled={busy || !row?.claim.trim()} onClick={() => void decide("edit")}>Save</button>
        : <button className="btn-quiet btn-small" disabled={busy} onClick={() => void decide("accept")}>Accept</button>}
      {action !== "ask" && action !== "remove" && !editing && <button className="btn-link" disabled={busy} onClick={() => setEditing(true)}>Edit</button>}
      {editing && <button className="btn-link" disabled={busy} onClick={() => { setEditing(false); setRow(finding.fix.row); }}>Cancel</button>}
      <button className="btn-link pq-remove" disabled={busy} onClick={() => void decide("refuse")}>Refuse</button>
    </div>
    {problem && <p className="inline-error" role="alert">{problem}</p>}
  </li>;
}
