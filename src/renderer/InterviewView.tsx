// A job's Interview tab (U229): what they may ask at the left, the person's own points at the right, one question at a
// time; prep, research, a mock and the debrief are the other views of the round. Live mode is LiveMode.tsx.
// Content comes from the round's files (prep.md, question_bank.md, research) and profile/story_bank.md.
import { useCloseWarning } from "./unsaved";
import { jobCompany, jobLabel } from "../shared/job-company";
import { callSheet, recruiterCall, resumeFile } from "../shared/call-sheet";
import { readLogistics } from "../shared/profile-fields";
import { effectiveStatus, isArchived } from "../shared/tracker";
import { localDay } from "../shared/dates";
import { addableRounds, canAddToCalendar, interviewSteps, interviewsOpen, openingStep, roundAction, roundDay, stepWhen, type InterviewStep, type RoundAction } from "../shared/interview-progress";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { FileTreeNode, InterviewLogistics, InterviewOverview, InterviewRound, JobFolderSummary } from "../shared/schemas";
import { cardsFromBank, listItems, markdownSections, parseInterviewCards, splitIds, stepId, storyTitles, type InterviewCard } from "./interview-cards";
import { DebriefPanels, PrepPanels, ResearchPanels } from "./InterviewDocs";
import type { DebriefAnalysis, InterviewDocData } from "../shared/interview-docs";
import { markdownHtml } from "./markdown";
import { ViewSwitch } from "./Templates";
import { TwoTexts } from "./TwoTexts";
import { NextStep } from "./NextStep";
import { MenuButton } from "./Menu";
import { CallSheetView, CardFields, LiveMode } from "./LiveMode";
import { SHORT_RECORDING_WORDS, wordCount } from "../shared/recordings";
import { useUiState, writeSession, leaveRequest, takeRequest } from "./ui-state";
import { MockInterviewView } from "./MockInterviewView";
import { messageOf, plural, toast } from "./app-shared";
import { singleKeysOn } from "./single-keys";
import { cardScores, type MockReview } from "../shared/mock-review";
import { JobDebriefs, addJobRecordings } from "./Recordings";
import { isOfRound } from "../shared/recordings";
import type { DebriefReviewMap } from "./DebriefReview";
import { EmptyLine, Loading, Problem } from "./States";

/** A round's tabs (#268): research is the job's, shown once from the header; files sit in a small menu. */
type RoundView = "prep" | "research" | "questions" | "mock" | "debrief";
/** A job's round tab, kept for the session (#452). Another page opens a tab by writing it before it opens the round. */
export function openRoundView(jobId: string, view: RoundView): void { writeSession(`job:${jobId}:round-view`, view); }
type RoundStart = "live" | "mock";
const startKey = (jobId: string) => `sensei-round-start:${jobId}`;
/** The job page's next step does what the round's own button does: the round starts it once its questions are read. */
export function startRound(jobId: string, act: RoundStart): void { openRoundView(jobId, act === "mock" ? "mock" : "questions"); leaveRequest(startKey(jobId), act); }
/** The two items of the list that are not one question. */
const POINTS = "points";
const ASK = "ask";
const POINTS_TITLE = "Three things to get across";
const ASK_TITLE = "What to ask them";
type AskItem = { id: string; title: string; card: InterviewCard | null };

async function readText(relativePath: string | null): Promise<string> {
  if (!relativePath) return "";
  try { return (await window.sensei.files.preview(relativePath)).content ?? ""; } catch { return ""; }
}

/** What each file waiting for Replace / Keep mine is called on the round page. */
const NO_DOC_DATA: InterviewDocData = { prep: null, research: null, bank: null, debrief: null, researchProblems: [] };
const PENDING_LABELS: Record<string, string> = { "question_bank.md": "questions", "prep.md": "prep notes", "company_research.md": "company research" };

/** The user's day, kept current while the page stays open overnight: the main button changes on interview day. */
export function useToday(): string {
  const [today, setToday] = useState(() => localDay());
  useEffect(() => {
    const check = () => setToday(localDay());
    const timer = window.setInterval(check, 60_000);
    window.addEventListener("focus", check);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", check); };
  }, []);
  return today;
}

