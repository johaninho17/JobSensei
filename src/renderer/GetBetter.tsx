// Get better (U204, U236): the candidate's coaching list, kept current from every recorded interview and mock. Interviews
// shows the first thing to do better, with the moment that shows it; the rest, what to keep doing, and the questions
// interviews ask stand behind one button. A list to read; Agy edits it as each transcript is read (electron/get-better.ts).
import { parseDay } from "../shared/dates";
import { useEffect, useState } from "react";
import type { CoachingItem, GetBetter } from "../shared/get-better";
import type { TrendInput } from "../shared/review-trend";
import { toast } from "./app-shared";
import { GroupedList } from "./GroupedList";
import { SourceMark } from "./StageMark";
import { Panel } from "./Templates";
import { withStoryTitles } from "../shared/story-bank";
import { isPracticeRecording } from "../shared/recordings";
import { Problem } from "./States";

const day = (iso: string | null) => {
  if (!iso) return null;
  const date = parseDay(iso);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
};
/** Story codes mean nothing in a headline: "Lead with proof (S1, S3)" reads "Lead with proof". */
const withoutCodes = (text: string) => text.replace(/\s*\(\s*S\d+(?:\s*[,/]\s*S\d+)*\s*\)/g, "");
const withoutCodeLists = (text: string) => text.replace(/\s*\(\s*S\d+(?:\s*[,/]\s*S\d+)+\s*\)/g, "");

/** Every reviewed mock and real interview, for the scores on Numbers. */
export function useTrendInputs(): TrendInput[] | null {
  const [inputs, setInputs] = useState<TrendInput[] | null>(null);
  useEffect(() => {
    const load = () => void Promise.all([
      FEATURES.mockInterview ? Promise.all([window.sensei.mock.list(), window.sensei.mock.reviews()]) : Promise.resolve(null),
      FEATURES.contentRefresh ? window.sensei.content.debriefReviews() : Promise.resolve({} as Awaited<ReturnType<typeof window.sensei.content.debriefReviews>>),
    ]).then(([mock, real]) => {
      const mocks: TrendInput[] = mock ? mock[0].flatMap((entry) => { const review = mock[1][entry.file]?.review; return review ? [{ reviewedAt: review.reviewedAt, source: "mock" as const, label: `${entry.session.company ?? "Mock"} · ${entry.session.roundLabel}`, answers: review.answers, verdict: review.overall.verdict }] : []; }) : [];
      const reals: TrendInput[] = Object.entries(real).flatMap(([path, entry]) => entry.review ? [{ reviewedAt: parseDay(entry.date).toISOString(), source: isPracticeRecording(path) ? "mock" as const : "real" as const, label: entry.label, answers: entry.review.answers, verdict: entry.review.overall?.verdict ?? null }] : []);
      setInputs([...mocks, ...reals]);
    }).catch(() => setInputs([]));
    load();
    const offMock = FEATURES.mockInterview ? window.sensei.mock.onChanged(load) : () => undefined;
    const offReal = FEATURES.contentRefresh ? window.sensei.content.onDebriefReviewsChanged(load) : () => undefined;
    return () => { offMock(); offReal(); };
  }, []);
  return inputs;
}

/** How to do it, and the moment that shows it. */
function Detail({ item, titles }: { item: CoachingItem; titles: Record<string, string> }) {
  const how = withStoryTitles(withoutCodeLists(item.how), titles);
  return <>
    {how && <p>{how}</p>}
    {item.moment && <p className="muted"><q>{item.moment.quote}</q> {item.moment.from.replace(" · ", ", ")}{day(item.moment.date) ? `, ${day(item.moment.date)}` : ""}</p>}
  </>;
}

/** One line that opens for its detail; a line with nothing more to say is only a line. */
function Folded({ item, titles }: { item: CoachingItem; titles: Record<string, string> }) {
  return item.how || item.moment ? <details className="better-row"><summary>{withoutCodes(item.better)}</summary><Detail item={item} titles={titles} /></details> : <p className="better-row">{withoutCodes(item.better)}</p>;
}

type Fact = { file: string; id: string; fact: string; quote: string; from: string };
/** Facts a mock heard that no record holds yet, on What is missing. Add puts one in the work history; nothing is added without it. */
export function FactsToApprove() {
  const [facts, setFacts] = useState<Fact[]>([]);
  const [busy, setBusy] = useState("");
  useEffect(() => {
    if (!FEATURES.mockInterview) return;
    let cancelled = false;
    const load = () => void Promise.all([window.sensei.mock.list(), window.sensei.mock.reviews()]).then(([mocks, reviews]) => {
      if (!cancelled) setFacts(mocks.flatMap(({ file, session }) => (reviews[file]?.review?.evidence ?? []).filter((item) => item.status === "open")
        .map((item) => ({ file, id: item.id, fact: item.fact, quote: item.quote, from: [session.company, session.roundLabel, day(session.startedAt)].filter(Boolean).join(", ") }))));
    }).catch(() => undefined);
    load();
    const off = window.sensei.mock.onChanged(load);
    return () => { cancelled = true; off(); };
  }, []);
  if (!facts.length) return null;
  async function decide(fact: Fact, accept: boolean) {
    setBusy(`${fact.file}${fact.id}`);
    try {
      await window.sensei.mock.decideEvidence(fact.file, fact.id, accept);
      setFacts((now) => now.filter((item) => item !== fact));
      toast(accept ? "Added. Agy will put it in the matching career record." : "Won't suggest that again.");
    } catch (error) { toast(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : "Couldn't save that."); }
    finally { setBusy(""); }
  }
  return <GroupedList label="Facts to approve" storeKey="facts" groups={[{ id: "facts", title: "Is this true?", rows: facts.map((fact) => ({
    id: `${fact.file}${fact.id}`,
    title: fact.fact,
    more: <q>{fact.quote}</q>,
    place: fact.from,
    actions: <>
      <button className="btn-quiet btn-small" disabled={busy !== ""} onClick={() => void decide(fact, true)}>Add</button>
      <button className="btn-link" disabled={busy !== ""} onClick={() => void decide(fact, false)}>Not true</button>
    </>,
  })) }]} />;
}

