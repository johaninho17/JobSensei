// Saved answers, on the Profile page (#162): written application answers you copied or edited, reused on later jobs.
// One line when there are none; each saved answer can be read in full, changed and removed.
import { useEffect, useState } from "react";
import type { AnswerBank, SavedAnswer } from "../shared/answer-bank";
import { Field } from "./Field";
import { NoValue, RowTable } from "./RowTable";
import { EmptyLine } from "./States";
import { CompanyMark, PropertyList } from "./Templates";
import { messageOf, shortDay } from "./app-shared";
import { useUnsavedEdits, whenSaved } from "./unsaved";

function useAnswerBank() {
  const [bank, setBank] = useState<AnswerBank | null>(null);
  useEffect(() => { void window.sensei.answerBank.list().then(setBank).catch(() => setBank(null)); }, []);
  return [bank, setBank] as const;
}

/** Saved answers as one line on Profile → Setup (#566), with a button to their own tab. */
export function SavedAnswersLine({ onOpen }: { onOpen: () => void }) {
  const [bank] = useAnswerBank();
  if (!bank) return null;
  const count = bank.answers.length;
  return <p className="empty-line saved-answers-line"><span><strong>Saved answers</strong> · {count ? `${count} saved, reused on later jobs.` : "Answers you copy or edit on a job are saved and reused on later jobs."}</span>{count > 0 && <button className="btn-quiet btn-small" onClick={onOpen}>Open</button>}</p>;
}

/** Saved answers in full, as their own Profile tab (#566): one row per question, opened below its row (#800). */
export function SavedAnswers({ onToast }: { onToast: (message: string) => void }) {
  const [bank, setBank] = useAnswerBank();
  const [openId, setOpenId] = useState<string | null>(null);
  if (!bank) return null;
  if (!bank.answers.length) return <EmptyLine>No saved answers yet. One is saved when you copy or edit an answer on a job.</EmptyLine>;
  async function remove(id: string) {
    try { setBank(await window.sensei.answerBank.remove(id)); onToast("Saved answer removed."); }
    catch (caught) { onToast(messageOf(caught, "Couldn't remove the answer.")); }
  }
  return <section className="list-page">
    <header className="list-page-head"><h2>Saved answers <span className="muted tabular">{bank.answers.length}</span></h2></header>
    <RowTable label="Saved answers" className="answer-table" rows={bank.answers} id={(saved) => saved.id} openId={openId} onOpen={(id) => whenSaved(() => setOpenId(openId === id ? null : id))}
      columns={[
        { head: "Question", cell: (saved) => <strong>{saved.question}</strong> },
        { head: "Used at", cell: (saved) => saved.company ? <span className="past-company"><CompanyMark name={saved.company} /><span>{saved.company}</span></span> : <NoValue says="No company" /> },
        { head: "Answer", low: true, cell: (saved) => <span className="one-line">{saved.answer}</span> },
      ]}
      detail={(saved) => <SavedAnswerDetail key={saved.id} saved={saved} onSaved={(next) => { setBank(next); onToast("Answer saved."); }} onRemove={() => whenSaved(() => void remove(saved.id))} />} />
  </section>;
}

function SavedAnswerDetail({ saved, onSaved, onRemove }: { saved: SavedAnswer; onSaved: (bank: AnswerBank) => void; onRemove: () => void }) {
  // Null while it is only read.
  const [text, setText] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const stop = () => { setText(null); setProblem(""); };
  useUnsavedEdits(text !== null && text !== saved.answer, stop);
  async function save() {
    if (text === null || text === saved.answer) { stop(); return; }
    setSaving(true);
    setProblem("");
    try { onSaved(await window.sensei.answerBank.update(saved.id, text, saved.answer)); setText(null); }
    catch (caught) { setProblem(messageOf(caught, "Couldn't save the answer.")); }
    finally { setSaving(false); }
  }
  if (text === null) return <>
    <PropertyList rows={[{ label: "Answer", value: <span className="as-written">{saved.answer}</span> }, { label: "Saved", value: shortDay(saved.savedAt) }]} />
    <div className="row-table-actions"><button className="btn-quiet btn-small" onClick={() => setText(saved.answer)}>Change</button><button className="btn-link" onClick={onRemove}>Remove</button></div>
  </>;
  return <form className="row-table-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
    <Field label="Answer" problem={problem}>{(props) => <textarea {...props} autoFocus rows={6} value={text} onChange={(event) => setText(event.target.value)} />}</Field>
    <div className="row-table-actions"><button type="submit" className="btn-primary btn-small" disabled={saving || !text.trim()}>{saving ? "Saving…" : "Save"}</button><button type="button" className="btn-quiet btn-small" onClick={stop}>Cancel</button></div>
  </form>;
}
