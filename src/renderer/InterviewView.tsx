// One interview view for a job: round stepper, question cards, prep sidebar, and live mode.
// Content comes from the round's files (prep.md, question_bank.md, research) and profile/story_bank.md.
import { effectiveStatus } from "../shared/tracker";
import { roundDone } from "../shared/interview-progress";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { InterviewOverview, InterviewRound, JobFolderSummary } from "../shared/schemas";
import { cardsFromBank, listItems, markdownSections, moveOpen, openOnly, parseInterviewCards, splitIds, toggleCard, storyTitles, type CardKind, type InterviewCard } from "./interview-cards";
import { DebriefPanels, PrepPanels, ResearchPanels } from "./InterviewDocs";
import type { DebriefAnalysis, InterviewDocData } from "../shared/interview-docs";
import { markdownHtml } from "./markdown";
import { SubTabPanel, SubTabs } from "./SubTabs";
import { useUiState, writeSession } from "./ui-state";
import { MockInterviewView } from "./MockInterviewView";
import { toast } from "./app-shared";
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
const STATUS_LABEL: Record<InterviewRound["status"], string> = { planned: "Not prepared", prep_ready: "Prep ready", completed: "Done", debriefed: "Debriefed" };
const LIVE_TARGET_SECONDS = 90;

async function readText(relativePath: string | null): Promise<string> {
  if (!relativePath) return "";
  try { return (await window.sensei.files.preview(relativePath)).content ?? ""; } catch { return ""; }
}

/** What each file waiting for Replace / Keep mine is called on the round page. */
const NO_DOC_DATA: InterviewDocData = { prep: null, research: null, bank: null, debrief: null, researchProblems: [] };
const PENDING_LABELS: Record<string, string> = { "question_bank.md": "questions", "prep.md": "prep notes", "company_research.md": "company research" };

