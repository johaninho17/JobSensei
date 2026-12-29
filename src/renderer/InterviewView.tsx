// One interview round of a job: one question at a time with the list beside it, prep, research, mock, debrief, live mode.
// Content comes from the round's files (prep.md, question_bank.md, research) and profile/story_bank.md.
import { useCloseWarning } from "./unsaved";
import { jobCompany, jobLabel } from "../shared/job-company";
import { callSheet, recruiterCall, resumeFile, type CallSheet } from "../shared/call-sheet";
import { readLogistics } from "../shared/profile-fields";
import { effectiveStatus, isArchived } from "../shared/tracker";
import { localDay } from "../shared/dates";
import { addableRounds, canAddToCalendar, interviewSteps, interviewsOpen, openingStep, roundAction, roundDay, stepWhen, type InterviewStep } from "../shared/interview-progress";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { FileTreeNode, InterviewLogistics, InterviewOverview, InterviewRound, JobFolderSummary } from "../shared/schemas";
import { cardsFromBank, listItems, markdownSections, parseInterviewCards, splitIds, stepId, storyTitles, type CardKind, type InterviewCard, readableNotes } from "./interview-cards";
import { DebriefPanels, PrepPanels, ResearchPanels } from "./InterviewDocs";
import type { DebriefAnalysis, InterviewDocData } from "../shared/interview-docs";
import { markdownHtml } from "./markdown";
import { Panel, PropertyList, ViewSwitch } from "./Templates";
import { SHORT_RECORDING_WORDS, wordCount } from "../shared/recordings";
import { singleKeysOn } from "./single-keys";
import { useUiState, writeSession } from "./ui-state";
import { MockInterviewView } from "./MockInterviewView";
import { openSettingsAt, plural, toast } from "./app-shared";
import { cardScores, type MockReview } from "../shared/mock-review";
import { RecordingStatus, useDebriefReviews, type DebriefReviewMap } from "./DebriefReview";

