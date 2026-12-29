// Saved answers, on the Profile page (#162): written application answers you copied or edited, reused on later jobs.
// One line when there are none; each saved answer can be removed.
import { useEffect, useState } from "react";
import type { AnswerBank } from "../shared/answer-bank";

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

/** Saved answers in full, as their own Profile tab (#566). */
export function SavedAnswers({ onToast }: { onToast: (message: string) => void }) {
  const [bank, setBank] = useAnswerBank();
  if (!bank) return null;
  if (!bank.answers.length) return <p className="empty-line"><span><strong>Saved answers</strong> · Answers you copy or edit on a job are saved here and reused on later jobs.</span></p>;
  async function remove(id: string) {
    setBank(await window.sensei.answerBank.remove(id));
    onToast("Saved answer removed.");
  }
  return <section className="panel saved-answers" aria-labelledby="saved-answers-title">
    <h2 id="saved-answers-title">Saved answers</h2>
    <ul className="pq-list">{bank.answers.map((saved) => <li key={saved.id} className="pq-item saved-answer">
      <details>
        <summary><span className="pq-text">{saved.question}</span>{saved.company && <span className="muted"> · {saved.company}</span>}</summary>
        <p>{saved.answer}</p>
      </details>
      <button className="btn-link" onClick={() => void remove(saved.id)}>Remove</button>
    </li>)}</ul>
  </section>;
}