const MOST_ASKED = 5;

/** The list, read again whenever a recording or a mock finishes. */
export function useGetBetter(): { list: GetBetter | null; titles: Record<string, string>; problem: string } {
  const [list, setList] = useState<GetBetter | null>(null);
  const [problem, setProblem] = useState("");
  const [titles, setTitles] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    // Titles are read with the list: a review can add a story to the bank as it updates the list.
    const load = () => void window.sensei.content.storyTitles().then((next) => { if (!cancelled) setTitles(next); }).catch(() => undefined).then(() => window.sensei.content.getBetter()).then((next) => { if (!cancelled) { setList(next); setProblem(""); } }).catch(() => { if (!cancelled) setProblem("Couldn't read what to do better."); });
    load();
    const offRecordings = window.sensei.content.onDebriefReviewsChanged(load);
    const offMocks = window.sensei.mock.onChanged(load);
    return () => { cancelled = true; offRecordings(); offMocks(); };
  }, []);
  return { list, titles, problem };
}

/** The one that stands out: the first not yet worked on, else the first still improving. */
export const firstToDo = (list: GetBetter): CoachingItem | null => list.items.find((item) => item.status === "new") ?? list.items.find((item) => item.status === "improving") ?? null;
export const hasCoaching = (list: GetBetter): boolean => list.items.length + list.keepDoing.length + list.questions.length > 0;

/** The one thing to do better next time, and the button that shows the rest of the list. */
export function BetterCard({ list, titles, open, onToggle }: { list: GetBetter; titles: Record<string, string>; open: boolean; onToggle: () => void }) {
  const first = firstToDo(list);
  const more = list.items.filter((item) => item !== first && item.status !== "done").length;
  const rest = list.items.length > (first ? 1 : 0) || list.keepDoing.length > 0 || list.questions.length > 0;
  return <section className="better-card" aria-label="Do this better next time">
    <h2 className="by-agy"><SourceMark source="agy" />Do this better next time</h2>
    <div>{first ? <><h3>{withoutCodes(first.better)}</h3><Detail item={first} titles={titles} /></> : <h3>Nothing new to work on</h3>}</div>
    {rest && <button type="button" className="btn-link" aria-expanded={open} aria-controls="better-rest" onClick={onToggle}>{open ? "Show less" : more ? `Show ${more} more` : "Show the rest"}</button>}
  </section>;
}

/** Everything else on the list: the other items, what to keep doing, and the questions asked most. */
export function BetterRest({ list, titles }: { list: GetBetter; titles: Record<string, string> }) {
  const first = firstToDo(list);
  const groups = ([["new", "Then these"], ["improving", "Improving"], ["done", "Learned"]] as const).map(([status, label]) => ({ label, items: list.items.filter((item) => item.status === status && item !== first) })).filter((group) => group.items.length > 0);
  const question = (entry: GetBetter["questions"][number]) => <li key={entry.question}>{entry.question}<small className="muted">{[entry.times > 1 ? `${entry.times} times` : null, day(entry.lastAsked)].filter(Boolean).join(", ")}</small></li>;
  return <div className="better-rest" id="better-rest">
    {groups.map((group) => <Panel key={group.label} title={group.label}>{group.items.map((item) => <Folded key={item.id} item={item} titles={titles} />)}</Panel>)}
    {list.keepDoing.length > 0 && <Panel title="Keep doing"><ul className="better-side">{list.keepDoing.map((entry) => <li key={entry.line}>{entry.phrase ? <q>{entry.line}</q> : withStoryTitles(withoutCodeLists(entry.line), titles)}</li>)}</ul></Panel>}
    {list.questions.length > 0 && <Panel title="Asked most">
      <ul className="better-side">{list.questions.slice(0, MOST_ASKED).map(question)}</ul>
      {list.questions.length > MOST_ASKED && <details className="better-more"><summary>{list.questions.length - MOST_ASKED} more</summary><ul className="better-side">{list.questions.slice(MOST_ASKED).map(question)}</ul></details>}
    </Panel>}
  </div>;
}

/** Takes back what a recording or mock changed in the person's facts, stories and advice, while nothing since changed the same files (U204). */
export function UndoUpdate({ update, onUndo }: { update: { undone: boolean }; onUndo: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  if (update.undone) return <span className="muted">What it added was taken out.</span>;
  const undo = () => { setBusy(true); setProblem(""); void onUndo().catch((error: unknown) => setProblem(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : "Couldn't undo it.")).finally(() => setBusy(false)); };
  return <><button className="btn-quiet btn-small" disabled={busy} onClick={undo}>Take out what it added</button>{problem && <Problem>{problem}</Problem>}</>;
}
