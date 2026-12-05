// Interviews ▸ Mock Interview ▸ General prep (#358): prep for any interview, with or without a job (a third-party
// recruiter screen, a role not applied to yet). Draws the interview bank the app builds from every interview so far
// (src/shared/interview-bank.ts): questions by round, what to keep saying, start mentioning, and work on, and stories.
import { useEffect, useState } from "react";
import { BANK_ROUNDS, BANK_ROUND_LABEL, type BankQuestion, type InterviewBank, type TalkingPoint } from "../shared/interview-bank";
import { Section } from "./Section";

const shortDay = (iso: string | null) => {
  if (!iso) return null;
  const date = new Date(iso);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
};
const scoreClass = (value: number) => value >= 4 ? "is-good" : value >= 3 ? "is-mid" : "is-low";
const STATUS: Record<NonNullable<TalkingPoint["status"]>, string> = { improved: "Improved", same: "No change yet", worse: "Slipped" };

function questionFacts(question: BankQuestion): string {
  return [question.times > 1 ? `Asked ${question.times}×` : "Asked once", shortDay(question.lastAsked) && `last ${shortDay(question.lastAsked)}`, question.bestStory].filter(Boolean).join(" · ");
}

function Points({ title, points, facts }: { title: string; points: TalkingPoint[]; facts: (point: TalkingPoint) => string | null }) {
  return <div><h4>{title}</h4>
    {points.length ? <ul className="learn-fixes">{points.map((point) => <li key={point.text}><span>{point.text}</span>{facts(point) && <small>{facts(point)}</small>}</li>)}</ul> : <p className="muted">Nothing yet.</p>}
  </div>;
}

export function GeneralPrep({ onOpenFile, onPractice }: { onOpenFile: (path: string) => void; onPractice?: (question: string, round: BankQuestion["round"]) => void }) {
  const [bank, setBank] = useState<InterviewBank | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let cancelled = false;
    const load = () => window.sensei.mock.bank().then((next) => { if (!cancelled) setBank(next); }).catch(() => { if (!cancelled) setProblem("Couldn't read your interview bank."); });
    void load();
    // A finished review adds to the bank.
    const off = window.sensei.mock.onChanged(() => void load());
    return () => { cancelled = true; off(); };
  }, []);

  if (problem) return <p className="inline-error" role="alert">{problem}</p>;
  if (!bank) return null;
  if (!bank.questions.length && !bank.keepSaying.length && !bank.workOn.length) return <p className="doc-inline-empty">Fills in after your first reviewed interview or mock.</p>;
  const stories = bank.stories.filter((story) => story.questions.length);
  return <div className="learnings general-prep">
    {BANK_ROUNDS.map((round) => {
      const questions = bank.questions.filter((question) => question.round === round);
      if (!questions.length) return null;
      return <Section key={round} id={`bank-${round}`} title={BANK_ROUND_LABEL[round]} count={questions.length} defaultOpen={round === "recruiter"}>
        <ul className="learn-fixes bank-questions">{questions.map((question) => <li key={question.question}>
          <span>{question.question}</span>
          <span className="bank-question-side">
            <small>{questionFacts(question)}</small>
            {question.lastScore !== null && <span className={`mock-score ${scoreClass(question.lastScore)}`} title="Last reviewed answer">{question.lastScore.toFixed(1)}</span>}
            {onPractice && <button className="btn-quiet btn-small" onClick={() => onPractice(question.question, question.round)}>Practice</button>}
          </span>
        </li>)}</ul>
      </Section>;
    })}
    <Section id="bank-points" title="Talking points" defaultOpen={true}>
      <div className="learn-columns">
        <Points title="Keep saying" points={bank.keepSaying} facts={(point) => point.times > 1 ? `${point.times}×` : null} />
        <Points title="Start mentioning" points={bank.startMentioning} facts={(point) => point.times > 1 ? `left out ${point.times}×` : null} />
        <Points title="Work on" points={bank.workOn} facts={(point) => point.status ? STATUS[point.status] : null} />
      </div>
      <button className="btn-link" onClick={() => onOpenFile("profile/interview_voice.md")}>Open interview voice</button>
    </Section>
    {stories.length > 0 && <Section id="bank-stories" title="Stories that answered best" count={stories.length} defaultOpen={false}>
      <ul className="learn-fixes">{stories.map((story) => <li key={story.id}><span>{story.id} · {story.title}</span><small title={story.questions.join("\n")}>{story.questions.length} question{story.questions.length === 1 ? "" : "s"}</small></li>)}</ul>
      <button className="btn-link" onClick={() => onOpenFile("profile/story_bank.md")}>Open story bank</button>
    </Section>}
  </div>;
}
