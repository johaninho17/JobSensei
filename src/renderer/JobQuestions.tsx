// The questions of an application's form (U27, U80): answered in the background, by hand, or from the profile. The Recruiter
// Edition shows the candidate's own facts to copy into the employer's form.
import { useEffect, useState } from "react";
import { answerSections } from "../shared/answer-bank";
import { applicationFacts, type ApplicationFact } from "../shared/application-facts";
import { formatElapsed } from "../shared/duration";
import { factExample, factLabel, isBlankFact } from "../shared/profile-answers";
import type { ApplicationQuestion, QuestionAnswer, QuestionsState } from "../shared/schemas";
import { messageOf } from "./app-shared";
import { DocInline } from "./DocInline";
import { markdownHtml } from "./markdown";
import { EmptyLine } from "./States";
import { useUiState } from "./ui-state";
import { whenSaved } from "./unsaved";

/**
 * A form question answered from the profile (pay, authorization, a dropdown) or by you for this job. Blank profile facts
 * are typed once here and saved to the profile, so every job uses them (issue #161); a fact that fits none of the
 * options, or a question with no profile fact, is answered for this job only.
 */
function FormFactEditor({ jobId, question, answer, disabled, onAnswerAnyway }: { jobId: string; question: ApplicationQuestion; answer: QuestionAnswer; disabled: boolean; onAnswerAnyway?: () => void }) {
  const options = question.options ?? [];
  // Saved to the profile: a blank fact, or changing a typed profile answer. Changing a picked option is for this job only.
  const toProfile = isBlankFact(answer) || (answer.source === "profile" && !options.length);
  const [editing, setEditing] = useState(answer.decision === "skip");
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => { setEditing(answer.decision === "skip"); setValue(""); setProblem(""); }, [answer.decision, answer.text, answer.reason]);
  async function save(next: string) {
    if (!next.trim()) return;
    setProblem("");
    try {
      if (toProfile) await window.sensei.questions.saveFact(jobId, answer.factKey!, next);
      else await window.sensei.questions.setAnswer(jobId, question.id, next);
      setEditing(false);
    } catch (caught) { setProblem(messageOf(caught, "That answer couldn't be saved.")); }
  }
  if (!editing && answer.text) return <div className="question-fact">
    <p className="question-answer">{answer.text}</p>
    <div className="question-meta">
      <button className="btn-quiet" onClick={() => void navigator.clipboard.writeText(answer.text!).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); })}>{copied ? "Copied" : "Copy"}</button>
      <button className="btn-link" disabled={disabled} onClick={() => { setValue(options.length ? "" : answer.text ?? ""); setEditing(true); }}>Change{toProfile ? " in profile" : ""}</button>
    </div>
  </div>;
  const label = answer.factKey ? factLabel(answer.factKey) : "Your answer";
  return <div className="question-fact">
    {answer.decision === "skip" && <p className="question-skip">{answer.reason}</p>}
    <form className="question-fact-row" onSubmit={(event) => { event.preventDefault(); void save(value); }}>
      {options.length
        ? <select aria-label={label} value={value} disabled={disabled} onChange={(event) => { setValue(event.target.value); void save(event.target.value); }}>
            <option value="">Pick one…</option>
            {options.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        : <input aria-label={label} value={value} disabled={disabled} maxLength={300} placeholder={answer.factKey ? `e.g. ${factExample(answer.factKey)}` : "Your answer, in a line"} onChange={(event) => setValue(event.target.value)} />}
      {!options.length && <button className="btn-primary" disabled={disabled || !value.trim()}>{toProfile ? "Save to profile" : "Save for this job"}</button>}
      {answer.text && <button type="button" className="btn-link" onClick={() => setEditing(false)}>Cancel</button>}
      {onAnswerAnyway && !options.length && !answer.factKey && <button type="button" className="btn-link" disabled={disabled} onClick={onAnswerAnyway}>Ask Agy</button>}
    </form>
    {problem && <p className="question-issue">⚠ {problem}</p>}
  </div>;
}

/** A form question the profile couldn't answer: only the user can. */
function needsYou(question: QuestionsState["questions"][number], answer: QuestionsState["answers"][number] | undefined): boolean {
  return answer?.decision === "skip" && Boolean(question.logistics) && !question.force;
}

/**
 * Written questions from the posting's application form (or pasted here), answered by a background Agy that never
 * touches the terminal. Agy skips logistics and questions nothing real can answer (shown greyed, with "Answer
 * anyway"); write-yourself questions get notes only.
 */