/** The thin line of a job's interviews (#587): done, next, and later. A round with a page opens it. */
export function RoundLine({ steps, currentId, onSelect, next }: { steps: InterviewStep[]; currentId: string | null; onSelect: (roundId: string) => void; /** The next interview: its date saved without Agy (#693), or its prep. */ next?: { jobId: string; onPrepare: (label: string | null) => void; onSaved: (overview: InterviewOverview | null, roundId: string) => void } }) {
  const today = useToday();
  const [adding, setAdding] = useState(false);
  return <><ol className="round-line" aria-label="Interview rounds">
    {steps.map((step) => {
      const text = <><strong>{step.state === "done" && <span aria-hidden="true">✓ </span>}{step.label}{step.state === "done" && <span className="sr-only"> (done)</span>}</strong><span>{stepWhen(step, today)}</span></>;
      return <li key={step.id} className={`is-${step.state}`}>{step.round
        ? <button aria-current={step.id === currentId ? "step" : undefined} title={`${step.label}: ${stepWhen(step, today)}`} onClick={() => onSelect(step.id)}>{text}</button>
        : <div>{text}</div>}</li>;
    })}
    {next && <li className="is-later"><button aria-expanded={adding} onClick={() => setAdding(!adding)}><strong>Next round</strong><span>Add a date or prepare</span></button></li>}
  </ol>
    {next && adding && <NextRound jobId={next.jobId} rounds={addableRounds(steps)} onPrepare={(label) => { setAdding(false); next.onPrepare(label); }} onSaved={(overview, roundId) => { setAdding(false); next.onSaved(overview, roundId); }} onClose={() => setAdding(false)} />}
  </>;
}

/** Which interview comes next and when. Preparing it stays a choice of its own. The card or Escape closes it. */
function NextRound({ jobId, rounds, onPrepare, onSaved, onClose }: { jobId: string; rounds: Array<{ id: string; label: string }>; onPrepare?: (label: string | null) => void; onSaved: (overview: InterviewOverview | null, roundId: string) => void; onClose: () => void }) {
  const [round, setRound] = useState(rounds[0]?.id ?? "");
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [problem, setProblem] = useState("");
  async function save() {
    try { onSaved(await window.sensei.interviews.setRoundDate(jobId, round, day, time || null), round); toast("Interview date saved."); }
    catch (reason) { setProblem(errorText(reason)); }
  }
  return <form className="round-date-form next-round" aria-label="Next round" onSubmit={(event) => { event.preventDefault(); if (round && day) void save(); }} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
    {rounds.length > 0 && <>
      <label className="round-date-time">Interview<select autoFocus value={round} onChange={(event) => setRound(event.target.value)}>{rounds.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      <label className="round-date-time">Date<input type="date" value={day} max="9999-12-31" onChange={(event) => setDay(event.target.value)} /></label>
      <label className="round-date-time">Time<input type="time" value={time} onChange={(event) => setTime(event.target.value)} /></label>
      <button className="btn-quiet" disabled={!day}>Save</button>
    </>}
    {onPrepare && <button type="button" className="btn-quiet" onClick={() => onPrepare(rounds.find((item) => item.id === round)?.label ?? null)}>Write likely questions</button>}
    {problem && <Problem>{problem}</Problem>}
  </form>;
}

/** The day of an upcoming round: words, and a field to enter, change or clear it. Typing saves nothing until Save. */
function RoundDate({ jobId, step, today, onSaved }: { jobId: string; step: InterviewStep; today: string; onSaved: (overview: InterviewOverview | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [time, setTime] = useState("");
  const [problem, setProblem] = useState("");
  const openRef = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  const close = () => { returning.current = true; setEditing(false); setProblem(""); };
  // The focus goes back to the date once it is on the page again.
  useEffect(() => { if (!editing && returning.current) { returning.current = false; openRef.current?.focus(); } }, [editing]);
  async function save(day: string | null) {
    try { onSaved(await window.sensei.interviews.setRoundDate(jobId, step.id, day, day ? time || null : null)); close(); toast(day ? "Interview date saved." : "Interview date cleared."); }
    catch (reason) { setProblem(errorText(reason)); }
  }
  async function addToCalendar() {
    try { await window.sensei.interviews.addToCalendar(jobId, step.id); toast("Calendar file opened."); }
    catch (reason) { toast(errorText(reason)); }
  }
  if (!editing) return <>
    <button ref={openRef} className="btn-link round-date" onClick={() => { setValue(roundDay(step.date) ?? ""); setTime(step.round?.scheduledTime ?? ""); setEditing(true); }}>{step.date ? <>{stepWhen(step, today)}<span className="round-date-change">Change</span></> : "Add interview date"}</button>
    {canAddToCalendar(step, today) && <button className="btn-quiet" onClick={() => void addToCalendar()}>Add to calendar</button>}
  </>;
  return <form className="round-date-form" onSubmit={(event) => { event.preventDefault(); if (value) void save(value); }} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); } }}>
    <label><span className="sr-only">Interview date</span><input type="date" autoFocus value={value} max="9999-12-31" onChange={(event) => setValue(event.target.value)} /></label>
    <label className="round-date-time">Time<input type="time" value={time} onChange={(event) => setTime(event.target.value)} /></label>
    <button className="btn-quiet" disabled={!value}>Save</button>
    {step.date && <button type="button" className="btn-link" onClick={() => void save(null)}>Clear</button>}
    <button type="button" className="btn-link" onClick={close}>Cancel</button>
    {problem && <Problem>{problem}</Problem>}
  </form>;
}

const errorText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

