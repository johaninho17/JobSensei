// Interviews → Mock Interview (#257): pick a job and round, add instructions if you want, and talk with a Gemini
// interviewer. The call lives on this page (src/renderer/mock/live-call.ts); every ending saves the session to
// debrief/mocks, where Agy reviews it (#258) and "Learn from new recordings" reads its transcript.
import { useEffect, useRef, useState } from "react";
import type { JobFolderSummary } from "../shared/schemas";
import { GENERAL_JOB_ID, MOCK_MODEL, type MockSession, type MockTurn } from "../shared/mock-interview";
import { BANK_ROUND_STAGE } from "../shared/interview-bank";
import { answerScore, weakQuestions, type MockReview } from "../shared/mock-review";
import { LiveCall, MicSource, RecordedSource } from "./mock/live-call";
import { PageHead } from "./BentoPrimitives";
import { askConfirm } from "./confirm";
import { markdownHtml, sanitizeHtml } from "./markdown";
import { PrepFocus, PrepPanels, QuestionList, ResearchPanels } from "./InterviewDocs";
import { GeneralPrep } from "./GeneralPrep";
import { SubTabPanel, SubTabs } from "./SubTabs";

const errorText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}`;
const ENDED: Record<MockSession["endedBy"], string> = { gemini: "Completed", user: "Ended by you", time: "Time limit", quota: "Quota reached", error: "Connection failed" };

/** `fixed` embeds it in a round page (#268): that job and round only, no pickers, and only that round's past mocks. */
export function MockInterviewView({ jobs, onToast, onOpenFile, fixed, practice = null, onPracticeStarted, defaultRoundId }: { jobs: JobFolderSummary[]; onToast: (message: string) => void; onOpenFile: (path: string) => void; fixed?: { jobId: string; roundId?: string };
  /** A card's "Practice this one" (#269): starts a one-question mock as soon as the round is ready. */
  practice?: string | null; onPracticeStarted?: () => void;
  /** The round picked first in a job's Mock tab (#279); the round picker stays, so any round can be practiced. */
  defaultRoundId?: string }) {
  const [jobId, setJobId] = useState(fixed?.jobId ?? jobs[0]?.id ?? GENERAL_JOB_ID);
  /** A mock with no company (#359) names the role it practices; suggestions come from role memory and the profile. */
  const [role, setRole] = useState("");
  const [roleSuggestions, setRoleSuggestions] = useState<string[]>([]);
  const general = jobId === GENERAL_JOB_ID;
  const pickedGeneral = useRef(false);
  const [rounds, setRounds] = useState<Array<{ id: string; label: string; prepared: boolean }>>([]);
  const [roundId, setRoundId] = useState("");
  const [instructions, setInstructions] = useState("");
  const [phase, setPhase] = useState<"setup" | "connecting" | "live" | "saving">("setup");
  /** The page's tabs (#358): Practice (a mock) and General prep (the interview bank, for any interview). */
  const [tab, setTab] = useState<"practice" | "general">("practice");
  const [turns, setTurns] = useState<MockTurn[]>([]);
  const [draft, setDraft] = useState("");
  /** The mic level (0–1), so you can see the app hears you; Gemini's words for you arrive only after you pause. */
  const [level, setLevel] = useState(0);
  const [showCaptions, setShowCaptions] = useState(() => { try { return window.localStorage.getItem("sensei-mock-captions") !== "off"; } catch { return true; } });
  const [prepOpen, setPrepOpen] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [muted, setMuted] = useState(false);
  const [problem, setProblem] = useState("");
  const [mocks, setMocks] = useState<Array<{ file: string; session: MockSession }>>([]);
  const [reviews, setReviews] = useState<Awaited<ReturnType<typeof window.sensei.mock.reviews>>>({});
  const call = useRef<LiveCall | null>(null);
  const started = useRef<{ jobId: string; roundId: string; instructions: string; role?: string }>({ jobId: "", roundId: "", instructions: "" });
  const [weakFirst, setWeakFirst] = useState(false);
  /** The round a General prep Practice picked, kept when the round list reloads for "No company". */
  const pendingRound = useRef<string | null>(null);
  const captions = useRef<HTMLDivElement | null>(null);

  // The job list can arrive after the page opens: pick the first job then, and again if the picked one leaves the list.
  // "No company" stays only when picked; as a stand-in for an empty list it gives way to the first job.
  useEffect(() => { if (jobId === GENERAL_JOB_ID ? !pickedGeneral.current && jobs.length > 0 : !jobs.some((candidate) => candidate.id === jobId)) setJobId(fixed?.jobId ?? jobs[0]?.id ?? GENERAL_JOB_ID); }, [jobs.map((candidate) => candidate.id).join(","), fixed?.jobId]);
  useEffect(() => { if (fixed) return; void window.sensei.mock.roles().then((list) => { setRoleSuggestions(list); setRole((current) => current || list[0] || ""); }).catch(() => undefined); }, []);
  const loadMocks = () => {
    void window.sensei.mock.list().then(setMocks).catch(() => setMocks([]));
    void window.sensei.mock.reviews().then(setReviews).catch(() => setReviews({}));
  };
  useEffect(() => { loadMocks(); return window.sensei.mock.onChanged(loadMocks); }, []);
  useEffect(() => {
    setRounds([]);
    setRoundId("");
    if (!jobId) return;
    void window.sensei.mock.rounds(jobId).then((list) => { setRounds(list); const first = fixed?.roundId ?? pendingRound.current ?? defaultRoundId; pendingRound.current = null;
      setRoundId(first && list.some((entry) => entry.id === first) ? first : list[0]?.id ?? ""); }).catch(() => undefined);
  }, [jobId]);
  useEffect(() => {
    if (phase !== "live") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [phase]);
  useEffect(() => { captions.current?.scrollTo({ top: captions.current.scrollHeight }); }, [turns, draft]);
  useEffect(() => {
    if (!practice || phase !== "setup" || !roundId || !jobId) return;
    onPracticeStarted?.();
    void start({ jobId, roundId, instructions: practiceInstructions(practice) });
  }, [practice, roundId, jobId, phase]);
  // Leaving the page ends the call and still saves it.
  useEffect(() => () => call.current?.end(), []);

  const job = jobs.find((candidate) => candidate.id === jobId);
  // Questions answered weakly in earlier mocks for this job and round, for a mock that starts with them.
  const weak = weakQuestions(mocks.filter((mock) => mock.session.jobId === jobId && mock.session.roundId === roundId).flatMap((mock) => reviews[mock.file]?.review ? [reviews[mock.file]!.review!] : []));
  const scored = mocks.filter((mock) => mock.session.jobId === jobId && reviews[mock.file]?.review).map((mock) => reviews[mock.file]!.review!.score).reverse().slice(-6);
  const round = rounds.find((candidate) => candidate.id === roundId);

  async function removeMock(file: string) {
    if (!(await askConfirm({ title: "Delete this mock?", body: "It moves to the Trash with its review.", confirmLabel: "Move to Trash", danger: true }))) return;
    try { await window.sensei.mock.remove(file); onToast("Mock moved to the Trash."); loadMocks(); }
    catch (reason) { onToast(errorText(reason)); }
  }

  async function start(override?: { jobId: string; roundId: string; instructions: string; role?: string }) {
    const pick = override ?? { jobId, roundId, role: general ? role : undefined, instructions: [weakFirst && weak.length ? `Start with these questions the candidate answered weakly before, in this order, then continue normally: ${weak.map((question, index) => `${index + 1}. ${question}`).join(" ")}` : "", instructions].filter(Boolean).join("\n") };
    setProblem("");
    setTurns([]);
    try {
      const key = await window.sensei.mock.keyStatus();
      if (!key.usable) throw new Error("Add your Gemini API key in Settings → Interview first.");
      // Development only: a recorded answer stands in for the mic (main returns none in a packaged app).
      const recorded = await window.sensei.mock.devAudio().catch(() => null);
      if (!recorded && !(await window.sensei.mock.prepareMic())) throw new Error("JobSensei can't use the microphone. Allow it in System Settings → Privacy & Security → Microphone.");
      setPhase("connecting");
      const session = await window.sensei.mock.start(pick);
      started.current = pick;
      const onLevel = (value: number) => setLevel((current) => (Math.abs(current - value) > 0.02 ? value : current));
      const live = new LiveCall(recorded ? new RecordedSource(recorded, 8, onLevel) : new MicSource(onLevel), {
        onTurns: setTurns,
        onDraft: setDraft,
        onState: (state) => { if (state === "live") { setStartedAt(Date.now()); setPhase("live"); } },
        onEnd: (result) => void finish(result),
      });
      call.current = live;
      await live.begin(session);
    } catch (reason) {
      const text = errorText(reason);
      setProblem(/NotAllowedError|Permission denied/i.test(text) ? "The microphone is blocked. Allow JobSensei to use it in your system's privacy settings." : text);
      setPhase("setup");
    }
  }

  async function finish(result: { reason: MockSession["endedBy"]; turns: MockTurn[]; message: string | null; startedAt: string; endedAt: string }) {
    call.current = null;
    setDraft("");
    setLevel(0);
    setPhase("saving");
    if (result.message) setProblem(result.reason === "quota" ? "Gemini's free-tier limit was reached. What you said so far is saved." : `The call stopped: ${result.message}`);
    try {
      if (result.turns.some((turn) => turn.speaker === "candidate")) {
        await window.sensei.mock.save({
          schemaVersion: 1, jobId: started.current.jobId, company: jobs.find((candidate) => candidate.id === started.current.jobId)?.company ?? null,
          title: started.current.jobId === GENERAL_JOB_ID ? started.current.role?.trim() || null : jobs.find((candidate) => candidate.id === started.current.jobId)?.title ?? null,
          roundId: started.current.roundId, roundLabel: rounds.find((candidate) => candidate.id === started.current.roundId)?.label ?? started.current.roundId,
          model: MOCK_MODEL, instructions: started.current.instructions, startedAt: result.startedAt, endedAt: result.endedAt, endedBy: result.reason, message: result.message, turns: result.turns,
        });
        onToast("Mock saved.");
        loadMocks();
      }
    } catch (reason) {
      setProblem(`Couldn't save the mock: ${errorText(reason)}`);
    } finally {
      setPhase("setup");
    }
  }

  const shownMocks = fixed ? mocks.filter((mock) => mock.session.jobId === fixed.jobId && (!fixed.roundId || mock.session.roundId === fixed.roundId)) : mocks;
  return <section className={`${fixed ? "mock-embedded" : "jobs-home"} mock-page${prepOpen ? " has-prep" : ""}`}>
    {!fixed && <PageHead title="Mock interview" />}
    {!fixed && <SubTabs<"practice" | "general"> idPrefix="mockhome" label="Mock interview" value={tab} onChange={setTab} tabs={[{ id: "practice", label: "Practice" }, { id: "general", label: "General prep" }]} />}
    {!fixed && tab === "general" && phase === "setup" ? <SubTabPanel idPrefix="mockhome" value="general">
      <GeneralPrep onOpenFile={onOpenFile} onPractice={(question, bankRound) => { const id = BANK_ROUND_STAGE[bankRound]; pendingRound.current = id; pickedGeneral.current = true; setTab("practice"); setJobId(GENERAL_JOB_ID); setRoundId(id); void start({ jobId: GENERAL_JOB_ID, roundId: id, role, instructions: practiceInstructions(question) }); }} />
    </SubTabPanel> : <>
    {prepOpen && jobId && !general && roundId && <MockPrepPanel jobId={jobId} roundId={roundId} onClose={() => setPrepOpen(false)} />}
    {phase === "setup" || phase === "saving" ? <section className="context-block mock-setup" aria-label="Start a mock interview">
      {!jobs.length && fixed ? <p className="muted">Jobs you are interviewing for appear here.</p> : <>
        {!(fixed?.roundId) && <div className="mock-pickers">
          {!fixed && <label className="search-field"><span>Job</span><select value={jobId} onChange={(event) => { pickedGeneral.current = event.target.value === GENERAL_JOB_ID; setJobId(event.target.value); }}>
            {jobs.map((candidate) => <option key={candidate.id} value={candidate.id}>{[candidate.company, candidate.title].filter(Boolean).join(", ") || candidate.name}</option>)}
            <option value={GENERAL_JOB_ID}>No company (general)</option>
          </select></label>}
          {general && <label className="search-field"><span>Role</span><input value={role} list="mock-role-suggestions" onChange={(event) => setRole(event.target.value)} placeholder="e.g. Solutions engineer" />
            <datalist id="mock-role-suggestions">{roleSuggestions.map((name) => <option key={name} value={name} />)}</datalist></label>}
          <label className="search-field"><span>Round</span><select value={roundId} onChange={(event) => setRoundId(event.target.value)} disabled={!rounds.length}>
            {rounds.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.label}{candidate.prepared ? " · prep ready" : ""}</option>)}
          </select></label>
        </div>}
        {round && !round.prepared && <p className="muted mock-note">{general ? "No questions seen in this round yet: the interviewer writes its own." : "No question bank for this round yet: the interviewer writes its own questions."}</p>}
        <label className="search-field mock-instructions"><span>Your instructions (optional)</span>
          <textarea rows={3} value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="e.g. Push me on SQL. Be a tough interviewer." />
        </label>
        {weak.length > 0 && <label className="search-check mock-weak"><input type="checkbox" checked={weakFirst} onChange={(event) => setWeakFirst(event.target.checked)} />Start with my {weak.length} weakest answer{weak.length === 1 ? "" : "s"} from earlier mocks</label>}
        <div className="mock-actions">
          <button className="btn-primary" disabled={!jobId || !roundId || phase === "saving"} onClick={() => void start()}>{phase === "saving" ? "Saving…" : "Start mock"}</button>
          {!fixed && !general && <button className="btn-quiet" aria-pressed={prepOpen} disabled={!jobId || !roundId} onClick={() => setPrepOpen(!prepOpen)}>{prepOpen ? "Hide prep" : "Prep"}</button>}
        </div>
      </>}
      {problem && <p className="inline-error" role="alert">{problem}</p>}
    </section>
    : <section className="context-block mock-live" aria-label="Mock interview in progress">
      <div className="mock-live-head">
        <strong>{[general ? role || "General" : job?.company, round?.label].filter(Boolean).join(" · ")}</strong>
        {phase === "live" && <span className="mock-mic" role="status" aria-live="polite"><span className="mock-mic-bar" aria-hidden="true"><span style={{ transform: `scaleX(${muted ? 0 : Math.max(0.04, level)})` }} /></span>{muted ? "Muted" : level > 0.08 ? "Hearing you" : "Listening…"}</span>}
        <span className="mock-timer" aria-label="Elapsed time">{phase === "live" ? clock(now - startedAt) : "Connecting…"}</span>
        <button className="btn-quiet btn-small" aria-pressed={muted} disabled={phase !== "live"} onClick={() => { setMuted(!muted); call.current?.setMuted(!muted); }}>{muted ? "Unmute" : "Mute"}</button>
        <button className="btn-quiet btn-small" aria-pressed={showCaptions} onClick={() => { const next = !showCaptions; setShowCaptions(next); try { window.localStorage.setItem("sensei-mock-captions", next ? "on" : "off"); } catch { /* this session only */ } }}>{showCaptions ? "Hide captions" : "Captions"}</button>
        {!general && <button className="btn-quiet btn-small" aria-pressed={prepOpen} onClick={() => setPrepOpen(!prepOpen)}>{prepOpen ? "Hide prep" : "Prep"}</button>}
        <button className="btn-quiet btn-small" onClick={() => call.current?.end()}>End</button>
      </div>
      {showCaptions && <div className="mock-captions" ref={captions} aria-live="polite">
        {turns.map((turn, index) => <p key={index} className={`mock-turn is-${turn.speaker}`}><span>{turn.speaker === "interviewer" ? "Interviewer" : "You"}</span>{turn.text}</p>)}
        {draft && <p className="mock-turn is-candidate is-draft"><span>You</span>{draft}</p>}
      </div>}
    </section>}
    {shownMocks.length > 0 && <section className="context-block mock-history" aria-labelledby="mock-history-title">
      <h2 id="mock-history-title">Past mocks</h2>
      {scored.length > 1 && <p className="mock-trend" aria-label="Your scores for this job, oldest first">{scored.map((value, index) => <span key={index} className={`mock-score ${scoreClass(value)}`}>{value.toFixed(1)}</span>)}</p>}
      <ul>{shownMocks.map(({ file, session }) => <li key={file}>
        <button className="btn-link" onClick={() => onOpenFile(`debrief/mocks/${file.replace(/\.json$/, ".md")}`)}>{[session.company, session.roundLabel].filter(Boolean).join(" · ")}</button>
        <span className="muted">{new Date(session.startedAt).toLocaleDateString([], { month: "short", day: "numeric" })} · {Math.max(1, Math.round((Date.parse(session.endedAt) - Date.parse(session.startedAt)) / 60_000))} min · {ENDED[session.endedBy]}</span>
        <button className="btn-link mock-delete" onClick={() => void removeMock(file)}>Delete</button>
        {reviews[file]?.state === "reviewing" && <span className="doc-state">Agy is reviewing…</span>}
        {reviews[file]?.state === "failed" && <span className="inline-error">{reviews[file]!.message} <button className="btn-link" onClick={() => void window.sensei.mock.review(file)}>Try again</button></span>}
        {reviews[file]?.review && <MockReviewView file={file} review={reviews[file]!.review!} onToast={onToast} onPractice={phase === "setup" ? (question) => { pickedGeneral.current = session.jobId === GENERAL_JOB_ID; setJobId(session.jobId); void start({ jobId: session.jobId, roundId: session.roundId, role: session.jobId === GENERAL_JOB_ID ? session.title ?? "" : undefined, instructions: practiceInstructions(question) }); } : null} />}
      </li>)}</ul>
    </section>}
    </>}
  </section>;
}