export function QuestionsPanel({ jobId }: { jobId: string }) {
  const [state, setState] = useState<QuestionsState | null>(null);
  const [running, setRunning] = useState(false);
  const [file, setFile] = useState<Map<string, string>>(new Map());
  const [draft, setDraft] = useUiState(`job:${jobId}:question-draft`, "");
  const [problem, setProblem] = useState("");
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const answersPath = `jobs/${jobId}/application_answers.md`;
  const readFile = () => void window.sensei.files.preview(answersPath).then((preview) => setFile(answerSections(preview.content ?? ""))).catch(() => setFile(new Map()));
  useEffect(() => {
    let cancelled = false;
    setState(null); setProblem(""); setEditing(false); // the draft is kept per job (#452)
    setFile(new Map());
    void window.sensei.questions.get(jobId).then((result) => {
      if (cancelled) return;
      setState(result.state);
      setRunning(result.running || result.state?.status === "reading" || result.state?.status === "answering");
      // The answers file exists only once something was answered; don't ask for it before.
      if (result.state?.answers.length) readFile();
    });
    const stop = window.sensei.questions.onUpdated((updatedJob, next) => {
      if (updatedJob !== jobId) return;
      setState(next);
      setRunning(next.status === "reading" || next.status === "answering");
      if ((next.status === "done" || next.status === "failed") && next.answers.length) readFile();
    });
    return () => { cancelled = true; stop(); };
  }, [jobId]);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  async function submit() {
    if (!draft.trim() || running) return;
    setProblem("");
    try {
      await window.sensei.questions.ask(jobId, draft);
      setDraft("");
      setRunning(true);
    } catch (caught) {
      setProblem(messageOf(caught, "Those questions couldn't be sent."));
    }
  }
  // Copying an answer is using it, so it is saved to the answer bank for later jobs (#162).
  const [kept, setKept] = useState<string | null>(null);
  function copy(id: string, text: string, keep: boolean) {
    void navigator.clipboard.writeText(text).then(() => { setCopied(id); window.setTimeout(() => setCopied((current) => current === id ? null : current), 1500); });
    if (keep) void window.sensei.questions.keep(jobId, id).then((count) => { if (count) setKept(id); }).catch(() => undefined);
  }
  const elapsed = state?.startedAt ? Math.max(0, Math.round((now - Date.parse(state.startedAt)) / 1000)) : 0;
  const timer = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  const pending = state?.questions.filter((question) => !state.answers.some((answer) => answer.id === question.id)).length ?? 0;
  const status = !state ? null
    : state.status === "reading" ? <>Reading the application form… <span className="tabular">{timer}</span></>
    : state.status === "answering" ? <>Answering {pending || state.questions.length} question{(pending || state.questions.length) === 1 ? "" : "s"}… <span className="tabular">{timer}</span></>
    : state.status === "done" ? <>{state.message ?? <>Answered in {formatElapsed(state.durationSeconds ?? 0)}{state.source === "posting" && state.sourceUrl ? " from the posting's application form" : ""}.</>}</>
    : state.status === "failed" ? <>Couldn't answer: {state.message} <button className="btn-link" onClick={() => void window.sensei.questions.retry(jobId).then(() => setRunning(true))}>Retry</button></>
    : <>{state.message}</>;
  if (editing) return <div className="questions-panel">
    <div className="questions-status"><button className="btn-link" onClick={() => whenSaved(() => { setEditing(false); void window.sensei.questions.keep(jobId).catch(() => 0).finally(readFile); })}>Done editing</button></div>
    <DocInline path={answersPath} label="answers" />
  </div>;
  return <div className="questions-panel">
    {status && <p className={`questions-status is-${state!.status}`} role="status" aria-live="polite">{running && <span className="run-dot" aria-hidden="true" />}{status}</p>}
    {!state && <EmptyLine>Written questions from the application form appear here during the application run (Greenhouse, Ashby, and Lever links). For other jobs, paste the questions below.</EmptyLine>}
    {state && state.questions.length > 0 && <ol className="question-list">{state.questions.map((question) => {
      const answer = state.answers.find((candidate) => candidate.id === question.id);
      const skipped = answer?.decision === "skip";
      const saved = file.get(question.label.toLowerCase());
      const fileBody = saved && saved !== "_No answer yet._" && !saved.startsWith("_Skipped") ? saved : undefined;
      const text = question.writeYourself || skipped ? null : fileBody ?? answer?.text ?? null;
      const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
      const ids = [...(answer?.storyIds ?? []), ...(answer?.evidenceIds ?? [])];
      const limit = question.sentenceLimit ? `${question.sentenceLimit} sentences` : question.wordLimit ? `${question.wordLimit} words` : null;
      const formFact = Boolean(question.logistics) && !question.force;
      return <li key={question.id} className={`question-card ${question.writeYourself ? "is-yourself" : ""} ${skipped ? "is-skipped" : ""}`}>
        <div className="question-head">
          <h3>{question.label}</h3>
          {question.writeYourself && <span className="fit-chip is-learnable">Write yourself</span>}
          {needsYou(question, answer) ? <span className="fit-chip is-learnable">Needs you</span> : skipped && <span className="fit-chip">Skipped</span>}
          {answer?.source === "profile" && <span className="fit-chip is-met">From your profile</span>}
          {answer?.source === "you" && <span className="fit-chip">Your answer</span>}
          {answer?.source === "bank" && <span className="fit-chip is-met">Saved answer</span>}
        </div>
        {question.writeYourself
          ? <div className="question-notes"><p>The employer asks you to write this one. Notes to draw from:</p><ul>{(answer?.notes ?? []).map((note) => <li key={note}>{note}</li>)}</ul></div>
          : needsYou(question, answer) ? <FormFactEditor jobId={jobId} question={question} answer={answer!} disabled={running} onAnswerAnyway={() => void window.sensei.questions.answerAnyway(jobId, question.id).then(() => setRunning(true))} />
          : skipped ? <p className="question-skip">{answer?.reason ?? "Not a question to answer here."} <button className="btn-link" disabled={running} onClick={() => void window.sensei.questions.answerAnyway(jobId, question.id).then(() => setRunning(true))}>Answer anyway</button></p>
          : formFact && answer?.source ? <FormFactEditor jobId={jobId} question={question} answer={answer} disabled={running} />
          : text ? <div className="question-answer iv-markdown" dangerouslySetInnerHTML={{ __html: markdownHtml(text, [], { readable: true }) }} />
          : <EmptyLine>{running ? "Answering…" : "No answer yet."}</EmptyLine>}
        {!skipped && <div className="question-meta">
          {/* A form fact (Yes/No, a choice) has its own Copy in its editor: no word count or second Copy for it. */}
          {text && !formFact && <span className={`tabular ${question.wordLimit && words > question.wordLimit ? "is-over" : ""}`}>{words} word{words === 1 ? "" : "s"}{limit ? ` · limit ${limit}` : ""}</span>}
          {answer?.source === "bank" && <span>From {answer.bankedFrom ?? "an earlier job"} <button className="btn-link" disabled={running} onClick={() => void window.sensei.questions.answerAnyway(jobId, question.id).then(() => setRunning(true))}>Write a new one</button></span>}
          {ids.length > 0 && <span className="evid" title={ids.join(", ")}>Evidence ⓘ</span>}
          {text && !formFact && <button className="btn-quiet" onClick={() => copy(question.id, text, !question.writeYourself)}>{copied === question.id ? (kept === question.id ? "Copied and saved" : "Copied") : "Copy"}</button>}
        </div>}
        {(answer?.issues ?? []).map((issue) => <p key={issue} className="question-issue">⚠ {issue}</p>)}
      </li>;
    })}</ol>}
    {state && state.answers.length > 0 && <button className="btn-link" onClick={() => setEditing(true)}>Edit answers</button>}
    <form className="question-paste" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <label htmlFor={`questions-${jobId}`}>Paste questions</label>
      <textarea id={`questions-${jobId}`} rows={3} value={draft} disabled={running} placeholder="One question per line (or separated by blank lines). Enter to answer, Shift+Enter for a new line." onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void submit(); } }} />
      <div className="question-paste-row"><span>{problem || ""}</span><button className="btn-primary" disabled={running || !draft.trim()}>Answer</button></div>
    </form>
  </div>;
}

