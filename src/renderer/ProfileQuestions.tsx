// Questions for you, on the Profile page: asked only from real gaps (src/shared/profile-questions.ts). Nothing shows
// when no question is open. Skill answers are filed into the matching career record by Agy (electron/answer-filing.ts).
import { useEffect, useState } from "react";
import { useUiState } from "./ui-state";
import type { CareerQuestion, QuestionsView } from "../shared/profile-questions";

export function ProfileQuestions({ onToast, logisticsAbove = false }: { onToast: (message: string) => void; /** Setup lists the empty interview logistics above, so they are not asked here as well (#800). */ logisticsAbove?: boolean }) {
  const [view, setView] = useState<QuestionsView | null>(null);
  const load = () => void window.sensei.profileQuestions.get().then(setView).catch(() => setView(null));
  useEffect(() => { load(); return window.sensei.profileQuestions.onChanged(load); }, []);
  const pending = view?.answers.filter((answer) => answer.status === "pending").length ?? 0;
  const questions = view?.questions.filter((question) => !(logisticsAbove && question.kind === "logistics")) ?? [];
  if (!view || (!questions.length && !pending && !view.askMore)) return null;
  async function askMore() {
    const added = await window.sensei.profileQuestions.askMore();
    onToast(added ? `${added} new ${added === 1 ? "question" : "questions"}.` : "Nothing more to ask right now.");
    load();
  }
  return <section className="panel profile-questions" aria-labelledby="profile-questions-title">
    <h2 id="profile-questions-title">Questions for you</h2>
    {view.askMore > 0 && <button className="btn-quiet btn-small pq-more" onClick={() => void askMore()}>Ask me {view.askMore} more</button>}
    {questions.length > 0 && <ul className="pq-list">{questions.map((question) => <QuestionRow key={question.id} question={question} onDone={(message) => { onToast(message); load(); }} />)}</ul>}
    {pending > 0 && <p className="muted pq-pending">{pending === 1 ? "1 answer is" : `${pending} answers are`} waiting for Agy to add to your career records.</p>}
  </section>;
}

export function QuestionRow({ question, onDone }: { question: CareerQuestion; onDone: (message: string) => void }) {
  // Half-typed answers outlive a switch to another tab or page.
  const [text, setText] = useUiState(`profile-question:${question.id}`, "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  async function answer(value: string) {
    setBusy(true);
    setProblem("");
    try {
      const result = await window.sensei.profileQuestions.answer(question.id, value);
      setText("");
      onDone(result.queued ? "Saved. Agy will add it to the matching career record." : "Saved.");
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(reason));
    } finally { setBusy(false); }
  }
  const [skipping, setSkipping] = useState(false);
  async function remove(reason?: string) {
    await window.sensei.profileQuestions.remove(question.id, reason);
    onDone(reason ? "Skipped." : "Question removed.");
  }
  const starter = question.kind === "starter";
  const typed = question.kind === "skill" || question.kind === "search-title" || question.kind === "logistics" || starter;
  return <li className="pq-item">
    <p className="pq-text" id={`pq-${question.id}`} title={question.why}>{question.text}</p>
    <div className="pq-answer">
      {question.options.map((option) => <button key={option} className="btn-quiet btn-small" disabled={busy} onClick={() => void answer(option)}>{option}</button>)}
      {typed && <form className="pq-inline" onSubmit={(event) => { event.preventDefault(); if (text.trim()) void answer(text); }}>
        <input value={text} onChange={(event) => setText(event.target.value)} placeholder={question.kind === "skill" ? "Where and how you used it" : question.kind === "search-title" ? "A title to use instead" : "Your answer, in your words"} aria-labelledby={`pq-${question.id}`} />
        <button className="btn-quiet btn-small" type="submit" disabled={busy || !text.trim()}>Save</button>
      </form>}
      {starter && skipping
        ? ["Doesn't apply to me", "I'd rather not say"].map((reason) => <button key={reason} className="btn-link pq-remove" disabled={busy} onClick={() => void remove(reason)}>{reason}</button>)
        : <button className="btn-link pq-remove" disabled={busy} onClick={() => (starter ? setSkipping(true) : void remove())}>{starter ? "Skip" : "Remove"}</button>}
    </div>
    {problem && <p className="inline-error" role="alert">{problem}</p>}
  </li>;
}