export function InterviewView({ job, overview: loaded, loading, initialRoundId, standalone = false, actionSlot, onRoundChange, onOverview, onOpenFile, onInsertPrompt }: {
  job: JobFolderSummary;
  overview: InterviewOverview | null;
  loading: boolean;
  initialRoundId?: string;
  standalone?: boolean;
  /** Where the page keeps its main button (the job's title line); without one the buttons sit on the round's own row. */
  actionSlot?: HTMLElement | null;
  /** A saved date changed the rounds: the page that owns them shows it at once. */
  onOverview?: (overview: InterviewOverview | null) => void;
  onRoundChange?: (roundId: string) => void;
  onOpenFile: (relativePath: string) => void;
  onInsertPrompt?: (text: string, label: string) => void;
}) {
  // The interview window reads its rounds once, so a date saved there is kept here.
  const [saved, setSaved] = useState<InterviewOverview | null>(null);
  useEffect(() => { setSaved(null); }, [loaded]);
  const overview = saved ?? loaded;
  const today = useToday();
  const steps = useMemo(() => interviewSteps(overview, job.tracker?.interviews ?? [], interviewsOpen(job), isArchived(job)), [overview, job]);
  const [mockOpen, setMockOpen] = useState(false);
  const [roundId, setRoundId] = useState(initialRoundId ?? null);
  const step = openingStep(steps, roundId, overview?.currentRoundId);
  const round = step?.round ?? null;
  const [files, setFiles] = useState<{ prep: string; bank: string; research: string; stories: Record<string, string> }>({ prep: "", bank: "", research: "", stories: {} });
  const [filesLoading, setFilesLoading] = useState(false);
  /** New versions wait because a file was edited by hand (#113); bumped reload rereads the files. */
  const [pendingDocs, setPendingDocs] = useState<string[]>([]);
  const [reload, setReload] = useState(0);
  /** The mock that starts as soon as its view opens: a whole round, or one question of it. */
  const [practice, setPractice] = useState<{ question: string | null } | null>(null);
  /** Asked for on the job page (startRound); it ends with this visit, so it never starts later by itself. */
  const [start, setStart] = useState(() => takeRequest(startKey(job.id)));
  // Kept per job for the session; another page can open a round on a given tab (openRoundView).
  const [view, setView] = useUiState<RoundView>(`job:${job.id}:round-view`, "questions");
  /** The same files as data (#307), when their Markdown is the app's own; the page draws these first. */
  const [data, setData] = useState<InterviewDocData>(NO_DOC_DATA);
  /** "Check again" on research that failed its check (#553): runs the round's check, then reloads. */
  const [checking, setChecking] = useState(false);
  /** This round's mock reviews (#269): each card shows its latest mock score. */
  const [roundReviews, setRoundReviews] = useState<Array<Pick<MockReview, "reviewedAt" | "answers">>>([]);
  const [weakFirst, setWeakFirst] = useState(false);
  const [query, setQuery] = useUiState(`round:${job.id}:${round?.id ?? ""}:query`, "");
  /** The question on screen, kept per round for the session. */
  const [questionId, setQuestionId] = useUiState<string | null>(`round:${job.id}:${round?.id ?? ""}:question`, null);
  /** The card on screen in live mode; -1 is the call sheet before the first one. */
  const [liveIndex, setLiveIndex] = useState<number | null>(null);
  /** What the call sheet reads each time live mode opens: Settings may have changed since the last call. */
  const [callData, setCallData] = useState<{ logistics: InterviewLogistics; resume: string | null } | null>(null);
  const liveOpen = liveIndex !== null;
  useEffect(() => {
    if (!liveOpen) return;
    let cancelled = false;
    const under = (nodes: FileTreeNode[]): FileTreeNode[] => nodes.flatMap((node) => node.kind === "file" ? [node] : under(node.children ?? []));
    void Promise.all([window.sensei.profile.get().catch(() => undefined), window.sensei.jobs.listTree().catch(() => [])]).then(([profile, tree]) => {
      const resume = resumeFile(under(tree).filter((file) => file.relativePath.startsWith(`jobs/${job.id}/`) && !file.relativePath.includes("/.sensei/")));
      if (!cancelled && profile !== undefined) setCallData({ logistics: readLogistics(profile), resume: resume?.relativePath ?? null });
    });
    return () => { cancelled = true; setCallData(null); };
  }, [liveOpen, job.id]);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (initialRoundId) setRoundId(initialRoundId); }, [initialRoundId]);
  useEffect(() => {
    let cancelled = false;
    setFilesLoading(true);
    void Promise.all([readText(round?.artifactPaths.prep ?? null), readText(round?.artifactPaths.questionBank ?? null), readText(round?.artifactPaths.research ?? null), readText("profile/story_bank.md"), round ? window.sensei.interviews.docData(job.id, round.id).catch(() => null) : Promise.resolve(null)])
      .then(([prep, bank, research, stories, docs]) => { if (!cancelled) { setFiles({ prep, bank, research, stories: storyTitles(stories) }); setData(docs ?? NO_DOC_DATA); } })
      .finally(() => { if (!cancelled) setFilesLoading(false); });
    return () => { cancelled = true; };
  }, [round?.id, round?.artifactPaths.prep, round?.artifactPaths.questionBank, round?.artifactPaths.research, reload]);
  useEffect(() => {
    let cancelled = false;
    setPendingDocs([]);
    if (round) void window.sensei.interviews.pendingDocs(job.id, round.id).then((pending) => { if (!cancelled) setPendingDocs(pending); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [job.id, round?.id, reload]);
  async function checkAgain() {
    if (!round) return;
    setChecking(true);
    await window.sensei.interviews.checkRound(job.id, round.id).catch(() => undefined);
    setChecking(false);
    setReload((value) => value + 1);
  }
  async function resolveDoc(key: string, choice: "replace" | "keep") {
    await window.sensei.interviews.resolveDoc(job.id, key, choice).catch(() => undefined);
    setReload((value) => value + 1);
  }

  const cards = useMemo(() => data.bank ? cardsFromBank(data.bank) : parseInterviewCards(files.bank), [data.bank, files.bank]);
  useEffect(() => {
    if (!FEATURES.mockInterview || !round) return;
    // Mock reviews for this round, and reviews of this job's real debriefs for this round (U134): newest wins on a card.
    const load = () => void Promise.all([window.sensei.mock.list(), window.sensei.mock.reviews(), FEATURES.contentRefresh ? window.sensei.content.recordings() : Promise.resolve({ recordings: [] as Array<{ path: string; jobId: string | null }> }), FEATURES.contentRefresh ? window.sensei.content.debriefReviews() : Promise.resolve({} as DebriefReviewMap)]).then(([mocks, reviews, scan, debriefs]) => {
      const mockReviews = mocks.filter((mock) => mock.session.jobId === job.id && mock.session.roundId === round.id).flatMap((mock) => reviews[mock.file]?.review ? [reviews[mock.file]!.review!] : []);
      const realReviews = scan.recordings.filter((recording) => recording.jobId === job.id && isOfRound(recording.path, round)).flatMap((recording) => debriefs[recording.path]?.review?.answers.length ? [debriefs[recording.path]!.review!] : []);
      setRoundReviews([...mockReviews, ...realReviews]);
    }).catch(() => setRoundReviews([]));
    load();
    const offMock = window.sensei.mock.onChanged(load);
    const offReal = FEATURES.contentRefresh ? window.sensei.content.onDebriefReviewsChanged(load) : () => undefined;
    return () => { offMock(); offReal(); };
  }, [job.id, round?.id]);
  const scores = useMemo(() => new Map(cardScores(cards.map((card) => card.question), roundReviews).map((score, index) => [cards[index]!.id, score])), [cards, roundReviews]);
  const prepSections = useMemo(() => markdownSections(files.prep), [files.prep]);
  // From data when Agy's JSON is the source; the Markdown reading stays only for prep the user edited by hand.
  const keyPoints = data.prep ? data.prep.keyPoints.map((point) => point.ids.length ? `${point.text} (${point.ids.join(", ")})` : point.text) : listItems(prepSections.find((section) => /things to get across/i.test(section.title))?.body ?? "");
  const reminders = data.prep ? data.prep.beforeYouStart : listItems(prepSections.find((section) => /before you start/i.test(section.title))?.body ?? "");
  const otherPrep = prepSections.filter((section) => !/things to get across|before you start/i.test(section.title));
  const researchSections = useMemo(() => markdownSections(files.research), [files.research]);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matching = cards.filter((card) => !needle || [card.question, card.why, card.example, card.followUp, card.landOn, card.gap, card.closest, ...card.cues].join(" ").toLowerCase().includes(needle));
    // Weak first: lowest mock score first; questions no mock asked keep their order at the end.
    return weakFirst ? [...matching].sort((a, b) => (scores.get(a.id)?.score ?? 9) - (scores.get(b.id)?.score ?? 9)) : matching;
  }, [cards, query, weakFirst, scores]);
  const liveCards = visible.length ? visible : cards;
  // The list: the three points, the questions, and what to ask them as one item. A search leaves only what matches.
  const asks = visible.filter((candidate) => candidate.kind === "ask");
  const searching = query.trim() !== "";
  const items: AskItem[] = [
    ...(keyPoints.length && !searching && !weakFirst ? [{ id: POINTS, title: POINTS_TITLE, card: null }] : []),
    ...visible.filter((candidate) => candidate.kind !== "ask").map((candidate) => ({ id: candidate.id, title: candidate.question, card: candidate })),
    ...(asks.length ? [{ id: ASK, title: ASK_TITLE, card: null }] : []),
  ];
  const item = items.find((candidate) => candidate.id === questionId) ?? items[0] ?? null;
  const picked = useMemo(() => item ? { side: "request" as const, id: item.id } : null, [item?.id]);
  const card = item?.card ?? null;

  // A recruiter round with prep opens on the call sheet (#643); every other round on its first question.
  const hasSheet = Boolean(round && recruiterCall(round) && (files.prep || data.prep || round.artifactPaths.prep));
  const firstLive = hasSheet ? -1 : 0;

  const hasLiveCards = liveCards.length > 0;
  useEffect(() => {
    if (start === "mock") { setPractice({ question: null }); setView("mock"); setStart(null); }
    if (start === "live" && hasLiveCards) { setLiveIndex(firstLive); setStart(null); }
  }, [start, hasLiveCards, firstLive]);

  function selectRound(nextId: string) {
    setRoundId(nextId);
    onRoundChange?.(nextId);
  }
  function keepOverview(next: InterviewOverview | null) {
    setSaved(next);
    onOverview?.(next);
  }
  /** Arrow keys (and j, k, Home, End) move through the list; the answer follows, and so does the focus. */
  function onListKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    const move = event.key === "ArrowDown" || (event.key === "j" && singleKeysOn()) ? 1 : event.key === "ArrowUp" || (event.key === "k" && singleKeysOn()) ? -1 : event.key === "Home" ? -Infinity : event.key === "End" ? Infinity : 0;
    if (!move || !item) return;
    event.preventDefault();
    setQuestionId(stepId(items.map((candidate) => candidate.id), item.id, move));
    window.requestAnimationFrame(() => listRef.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus());
  }
  useEffect(() => {
    const shortcuts = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (!singleKeysOn() || liveIndex !== null || view !== "questions" || event.altKey || event.metaKey || event.ctrlKey || target?.matches("input, textarea, select, [contenteditable='true']")) return;
      if (event.key === "/") { event.preventDefault(); searchRef.current?.focus(); }
      if (event.key.toLowerCase() === "l" && liveCards.length) { event.preventDefault(); setLiveIndex(firstLive); }
    };
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  }, [liveIndex, liveCards.length, view, firstLive]);

  if (loading) return <Loading>Reading interview rounds…</Loading>;
  const jobRef = `(job: ${job.id})`;
  const named = jobLabel(job, " ");
  const inHead = (step: ReactNode) => actionSlot ? createPortal(step, actionSlot) : step;
  if (!round) return <NoRound job={job} steps={steps} onOpenFile={onOpenFile} onSaved={(next, id) => { keepOverview(next); selectRound(id); }}
    onPrepare={onInsertPrompt ? (label) => onInsertPrompt(`Prepare ${named} ${label ?? "recruiter"} interview ${jobRef}`.replace(/\s+/g, " "), `Prepare ${label?.toLowerCase() ?? "recruiter"} interview`) : undefined} />;
  const meta = [round.interviewer, round.format].filter(Boolean).join(", ");
  const artifacts: Array<[string, string | null]> = [["Prep notes", round.artifactPaths.prep], ["Question bank", round.artifactPaths.questionBank], ["Company research", round.artifactPaths.research], ["Job description", `jobs/${job.id}/original_jd.md`], ["Challenge brief", round.artifactPaths.challengeBrief], ["Practice labs", round.artifactPaths.practiceLabs], ["Debrief", round.artifactPaths.debriefAnalysis]];
  const roundFiles = artifacts.filter((entry): entry is [string, string] => Boolean(entry[1]));
  const prompt = (text: string, label: string) => onInsertPrompt?.(text.replace(/\s+/g, " "), label);
  const hasPrep = Boolean(files.prep || data.prep || round.artifactPaths.prep);
  const hasResearch = Boolean(files.research || data.research || data.researchProblems.length || round.artifactPaths.research);
  // A view shows only when there is something in it; one that is gone falls back to the questions, or to the prep of a
  // round that was prepared without questions, such as a technical challenge.
  const prepOnly = hasPrep && !filesLoading && !cards.length && !round.artifactPaths.questionBank;
  const shown: RoundView = prepOnly && view === "questions" ? "prep" : (view === "prep" && !hasPrep) || (view === "research" && !hasResearch) || (view === "mock" && !FEATURES.mockInterview) ? (prepOnly ? "prep" : "questions") : view;
  const planned = round.status === "planned" && !cards.length;
  const startMock = (question: string | null) => { setPractice({ question }); setView("mock"); };
  // The one next step (#587). The view it opens has its own button, so it steps aside there.
  const next = roundStep(step!, roundAction(step!, FEATURES.mockInterview, today), { today, cards: liveCards.length > 0, view: shown, canPrepare: Boolean(onInsertPrompt), mock: FEATURES.mockInterview });
  const run = {
    live: () => setLiveIndex(firstLive),
    mock: () => startMock(null),
    prepare: () => prompt(`Prepare ${named} ${round.label} interview ${jobRef}`, `Prepare ${round.label.toLowerCase()}`),
    debrief: () => setView("debrief"),
  };
  const place = item ? items.indexOf(item) : -1;
  // One list for the two texts: every item goes with the text of the same name.
  const requests = items.map((entry) => ({ id: entry.id, text: entry.title, state: null, lines: [entry.id] }));
  const pending = pendingDocs.map((key) => <div key={key} className="iv-pending" role="status">
    <p><strong>Agy wrote a new version of the {PENDING_LABELS[key.split("/").pop() ?? ""] ?? key}.</strong> You had edited it by hand, so it wasn't replaced.</p>
    <div className="line-choices"><button className="btn-quiet" onClick={() => void resolveDoc(key, "replace")}>Replace with the new version</button><button className="btn-link" onClick={() => void resolveDoc(key, "keep")}>Keep mine</button></div>
  </div>);

  return <section className={`iv ${standalone ? "is-standalone" : ""}`}>
    {standalone && <RoundLine steps={steps} currentId={round.id} onSelect={selectRound} />}
    {next && inHead(<NextStep sentence={next.sentence} action={{ label: next.label, onClick: run[next.act] }} />)}
    <div className="round-row">
      <ViewSwitch<RoundView> label="This round" value={shown} onChange={setView} views={[
        ...(prepOnly ? [] : [{ id: "questions" as const, label: "Questions" }]),
        ...(hasPrep ? [{ id: "prep" as const, label: "Prep notes" }] : []),
        ...(hasResearch ? [{ id: "research" as const, label: "Research" }] : []),
        ...(FEATURES.mockInterview ? [{ id: "mock" as const, label: "Practice" }] : []),
        { id: "debrief", label: "Afterwards" },
      ]} />
      <div className="round-row-end">
        {meta && <span className="muted">{meta}</span>}
        {step!.state !== "done" && !step!.over && <RoundDate key={round.id} jobId={job.id} step={step!} today={today} onSaved={keepOverview} />}
        {cards.length > 0 && next?.act !== "live" && <button className="btn-quiet btn-small" title={`Your points for a real call, one question at a time${singleKeysOn() ? " (L)" : ""}`} onClick={run.live}>Start live mode</button>}
        <MenuButton label="More for this round" buttonProps={{ className: "btn-quiet btn-small", "aria-label": "More for this round" }} choices={[
          ...(onInsertPrompt && !planned ? [{ id: "research", label: "Update research", run: () => prompt(`Refresh ${named} ${round.label} interview prep with current research ${jobRef}`, "Update research") }] : []),
          ...(!standalone && !planned ? [{ id: "window", label: "Open in window", run: () => void window.sensei.interviews.openWorkspaceWindow(job.id, round.id) }] : []),
          ...roundFiles.map(([label, path]) => ({ id: path, label, run: () => onOpenFile(path) })),
        ]}>⋯</MenuButton>
      </div>
    </div>

    <div className="round-body">
      {shown === "prep" && <div className="paper iv-prep">
        {keyPoints.length > 0 && <section><h2>{POINTS_TITLE}</h2><KeyPoints points={keyPoints} stories={files.stories} /></section>}
        {reminders.length > 0 && <section><h2>Before you start</h2><ul className="ivd-list">{reminders.map((line) => <li key={line}>{line.replace(/[*_`]/g, "")}</li>)}</ul></section>}
        {data.prep ? <PrepPanels prep={data.prep} /> : otherPrep.map((section) => <section key={section.title}><h2>{section.title}</h2><div className="iv-markdown" dangerouslySetInnerHTML={{ __html: markdownHtml(section.body, [], { readable: true }) }} /></section>)}
      </div>}

      {shown === "research" && !data.research && data.researchProblems.length > 0 && <div className="iv-pending" role="status" title={data.researchProblems.join("\n")}>
        <p>The company research didn't pass its check, so it isn't shown.</p>
        <button className="btn-quiet" disabled={checking} onClick={() => void checkAgain()}>{checking ? "Checking…" : "Check again"}</button>
      </div>}
      {shown === "research" && (data.research ? <div className="paper"><WrittenFor job={job} /><ResearchPanels jobId={job.id} research={data.research} /></div>
        : files.research ? <div className="paper iv-prep"><WrittenFor job={job} />{researchSections.map((section) => <section key={section.title}><h2>{section.title}</h2><div className="iv-markdown" dangerouslySetInnerHTML={{ __html: markdownHtml(section.body, [], { readable: true }) }} /></section>)}</div>
        : null)}

      {pending}
      {shown === "questions" && (filesLoading ? <Loading>Reading the questions…</Loading>
        : planned ? <EmptyLine>{step!.over ? "This round was not prepared." : "No questions written yet."}</EmptyLine>
        : !cards.length ? <EmptyLine action={round.artifactPaths.questionBank ? <button className="btn-quiet" onClick={() => onOpenFile(round.artifactPaths.questionBank!)}>Open the file</button> : undefined}>{round.artifactPaths.questionBank ? "The questions of this round can't be read here." : "No questions written yet."}</EmptyLine>
        : <TwoTexts listTitle="What they may ask" picked={picked} requests={requests} list={<div ref={listRef} onKeyDown={onListKeyDown}>
          <WrittenFor job={job} />
          <div className="iv-tools">
            <input ref={searchRef} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" aria-label="Search the questions" />
            {[...scores.values()].some(Boolean) && <button className="btn-link" aria-pressed={weakFirst} onClick={() => setWeakFirst(!weakFirst)}>{weakFirst ? "In the usual order" : "Weakest first"}</button>}
          </div>
          <ul className="request-list" aria-label="Questions">{items.map((entry) => <li key={entry.id} data-request={entry.id} className={entry.id === item?.id ? "is-on" : undefined}>
            <button type="button" aria-current={entry.id === item?.id ? "true" : undefined} tabIndex={entry.id === item?.id ? 0 : -1} onClick={() => setQuestionId(entry.id)}>{entry.title}{entry.card?.kind === "gap" && <small>A gap they may ask about</small>}</button>
          </li>)}</ul>
        </div>}>
          {item ? <article className="paper iv-answer" data-line={item.id} aria-live="polite">
            <h2>{item.title}</h2>
            {item.id === POINTS ? <KeyPoints points={keyPoints} stories={files.stories} />
              : item.id === ASK ? <ul className="answer-say">{asks.map((entry) => <li key={entry.id}>{entry.question}</li>)}</ul>
              : card && <CardFields card={card} stories={files.stories} nextTime={scores.get(card.id)?.nextTime ?? null} />}
            <footer className="iv-step">
              <button className="btn-quiet btn-small" disabled={place === 0} onClick={() => setQuestionId(items[place - 1]!.id)}>Previous</button>
              <button className="btn-quiet btn-small" disabled={place === items.length - 1} onClick={() => setQuestionId(items[place + 1]!.id)}>Next</button>
              {card && <button className="btn-link" onClick={() => setLiveIndex(liveCards.indexOf(card))}>Open in live mode</button>}
              {card && FEATURES.mockInterview && <button className="btn-link" onClick={() => startMock(card.question)}>Practice this one</button>}
            </footer>
          </article> : <EmptyLine>Nothing matches “{query}”.</EmptyLine>}
        </TwoTexts>)}

      {shown === "mock" && FEATURES.mockInterview && <MockInterviewView key={round.id} jobs={[job]} fixed={{ jobId: job.id }} defaultRoundId={round.id} practice={practice} onPracticeStarted={() => setPractice(null)} onToast={toast} onOpenFile={onOpenFile} />}
      {shown === "debrief" && <RoundDebrief job={job} round={round} debrief={data.debrief} onOpenFile={onOpenFile} />}
    </div>

    {liveIndex !== null && (liveIndex < 0 ? hasSheet : liveCards[liveIndex]) && <LiveMode cards={liveCards} index={liveIndex} stories={files.stories} reminder={reminders[0] ?? null} title={`${jobCompany(job)}: ${round.label}`} onIndex={setLiveIndex} onClose={() => setLiveIndex(null)}
      sheet={hasSheet ? <CallSheetView sheet={callSheet({ job, logistics: callData?.logistics ?? null, points: keyPoints.map((point) => { const { text, ids } = splitIds(point); return { text: text.replace(/[*_`]/g, ""), ids }; }), stories: files.stories, questions: cards.filter((entry) => entry.kind === "ask").map((entry) => entry.question) })}
        logistics={callData?.logistics ?? null} onSaved={(logistics) => setCallData((current) => current && { ...current, logistics })}
        onOpenResume={callData?.resume ? () => { setLiveIndex(null); onOpenFile(callData.resume!); } : undefined} /> : null} />}
  </section>;
}

