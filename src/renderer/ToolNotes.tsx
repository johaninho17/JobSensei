// Under a request that names a tool (#733, ledger U232): the line of their files that shows it, or "Have you used it?".
// Nothing is saved by Enter: a key pressed on the way through the page must not answer for the person.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { listed } from "../shared/job-lines";
import type { ToolAnswer, ToolNote } from "../shared/tool-names";
import { messageOf, toast } from "./app-shared";
import { Field } from "./Field";
import { Problem } from "./States";
import { useUiState } from "./ui-state";

/** The notes of a job nothing is written for yet, read again after an answer and when a file changed. */
export function useToolNotes(jobId: string | null, posting: unknown): { notes: ToolNote[]; reload: () => void } {
  const [found, setFound] = useState<{ jobId: string; notes: ToolNote[] } | null>(null);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((now) => now + 1);
  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    void window.sensei.profileQuestions.tools(jobId).then((notes) => { if (!cancelled) setFound({ jobId, notes }); }, () => { if (!cancelled) setFound(null); });
    return () => { cancelled = true; };
  }, [jobId, posting, version]);
  useEffect(() => jobId ? window.sensei.profileQuestions.onChanged(reload) : undefined, [jobId]);
  return { notes: jobId && found?.jobId === jobId ? found.notes : [], reload };
}

export const enterAnswersNothing = (event: Pick<KeyboardEvent, "key" | "preventDefault">): void => { if (event.key === "Enter") event.preventDefault(); };

export function ToolNotes({ jobId, notes, onAnswered }: { jobId: string; notes: ToolNote[]; onAnswered: () => void }) {
  // Tools one line shows are said once, with that line.
  const lines = new Map<string, string[]>();
  for (const note of notes) if (note.state === "found") lines.set(note.line, [...lines.get(note.line) ?? [], note.name]);
  return <div className="tool-notes">
    {[...lines].map(([line, names]) => <small key={line}>{listed(names)} in your files: “{line}”</small>)}
    {notes.map((note) => note.state === "found" ? null : <ToolRow key={note.name} jobId={jobId} note={note} onAnswered={onAnswered} />)}
  </div>;
}

function ToolRow({ jobId, note, onAnswered }: { jobId: string; note: Exclude<ToolNote, { state: "found" }>; onAnswered: () => void }) {
  const { name } = note;
  const [changing, setChanging] = useState(false);
  const [saidYes, setSaidYes] = useUiState(`tool:${name}:yes`, false);
  const [where, setWhere] = useUiState(`tool:${name}:where`, "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The box they asked for gets the focus; one still open from before does not take it.
  const asked = useRef(false);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (saidYes && asked.current) box.current?.focus(); asked.current = false; }, [saidYes]);
  async function answer(next: ToolAnswer | null, words = "") {
    setBusy(true); setProblem(null);
    try {
      await window.sensei.profileQuestions.answerTool(jobId, name, next, words);
      setSaidYes(false); setWhere(""); setChanging(false);
      if (next === "skip") toast(`You won't be asked about ${name} again.`, () => void window.sensei.profileQuestions.answerTool(jobId, name, null));
      onAnswered();
    } catch (caught) { setProblem(messageOf(caught, "Your answer could not be saved.")); }
    finally { setBusy(false); }
  }
  if (saidYes) return <div className="tool-ask" onKeyDown={enterAnswersNothing}>
    <Field label={`Where did you use ${name}?`} note="One sentence, in your own words." problem={problem}>{(props) => <input {...props} ref={box} value={where} onChange={(event) => setWhere(event.target.value)} />}</Field>
    <div className="tool-choices"><button type="button" className="btn-quiet" disabled={busy || !where.trim()} onClick={() => void answer("yes", where)}>Save</button><button type="button" className="btn-link" disabled={busy} onClick={() => { setSaidYes(false); setProblem(null); }}>Cancel</button></div>
  </div>;
  if (note.state !== "ask" && !changing) return <small className="tool-said">{note.state === "yes" ? `You said where you used ${name}: “${note.where}”` : `You said you haven't used ${name}.`} <button type="button" className="btn-link" aria-label={`Change your answer about ${name}`} onClick={() => setChanging(true)}>Change</button></small>;
  return <div className="tool-ask" role="group" aria-label={`Have you used ${name}?`} onKeyDown={enterAnswersNothing}>
    <small>{note.state === "ask" ? `Not seen in your files: ${name}. Have you used it?` : `Have you used ${name}?`}</small>
    <div className="tool-choices">
      <button type="button" className="btn-quiet" disabled={busy} onClick={() => { if (note.state === "yes") setWhere(note.where); asked.current = true; setSaidYes(true); }}>Yes</button>
      <button type="button" className="btn-quiet" disabled={busy} onClick={() => void answer("no")}>No</button>
      {note.state === "ask" ? <button type="button" className="btn-link" disabled={busy} onClick={() => void answer("skip")}>Skip</button> : <button type="button" className="btn-link" onClick={() => setChanging(false)}>Cancel</button>}
    </div>
    {problem && <Problem>{problem}</Problem>}
  </div>;
}