export function InterviewView({ job, overview, loading, initialRoundId, standalone = false, onRoundChange, onOpenFile, onInsertPrompt }: {
  job: JobFolderSummary;
  overview: InterviewOverview | null;
  loading: boolean;
  initialRoundId?: string;
  standalone?: boolean;
  onRoundChange?: (roundId: string) => void;
  onOpenFile: (relativePath: string) => void;
  onInsertPrompt?: (text: string, label: string) => void;
}) {
  const rounds = overview?.rounds ?? [];
  const [mockOpen, setMockOpen] = useState(false);
  const [roundId, setRoundId] = useState(initialRoundId ?? overview?.currentRoundId ?? rounds[rounds.length - 1]?.id ?? "");
  const round = rounds.find((candidate) => candidate.id === roundId) ?? rounds.find((candidate) => candidate.id === overview?.currentRoundId) ?? rounds[rounds.length - 1] ?? null;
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
  const [open, setOpen] = useUiState<Set<string>>(`round:${job.id}:${round?.id ?? ""}:open`, () => new Set());
  const [liveIndex, setLiveIndex] = useState<number | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (initialRoundId) setRoundId(initialRoundId); }, [initialRoundId]);
  useEffect(() => {
    let cancelled = false;
    setFilesLoading(true);
    setOpen(new Set());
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

  function selectRound(nextId: string) {
    setRoundId(nextId);
    onRoundChange?.(nextId);
  }
  function jumpTo(id: string) {
    setQuery("");
    setOpen(openOnly(id));
    window.requestAnimationFrame(() => {
      const target = document.getElementById(`icard-${id}`);
      target?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      target?.querySelector<HTMLButtonElement>(".icard-toggle")?.focus({ preventScroll: true });
    });
  }
  function toggle(id: string) {
    setOpen((current) => toggleCard(current, id));
  }
  function onListKeyDown(event: ReactKeyboardEvent<HTMLOListElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "j" && event.key !== "k") return;
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>(".icard-toggle") ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    event.preventDefault();
    const target = buttons[Math.max(0, Math.min(buttons.length - 1, index + (event.key === "ArrowDown" || event.key === "j" ? 1 : -1)))];
    const targetId = target?.closest<HTMLElement>("[id^='icard-']")?.id.slice("icard-".length);
    if (targetId) setOpen((current) => moveOpen(current, targetId));
    target?.focus();
  }
  useEffect(() => {
    const shortcuts = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (liveIndex !== null || target?.matches("input, textarea, select, [contenteditable='true']")) return;
      if (event.key === "/") { event.preventDefault(); searchRef.current?.focus(); }
      if (event.key.toLowerCase() === "l" && !event.metaKey && !event.ctrlKey && liveCards.length) { event.preventDefault(); setLiveIndex(0); }
    };
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  }, [liveIndex, liveCards.length]);

  if (loading) return <p className="iv-empty">Reading interview rounds…</p>;
  const jobRef = `(job: ${job.id})`;
  const company = job.company ?? job.name;
  if (!round) {
    // The same rule as the progress strip's Interview step (U207): before an invite, preparing is offered, not urged.
    const invited = ["interviewing", "offer"].includes(effectiveStatus(job)) || Boolean(job.tracker?.interviews?.length);
    return <section className="iv-empty-state">
      {/* One line and its actions (#223, #324); the mock form opens on demand. What preparing writes is in Docs. */}
      <div className="empty-line"><span>{invited ? "No interview rounds yet." : "No interview rounds yet. Prepare once you're invited."}</span>
        {onInsertPrompt && <button className={invited ? "btn-primary" : "btn-quiet"} onClick={() => onInsertPrompt(`Prepare ${company} ${job.title ?? ""} recruiter interview ${jobRef}`.replace(/\s+/g, " "), "Prepare recruiter interview")}>Prepare recruiter round</button>}
        {FEATURES.mockInterview && <button className="btn-quiet" aria-expanded={mockOpen} onClick={() => setMockOpen(!mockOpen)}>{mockOpen ? "Hide mock" : "Practice a mock"}</button>}
      </div>
      {/* A mock works before any prep (#268): the interviewer writes its own questions for the stage you pick. */}
      {FEATURES.mockInterview && mockOpen && <MockInterviewView jobs={[job]} fixed={{ jobId: job.id }} onToast={toast} onOpenFile={onOpenFile} />}
      <JobDebriefs job={job} round={null} onOpenFile={onOpenFile} />
    </section>;
  }
  const meta = [round.interviewer, round.format, round.scheduledDate].filter(Boolean);
  const artifacts: Array<[string, string | null]> = [["Prep notes", round.artifactPaths.prep], ["Question bank", round.artifactPaths.questionBank], ["Company research", round.artifactPaths.research], ["Job description", `jobs/${job.id}/original_jd.md`], ["Challenge brief", round.artifactPaths.challengeBrief], ["Practice labs", round.artifactPaths.practiceLabs], ["Debrief", round.artifactPaths.debriefAnalysis]];
  const roundFiles = artifacts.filter((entry): entry is [string, string] => Boolean(entry[1]));
  const checklist: Array<[string, boolean]> = [["Question bank written", Boolean(round.artifactPaths.questionBank)], ["Prep notes written", Boolean(round.artifactPaths.prep)], ["Company research", Boolean(round.artifactPaths.research)], ["Key points chosen", keyPoints.length > 0], ["Debrief after the call", Boolean(round.artifactPaths.debriefAnalysis) || round.status === "debriefed"]];
  const numbers = new Map(cards.map((card, index) => [card.id, index + 1]));

  return <section className={`iv ${standalone ? "is-standalone" : ""}`}>
    <ol className="iv-stepper" aria-label="Interview rounds">
      {rounds.map((candidate, index) => <li key={candidate.id}>
        <button className={`iv-step is-${candidate.status} ${candidate.id === round.id ? "is-current" : ""}`} aria-current={candidate.id === round.id ? "step" : undefined} onClick={() => selectRound(candidate.id)}>
          <span className="iv-step-dot" aria-hidden="true">{roundDone(candidate, job.tracker?.interviews ?? []) ? "✓" : index + 1}</span>
          <span className="iv-step-text"><strong>{candidate.label}</strong><small>{roundDone(candidate, job.tracker?.interviews ?? []) && !["completed", "debriefed"].includes(candidate.status) ? "Interview done" : candidate.scheduledDate ?? STATUS_LABEL[candidate.status]}</small></span>
        </button>
      </li>)}
      {onInsertPrompt && <li><button className="iv-step is-add" onClick={() => onInsertPrompt(`Prepare ${company} ${job.title ?? ""} next interview round ${jobRef}`.replace(/\s+/g, " "), "Prepare next round")}><span className="iv-step-dot" aria-hidden="true">+</span><span className="iv-step-text"><strong>Next round</strong><small>Ask Agy to prepare it</small></span></button></li>}
    </ol>

    <header className="iv-head">
      <h2>{round.label}</h2>
      <p>{meta.length ? meta.join(", ") : STATUS_LABEL[round.status]}</p>
    </header>


    <SubTabs<RoundView>
      idPrefix="iv"
      label="Round sections"
      value={view}
      onChange={setView}
      tabs={[
        { id: "prep", label: "Prep", disabled: !files.prep && !data.prep },
        { id: "research", label: "Research", disabled: !files.research && !data.research && !data.researchProblems.length },
        { id: "questions", label: "Round questions", count: cards.length || null },
        ...(FEATURES.mockInterview ? [{ id: "mock" as const, label: "Mock interview" }] : []),
        { id: "debrief", label: "Debrief" },
      ]}
      actions={<>
        {roundFiles.length > 0 && <details className="iv-files-menu"><summary className="btn-quiet">Files</summary><div className="menu" role="menu">{roundFiles.map(([label, path]) => <button key={label} role="menuitem" className="menu-item" onClick={() => onOpenFile(path)}>{label}</button>)}</div></details>}
        {(view === "prep" || view === "research" || view === "questions") && <>{onInsertPrompt && <button className="btn-quiet" onClick={() => onInsertPrompt(`Refresh ${company} ${job.title ?? ""} ${round.label} interview prep with current research ${jobRef}`.replace(/\s+/g, " "), "Update research")}>Update research</button>}
        {!standalone && <button className="btn-quiet" onClick={() => void window.sensei.interviews.openWorkspaceWindow(job.id, round.id)}>Open in window</button>}
        <button className="btn-primary" disabled={!liveCards.length} onClick={() => setLiveIndex(0)} title="For a real call: your cue cards, one question at a time. Shortcut: L">Start live mode</button></>}
      </>}
    />

    <SubTabPanel idPrefix="iv" value={view}>
      {view === "prep" && <div className="iv-prep">
        {keyPoints.length > 0 && <section className="panel">
          <h3>3 things to get across</h3>
          <ol className="iv-keystrip">{keyPoints.map((point) => { const { text, ids } = splitIds(point); return <li key={point} title={ids.join(", ") || undefined}>{text.replace(/[*_`]/g, "")}</li>; })}</ol>
        </section>}
        {reminders.length > 0 && <section className="panel"><h3>Before you start</h3><ul className="iv-reminders">{reminders.map((item) => <li key={item}>{item.replace(/[*_`]/g, "")}</li>)}</ul></section>}
        {data.prep ? <PrepPanels prep={data.prep} /> : otherPrep.map((section) => <section key={section.title} className="panel"><h3>{section.title}</h3><div className="iv-markdown" dangerouslySetInnerHTML={{ __html: markdownHtml(section.body, [], { readable: true }) }} /></section>)}
        <section className="panel"><h3>Ready for this round</h3><ul className="iv-checklist">{checklist.map(([label, done]) => <li key={label} className={done ? "is-done" : ""}><span aria-hidden="true">{done ? "✓" : "○"}</span>{label}<span className="sr-only">{done ? " (done)" : " (not yet)"}</span></li>)}</ul></section>
      </div>}

      {view === "research" && !data.research && data.researchProblems.length > 0 && <div className="iv-pending iv-check-failed" role="status" title={data.researchProblems.join("\n")}>
        <p>The company research didn't pass its check, so it isn't shown.</p>
        <button className="btn-quiet" disabled={checking} onClick={() => void checkAgain()}>{checking ? "Checking…" : "Check again"}</button>
      </div>}
      {view === "research" && (data.research ? <ResearchPanels jobId={job.id} research={data.research} /> : files.research ? <section className="iv-research" aria-label="Company research">
      {researchSections.length > 1 && <nav className="iv-research-index" aria-label="Research sections"><ol>{researchSections.map((section, index) => <li key={section.title}><a href={`#iv-research-${index}`} onClick={(event) => { event.preventDefault(); document.getElementById(`iv-research-${index}`)?.scrollIntoView({ block: "start" }); }}>{section.title}</a></li>)}</ol></nav>}
      <div className="iv-research-body">{researchSections.map((section, index) => <section key={section.title} id={`iv-research-${index}`} className="panel"><h3>{section.title}</h3><div className="iv-markdown" dangerouslySetInnerHTML={{ __html: markdownHtml(section.body, [], { readable: true }) }} /></section>)}</div>
      </section> : data.researchProblems.length ? null : <p className="iv-empty">No company research yet. Use Update research to ask Agy for it.</p>)}

      {pendingDocs.map((key) => <div key={key} className="iv-pending" role="status">
        <p><strong>Agy wrote a new version of the {PENDING_LABELS[key.split("/").pop() ?? ""] ?? key}.</strong> You had edited it by hand, so it wasn't replaced.</p>
        <div className="iv-pending-actions"><button className="btn-primary" onClick={() => void resolveDoc(key, "replace")}>Replace with the new version</button><button className="btn-link" onClick={() => void resolveDoc(key, "keep")}>Keep mine</button></div>
      </div>)}
      {view === "questions" && (filesLoading ? <p className="iv-empty">Reading the question bank…</p>
        : !cards.length ? <div className="iv-empty-state"><h3>No question bank for this round</h3><p>{round.artifactPaths.questionBank ? "The question bank has no question headings this view can read." : "Ask Agy to prepare this round to get questions, talking points, and what to land on."}</p>{round.artifactPaths.questionBank && <button className="btn-quiet" onClick={() => onOpenFile(round.artifactPaths.questionBank!)}>Open question bank</button>}</div>
        : <div className="iv-qlayout">
          <nav className="iv-rail" aria-label="Jump to a question">
            {RAIL_GROUPS.map((group) => {
              const items = cards.filter((card) => card.kind === group.kind);
              return items.length ? <div key={group.kind} className="iv-rail-group">
                <p>{group.label}</p>
                <ol>{items.map((card) => <li key={card.id}><button className={open.has(card.id) ? "is-open" : ""} onClick={() => jumpTo(card.id)} title={card.question}><span className="iv-rail-num">{numbers.get(card.id)}</span><span className="iv-rail-q">{card.question}</span></button></li>)}</ol>
              </div> : null;
            })}
          </nav>
          <div className="iv-main">
            <div className="iv-toolbar">
              <label className="iv-search"><span className="sr-only">Search this round</span><input ref={searchRef} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search this round  /" /></label>
              {[...scores.values()].some(Boolean) && <button className="btn-link" aria-pressed={weakFirst} onClick={() => setWeakFirst(!weakFirst)}>{weakFirst ? "Bank order" : "Weak first"}</button>}
              <button className="btn-link" onClick={() => setOpen(open.size ? new Set() : new Set(visible.map((card) => card.id)))}>{open.size ? "Collapse all" : "Expand all"}</button>
            </div>
            <ol className="icard-list" ref={listRef} onKeyDown={onListKeyDown} aria-label="Interview questions">
              {visible.map((card) => <InterviewCardItem key={card.id} card={card} number={numbers.get(card.id) ?? 0} open={open.has(card.id)} stories={files.stories} score={scores.get(card.id)?.score ?? null} onToggle={() => toggle(card.id)} onLive={() => setLiveIndex(liveCards.indexOf(card))} onPractice={FEATURES.mockInterview ? () => { setPractice(card.question); setView("mock"); } : null} />)}
              {!visible.length && <li className="iv-empty">Nothing matches “{query}”.</li>}
            </ol>
            <p className="iv-hint">↑ ↓ to move between questions, Enter to open one, / to search, L for live mode.</p>
          </div>
        </div>)}

      {view === "mock" && FEATURES.mockInterview && <MockInterviewView key={round.id} jobs={[job]} fixed={{ jobId: job.id }} defaultRoundId={round.id} practice={practice} onPracticeStarted={() => setPractice(null)} onToast={toast} onOpenFile={onOpenFile} />}
      {view === "debrief" && <RoundDebrief job={job} round={round} debrief={data.debrief} onOpenFile={onOpenFile} />}
    </SubTabPanel>

    {liveIndex !== null && liveCards[liveIndex] && <LiveMode cards={liveCards} index={liveIndex} stories={files.stories} reminder={reminders[0] ?? null} title={`${company}: ${round.label}`} onIndex={setLiveIndex} onClose={() => setLiveIndex(null)} />}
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

function CardFields({ card, stories, large = false }: { card: InterviewCard; stories: Record<string, string>; large?: boolean }) {
  const [followQuestion, followCue] = (card.followUp ?? "").split(/\s*→\s*/);
  return <dl className={`icard-fields ${large ? "is-large" : ""}`}>
    {card.why && <div><dt>Why they ask</dt><dd>{card.why}</dd></div>}
    {card.gap && <div><dt>Requirement</dt><dd>{card.gap}</dd></div>}
    {card.cues.length > 0 && <div><dt>Say</dt><dd><ul className="say-list">{card.cues.map((cue) => <li key={cue}>{cue}</li>)}</ul></dd></div>}
    {card.approach.length > 0 && <div><dt>Your approach</dt><dd><ol className="step-list">{card.approach.map((step) => <li key={step}>{step}</li>)}</ol></dd></div>}
    {card.example && <div><dt>Proof</dt><dd><ProofText value={card.example} stories={stories} /></dd></div>}
    {card.closest && <div><dt>Closest real experience</dt><dd><ProofText value={card.closest} stories={stories} /></dd></div>}
    {card.ramp && <div><dt>Ramp plan</dt><dd>{card.ramp}</dd></div>}
    {card.landOn && <div className="is-land"><dt>Land on</dt><dd>{card.landOn}</dd></div>}
    {card.followUp && <div className="is-follow"><dt>They may ask next</dt><dd>{followQuestion}{followCue && <span className="icard-follow-cue"> → {followCue}</span>}</dd></div>}
    {card.careful && <div className="is-careful"><dt>Careful</dt><dd>{card.careful}</dd></div>}
    {card.notes && !large && <div><dt>Notes</dt><dd className="iv-markdown" dangerouslySetInnerHTML={{ __html: markdownHtml(card.notes, [], { readable: true }) }} /></div>}
  </dl>;
}

function InterviewCardItem({ card, number, open, stories, score, onToggle, onLive, onPractice }: { card: InterviewCard; number: number; open: boolean; stories: Record<string, string>; score: number | null; onToggle: () => void; onLive: () => void; onPractice: (() => void) | null }) {
  const hasDetail = Boolean(card.why || card.example || card.cues.length || card.approach.length || card.landOn || card.gap || card.notes || card.followUp);
  return <li className={`icard is-${card.kind} ${open ? "is-open" : ""}`} id={`icard-${card.id}`}>
    <button className="icard-toggle" aria-expanded={hasDetail ? open : undefined} onClick={hasDetail ? onToggle : undefined}>
      <span className="icard-num">{number}</span>
      <span className="icard-q">{card.question}</span>
      {card.kind !== "question" && <span className="icard-kind">{KIND_LABEL[card.kind]}</span>}
      {score !== null && <span className={`mock-score ${score >= 4 ? "is-good" : score >= 3 ? "is-mid" : "is-low"}`} title="Your latest score for this question, from a mock or a reviewed real interview">{score.toFixed(1)}</span>}
    </button>
    {!open && card.cues.length > 0 && <p className="icard-peek">{card.cues.join("  ·  ")}</p>}
    {open && <div className="icard-body"><CardFields card={card} stories={stories} /><div className="icard-actions"><button className="btn-link" onClick={onLive}>Practice in live mode</button>{onPractice && card.kind !== "ask" && <button className="btn-link" onClick={onPractice}>Practice this one (mock)</button>}</div></div>}
  </li>;
}

function LiveMode({ cards, index, stories, reminder, title, onIndex, onClose }: { cards: InterviewCard[]; index: number; stories: Record<string, string>; reminder: string | null; title: string; onIndex: (index: number) => void; onClose: () => void }) {
  const [seconds, setSeconds] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const card = cards[index]!;
  useEffect(() => { setSeconds(0); }, [index]);
  useEffect(() => { const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => opener?.focus?.();
  }, []);
  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") { event.preventDefault(); onClose(); }
    else if (event.key === "ArrowRight" || event.key === "ArrowDown" || event.key === " ") { event.preventDefault(); onIndex(Math.min(cards.length - 1, index + 1)); }
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") { event.preventDefault(); onIndex(Math.max(0, index - 1)); }
    else if (event.key.toLowerCase() === "r") setSeconds(0);
  }
  const over = seconds >= LIVE_TARGET_SECONDS;
  return <div className="live" role="dialog" aria-modal="true" aria-label={`Live mode, ${title}`} tabIndex={-1} ref={dialogRef} onKeyDown={onKeyDown}>
    <header className="live-head">
      <span>{title}</span>
      <span className="live-count">{index + 1} of {cards.length}</span>
      <span className={`live-timer ${over ? "is-over" : ""}`} aria-live="off" title={`Aim for under ${LIVE_TARGET_SECONDS} seconds. R resets.`}>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
      <button className="btn-quiet" onClick={onClose}>Exit</button>
    </header>
    <div className="live-card">
      <p className="live-kind">{KIND_LABEL[card.kind]}</p>
      <h2>{card.question}</h2>
      <CardFields card={card} stories={stories} large />
    </div>
    <footer className="live-foot">
      <button className="btn-quiet" disabled={index === 0} onClick={() => onIndex(index - 1)}>Previous</button>
      {reminder && <p className="live-reminder">{reminder}</p>}
      <button className="btn-primary" disabled={index === cards.length - 1} onClick={() => onIndex(index + 1)}>Next</button>
    </footer>
  </div>;
}