/** Questions, prep and research belong to one job (lead-changes 12h); this says which. */
function WrittenFor({ job }: { job: JobFolderSummary }) {
  return <p className="muted written-for">Written for {[jobCompany(job), job.title].filter(Boolean).join(", ")}</p>;
}

/** The points to get across, large; under each the story that backs it, by its title. */
function KeyPoints({ points, stories }: { points: string[]; stories: Record<string, string> }) {
  return <ol className="answer-say">{points.map((point) => { const { text, ids } = splitIds(point); const titles = ids.map((id) => stories[id]).filter(Boolean); return <li key={point}>{text.replace(/[*_`]/g, "")}{titles.length > 0 && <small>{titles.join(", ")}</small>}</li>; })}</ol>;
}

/** The next step of a round in words: only facts the app has, its day and whether it is prepared. Null when its view is open. */
export function roundStep(step: InterviewStep, action: RoundAction, has: { today: string; cards: boolean; /** Null outside the round. */ view: RoundView | null; canPrepare: boolean; mock: boolean }): { sentence: string; label: string; act: "live" | "mock" | "prepare" | "debrief" } | null {
  // "Recruiter screen" says what it is; "Hiring manager" and "Panel" need the word.
  const label = step.label.toLowerCase();
  const name = /interview|screen|evaluation|call|onsite/.test(label) ? label : `${label} interview`;
  // "Fri Jan 8, in 14 days": only a real day is said; prep without a date says nothing about when.
  const day = roundDay(step.date);
  const when = day ? stepWhen(step, has.today) : null;
  if (action === "live" && has.cards) return { sentence: day === has.today ? `The ${name} is today` : `The ${name} is prepared`, label: "Start live mode", act: "live" };
  if ((action === "mock" || action === "live") && has.mock) return has.view === "mock" ? null : { sentence: when ? `Practice the ${name}: ${when}` : `Practice the ${name}`, label: "Practice out loud", act: "mock" };
  if (action === "prepare" && has.canPrepare) return { sentence: when ? `The ${name} is not prepared: ${when}` : `The ${name} is not prepared`, label: "Write likely questions", act: "prepare" };
  if (action === "debrief" && has.view !== "debrief") return { sentence: `No notes from the ${name} yet`, label: "Add your notes", act: "debrief" };
  return null;
}

/** A job with no round yet: a date, likely questions, or a mock, whichever the person wants first; none of them is needed for the others. */
function NoRound({ job, steps, onPrepare, onSaved, onOpenFile }: { job: JobFolderSummary; steps: InterviewStep[]; onPrepare?: (label: string | null) => void; onSaved: (overview: InterviewOverview | null, roundId: string) => void; onOpenFile: (path: string) => void }) {
  const [open, setOpen] = useState<"date" | "mock" | null>(null);
  const [mock, setMock] = useState<{ question: null } | null>(null);
  // Before an invite, preparing is offered, not urged (U207).
  const invited = ["interviewing", "offer"].includes(effectiveStatus(job)) || Boolean(job.tracker?.interviews?.length);
  return <section className="iv">
    {steps.length > 0 ? <EmptyLine>No prep for this job's interviews.</EmptyLine> : <div className="empty-line"><span>{invited ? "No likely questions yet." : "No interview yet."}</span>
      {onPrepare && <button className={invited ? "btn-primary" : "btn-quiet"} onClick={() => onPrepare(null)}>Write likely questions</button>}
      <button className="btn-quiet" aria-expanded={open === "date"} onClick={() => setOpen(open === "date" ? null : "date")}>Add a date</button>
      {FEATURES.mockInterview && <button className="btn-quiet" onClick={() => { setMock({ question: null }); setOpen("mock"); }}>Practice out loud</button>}
      {invited && FEATURES.contentRefresh && <button className="btn-quiet" onClick={() => void addJobRecordings(job.id).catch((caught) => toast(messageOf(caught, "Couldn't add those files.")))}>Add a recording</button>}
    </div>}
    {open === "date" && <NextRound jobId={job.id} rounds={addableRounds(steps)} onSaved={onSaved} onClose={() => setOpen(null)} />}
    {/* A mock works before any prep (#268): the interviewer writes its own questions for the stage you pick. */}
    {open === "mock" && <MockInterviewView jobs={[job]} fixed={{ jobId: job.id }} practice={mock} onPracticeStarted={() => setMock(null)} onToast={toast} onOpenFile={onOpenFile} />}
    <JobDebriefs job={job} round={null} onOpenFile={onOpenFile} />
  </section>;
}

/** After the real interview (#268): notes or a recording for this round, saved as a recording named for it. */
function RoundDebrief({ job, round, debrief, onOpenFile }: { job: JobFolderSummary; round: InterviewRound; debrief: DebriefAnalysis | null; onOpenFile: (path: string) => void }) {
  const [text, setText] = useUiState(`round:${job.id}:${round.id}:debrief-text`, "");
  useCloseWarning(Boolean(text.trim()));
  const [problem, setProblem] = useState("");
  const words = wordCount(text);
  const short = words < SHORT_RECORDING_WORDS;
  async function addNotes() {
    setProblem("");
    try { await window.sensei.content.importRecordingText(text, "interview", job.id, round.id); toast(short ? "Notes saved." : "Notes saved. Agy reads them next."); setText(""); }
    catch (reason) { setProblem(errorText(reason)); }
  }
  async function addFiles() {
    setProblem("");
    try { await addJobRecordings(job.id); }
    catch (reason) { setProblem(errorText(reason)); }
  }
  return <section className="iv-debrief" aria-label="Debrief this round">
    {debrief && <DebriefPanels jobId={job.id} roundId={round.id} debrief={debrief} />}
    <textarea className="debrief-paste" rows={6} value={text} onChange={(event) => setText(event.target.value)} placeholder={`Notes or a transcript from the ${round.label.toLowerCase()}`} aria-label="Debrief notes" />
    <div className="line-choices">
      <button className="btn-primary" disabled={!text.trim()} onClick={() => void addNotes()}>Save notes</button>
      <button className="btn-quiet" onClick={() => void addFiles()}>Add a recording</button>
      {text.trim().length >= 20 && short && <span className="muted">{plural(words, "word")}: kept for you. Agy reads notes of {SHORT_RECORDING_WORDS} words or more.</span>}
    </div>
    {problem && <Problem>{problem}</Problem>}
    <JobDebriefs job={job} round={round} onOpenFile={onOpenFile} />
  </section>;
}
