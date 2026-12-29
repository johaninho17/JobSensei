// Get better (U204): the candidate's coaching list, kept current from every recorded interview and mock. What to work
// on (how, and the moment in an interview that shows it), what to keep doing, and the questions interviews ask, most
// asked first. One table, what is still to do first (#800); a row opens for the words that show it. A list to read; Agy edits it as each transcript is read (electron/get-better.ts).
import { parseDay } from "../shared/dates";
import { Score, VERDICT } from "./MockInterviewView";
import { useEffect, useMemo, useState } from "react";
import type { CoachingItem, GetBetter } from "../shared/get-better";
import { TREND_MIN_ANSWERS, improvement, reviewTrend, type TrendInput, type TrendRow } from "../shared/review-trend";
import { plural, toast } from "./app-shared";
import { NoValue, RowTable } from "./RowTable";
import { Panel, PropertyList } from "./Templates";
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

/** Every reviewed mock and real interview, for the scores. */
function useTrendInputs(): TrendInput[] | null {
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

const STATE: Record<CoachingItem["status"], string> = { new: "To do", improving: "Improving", done: "Done" };

/** Where a point was seen, from the label its reading gave it: "Orbit · Recruiter", "Mock · Recruiter screen", or a title. */
export function seenAt(from: string): { company: string; round: string | null } {
  const [company, ...round] = from.split(" · ");
  return { company: company === "Mock" ? "Practice" : company!, round: round.join(" · ") || null };
}

const Change = ({ by }: { by: number }) => <strong className={by > 0 ? "is-up" : by < 0 ? "is-down" : undefined}>{by > 0 ? `Up ${by.toFixed(1)}` : by < 0 ? `Down ${Math.abs(by).toFixed(1)}` : "The same"}</strong>;

function ScoreLine({ rows }: { rows: TrendRow[] }) {
  const now = useMemo(() => improvement(rows), [rows]);
  if (!now) return null;
  return <dl className="score-facts" title={`Real interviews and mocks with ${TREND_MIN_ANSWERS} or more scored answers`}>
    <div><dt>{now.earlier === 0 ? now.recent === 1 ? "First scored interview" : "Last interview" : "Last 3 interviews"}</dt><dd><Score value={now.average} /></dd></div>
    {now.earlier > 0 ? <><div><dt>{now.earlier === 1 ? "Against the one before" : `Against the ${now.earlier} before`}</dt><dd className="tabular"><Change by={now.change} /></dd></div>
      {PARTS.map((part) => <div key={part.key}><dt>{part.head}</dt><dd className="tabular"><Change by={now.parts[part.key]} /></dd></div>)}</>
      : now.recent > 1 && <div><dt>Trend</dt><dd>From four interviews</dd></div>}
  </dl>;
}

const PARTS = [{ key: "structure", head: "Structure" }, { key: "specifics", head: "Specifics" }, { key: "relevance", head: "Relevance" }] as const;
const SCORES_SHOWN = 5;

/** Every scored interview and mock, newest first, with the parts its score is made of (U134; on the Overview page until #827). */
function ScoresTable({ rows }: { rows: TrendRow[] }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const newest = [...rows].reverse();
  return <section className="list-page">
    <header className="list-page-head"><h2>Scores <span className="muted tabular">{rows.length}</span></h2></header>
    <RowTable label="Scores" className="scores-table" rows={all ? newest : newest.slice(0, SCORES_SHOWN)} id={(row) => `${row.source}${row.reviewedAt}${row.label}`}
      columns={[
        { head: "Date", cell: (row) => <span className="tabular">{day(row.reviewedAt)}</span> },
        { head: "Interview", cell: (row) => <><span>{row.label}</span><small>{row.source === "real" ? "Real interview" : "Practice"}, {plural(row.answers, "answer")}</small></> },
        ...PARTS.map((part) => ({ head: part.head, low: true, cell: (row: TrendRow) => <span className="tabular">{row[part.key].toFixed(1)}</span> })),
        { head: "Score", cell: (row) => <Score value={row.score} /> },
        { head: "Verdict", cell: (row) => { const verdict = row.verdict ? VERDICT[row.verdict as keyof typeof VERDICT] : null; return verdict ? <span className={`mock-verdict ${verdict.tone}`}>{verdict.label}</span> : <NoValue />; } },
      ]} />
    {rows.length > SCORES_SHOWN && <button className="btn-link list-page-more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `${rows.length - SCORES_SHOWN} more`}</button>}
  </section>;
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

const MOST_ASKED = 5;

/** The list, read again whenever a recording or a mock finishes. */
export function GetBetterView({ onTryMock, onAddRecording }: { onTryMock?: () => void; onAddRecording?: () => void }) {
  const [list, setList] = useState<GetBetter | null>(null);
  const [problem, setProblem] = useState("");
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [allAsked, setAllAsked] = useState(false);
  const inputs = useTrendInputs();
  const scores = useMemo(() => reviewTrend(inputs ?? []), [inputs]);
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
  if (!list || !inputs) return null;
  if (!scores.length && !list.items.length && !list.keepDoing.length && !list.questions.length) return <div className="better-empty">
    <h2>Nothing here until your first interview</h2>
    <div>{FEATURES.mockInterview && onTryMock && <button className="btn-primary" onClick={onTryMock}>Try a mock interview</button>}{onAddRecording && <button className="btn-quiet" onClick={onAddRecording}>Add a recording</button>}</div>
  </div>;
  // What is still to do comes first, in the list's own order.
  const items = (["new", "improving", "done"] as const).flatMap((status) => list.items.filter((item) => item.status === status));
  const count = (status: CoachingItem["status"]) => items.filter((item) => item.status === status).length;
  const how = (item: CoachingItem) => withStoryTitles(withoutCodeLists(item.how), titles);
  return <div className="get-better list-page">
    <ScoreLine rows={scores} />
    <FactsToApprove />
    <header className="list-page-head"><h2>{count("new") ? "Work on these first" : "Nothing new to work on"}</h2>
      {items.length > 0 && <span className="state-counts">{(["new", "improving", "done"] as const).filter(count).map((status) => <span key={status}>{STATE[status]} <strong className="tabular">{count(status)}</strong></span>)}</span>}</header>
    {items.length > 0 && <RowTable label="What to do better" className="better-table" rows={items} id={(item) => item.id} openId={openId} onOpen={(id) => setOpenId(openId === id ? null : id)} opens={(item) => Boolean(item.how || item.moment)}
      columns={[
        { head: "What to do", cell: (item) => <strong>{withoutCodes(item.better)}</strong> },
        { head: "How", low: true, cell: (item) => item.how ? <span className="two-lines">{how(item)}</span> : <NoValue /> },
        { head: "Seen at", low: true, cell: (item) => item.moment ? <span className="stacked"><span>{seenAt(item.moment.from).company}</span>{seenAt(item.moment.from).round && <small>{seenAt(item.moment.from).round}</small>}</span> : <NoValue says="Not recorded" /> },
        { head: "Date", cell: (item) => <span className="tabular">{day(item.moment?.date ?? item.lastSeen) ?? <NoValue says="No date" />}</span> },
        { head: "State", cell: (item) => <span className={`better-state is-${item.status}`}>{STATE[item.status]}</span> },
      ]}
      detail={(item) => <PropertyList rows={[
        ...(item.how ? [{ label: "How", value: how(item) }] : []),
        ...(item.moment ? [{ label: "You said", value: <q>{item.moment.quote}</q> }] : []),
        ...(item.firstSeen ? [{ label: "First seen", value: day(item.firstSeen) }] : []),
        ...(item.lastSeen && item.lastSeen !== item.firstSeen ? [{ label: "Last seen", value: day(item.lastSeen) }] : []),
      ]} />} />}
    <div className="better-pair">
      {list.keepDoing.length > 0 && <section className="list-page">
        <header className="list-page-head"><h2>Keep doing <span className="muted tabular">{list.keepDoing.length}</span></h2></header>
        <RowTable label="Keep doing" className="keep-table" rows={list.keepDoing.map((entry, index) => ({ ...entry, id: String(index) }))} id={(entry) => entry.id}
          columns={[{ head: "What", cell: (entry) => entry.phrase ? <q>{entry.line}</q> : withStoryTitles(withoutCodeLists(entry.line), titles) }, { head: "Kind", cell: (entry) => entry.phrase ? "Your words" : "Habit" }]} />
      </section>}
      {list.questions.length > 0 && <section className="list-page">
        <header className="list-page-head"><h2>Asked most <span className="muted tabular">{list.questions.length}</span></h2></header>
        <RowTable label="Asked most" className="asked-table" rows={allAsked ? list.questions : list.questions.slice(0, MOST_ASKED)} id={(entry) => entry.question}
          columns={[{ head: "Question", cell: (entry) => entry.question }, { head: "Times", cell: (entry) => <span className="tabular">{entry.times}</span> }, { head: "Last asked", cell: (entry) => <span className="tabular">{day(entry.lastAsked) ?? <NoValue says="No date" />}</span> }]} />
        {list.questions.length > MOST_ASKED && <button className="btn-link list-page-more" aria-expanded={allAsked} onClick={() => setAllAsked(!allAsked)}>{allAsked ? "Show fewer" : `${list.questions.length - MOST_ASKED} more`}</button>}
      </section>}
    </div>
    <ScoresTable rows={scores} />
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