/** A round's tabs (#268): research is the job's, shown once from the header; files sit in a small menu. */
type RoundView = "prep" | "research" | "questions" | "mock" | "debrief";
/** A job's round tab, kept for the session (#452). Another page opens a tab by writing it before it opens the round. */
export function openRoundView(jobId: string, view: RoundView): void { writeSession(`job:${jobId}:round-view`, view); }
/** Question rail groups, in the order the bank lists them. */
const RAIL_GROUPS: Array<{ kind: CardKind; label: string }> = [
  { kind: "question", label: "Questions" },
  { kind: "gap", label: "Gaps" },
  { kind: "followup", label: "Follow-ups" },
  { kind: "ask", label: "Ask them" },
];
const LIVE_TARGET_SECONDS = 90;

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
function NextRound({ jobId, rounds, onPrepare, onSaved, onClose }: { jobId: string; rounds: Array<{ id: string; label: string }>; onPrepare: (label: string | null) => void; onSaved: (overview: InterviewOverview | null, roundId: string) => void; onClose: () => void }) {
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
    <button type="button" className="btn-quiet" onClick={() => onPrepare(rounds.find((item) => item.id === round)?.label ?? null)}>Prepare with Agy</button>
    {problem && <p className="inline-error" role="alert">{problem}</p>}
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
    {problem && <p className="inline-error" role="alert">{problem}</p>}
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
  // Kept per job for the session; another page can open a round on a given tab (openRoundView).
  const [view, setView] = useUiState<RoundView>(`job:${job.id}:round-view`, "questions");
  /** The same files as data (#307), when their Markdown is the app's own; the page draws these first. */
  const [data, setData] = useState<InterviewDocData>(NO_DOC_DATA);
  /** "Check again" on research that failed its check (#553): runs the round's check, then reloads. */
  const [checking, setChecking] = useState(false);
  /** This round's mock reviews (#269): each card shows its latest mock score. */
  const [roundReviews, setRoundReviews] = useState<Array<Pick<MockReview, "reviewedAt" | "answers">>>([]);
  const [weakFirst, setWeakFirst] = useState(false);
  const [practice, setPractice] = useState<string | null>(null);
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
  const listRef = useRef<HTMLElement>(null);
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
    const roundWords = ROUND_WORDS.find(([roundPattern]) => roundPattern.test(`${round.id} ${round.label}`))?.[1] ?? null;
    const load = () => void Promise.all([window.sensei.mock.list(), window.sensei.mock.reviews(), FEATURES.contentRefresh ? window.sensei.content.recordings() : Promise.resolve({ recordings: [] as Array<{ path: string; jobId: string | null }> }), FEATURES.contentRefresh ? window.sensei.content.debriefReviews() : Promise.resolve({} as DebriefReviewMap)]).then(([mocks, reviews, scan, debriefs]) => {
      const mockReviews = mocks.filter((mock) => mock.session.jobId === job.id && mock.session.roundId === round.id).flatMap((mock) => reviews[mock.file]?.review ? [reviews[mock.file]!.review!] : []);
      const realReviews = scan.recordings.filter((recording) => recording.jobId === job.id && Boolean(roundWords?.test(recording.path.split("/").pop() ?? ""))).flatMap((recording) => debriefs[recording.path]?.review?.answers.length ? [debriefs[recording.path]!.review!] : []);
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
  const card = visible.find((candidate) => candidate.id === questionId) ?? visible[0] ?? null;

  // A recruiter round with prep opens on the call sheet (#643); every other round on its first question.
  const hasSheet = Boolean(round && recruiterCall(round) && (files.prep || data.prep || round.artifactPaths.prep));
  const firstLive = hasSheet ? -1 : 0;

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
    if (!move || !card) return;
    event.preventDefault();
    const next = stepId(visible.map((candidate) => candidate.id), card.id, move);
    setQuestionId(next);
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

  if (loading) return <p className="iv-empty">Reading interview rounds…</p>;
  const jobRef = `(job: ${job.id})`;
  const named = jobLabel(job, " ");
  if (!round) {
    // The same rule as the progress strip's Interview step (U207): before an invite, preparing is offered, not urged.
    const invited = ["interviewing", "offer"].includes(effectiveStatus(job)) || Boolean(job.tracker?.interviews?.length);
    return <section className="iv-empty-state">
      {/* One line and its actions (#223, #324); the mock form opens on demand. What preparing writes is in Docs. */}
      {steps.length > 0 ? <p className="iv-empty">No prep for this job's interviews.</p> : <div className="empty-line"><span>{invited ? "No interview rounds yet." : "No interview rounds yet. Prepare once you're invited."}</span>
        {onInsertPrompt && <button className={invited ? "btn-primary" : "btn-quiet"} onClick={() => onInsertPrompt(`Prepare ${named} recruiter interview ${jobRef}`.replace(/\s+/g, " "), "Prepare recruiter interview")}>Prepare recruiter round</button>}
        {FEATURES.mockInterview && <button className="btn-quiet" aria-expanded={mockOpen} onClick={() => setMockOpen(!mockOpen)}>{mockOpen ? "Hide mock" : "Practice a mock"}</button>}
      </div>}
      {/* A mock works before any prep (#268): the interviewer writes its own questions for the stage you pick. */}
      {FEATURES.mockInterview && mockOpen && <MockInterviewView jobs={[job]} fixed={{ jobId: job.id }} onToast={toast} onOpenFile={onOpenFile} />}
      <JobDebriefs job={job} round={null} onOpenFile={onOpenFile} />
    </section>;
  }
  const meta = [round.interviewer, round.format].filter(Boolean).join(", ");
  const artifacts: Array<[string, string | null]> = [["Prep notes", round.artifactPaths.prep], ["Question bank", round.artifactPaths.questionBank], ["Company research", round.artifactPaths.research], ["Job description", `jobs/${job.id}/original_jd.md`], ["Challenge brief", round.artifactPaths.challengeBrief], ["Practice labs", round.artifactPaths.practiceLabs], ["Debrief", round.artifactPaths.debriefAnalysis]];
  const roundFiles = artifacts.filter((entry): entry is [string, string] => Boolean(entry[1]));
  const checklist: Array<[string, boolean]> = [["Question bank written", Boolean(round.artifactPaths.questionBank)], ["Prep notes written", Boolean(round.artifactPaths.prep)], ["Company research", Boolean(round.artifactPaths.research)], ["Key points chosen", keyPoints.length > 0], ["Debrief after the call", Boolean(round.artifactPaths.debriefAnalysis) || round.status === "debriefed"]];
  const prompt = (text: string, label: string) => onInsertPrompt?.(text.replace(/\s+/g, " "), label);
  const prepareRound = () => prompt(`Prepare ${named} ${round.label} interview ${jobRef}`, `Prepare ${round.label.toLowerCase()}`);
  const hasPrep = Boolean(files.prep || data.prep || round.artifactPaths.prep);
  const hasResearch = Boolean(files.research || data.research || data.researchProblems.length || round.artifactPaths.research);
  // A tab shows only when there is something in it; one that is gone falls back to the questions, or to the prep of a
  // round that was prepared without questions, such as a technical challenge.
  const prepOnly = hasPrep && !filesLoading && !cards.length && !round.artifactPaths.questionBank;
  const shown: RoundView = prepOnly && view === "questions" ? "prep" : (view === "prep" && !hasPrep) || (view === "research" && !hasResearch) || (view === "mock" && !FEATURES.mockInterview) ? (prepOnly ? "prep" : "questions") : view;
  const planned = round.status === "planned" && !cards.length;
  // One main button (#587). The page it opens has its own, so it steps aside there.
  const main = roundAction(step!, FEATURES.mockInterview, today);
  const liveTitle = "For a real call: your cue cards, one question at a time. Shortcut: L";
  const live = (primary: boolean) => <button key="live" className={primary ? "btn-primary" : "btn-quiet"} disabled={!liveCards.length} title={liveTitle} onClick={() => setLiveIndex(firstLive)}>Start live mode</button>;
  const mock = (primary: boolean) => FEATURES.mockInterview && shown !== "mock" && <button key="mock" className={primary ? "btn-primary" : "btn-quiet"} onClick={() => setView("mock")}>Mock interview</button>;
  const buttons = <span className="round-actions" role="group" aria-label="This round">
    {main === "live" ? liveCards.length ? <>{mock(false)}{live(true)}</> : mock(true)
      : main === "prepare" ? <>{mock(false)}{onInsertPrompt && <button className="btn-primary" onClick={prepareRound}>Prepare with Agy</button>}</>
      : main === "debrief" ? <>{cards.length > 0 && live(false)}{shown !== "debrief" && <button className="btn-primary" onClick={() => setView("debrief")}>Debrief</button>}</>
      : <>{cards.length > 0 && live(false)}{main === "mock" && mock(true)}</>}
  </span>;
  const groups = weakFirst ? [{ label: "Weak first", items: visible }] : RAIL_GROUPS.map((group) => ({ label: group.label, items: visible.filter((candidate) => candidate.kind === group.kind) })).filter((group) => group.items.length > 0);
  const place = card ? visible.indexOf(card) : -1;

  return <section className={`iv ${standalone ? "is-standalone" : ""}`}>
    {actionSlot && createPortal(buttons, actionSlot)}
    {(standalone || !actionSlot) && <div className="round-top">{standalone && <RoundLine steps={steps} currentId={round.id} onSelect={selectRound} />}{buttons}</div>}
    <div className="round-row">
      <ViewSwitch<RoundView> label="This round" value={shown} onChange={setView} views={[
        ...(prepOnly ? [] : [{ id: "questions" as const, label: "Round questions", count: cards.length || null }]),
        ...(hasPrep ? [{ id: "prep" as const, label: "Prep" }] : []),
        ...(hasResearch ? [{ id: "research" as const, label: "Research" }] : []),
        ...(FEATURES.mockInterview ? [{ id: "mock" as const, label: "Mock interview" }] : []),
        { id: "debrief", label: "Debrief" },
      ]} />
      <div className="round-row-end">
        {meta && <span className="round-meta">{meta}</span>}
        {step!.state !== "done" && !step!.over && <RoundDate key={round.id} jobId={job.id} step={step!} today={today} onSaved={keepOverview} />}
        <details className="iv-files-menu"><summary className="btn-quiet" aria-label="More for this round">⋯</summary><div className="menu" role="menu" onClick={(event) => (event.currentTarget.parentElement as HTMLDetailsElement).removeAttribute("open")}>
          {onInsertPrompt && !planned && <button role="menuitem" className="menu-item" onClick={() => prompt(`Refresh ${named} ${round.label} interview prep with current research ${jobRef}`, "Update research")}>Update research</button>}
          {!standalone && !planned && <button role="menuitem" className="menu-item" onClick={() => void window.sensei.interviews.openWorkspaceWindow(job.id, round.id)}>Open in window</button>}
          {roundFiles.map(([label, path]) => <button key={label} role="menuitem" className="menu-item" onClick={() => onOpenFile(path)}>{label}</button>)}
        </div></details>
      </div>
    </div>

    <div className="round-body">
      {shown === "prep" && <div className="iv-prep">
        {keyPoints.length > 0 && <section className="panel">
          <h3>3 things to get across</h3>
          <ol className="iv-keystrip">{keyPoints.map((point) => { const { text, ids } = splitIds(point); return <li key={point} title={ids.join(", ") || undefined}>{text.replace(/[*_`]/g, "")}</li>; })}</ol>
        </section>}
        {reminders.length > 0 && <section className="panel"><h3>Before you start</h3><ul className="iv-reminders">{reminders.map((item) => <li key={item}>{item.replace(/[*_`]/g, "")}</li>)}</ul></section>}
        {data.prep ? <PrepPanels prep={data.prep} /> : otherPrep.map((section) => <section key={section.title} className="panel"><h3>{section.title}</h3><div className="iv-markdown" dangerouslySetInnerHTML={{ __html: markdownHtml(section.body, [], { readable: true }) }} /></section>)}
        <section className="panel"><h3>Ready for this round</h3><ul className="iv-checklist">{checklist.map(([label, done]) => <li key={label} className={done ? "is-done" : ""}><span aria-hidden="true">{done ? "✓" : "○"}</span>{label}<span className="sr-only">{done ? " (done)" : " (not yet)"}</span></li>)}</ul></section>
      </div>}

      {shown === "research" && !data.research && data.researchProblems.length > 0 && <div className="iv-pending iv-check-failed" role="status" title={data.researchProblems.join("\n")}>
        <p>The company research didn't pass its check, so it isn't shown.</p>
        <button className="btn-quiet" disabled={checking} onClick={() => void checkAgain()}>{checking ? "Checking…" : "Check again"}</button>
      </div>}
      {shown === "research" && (data.research ? <ResearchPanels jobId={job.id} research={data.research} /> : files.research ? <section className="iv-research" aria-label="Company research">
      {researchSections.length > 1 && <nav className="iv-research-index" aria-label="Research sections"><ol>{researchSections.map((section, index) => <li key={section.title}><a href={`#iv-research-${index}`} onClick={(event) => { event.preventDefault(); document.getElementById(`iv-research-${index}`)?.scrollIntoView({ block: "start" }); }}>{section.title}</a></li>)}</ol></nav>}
      <div className="iv-research-body">{researchSections.map((section, index) => <section key={section.title} id={`iv-research-${index}`} className="panel"><h3>{section.title}</h3><div className="iv-markdown" dangerouslySetInnerHTML={{ __html: markdownHtml(section.body, [], { readable: true }) }} /></section>)}</div>
      </section> : data.researchProblems.length ? null : <p className="iv-empty">No company research yet. Use Update research to ask Agy for it.</p>)}

      {pendingDocs.map((key) => <div key={key} className="iv-pending" role="status">
        <p><strong>Agy wrote a new version of the {PENDING_LABELS[key.split("/").pop() ?? ""] ?? key}.</strong> You had edited it by hand, so it wasn't replaced.</p>
        <div className="iv-pending-actions"><button className="btn-primary" onClick={() => void resolveDoc(key, "replace")}>Replace with the new version</button><button className="btn-link" onClick={() => void resolveDoc(key, "keep")}>Keep mine</button></div>
      </div>)}
      {shown === "questions" && (filesLoading ? <p className="iv-empty">Reading the question bank…</p>
        : planned ? <p className="iv-empty">{step!.over ? "This round was not prepared." : onInsertPrompt ? "Not prepared yet. Agy writes the questions, your talking points and what to land on." : "Not prepared yet."}</p>
        : !cards.length ? <div className="iv-empty-state"><h3>No question bank for this round</h3><p>{round.artifactPaths.questionBank ? "The question bank has no question headings this view can read." : "Ask Agy to prepare this round to get questions, talking points, and what to land on."}</p>{round.artifactPaths.questionBank && <button className="btn-quiet" onClick={() => onOpenFile(round.artifactPaths.questionBank!)}>Open question bank</button>}</div>
        : <div className="qa">
          <div className="qa-side panel">
            <div className="qa-tools">
              <label className="iv-search"><span className="sr-only">Search this round</span><input ref={searchRef} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search this round  /" /></label>
              {[...scores.values()].some(Boolean) && <button className="btn-link" aria-pressed={weakFirst} onClick={() => setWeakFirst(!weakFirst)}>{weakFirst ? "Bank order" : "Weak first"}</button>}
            </div>
            <nav className="qa-list" aria-label="Questions" ref={listRef} onKeyDown={onListKeyDown}>
              {groups.map((group) => <div key={group.label}><p>{group.label}</p>
                {group.items.map((item) => <button key={item.id} aria-current={item.id === card?.id ? "true" : undefined} tabIndex={item.id === card?.id ? 0 : -1} onClick={() => setQuestionId(item.id)}><span>{item.question}</span><MockScore score={scores.get(item.id)?.score ?? null} /></button>)}
              </div>)}
            </nav>
          </div>
          {card ? <article className="qa-answer panel">
            <div className="qa-step">
              <button className="btn-quiet" aria-label="Previous question" disabled={place === 0} onClick={() => setQuestionId(visible[place - 1]!.id)}>‹</button>
              <span className="tabular">{place + 1} of {visible.length}</span>
              <button className="btn-quiet" aria-label="Next question" disabled={place === visible.length - 1} onClick={() => setQuestionId(visible[place + 1]!.id)}>›</button>
            </div>
            <div aria-live="polite">
              {card.kind !== "question" && <p className="qa-kind">{KIND_LABEL[card.kind]}</p>}
              <h2>{card.question} <MockScore score={scores.get(card.id)?.score ?? null} /></h2>
              <CardFields card={card} stories={files.stories} nextTime={scores.get(card.id)?.nextTime ?? null} />
            </div>
            <div className="qa-actions"><button className="btn-link" onClick={() => setLiveIndex(liveCards.indexOf(card))}>Open in live mode</button>{FEATURES.mockInterview && card.kind !== "ask" && <button className="btn-link" onClick={() => { setPractice(card.question); setView("mock"); }}>Practice this one (mock)</button>}</div>
          </article> : <p className="iv-empty">Nothing matches “{query}”.</p>}
        </div>)}

      {shown === "mock" && FEATURES.mockInterview && <MockInterviewView key={round.id} jobs={[job]} fixed={{ jobId: job.id }} defaultRoundId={round.id} practice={practice} onPracticeStarted={() => setPractice(null)} onToast={toast} onOpenFile={onOpenFile} />}
      {shown === "debrief" && <RoundDebrief job={job} round={round} debrief={data.debrief} onOpenFile={onOpenFile} />}
    </div>

    {liveIndex !== null && (liveIndex < 0 ? hasSheet : liveCards[liveIndex]) && <LiveMode cards={liveCards} index={liveIndex} stories={files.stories} reminder={reminders[0] ?? null} title={`${jobCompany(job)}: ${round.label}`} onIndex={setLiveIndex} onClose={() => setLiveIndex(null)}
      sheet={hasSheet ? <CallSheetView sheet={callSheet({ job, logistics: callData?.logistics ?? null, points: keyPoints.map((point) => { const { text, ids } = splitIds(point); return { text: text.replace(/[*_`]/g, ""), ids }; }), stories: files.stories, questions: cards.filter((item) => item.kind === "ask").map((item) => item.question) })}
        // The interview window has no Settings page, so it offers no way there.
        onAdd={standalone ? undefined : () => { setLiveIndex(null); openSettingsAt("interview"); }}
        onOpenResume={callData?.resume ? () => { setLiveIndex(null); onOpenFile(callData.resume!); } : undefined} /> : null} />}
  </section>;
}

const KIND_LABEL: Record<CardKind, string> = { question: "Question", gap: "Gap", followup: "Follow-up", ask: "Ask them" };

/** Proof or closest experience in plain words; the story title and IDs go in the tooltip. */
function ProofText({ value, stories }: { value: string; stories: Record<string, string> }) {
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
      {card.followUp && <><dt>They may ask</dt><dd>{followQuestion}{followCue && <strong> → {followCue}</strong>}</dd></>}
      {card.careful && <><dt>Careful</dt><dd className="is-careful">{card.careful}</dd></>}
      {nextTime && <><dt>Next time</dt><dd>{nextTime}</dd></>}
      {showWhy && <><dt>Why they ask</dt><dd>{card.why}</dd></>}
      {showNotes && <><dt>Notes</dt><dd className="iv-markdown" dangerouslySetInnerHTML={{ __html: markdownHtml(notes, [], { readable: true }) }} /></>}
    </dl>}
  </div>;
}

function MockScore({ score }: { score: number | null }) {
  return score === null ? null : <span className={`mock-score ${score >= 4 ? "is-good" : score >= 3 ? "is-mid" : "is-low"}`} title="Your latest score for this question, from a mock or a reviewed real interview">{score.toFixed(1)}</span>;
}

const listWords = (items: string[]) => new Intl.ListFormat("en", { type: "disjunction" }).format(items);

/** What to have in front of you when a recruiter calls (#643): one screen, no timer, no script. */
function CallSheetView({ sheet, onAdd, onOpenResume }: { sheet: CallSheet; onAdd?: () => void; onOpenResume?: () => void }) {
  const [heading, ...facts] = [sheet.role, sheet.company, sheet.place, sheet.postedPay && `Posted pay ${sheet.postedPay}`].filter((fact): fact is string => Boolean(fact));
  return <div className="call-sheet">
    <header className="call-head">
      <div><h2>{heading}</h2><p>{facts.join(" · ")}</p></div>
      {onOpenResume && <button className="btn-quiet" onClick={onOpenResume}>Open resume</button>}
    </header>
    {(sheet.answers.length > 0 || (onAdd && sheet.missing.length > 0)) && <Panel title="If they ask">
      {sheet.answers.length > 0 && <PropertyList rows={sheet.answers} />}
      {onAdd && sheet.missing.length > 0 && <div className="call-missing"><span className="muted">No answer saved for {listWords(sheet.missing.map((label) => label.toLowerCase()))}.</span> <button className="btn-quiet btn-small" onClick={onAdd}>Add answers</button></div>}
    </Panel>}
    {sheet.points.length > 0 && <Panel title="Get across"><ol>{sheet.points.map((point) => <li key={point.text}>{point.text}{point.stories.length > 0 && <span className="muted"> · {point.stories.join(", ")}</span>}</li>)}</ol></Panel>}
    {sheet.questions.length > 0 && <Panel title="Ask"><ul>{sheet.questions.map((question) => <li key={question}>{question}</li>)}</ul></Panel>}
  </div>;
}

function LiveMode({ cards, index, stories, reminder, title, sheet, onIndex, onClose }: { cards: InterviewCard[]; index: number; stories: Record<string, string>; reminder: string | null; title: string; /** The screen before question 1, at index -1. */ sheet: ReactNode; onIndex: (index: number) => void; onClose: () => void }) {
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
        <span className={`live-timer ${over ? "is-over" : ""}`} aria-live="off" title={`Aim for under ${LIVE_TARGET_SECONDS} seconds. R resets.`}>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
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
      <button className="btn-primary" disabled={index === cards.length - 1} onClick={() => onIndex(index + 1)}>Next</button>
    </footer>
  </div>;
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
    try { await window.sensei.content.importRecordingText(text, "interview", job.id, round.id); toast(short ? "Debrief saved." : "Debrief saved. Agy reads it next."); setText(""); }
    catch (reason) { setProblem(errorText(reason)); }
  }
  async function addFiles() {
    setProblem("");
    try { const result = await window.sensei.content.addRecordings("interview", job.id); if (result.added.length) toast(`Added ${result.added.length} file${result.added.length === 1 ? "" : "s"}.`); }
    catch (reason) { setProblem(errorText(reason)); }
  }
  return <section className="iv-debrief" aria-label="Debrief this round">
    {debrief ? <DebriefPanels jobId={job.id} roundId={round.id} debrief={debrief} /> : ["completed", "debriefed"].includes(round.status) && <p className="muted">{round.status === "debriefed" ? "This round is debriefed." : "This round is done."}</p>}
    <textarea className="debrief-paste" rows={6} value={text} onChange={(event) => setText(event.target.value)} placeholder={`Notes or a transcript from the ${round.label.toLowerCase()}`} aria-label="Debrief notes" />
    <div className="context-add-actions">
      <button className="btn-primary" disabled={!text.trim()} onClick={() => void addNotes()}>Save debrief</button>
      <button className="btn-quiet" onClick={() => void addFiles()}>Add a recording</button>
      {text.trim().length >= 20 && short && <span className="muted">{plural(words, "word")}: kept for you. Agy reads notes of {SHORT_RECORDING_WORDS} words or more.</span>}
    </div>
    {problem && <p className="inline-error" role="alert">{problem}</p>}
    <JobDebriefs job={job} round={round} onOpenFile={onOpenFile} />
  </section>;
}

/** Words in a debrief's file name that say which round it was. */
const ROUND_WORDS: Array<[RegExp, RegExp]> = [
  [/recruit|screen/i, /recruit|screen|phone/i],
  [/hiring|manager/i, /hiring|manager|\bhm\b/i],
  [/practical|technical|challenge|case/i, /practical|technical|tech|challenge|case|assessment/i],
  [/final|panel|onsite/i, /final|panel|onsite|on-site/i],
];

/** Whether a recording's name says it was this round. */
export function isOfRound(path: string, round: Pick<InterviewRound, "id" | "label"> | null): boolean {
  const words = round && ROUND_WORDS.find(([pattern]) => pattern.test(`${round.id} ${round.label}`))?.[1];
  return Boolean(words && words.test(path.split("/").pop() ?? ""));
}

/**
 * This job's debriefs (#282): recordings the scan links to the job by file name, this round's first, each opening in
 * the app's viewer. Practice mocks are listed on the Mock tab, not here.
 */
export function JobDebriefs({ job, round, onOpenFile }: { job: JobFolderSummary; round: InterviewRound | null; onOpenFile: (path: string) => void }) {
  const [paths, setPaths] = useState<string[] | null>(null);
  const reviews = useDebriefReviews();
  useEffect(() => {
    let cancelled = false;
    void window.sensei.content.recordings().then(({ recordings }) => {
      if (!cancelled) setPaths(recordings.filter((recording) => recording.jobId === job.id && !/(^|\/)(mocks?\/|mock-)/.test(recording.path)).map((recording) => recording.path));
    }).catch(() => { if (!cancelled) setPaths([]); });
    return () => { cancelled = true; };
  }, [job.id]);
  if (!paths?.length) return null;
  const thisRound = (path: string) => isOfRound(path, round);
  const sorted = [...paths].sort((a, b) => Number(thisRound(b)) - Number(thisRound(a)) || b.localeCompare(a));
  return <section className="panel job-debriefs" aria-labelledby={`debriefs-${job.id}`}>
    <h3 id={`debriefs-${job.id}`}>Debriefs for this job</h3>
    <ul>{sorted.map((path) => <li key={path}><span className="job-debrief-name"><button className="btn-link" onClick={() => onOpenFile(path)}>{path.split("/").pop()}</button>{thisRound(path) && <span className="doc-state">This round</span>}</span><RecordingStatus path={path} entry={reviews[path]} /></li>)}</ul>
  </section>;
}