/** A one-question mock: ask it, push once if the answer is vague, then close. */
export const practiceInstructions = (question: string) => `Ask exactly this question first: "${question}". Push once for specifics if the answer is vague, then close the interview without other questions.`;

const scoreClass = (value: number) => value >= 4 ? "is-good" : value >= 3 ? "is-mid" : "is-low";
const VERDICT: Record<MockReview["overall"]["verdict"], { label: string; tone: string }> = { "likely-pass": { label: "Likely pass", tone: "is-good" }, borderline: { label: "Borderline", tone: "is-mid" }, "not-yet": { label: "Not yet", tone: "is-low" } };

/** Agy's review of one mock (#258, #264): the verdict and score, how to pass, progress, evidence to approve, then each answer as its own card. */
function MockReviewView({ file, review, onToast, onPractice }: { file: string; review: MockReview; onToast: (message: string) => void; onPractice: ((question: string) => void) | null }) {
  return <ReviewView review={review} onToast={onToast} onPractice={onPractice} onDecide={(id, accept) => window.sensei.mock.decideEvidence(file, id, accept)} />;
}

/** The same review view for a mock and a real debrief (U134): both have a score, an overall read, answers, and evidence. */
export function ReviewView({ review, onToast, onPractice, onDecide, passTitle = "How to pass this round" }: { review: Pick<MockReview, "score" | "answers" | "evidence"> & { overall: MockReview["overall"]; progress?: MockReview["progress"] }; onToast: (message: string) => void; onPractice: ((question: string) => void) | null; onDecide: (id: string, accept: boolean) => Promise<unknown>; passTitle?: string }) {
  const progress = review.progress ?? [];
  const better = progress.filter((item) => item.status === "improved");
  const still = progress.filter((item) => item.status !== "improved");
  const open = review.evidence.filter((item) => item.status === "open");
  const verdict = VERDICT[review.overall.verdict];
  async function decide(id: string, accept: boolean) {
    try {
      await onDecide(id, accept);
      onToast(accept ? "Added. Agy will put it in the matching career record." : "Won't suggest that again.");
    } catch (reason) { onToast(errorText(reason)); }
  }
  // Summary first (U137, #299): verdict, score, the three averages, and what to fix; every answer is one line that
  // opens for its detail, so a long interview stays short on the page.
  const averages = review.answers.length ? (["structure", "specifics", "relevance"] as const).map((key) => ({ key, value: review.answers.reduce((sum, answer) => sum + answer.scores[key], 0) / review.answers.length })) : [];
  const weakest = review.answers.length ? Math.min(...review.answers.map((answer) => answerScore(answer))) : null;
  return <details className="mock-review">
    <summary><span className={`mock-verdict ${verdict.tone}`}>{verdict.label}</span>{review.answers.length > 0 && <span className={`mock-score ${scoreClass(review.score)}`}>{review.score.toFixed(1)} / 5</span>}{open.length > 0 && <span className="muted">{open.length} to approve</span>}</summary>
    <section className="review-summary">
      <p className="review-reason">{review.overall.verdictReason}</p>
      {averages.length > 0 && <div className="review-meters" aria-label="Average scores">{averages.map(({ key, value }) => <span key={key} className="review-meter"><span className="review-meter-label">{key[0]!.toUpperCase() + key.slice(1)}</span><span className="review-meter-track"><span className={`review-meter-fill ${scoreClass(value)}`} style={{ width: `${(value / 5) * 100}%` }} /></span><span className="tabular">{value.toFixed(1)}</span></span>)}</div>}
      <h3>{passTitle}</h3>
      <ol className="review-fixes">{review.overall.topFixes.map((fix) => <li key={fix}>{fix}</li>)}</ol>
    </section>
    {review.answers.length > 0 && <section className="review-answers" aria-label="Answers">
      <h3>Answers <span className="muted">{review.answers.length}</span></h3>
      <ul>{review.answers.map((answer, index) => <li key={index}><details className="review-answer">
        <summary><span className="review-answer-q">{answer.question}</span><span className={`mock-score ${scoreClass(answerScore(answer))}`}>{answerScore(answer).toFixed(1)}</span>{answerScore(answer) === weakest && review.answers.length > 1 && <span className="review-flag">Weakest</span>}</summary>
        <dl className="review-answer-body">
          <dt>Worked</dt><dd>{answer.worked}</dd>
          <dt>Improve</dt><dd>{answer.improve}</dd>
          {answer.didntSay.length > 0 && <><dt>Missed</dt><dd>{answer.didntSay.join("; ")}</dd></>}
          <dt>Next time</dt><dd>{answer.nextTime}</dd>
          <dt>Scores</dt><dd className="muted">Structure {answer.scores.structure} · Specifics {answer.scores.specifics} · Relevance {answer.scores.relevance}{answer.bestStory ? ` · Best story ${answer.bestStory}` : ""}{answer.delivery ? ` · ${answer.delivery}` : ""}</dd>
        </dl>
        {onPractice && <button className="btn-link" onClick={() => onPractice(answer.question)}>Practice this again</button>}
      </details></li>)}</ul>
    </section>}
    {(better.length > 0 || still.length > 0) && <details className="review-more"><summary>Progress since earlier reviews</summary>
      {better.length > 0 && <><h3>Getting better at</h3><ul>{better.map((item) => <li key={item.item}>{item.item}</li>)}</ul></>}
      {still.length > 0 && <><h3>Still working on</h3><ul>{still.map((item) => <li key={item.item}>{item.item}{item.status === "worse" ? " (slipped)" : ""}</li>)}</ul></>}
    </details>}
    {open.length > 0 && <details className="review-more" open><summary>Add to your evidence? <span className="muted">{open.length}</span></summary><ul className="mock-evidence">{open.map((item) => <li key={item.id}>
      <p>{item.fact}</p><q>{item.quote}</q>
      <div className="mock-evidence-actions"><button className="btn-quiet btn-small" onClick={() => void decide(item.id, true)}>Accept</button><button className="btn-link" onClick={() => void decide(item.id, false)}>Decline</button></div>
    </li>)}</ul></details>}
    {review.overall.etiquette.length > 0 && <details className="review-more"><summary>Etiquette</summary><ul>{review.overall.etiquette.map((note) => <li key={note}>{note}</li>)}</ul></details>}
  </details>;
}

