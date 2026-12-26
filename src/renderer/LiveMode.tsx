// The real call (#587, #643): one question at a time in large type, driven by the keyboard, with the call sheet as the
// first screen of a recruiter call. The Interview tab opens it; `CardFields` draws an answer on both.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import type { CallSheet } from "../shared/call-sheet";
import { logisticsUpdate, readLogistics } from "../shared/profile-fields";
import type { InterviewLogistics } from "../shared/schemas";
import { readableNotes, splitIds, type CardKind, type InterviewCard } from "./interview-cards";
import { markdownHtml } from "./markdown";
import { LogisticsForm } from "./ProfileFields";
import { singleKeysOn } from "./single-keys";
import { Problem } from "./States";
import { Panel, PropertyList } from "./Templates";

const LIVE_TARGET_SECONDS = 90;

export const KIND_LABEL: Record<CardKind, string> = { question: "Question", gap: "Gap", followup: "Follow-up", ask: "Ask them" };

/** Proof or closest experience in plain words; the story title and IDs go in the tooltip. */
export function ProofText({ value, stories }: { value: string; stories: Record<string, string> }) {
  const { text, ids } = splitIds(value);
  const titles = ids.map((id) => stories[id] ? `${id} · ${stories[id]}` : id);
  const shown = text || ids.map((id) => stories[id]).filter(Boolean).join(", ") || value;
  return <span title={titles.join("\n") || undefined}>{shown}</span>;
}

/**
 * An answer in the order it is needed: what to say and what to land on, large, then the details. A gap has no points
 * to say, so its closest experience and ramp plan take that place.
 */
export function CardFields({ card, stories, live = false, nextTime = null }: { card: InterviewCard; stories: Record<string, string>; live?: boolean; /** What the latest review of this question said to do next time. */ nextTime?: string | null }) {
  const [followQuestion, followCue] = (card.followUp ?? "").split(/\s*→\s*/);
  const main = Boolean(card.cues.length || card.approach.length || card.closest || card.ramp || card.landOn);
  // Live mode leaves out the notes and why they ask, unless that is all the card has: older cards keep their answer there.
  const bare = !(main || card.example || card.followUp || card.careful || card.gap);
  const notes = card.notes ? readableNotes(card.notes) : "";
  const showNotes = Boolean(notes && (!live || bare));
  const showWhy = Boolean(card.why && (!live || (bare && !notes)));
  const details = Boolean(card.example || card.followUp || card.careful || card.gap || nextTime || showWhy || showNotes);
  return <div className="answer">
    {main && <div className="answer-main">
    {card.cues.length > 0 && <ul className="answer-say" aria-label="Say">{card.cues.map((cue) => <li key={cue}>{cue}</li>)}</ul>}
    {card.approach.length > 0 && <ol className="answer-say" aria-label="Your approach">{card.approach.map((step) => <li key={step}>{step}</li>)}</ol>}
    {(card.closest || card.ramp) && <ul className="answer-say" aria-label="Say">{card.closest && <li><ProofText value={card.closest} stories={stories} /></li>}{card.ramp && <li>{card.ramp}</li>}</ul>}
    {card.landOn && <p className="answer-land"><span className="sr-only">Land on: </span>{card.landOn}</p>}
    </div>}
    {details && <dl className="answer-details">
      {card.gap && <><dt>Requirement</dt><dd>{card.gap}</dd></>}
      {card.example && <><dt>Proof</dt><dd><ProofText value={card.example} stories={stories} /></dd></>}
      {nextTime && <><dt>Next time</dt><dd>{nextTime}</dd></>}
      {card.followUp && <><dt>They may ask</dt><dd>{followQuestion}{followCue && <strong> → {followCue}</strong>}</dd></>}
      {card.careful && <><dt>Careful</dt><dd className="is-careful">{card.careful}</dd></>}
      {showWhy && <><dt>Why they ask</dt><dd>{card.why}</dd></>}
      {showNotes && <><dt>Notes</dt><dd className="iv-markdown" dangerouslySetInnerHTML={{ __html: markdownHtml(notes, [], { readable: true }) }} /></>}
    </dl>}
  </div>;
}

const listWords = (items: string[]) => new Intl.ListFormat("en", { type: "disjunction" }).format(items);

