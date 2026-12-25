// Reusable bullets, on the Profile page (#567; was a Settings tab): verified resume bullets reused when a job asks
// for the same work (R6). This is the candidate's data, so it lives with their other lists, not with preferences.
import { useEffect, useState } from "react";
import type { BulletBank, BulletBankItem } from "../shared/schemas";
import { EmptyLine } from "./States";

export function BulletBankPanel({ onToast }: { onToast?: (message: string) => void }) {
  const [bank, setBank] = useState<BulletBank | null>(null);
  const [text, setText] = useState("");
  const [employer, setEmployer] = useState("");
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

  return <section className="panel bullet-bank" aria-labelledby="bullet-bank-title">
    <h2 id="bullet-bank-title">Reusable bullets</h2>
    <p className="muted">Verified bullets are reused when a job asks for the same work, so proven wording stays the same.</p>
    <div className="add-bullet-inputs">
      <input type="text" aria-label="Employer" placeholder="Employer" value={employer} onChange={(e) => setEmployer(e.target.value)} />
      <textarea aria-label="Bullet" placeholder="A bullet from your resume that you can back up" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" className="btn-primary btn-small" disabled={!text.trim() || !employer.trim()} onClick={() => void add()}>Add bullet</button>
    </div>
    {bank.bullets.length === 0
      ? <EmptyLine>No saved bullets yet.</EmptyLine>
      : <ul className="pq-list">{bank.bullets.map((bullet) => <li key={bullet.id} className="pq-item bullet-bank-item">
        <span><strong>{bullet.employerName}</strong> · {bullet.text}</span>
        <button type="button" className="btn-link" onClick={() => void save(bank.bullets.filter((b) => b.id !== bullet.id), "Bullet removed.")}>Remove</button>
      </li>)}</ul>}
  </section>;
}
