// Get better (U204): the candidate's coaching list, kept current from every recorded interview and mock. What to work
// on (how, and the moment in an interview that shows it), what to keep doing, and the questions interviews ask, most
// asked first. A list to read; Agy edits it as each transcript is read (electron/get-better.ts).
import { useEffect, useState } from "react";
import type { CoachingItem, GetBetter } from "../shared/get-better";
import { Section } from "./Section";
import { withStoryTitles } from "../shared/story-bank";

const day = (iso: string | null) => {
  if (!iso) return null;
  const date = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
};
const STATUS: Record<CoachingItem["status"], string> = { new: "New", improving: "Improving", done: "Done" };

function Item({ item, titles }: { item: CoachingItem; titles: Record<string, string> }) {
  return <li className="get-better-item">
    <div className="get-better-head"><strong>{withStoryTitles(item.better, titles)}</strong><span className={`setup-state get-better-${item.status}`} title="Agy updates this as you improve, from your next recorded interviews and mocks">{STATUS[item.status]}</span></div>
    {item.how && <p>{withStoryTitles(item.how, titles)}</p>}
    {item.moment && <p className="muted"><q>{item.moment.quote}</q> · {item.moment.from}{day(item.moment.date) ? `, ${day(item.moment.date)}` : ""}</p>}
  </li>;
}

/** The list, read again whenever a recording or a mock finishes. */
export function GetBetterView() {
  const [list, setList] = useState<GetBetter | null>(null);
  const [problem, setProblem] = useState("");
  const [titles, setTitles] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    // Titles are read with the list: a review can add a story to the bank as it updates the list.
    const load = () => void window.sensei.content.storyTitles().then((next) => { if (!cancelled) setTitles(next); }).catch(() => undefined).then(() => window.sensei.content.getBetter()).then((next) => { if (!cancelled) { setList(next); setProblem(""); } }).catch(() => { if (!cancelled) setProblem("Couldn't read your Get better list."); });
    load();
    const offRecordings = window.sensei.content.onDebriefReviewsChanged(load);
    const offMocks = window.sensei.mock.onChanged(load);
    return () => { cancelled = true; offRecordings(); offMocks(); };
  }, []);
  if (problem) return <p className="inline-error" role="alert">{problem}</p>;
  if (!list) return null;
  if (!list.items.length && !list.keepDoing.length && !list.questions.length) return <p className="doc-inline-empty">Fills in after Agy reads an interview you add in Recordings or reviews a mock.</p>;
  const active = list.items.filter((item) => item.status !== "done");
  const done = list.items.filter((item) => item.status === "done");
  return <div className="learnings get-better">
    <Section id="get-better-work" title="Work on" count={active.length} defaultOpen={true}>
      {active.length ? <ul className="get-better-list">{active.map((item) => <Item key={item.id} item={item} titles={titles} />)}</ul> : <p className="muted">Nothing to work on right now.</p>}
      {done.length > 0 && <details className="review-more"><summary>Done <span className="muted">{done.length}</span></summary><ul className="get-better-list">{done.map((item) => <Item key={item.id} item={item} titles={titles} />)}</ul></details>}
    </Section>
    {list.keepDoing.length > 0 && <Section id="get-better-keep" title="Keep doing" count={list.keepDoing.length} defaultOpen={true}>
      <ul className="learn-fixes">{list.keepDoing.map((entry) => <li key={entry.line}><span>{entry.phrase ? <q>{entry.line}</q> : withStoryTitles(entry.line, titles)}</span>{entry.phrase && <small>your words</small>}</li>)}</ul>
    </Section>}
    {list.questions.length > 0 && <Section id="get-better-questions" title="Questions you get asked" count={list.questions.length} defaultOpen={false}>
      <ul className="learn-fixes">{list.questions.map((entry) => <li key={entry.question}><span>{entry.question}</span><small>{[entry.times > 1 ? `${entry.times}×` : null, day(entry.lastAsked)].filter(Boolean).join(" · ")}</small></li>)}</ul>
    </Section>}
  </div>;
}

/** What a recording or mock changed, in one line, with Undo while nothing since changed the same files. */
export function UpdateLine({ update, onUndo }: { update: { summary: string; undone: boolean }; onUndo: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  if (update.undone) return <p className="muted update-line">Undone</p>;
  const undo = () => { setBusy(true); setProblem(""); void onUndo().catch((error: unknown) => setProblem(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : "Couldn't undo it.")).finally(() => setBusy(false)); };
  return <p className="update-line"><span className="doc-state">✓ {update.summary}</span> <button className="btn-link" disabled={busy} onClick={undo}>Undo</button>{problem && <span className="inline-error"> {problem}</span>}</p>;
}