/** How many form questions only the user can answer; the Questions tab's badge. */
export function useQuestionsWaiting(jobId: string | null): number {
  const [found, setFound] = useState<{ jobId: string; count: number } | null>(null);
  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    const read = (state: QuestionsState | null) => { if (!cancelled) setFound({ jobId, count: state?.questions.filter((question) => needsYou(question, state.answers.find((answer) => answer.id === question.id))).length ?? 0 }); };
    void window.sensei.questions.get(jobId).then((result) => read(result.state)).catch(() => undefined);
    const stop = window.sensei.questions.onUpdated((updated, next) => { if (updated === jobId) read(next); });
    return () => { cancelled = true; stop(); };
  }, [jobId]);
  return found && found.jobId === jobId ? found.count : 0;
}

/** The candidate's application facts with copy buttons, for filling in the employer's form (recruiter plan R8 P3). */
export function FormAnswers() {
  const [facts, setFacts] = useState<ApplicationFact[] | null>(null);
  useEffect(() => { void window.sensei.profile.get().then((profile) => setFacts(applicationFacts(profile)), () => setFacts([])); }, []);
  const [copied, setCopied] = useState<string | null>(null);
  if (facts === null) return null;
  const copy = (fact: ApplicationFact, index: number) => void navigator.clipboard.writeText(fact.value).then(() => { setCopied(`${index}`); window.setTimeout(() => setCopied(null), 1500); }, () => undefined);
  return <div className="form-answers">
    <h2>For the application form</h2>
    {facts.length ? <ul>{facts.map((fact, index) => <li key={`${index}-${fact.label}`}>
      <span><small>{fact.label}</small> {fact.value}</span>
      <button className="btn-link" onClick={() => copy(fact, index)}>{copied === `${index}` ? "Copied" : "Copy"}</button>
    </li>)}</ul> : <p className="muted">No form answers yet. Add them on the Candidate page under Application facts.</p>}
  </div>;
}