/** What to have in front of you when a recruiter calls (#643): one screen, no timer, no script. */
export function CallSheetView({ sheet, logistics, onSaved, onOpenResume }: { sheet: CallSheet; /** The saved answers; null until they are read. */ logistics: InterviewLogistics | null; onSaved: (logistics: InterviewLogistics) => void; onOpenResume?: () => void }) {
  // Answers are added here, so nobody leaves the call for Settings.
  const [adding, setAdding] = useState<InterviewLogistics | null>(null);
  const [problem, setProblem] = useState("");
  async function save(values: InterviewLogistics) {
    try { onSaved(readLogistics(await window.sensei.profile.updateDetails({ interviewLogistics: logisticsUpdate(values) }))); setAdding(null); setProblem(""); }
    catch { setProblem("Couldn't save your answers. Try again."); }
  }
  const [heading, ...facts] = [sheet.role, sheet.company, sheet.place, sheet.postedPay && `Posted pay ${sheet.postedPay}`].filter((fact): fact is string => Boolean(fact));
  return <div className="call-sheet">
    <header className="call-head">
      <div><h2>{heading}</h2><p>{facts.join(" · ")}</p></div>
      {onOpenResume && <button className="btn-quiet" onClick={onOpenResume}>Open resume</button>}
    </header>
    {(sheet.answers.length > 0 || (logistics && sheet.missing.length > 0)) && <Panel title="If they ask">
      {sheet.answers.length > 0 && <PropertyList rows={sheet.answers} />}
      {adding ? <form className="call-answers" onSubmit={(event) => { event.preventDefault(); void save(adding); }}><LogisticsForm values={adding} onChange={setAdding} /><div className="line-choices"><button className="btn-primary">Save</button><button type="button" className="btn-quiet" onClick={() => setAdding(null)}>Cancel</button></div>{problem && <Problem>{problem}</Problem>}</form>
        : logistics && sheet.missing.length > 0 && <div className="call-missing"><span className="muted">No answer saved for {listWords(sheet.missing.map((label) => label.toLowerCase()))}.</span> <button className="btn-quiet btn-small" onClick={() => setAdding(logistics)}>Add answers</button></div>}
    </Panel>}
    {sheet.points.length > 0 && <Panel title="Get across"><ol>{sheet.points.map((point) => <li key={point.text}>{point.text}{point.stories.length > 0 && <span className="muted"> · {point.stories.join(", ")}</span>}</li>)}</ol></Panel>}
    {sheet.questions.length > 0 && <Panel title="Ask"><ul>{sheet.questions.map((question) => <li key={question}>{question}</li>)}</ul></Panel>}
  </div>;
}

export function LiveMode({ cards, index, stories, reminder, title, sheet, onIndex, onClose }: { cards: InterviewCard[]; index: number; stories: Record<string, string>; reminder: string | null; title: string; /** The screen before question 1, at index -1. */ sheet: ReactNode; onIndex: (index: number) => void; onClose: () => void }) {
  const [seconds, setSeconds] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const card = cards[index];
  const first = sheet ? -1 : 0;
  useEffect(() => {
    setSeconds(0);
    // A button on the screen just left takes the focus with it; the keys must keep working.
    if (!dialogRef.current?.contains(document.activeElement)) dialogRef.current?.focus();
  }, [index]);
  useEffect(() => { const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => opener?.focus?.();
  }, []);
  /** Down, Space and Up read through a long card first; they change the card once its end or top is reached. */
  function scrollKey(event: ReactKeyboardEvent<HTMLDivElement>): boolean {
    const page = cardRef.current;
    const by = event.key === "ArrowDown" ? 1 : event.key === " " ? 6 : event.key === "ArrowUp" ? -1 : 0;
    if (!page || !by || (by > 0 ? page.scrollTop + page.clientHeight >= page.scrollHeight - 2 : page.scrollTop <= 0)) return false;
    page.scrollTop += by * page.clientHeight / 7;
    return true;
  }
  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    // Typing an answer into the sheet is not moving through the questions.
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    if (event.key === "Escape") { event.preventDefault(); onClose(); }
    else if (event.key === " " && !card && event.target instanceof HTMLButtonElement) return;
    else if (scrollKey(event)) event.preventDefault();
    else if (event.key === "ArrowRight" || event.key === "ArrowDown" || event.key === " ") { event.preventDefault(); onIndex(Math.min(cards.length - 1, index + 1)); }
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") { event.preventDefault(); onIndex(Math.max(first, index - 1)); }
    else if (event.key.toLowerCase() === "r" && singleKeysOn()) setSeconds(0);
  }
  const over = seconds >= LIVE_TARGET_SECONDS;
  return <div className="live" role="dialog" aria-modal="true" aria-label={`Live mode, ${title}`} tabIndex={-1} ref={dialogRef} onKeyDown={onKeyDown}>
    <header className="live-head">
      <span>{title}</span>
      {card && <>
        <span className="live-count">{index + 1} of {cards.length}</span>
        <button type="button" className={`live-timer ${over ? "is-over" : ""}`} aria-live="off" aria-label="Start the timer again" title={`Aim for under ${LIVE_TARGET_SECONDS} seconds. Click to start again.`} onClick={() => setSeconds(0)}>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</button>
      </>}
      <button className="btn-quiet" onClick={onClose}>Exit</button>
    </header>
    {/* Keyed by card, so each one opens at its top. */}
    <div className="live-card" key={index} ref={cardRef}>
      {card ? <>
        {card.kind !== "question" && <p className="qa-kind">{KIND_LABEL[card.kind]}</p>}
        <h2>{card.question}</h2>
        <CardFields card={card} stories={stories} live />
      </> : sheet}
    </div>
    <footer className="live-foot">
      <button className="btn-quiet" disabled={index === first} onClick={() => onIndex(index - 1)}>Previous</button>
      {reminder && <p className="live-reminder">{reminder}</p>}
      <button className="btn-primary" disabled={index === cards.length - 1} onClick={() => onIndex(index + 1)}>{card ? "Next" : "First question"}</button>
    </footer>
  </div>;
}
