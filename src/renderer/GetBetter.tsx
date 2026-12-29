// Get better (U204): the candidate's coaching list, kept current from every recorded interview and mock. What to work
// on (how, and the moment in an interview that shows it), what to keep doing, and the questions interviews ask, most
// asked first. The first three stand out and the rest are one line each (U208). A list to read; Agy edits it as each transcript is read (electron/get-better.ts).
import { parseDay } from "../shared/dates";
import { Score } from "./MockInterviewView";
import { useEffect, useMemo, useState } from "react";
import type { CoachingItem, GetBetter } from "../shared/get-better";
import { TREND_MIN_ANSWERS, improvement, reviewTrend, type TrendInput } from "../shared/review-trend";
import { toast } from "./app-shared";
import { DetailColumns, Panel } from "./Templates";
import { withStoryTitles } from "../shared/story-bank";
import { isPracticeRecording } from "../shared/recordings";

const day = (iso: string | null) => {
  if (!iso) return null;
  const date = parseDay(iso);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
};
/** Story codes mean nothing in a headline: "Lead with proof (S1, S3)" reads "Lead with proof". */
const withoutCodes = (text: string) => text.replace(/\s*\(\s*S\d+(?:\s*[,/]\s*S\d+)*\s*\)/g, "");
const withoutCodeLists = (text: string) => text.replace(/\s*\(\s*S\d+(?:\s*[,/]\s*S\d+)+\s*\)/g, "");

/** Every reviewed mock and real interview, for the score lines here and on the Overview page. */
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
    {item.moment && <p className="muted"><q>{item.moment.quote}</q> {item.moment.from}{day(item.moment.date) ? `, ${day(item.moment.date)}` : ""}</p>}
  </>;
}

/** One line that opens for its detail; a line with nothing more to say is only a line. */
function Folded({ item, titles }: { item: CoachingItem; titles: Record<string, string> }) {
  return item.how || item.moment ? <details className="better-row"><summary>{withoutCodes(item.better)}</summary><Detail item={item} titles={titles} /></details> : <p className="better-row">{withoutCodes(item.better)}</p>;
}

function ScoreLine() {
  const inputs = useTrendInputs();
  const now = useMemo(() => improvement(reviewTrend(inputs ?? []).rows), [inputs]);
  if (!now) return null;
  const average = <Score value={now.average} />;
  const from = now.earlier === 1 ? "the one before" : `the ${now.earlier} before`;
  return <p className="better-score" title={`Real interviews and mocks with ${TREND_MIN_ANSWERS} or more scored answers`}>{now.earlier === 0
    ? now.recent === 1 ? <>{average} in your first scored interview.</> : <>{average} in your last interview. The trend shows from four interviews.</>
    : <>Your last 3 interviews average {average}, {now.change === 0 ? `the same as ${from}` : <><strong className={now.change > 0 ? "is-up" : "is-down"}>{now.change > 0 ? "up" : "down"} {Math.abs(now.change).toFixed(1)}</strong> from {from}</>}.</>}</p>;
}

type Fact = { file: string; id: string; fact: string; quote: string; from: string };
/** Facts a mock heard that no record holds yet. Add puts one in the work history; nothing is added without it. */
function FactsToApprove() {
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
  return <Panel title="Is this true?" className="better-facts">
    <p>You said {facts.length > 1 ? "these" : "this"} in a mock. Add {facts.length > 1 ? "them" : "it"} to your work history, so resumes and letters can use {facts.length > 1 ? "them" : "it"}.</p>
    <ul>{facts.map((fact) => <li key={`${fact.file}${fact.id}`}>
      <span title={`You said: ${fact.quote}`}>{fact.fact}<small className="muted">{fact.from}</small></span>
      <button className="btn-quiet btn-small" disabled={busy !== ""} onClick={() => void decide(fact, true)}>Add</button>
      <button className="btn-link" disabled={busy !== ""} onClick={() => void decide(fact, false)}>Not true</button>
    </li>)}</ul>
  </Panel>;
}

/** How many items stand out; the rest are one line each. */
const FIRST = 3;
const MOST_ASKED = 5;

/** The list, read again whenever a recording or a mock finishes. */
export function GetBetterView({ onTryMock, onAddRecording }: { onTryMock?: () => void; onAddRecording?: () => void }) {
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
  if (!list.items.length && !list.keepDoing.length && !list.questions.length) return <div className="better-empty">
    <h2>Nothing here until your first interview</h2>
    <div>{FEATURES.mockInterview && onTryMock && <button className="btn-primary" onClick={onTryMock}>Try a mock interview</button>}{onAddRecording && <button className="btn-quiet" onClick={onAddRecording}>Add a recording</button>}</div>
  </div>;
  const work = list.items.filter((item) => item.status === "new");
  const groups = [{ label: "Then these", items: work.slice(FIRST) }, { label: "Improving", items: list.items.filter((item) => item.status === "improving") }, { label: "Done", items: list.items.filter((item) => item.status === "done") }].filter((group) => group.items.length > 0);
  const question = (entry: GetBetter["questions"][number]) => <li key={entry.question}>{entry.question}<small className="muted">{[entry.times > 1 ? `${entry.times} times` : null, day(entry.lastAsked)].filter(Boolean).join(", ")}</small></li>;
  const side = list.keepDoing.length > 0 || list.questions.length > 0;
  return <div className="get-better">
    <ScoreLine />
    <DetailColumns main={<>
      <FactsToApprove />
      <section className="panel better-work">
        {work.length > 0 ? <><h2>Work on these first</h2><ol className="better-first">{work.slice(0, FIRST).map((item) => <li key={item.id}><h3>{withoutCodes(item.better)}</h3><Detail item={item} titles={titles} /></li>)}</ol></> : <h2>Nothing new to work on</h2>}
        {groups.map((group) => <div key={group.label} className="better-group"><h2>{group.label} <span className="tabular">{group.items.length}</span></h2>{group.items.map((item) => <Folded key={item.id} item={item} titles={titles} />)}</div>)}
      </section>
    </>} rail={side ? <>
      {list.keepDoing.length > 0 && <Panel title="Keep doing"><ul className="better-side">{list.keepDoing.map((entry) => <li key={entry.line}>{entry.phrase ? <q>{entry.line}</q> : withStoryTitles(withoutCodeLists(entry.line), titles)}</li>)}</ul></Panel>}
      {list.questions.length > 0 && <Panel title="Asked most">
        <ul className="better-side">{list.questions.slice(0, MOST_ASKED).map(question)}</ul>
        {list.questions.length > MOST_ASKED && <details className="better-more"><summary>{list.questions.length - MOST_ASKED} more</summary><ul className="better-side">{list.questions.slice(MOST_ASKED).map(question)}</ul></details>}
      </Panel>}
    </> : undefined} />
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