/** The round's prep beside the mock (#263): prep, questions, and company research drawn from the round's JSON with the
 * round page's panels (#320, ledger U140); a file the user edited by hand shows as its Markdown instead. */
function MockPrepPanel({ jobId, roundId, onClose }: { jobId: string; roundId: string; onClose: () => void }) {
  type DocData = Awaited<ReturnType<typeof window.sensei.interviews.docData>>;
  type Texts = { research: string | null; prep: string | null; questions: string | null };
  const [docs, setDocs] = useState<{ data: DocData | null; texts: Texts } | null>(null);
  const [tab, setTab] = useState<"prep" | "research" | "questions">("prep");
  useEffect(() => {
    setDocs(null);
    void Promise.all([
      window.sensei.interviews.docData(jobId, roundId).catch(() => null),
      window.sensei.mock.prep(jobId, roundId).catch((): Texts => ({ research: null, prep: null, questions: null })),
    ]).then(([data, texts]) => setDocs({ data, texts }));
  }, [jobId, roundId]);
  const data = docs?.data ?? null;
  const texts = docs?.texts ?? { research: null, prep: null, questions: null };
  const has = { prep: Boolean(data?.prep || texts.prep), questions: Boolean(data?.bank || texts.questions), research: Boolean(data?.research || texts.research) };
  const tabs = ([["prep", "Prep"], ["questions", "Questions"], ["research", "Research"]] as const).filter(([id]) => has[id]);
  const current = has[tab] ? tab : tabs[0]?.[0] ?? null;
  const markdown = (text: string | null) => text ? <article className="iv-markdown" dangerouslySetInnerHTML={{ __html: sanitizeHtml(markdownHtml(text, [], { readable: true })) }} /> : null;
  const body = current === "prep" ? (data?.prep ? <><PrepFocus prep={data.prep} /><PrepPanels prep={data.prep} /></> : markdown(texts.prep))
    : current === "questions" ? (data?.bank ? <QuestionList bank={data.bank} /> : markdown(texts.questions))
    : current === "research" ? (data?.research ? <ResearchPanels jobId={jobId} research={data.research} /> : markdown(texts.research))
    : null;
  return <aside className="mock-prep" aria-label="Interview prep">
    <div className="mock-prep-head">
      <div className="mock-prep-tabs" role="tablist">{tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={current === id} onClick={() => setTab(id)}>{label}</button>)}</div>
      <button className="btn-link" onClick={onClose}>Close</button>
    </div>
    {!docs ? <p className="muted">Loading…</p> : body ?? <p className="muted">No prep for this round yet.</p>}
  </aside>;
}
