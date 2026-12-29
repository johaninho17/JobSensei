// Reusable bullets, on the Profile page (#567; was a Settings tab): verified resume bullets reused when a job asks
// for the same work (R6). This is the candidate's data, so it lives with their other lists, not with preferences.
// One row per bullet, changed below its row (#800).
import { useUiState } from "./ui-state";
import { useEffect, useState } from "react";
import type { BulletBank, BulletBankItem } from "../shared/schemas";
import { InfoTip } from "./BentoPrimitives";
import { Field } from "./Field";
import { RowTable } from "./RowTable";
import { EmptyLine } from "./States";
import { messageOf } from "./app-shared";
import { useUnsavedEdits, whenSaved } from "./unsaved";

export function BulletBankPanel({ onToast }: { onToast?: (message: string) => void }) {
  const [bank, setBank] = useState<BulletBank | null>(null);
  // A half-typed bullet stays while the person looks something up.
  const [text, setText] = useUiState("bullets:text", "");
  const [employer, setEmployer] = useUiState("bullets:employer", "");
  const [adding, setAdding] = useState(Boolean(text));
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => { void window.sensei.bulletBank.get().then(setBank).catch(() => setBank(null)); }, []);
  if (!bank) return null;

  /** Changes the bank as it is on disk now, so nothing written since this page opened is lost. */
  async function save(change: (bullets: BulletBankItem[]) => BulletBankItem[], message: string) {
    const now = await window.sensei.bulletBank.get();
    setBank(await window.sensei.bulletBank.save({ ...now, bullets: change(now.bullets), updatedAt: new Date().toISOString() }));
    onToast?.(message);
  }
  const failed = (caught: unknown) => onToast?.(messageOf(caught, "Couldn't save the bullets."));
  async function add() {
    if (!text.trim() || !employer.trim()) return;
    const item: BulletBankItem = { id: `bullet-${Date.now()}`, employerName: employer.trim(), text: text.trim(), evidenceIds: [], metrics: [], tags: [], updatedAt: new Date().toISOString() };
    try { await save((bullets) => [item, ...bullets], "Bullet saved."); setText(""); setAdding(false); } catch (caught) { failed(caught); }
  }
  const empty = bank.bullets.length === 0;

  return <section className="list-page">
    <header className="list-page-head">
      <h2>Reusable bullets <span className="muted tabular">{bank.bullets.length}</span></h2>
      <InfoTip label="About reusable bullets">Verified bullets are reused when a job asks for the same work, so proven wording stays the same.</InfoTip>
      {!adding && !empty && <button type="button" className="btn-primary btn-small list-page-action" onClick={() => setAdding(true)}>Add bullet</button>}
    </header>
    {(adding || empty) && <form className="panel row-table-form" onSubmit={(event) => { event.preventDefault(); void add(); }}>
      <Field label="Bullet">{(props) => <textarea {...props} placeholder="A bullet from your resume that you can back up" rows={3} value={text} onChange={(event) => setText(event.target.value)} />}</Field>
      <Field label="Employer">{(props) => <input {...props} value={employer} onChange={(event) => setEmployer(event.target.value)} />}</Field>
      <div className="row-table-actions"><button type="submit" className="btn-primary btn-small" disabled={!text.trim() || !employer.trim()}>Add bullet</button>{!empty && <button type="button" className="btn-quiet btn-small" onClick={() => setAdding(false)}>Close</button>}</div>
    </form>}
    {empty ? <EmptyLine>No saved bullets yet.</EmptyLine>
      : <RowTable label="Reusable bullets" className="bullet-table" rows={bank.bullets} id={(bullet) => bullet.id} openId={openId} onOpen={(id) => whenSaved(() => setOpenId(openId === id ? null : id))}
        columns={[{ head: "Bullet", cell: (bullet) => bullet.text }, { head: "Employer", cell: (bullet) => <strong>{bullet.employerName}</strong> }]}
        detail={(bullet) => <BulletForm key={bullet.id} bullet={bullet} onClose={() => setOpenId(null)}
          onSave={async (change) => { await save((bullets) => bullets.map((item) => (item.id === bullet.id ? { ...item, ...change, updatedAt: new Date().toISOString() } : item)), "Bullet saved."); setOpenId(null); }}
          onRemove={() => whenSaved(() => void save((bullets) => bullets.filter((item) => item.id !== bullet.id), "Bullet removed.").catch(failed))} />} />}
  </section>;
}

function BulletForm({ bullet, onSave, onRemove, onClose }: { bullet: BulletBankItem; onSave: (change: Pick<BulletBankItem, "text" | "employerName">) => Promise<void>; onRemove: () => void; onClose: () => void }) {
  const [text, setText] = useState(bullet.text);
  const [employerName, setEmployerName] = useState(bullet.employerName);
  const [problem, setProblem] = useState("");
  const dirty = text !== bullet.text || employerName !== bullet.employerName;
  useUnsavedEdits(dirty, onClose);
  return <form className="row-table-form" onSubmit={(event) => { event.preventDefault(); void onSave({ text: text.trim(), employerName: employerName.trim() }).catch((caught) => setProblem(messageOf(caught, "Couldn't save the bullet."))); }}>
    <Field label="Bullet" problem={problem}>{(props) => <textarea {...props} rows={3} value={text} onChange={(event) => setText(event.target.value)} />}</Field>
    <Field label="Employer">{(props) => <input {...props} value={employerName} onChange={(event) => setEmployerName(event.target.value)} />}</Field>
    <div className="row-table-actions"><button type="submit" className="btn-primary btn-small" disabled={!dirty || !text.trim() || !employerName.trim()}>Save</button><button type="button" className="btn-quiet btn-small" onClick={onClose}>Cancel</button><button type="button" className="btn-link" onClick={onRemove}>Remove</button></div>
  </form>;
}
