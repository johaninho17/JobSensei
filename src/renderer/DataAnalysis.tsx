// Your files checked, on What is missing (#200): findings about the career records, each one a choice. The app builds the brief
// and checks Agy's findings (electron/data-analysis.ts); nothing changes without the user's pick.
import { useEffect, useState } from "react";
import { readableQuote, type AnalysisView, type FixRow, type StoredFinding } from "../shared/data-analysis";
import { Field } from "./Field";
import { readCareerFiles, SignInFirst, type Waits } from "./read-career-files";
import { Problem } from "./States";

const KIND_LABEL: Record<StoredFinding["kind"], string> = { thin: "Thin", stale: "Out of date", conflict: "Conflict", duplicate: "Duplicate", import: "New file" };
const errorText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

function useAnalysis() {
  const [view, setView] = useState<AnalysisView | null>(null);
  const load = () => void window.sensei.analysis.get().then(setView).catch(() => setView(null));
  useEffect(() => { load(); return window.sensei.analysis.onChanged(load); }, []);
  return [view, load] as const;
}

/** What to put right in the career files, each with its sentence from the file; nothing changes without a yes. */
export function DataAnalysis({ onToast, onSignIn }: { onToast: (message: string) => void; onSignIn: () => void }) {
  const [view, load] = useAnalysis();
  const [problem, setProblem] = useState("");
  const [waits, setWaits] = useState<Waits | null>(null);
  if (!view) return null;
  const open = view.findings.filter((finding) => finding.status === "open");
  async function run() {
    setProblem("");
    try { const read = await readCareerFiles(window.sensei); setWaits(read === "started" ? null : read); } catch (reason) { setProblem(errorText(reason)); }
  }
  return <section className="about-group" aria-labelledby="data-analysis-title">
    <h3 id="data-analysis-title">To put right in your files</h3>
    <div>
      {view.error && !view.running && <Problem>The last check failed: {view.error}</Problem>}
      {waits && <SignInFirst state={waits} onSignIn={onSignIn} />}
      {problem && <Problem>{problem}</Problem>}
      {open.length > 0 && <ul className="pq-list">{open.map((finding) => <FindingCard key={finding.key} finding={finding} onDone={(message) => { onToast(message); load(); }} />)}</ul>}
      <p className="da-check muted">{view.running ? "Agy is checking your files…" : open.length ? "" : view.ranAt ? `Nothing found on ${new Date(view.ranAt).toLocaleDateString([], { month: "short", day: "numeric" })}.` : "Not checked yet."} {!view.running && <button className="btn-quiet btn-small" onClick={() => void run()}>{view.ranAt ? "Check again" : "Check my files"}</button>}</p>
    </div>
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
  return <li className="pq-item da-item">
    <p className="da-issue"><span className={`da-kind is-${finding.kind}`}>{KIND_LABEL[finding.kind]}</span>{finding.issue}</p>
    <ul className="da-basis">{finding.basis.map((basis, index) => <li key={index}><q>{readableQuote(basis.quote)}</q> <span className="muted">{basis.file.split("/").pop()}</span></li>)}</ul>
    {action === "ask" ? <p className="da-fix"><strong>Ask:</strong> {finding.fix.question}</p>
      : editing && row ? <div className="da-edit">
        {(["year", "project", "claim", "scope"] as const).map((field) => <Field key={field} label={field[0]!.toUpperCase() + field.slice(1)}>{(props) => field === "claim" ? <textarea {...props} rows={3} value={row[field]} onChange={(event) => setRow({ ...row, [field]: event.target.value })} /> : <input {...props} value={row[field]} onChange={(event) => setRow({ ...row, [field]: event.target.value })} />}</Field>)}
      </div>
      : <p className="da-fix"><strong>{action === "update" ? "Update" : action === "add" ? "Add" : "Remove"}</strong> in {file}{action !== "remove" && row ? <>: {[row.year, row.project].filter(Boolean).join(" · ")}{row.year || row.project ? " — " : ""}{row.claim}</> : `: ${finding.subject}`}</p>}
    <div className="da-actions">
      {action === "ask" ? <button className="btn-quiet btn-small" disabled={busy} onClick={() => void decide("ask")}>Ask me</button>
        : editing ? <button className="btn-quiet btn-small" disabled={busy || !row?.claim.trim()} onClick={() => void decide("edit")}>Save</button>
        : <button className="btn-quiet btn-small" disabled={busy} onClick={() => void decide("accept")}>Accept</button>}
      {action !== "ask" && action !== "remove" && !editing && <button className="btn-link" disabled={busy} onClick={() => setEditing(true)}>Edit</button>}
      {editing && <button className="btn-link" disabled={busy} onClick={() => { setEditing(false); setRow(finding.fix.row); }}>Cancel</button>}
      <button className="btn-link" disabled={busy} onClick={() => void decide("refuse")}>Refuse</button>
    </div>
    {problem && <Problem>{problem}</Problem>}
  </li>;
}