/** After the real interview (#268): notes or a recording for this round, saved as a recording named for it. */
function RoundDebrief({ job, round, debrief, onOpenFile }: { job: JobFolderSummary; round: InterviewRound; debrief: DebriefAnalysis | null; onOpenFile: (path: string) => void }) {
  const [text, setText] = useUiState(`round:${job.id}:${round.id}:debrief-text`, "");
  const [problem, setProblem] = useState("");
  const errorText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
  async function addNotes() {
    setProblem("");
    try { await window.sensei.content.importRecordingText(text, "interview", job.id, round.id); setText(""); toast("Debrief saved. The app reads it next and files what it adds."); }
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
  const roundWords = round ? ROUND_WORDS.find(([roundPattern]) => roundPattern.test(`${round.id} ${round.label}`))?.[1] ?? null : null;
  const thisRound = (path: string) => Boolean(roundWords?.test(path.split("/").pop() ?? ""));
  const sorted = [...paths].sort((a, b) => Number(thisRound(b)) - Number(thisRound(a)) || b.localeCompare(a));
  return <section className="panel job-debriefs" aria-labelledby={`debriefs-${job.id}`}>
    <h3 id={`debriefs-${job.id}`}>Debriefs for this job</h3>
    <ul>{sorted.map((path) => <li key={path}><span className="job-debrief-name"><button className="btn-link" onClick={() => onOpenFile(path)}>{path.split("/").pop()}</button>{thisRound(path) && <span className="doc-state">This round</span>}</span><RecordingStatus path={path} entry={reviews[path]} /></li>)}</ul>
  </section>;
}
