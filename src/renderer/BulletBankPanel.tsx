// Reusable bullets, in Your facts (#567): verified resume bullets reused when a job asks
// for the same work (R6). This is the candidate's data, so it lives with their other lists, not with preferences.
import { useEffect, useState } from "react";
import type { BulletBank, BulletBankItem } from "../shared/schemas";
import { Field } from "./Field";
import { useUiState } from "./ui-state";

export function BulletBankPanel({ onToast }: { onToast?: (message: string) => void }) {
  const [bank, setBank] = useState<BulletBank | null>(null);
  // A half-typed bullet stays while the person looks something up.
  const [text, setText] = useUiState("bullets:text", "");
  const [employer, setEmployer] = useUiState("bullets:employer", "");
  useEffect(() => { void window.sensei.bulletBank.get().then(setBank).catch(() => setBank(null)); }, []);
  if (!bank) return null;

  async function save(bullets: BulletBankItem[], message: string) {
    setBank(await window.sensei.bulletBank.save({ ...bank!, bullets, updatedAt: new Date().toISOString() }));
    onToast?.(message);
  }
  async function add() {
    if (!text.trim() || !employer.trim()) return;
    const item: BulletBankItem = { id: `bullet-${Date.now()}`, employerName: employer.trim(), text: text.trim(), evidenceIds: [], metrics: [], tags: [], updatedAt: new Date().toISOString() };
    await save([item, ...bank!.bullets], "Bullet saved.");
    setText("");
  }

  return <section className="about-group" aria-labelledby="bullet-bank-title">
    <h3 id="bullet-bank-title">Reusable bullets</h3>
    <div>
      {bank.bullets.length > 0 && <ul className="pq-list">{bank.bullets.map((bullet) => <li key={bullet.id} className="pq-item bullet-item">
        <p>{bullet.text}<small className="muted">{bullet.employerName}</small></p>
        <button type="button" className="btn-link" onClick={() => void save(bank.bullets.filter((b) => b.id !== bullet.id), "Bullet removed.")}>Remove</button>
      </li>)}</ul>}
      <div className="add-bullet">
        <Field label="A bullet you can back up">{(props) => <textarea {...props} rows={2} value={text} onChange={(event) => setText(event.target.value)} />}</Field>
        <Field label="Employer">{(props) => <input {...props} value={employer} onChange={(event) => setEmployer(event.target.value)} />}</Field>
        <button type="button" className="btn-quiet" disabled={!text.trim() || !employer.trim()} onClick={() => void add()}>Add bullet</button>
      </div>
    </div>
  </section>;
}
