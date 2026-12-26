// Mock interviews, in About you and on a job's Interview tab (#257): pick a job and round, add instructions if you want, and talk with a Gemini
// interviewer. The call lives on this page (src/renderer/mock/live-call.ts); every ending saves the session to
// debrief/mocks, where Agy reviews it (#258).
import { UndoUpdate } from "./GetBetter";
import { useEffect, useRef, useState } from "react";
import type { JobFolderSummary } from "../shared/schemas";
import { GENERAL_JOB_ID, MOCK_MODEL, type MockSession, type MockTurn } from "../shared/mock-interview";
import { answerScore, weakQuestions, type MockReview } from "../shared/mock-review";
import { LiveCall, MicSource, RecordedSource } from "./mock/live-call";
import { GroupedList } from "./GroupedList";
import { openSettingsAt } from "./app-shared";
import { askConfirm } from "./confirm";
import { markdownHtml, sanitizeHtml } from "./markdown";
import { PrepFocus, PrepPanels, QuestionList, ResearchPanels } from "./InterviewDocs";
import { Field } from "./Field";
import { flag, useUiState } from "./ui-state";
import { Problem } from "./States";

const errorText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}`;
const ENDED: Record<MockSession["endedBy"], string> = { gemini: "Completed", user: "Ended by you", time: "Time limit", quota: "Quota reached", error: "Connection failed" };

/** `fixed` embeds it in a round page (#268): that job and round only, no pickers, and only that round's past mocks. */
export function MockInterviewView({ jobs, onToast, onOpenFile, fixed, practice = null, onPracticeStarted, defaultRoundId }: { jobs: JobFolderSummary[]; onToast: (message: string) => void; onOpenFile: (path: string) => void; fixed?: { jobId: string; roundId?: string };
  /** "Practice out loud" and a question's "Practice this one" (#269): starts at once, the whole round or that question. */
  practice?: { question: string | null } | null; onPracticeStarted?: () => void;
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
  const [turns, setTurns] = useState<MockTurn[]>([]);
  const [draft, setDraft] = useState("");
  /** The mic level (0–1), so you can see the app hears you; Gemini's words for you arrive only after you pause. */
  const [level, setLevel] = useState(0);
  const [showCaptions, setShowCaptions] = useUiState("sensei-mock-captions", true, { saved: flag("on", "off") });
  const [prepOpen, setPrepOpen] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [muted, setMuted] = useState(false);
  const [problem, setProblem] = useState("");
  /** No Gemini key yet: the line under Start leads to where it is added. */
  const [needsKey, setNeedsKey] = useState(false);
  const [openMock, setOpenMock] = useState<string | null>(null);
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
    void start({ jobId, roundId, instructions: practice.question ? practiceInstructions(practice.question) : "" });
  }, [practice, roundId, jobId, phase]);
  // Leaving the page ends the call and still saves it.
  useEffect(() => () => call.current?.end(), []);

  const job = jobs.find((candidate) => candidate.id === jobId);
  // Questions answered weakly in earlier mocks for this job and round, for a mock that starts with them.
  const weak = weakQuestions(mocks.filter((mock) => mock.session.jobId === jobId && mock.session.roundId === roundId).flatMap((mock) => reviews[mock.file]?.review ? [reviews[mock.file]!.review!] : []));
  const round = rounds.find((candidate) => candidate.id === roundId);

  async function removeMock(file: string) {
    if (!(await askConfirm({ title: "Delete this mock?", body: "It moves to the Trash with its review.", confirmLabel: "Move to Trash", risk: "loses" }))) return;
    try { await window.sensei.mock.remove(file); onToast("Mock moved to the Trash."); loadMocks(); }
    catch (reason) { onToast(errorText(reason)); }
  }

  async function start(override?: { jobId: string; roundId: string; instructions: string; role?: string }) {
    const pick = override ?? { jobId, roundId, role: general ? role : undefined, instructions: [weakFirst && weak.length ? `Start with these questions the candidate answered weakly before, in this order, then continue normally: ${weak.map((question, index) => `${index + 1}. ${question}`).join(" ")}` : "", instructions].filter(Boolean).join("\n") };
    setProblem("");
    setNeedsKey(false);
    setTurns([]);
    try {
      const key = await window.sensei.mock.keyStatus();
      if (!key.usable) { setNeedsKey(true); return; }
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
  /** One mock in the list: who it was with, when, and the first thing to do better; the row opens its review. */
  const mockRow = ({ file, session }: { file: string; session: MockSession }) => {
    const entry = reviews[file];
    const review = entry?.review ?? null;
    return {
      id: file,
      title: [session.company ?? session.title ?? "No company", session.roundLabel].filter(Boolean).join(", "),
      more: review?.overall.topFixes[0],
      place: `${new Date(session.startedAt).toLocaleDateString([], { month: "short", day: "numeric" })}, ${Math.max(1, Math.round((Date.parse(session.endedAt) - Date.parse(session.startedAt)) / 60_000))} min`,
      state: entry?.state === "reviewing" ? "Agy is reading it…" : entry?.state === "failed" ? "Not reviewed" : session.endedBy === "gemini" || session.endedBy === "user" ? "" : ENDED[session.endedBy],
      detail: <div className="mock-detail">
        {entry?.state === "failed" && <Problem>{entry.message}</Problem>}
        {review && <ReviewView review={review} onToast={onToast} onDecide={(id, accept) => window.sensei.mock.decideEvidence(file, id, accept)} onPractice={phase === "setup" ? (question) => { pickedGeneral.current = session.jobId === GENERAL_JOB_ID; setJobId(session.jobId); void start({ jobId: session.jobId, roundId: session.roundId, role: session.jobId === GENERAL_JOB_ID ? session.title ?? "" : undefined, instructions: practiceInstructions(question) }); } : null} />}
        <div className="line-choices">
          <button className="btn-quiet btn-small" onClick={() => onOpenFile(`debrief/mocks/${file.replace(/\.json$/, ".md")}`)}>Open the transcript</button>
          {review?.update && <UndoUpdate update={review.update} onUndo={() => window.sensei.mock.undo(file)} />}
          {entry?.state === "failed" && <button className="btn-quiet btn-small" onClick={() => void window.sensei.mock.review(file)}>Try again</button>}
          <button className="btn-link" onClick={() => void removeMock(file)}>Delete</button>
        </div>
      </div>,
    };
  };
  return <section className={`mock-page${prepOpen ? " has-prep" : ""}`} aria-label="Mock interviews">
    {prepOpen && jobId && !general && roundId && <MockPrepPanel jobId={jobId} roundId={roundId} onClose={() => setPrepOpen(false)} />}
    {phase === "setup" || phase === "saving" ? <div className="mock-setup" role="group" aria-label="Start a mock interview">
      <div className="mock-pickers">
        {!fixed && <Field label="Job">{(props) => <select {...props} value={jobId} onChange={(event) => { pickedGeneral.current = event.target.value === GENERAL_JOB_ID; setJobId(event.target.value); }}>
          {jobs.map((candidate) => <option key={candidate.id} value={candidate.id}>{[candidate.company, candidate.title].filter(Boolean).join(", ") || candidate.name}</option>)}
          <option value={GENERAL_JOB_ID}>No company</option>
        </select>}</Field>}
        {general && <Field label="Role">{(props) => <input {...props} value={role} list="mock-role-suggestions" onChange={(event) => setRole(event.target.value)} placeholder="e.g. Solutions engineer" />}</Field>}
        <datalist id="mock-role-suggestions">{roleSuggestions.map((name) => <option key={name} value={name} />)}</datalist>
        {!fixed?.roundId && <Field label="Round">{(props) => <select {...props} value={roundId} onChange={(event) => setRoundId(event.target.value)} disabled={!rounds.length}>
          {rounds.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.label}{candidate.prepared ? ", prepared" : ""}</option>)}
        </select>}</Field>}
        <Field label="What to practice (optional)">{(props) => <input {...props} value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="e.g. Push me on SQL" />}</Field>
      </div>
      {weak.length > 0 && <label className="search-check"><input type="checkbox" checked={weakFirst} onChange={(event) => setWeakFirst(event.target.checked)} />Start with {weak.length === 1 ? "the question" : `the ${weak.length} questions`} to answer better</label>}
      <div className="line-choices">
        <button className="btn-primary" disabled={!jobId || !roundId || phase === "saving"} onClick={() => void start()}>{phase === "saving" ? "Saving…" : "Start mock"}</button>
        {!fixed && !general && <button className="btn-quiet" aria-pressed={prepOpen} disabled={!jobId || !roundId} onClick={() => setPrepOpen(!prepOpen)}>{prepOpen ? "Hide prep" : "Show prep"}</button>}
      </div>
      {needsKey && <p className="mock-needs" role="status">A mock interview needs your own Gemini key. <button className="btn-quiet btn-small" onClick={() => openSettingsAt("interview")}>Add it in Settings</button></p>}
      {problem && <Problem>{problem}</Problem>}
    </div>
    : <div className="mock-live" role="group" aria-label="Mock interview in progress">
      <div className="mock-live-head">
        <strong>{[general ? role || "No company" : job?.company, round?.label].filter(Boolean).join(", ")}</strong>
        {phase === "live" && <span className="mock-mic" role="status" aria-live="polite"><span className="mock-mic-bar" aria-hidden="true"><span style={{ transform: `scaleX(${muted ? 0 : Math.max(0.04, level)})` }} /></span>{muted ? "Muted" : level > 0.08 ? "Hearing you" : "Listening…"}</span>}
        <span className="mock-timer tabular" aria-label="Elapsed time">{phase === "live" ? clock(now - startedAt) : "Connecting…"}</span>
        <button className="btn-quiet btn-small" aria-pressed={muted} disabled={phase !== "live"} onClick={() => { setMuted(!muted); call.current?.setMuted(!muted); }}>{muted ? "Unmute" : "Mute"}</button>
        <button className="btn-quiet btn-small" aria-pressed={showCaptions} onClick={() => setShowCaptions(!showCaptions)}>{showCaptions ? "Hide captions" : "Captions"}</button>
        {!general && <button className="btn-quiet btn-small" aria-pressed={prepOpen} onClick={() => setPrepOpen(!prepOpen)}>{prepOpen ? "Hide prep" : "Show prep"}</button>}
        <button className="btn-quiet btn-small" onClick={() => call.current?.end()}>End</button>
      </div>
      {showCaptions && <div className="mock-captions" ref={captions} aria-live="polite">
        {turns.map((turn, index) => <p key={index} className={`mock-turn is-${turn.speaker}`}><span>{turn.speaker === "interviewer" ? "Interviewer" : "You"}</span>{turn.text}</p>)}
        {draft && <p className="mock-turn is-candidate is-draft"><span>You</span>{draft}</p>}
      </div>}
    </div>}
    {shownMocks.length > 0 && <div className="mock-history"><GroupedList label="Mocks you did" storeKey="mocks" openId={openMock} onOpenRow={setOpenMock} groups={[{ id: "mocks", title: "Done", first: 12, rows: shownMocks.map(mockRow) }]} /></div>}
  </section>;
}

/** A one-question mock: ask it, push once if the answer is vague, then close. */
export const practiceInstructions = (question: string) => `Ask exactly this question first: "${question}". Push once for specifics if the answer is vague, then close the interview without other questions.`;

const VERDICT: Record<MockReview["overall"]["verdict"], string> = { "likely-pass": "Likely pass", borderline: "Borderline", "not-yet": "Not yet" };

/**
 * The same review for a mock and a real interview (U134), first what to do better, then the answers, each one line that
 * opens (U137). Scored answers speak for themselves; only a review without any says its overall read in words, so the two
 * never contradict each other (lead-changes 13).
 */
export function ReviewView({ review, onToast, onPractice, onDecide }: { review: Pick<MockReview, "score" | "answers" | "evidence"> & { overall: MockReview["overall"] }; onToast: (message: string) => void; onPractice: ((question: string) => void) | null; onDecide: (id: string, accept: boolean) => Promise<unknown> }) {
  const open = review.evidence.filter((item) => item.status === "open");
  async function decide(id: string, accept: boolean) {
    try {
      await onDecide(id, accept);
      onToast(accept ? "Added. Agy will put it in the matching career record." : "Won't suggest that again.");
    } catch (reason) { onToast(errorText(reason)); }
  }
  return <div className="review">
    <h3>Do better next time</h3>
    <ol>{review.overall.topFixes.map((fix) => <li key={fix}>{fix}</li>)}</ol>
    <p className="muted">{review.answers.length ? `Answers: ${review.score.toFixed(1)} of 5. ` : `${VERDICT[review.overall.verdict]}. `}{!review.answers.length && review.overall.verdictReason}</p>
    {review.answers.length > 0 && <>
      <h3>Your answers</h3>
      <ul className="review-answers">{review.answers.map((answer, index) => <li key={index}><details>
        <summary><span>{answer.question}</span><span className="tabular muted">{answerScore(answer).toFixed(1)}</span></summary>
        <dl>
          <dt>Worked</dt><dd>{answer.worked}</dd>
          <dt>Improve</dt><dd>{answer.improve}</dd>
          {answer.didntSay.length > 0 && <><dt>Missed</dt><dd>{answer.didntSay.join("; ")}</dd></>}
          <dt>Next time</dt><dd>{answer.nextTime}</dd>
          <dt>Scores</dt><dd>Structure {answer.scores.structure}, specifics {answer.scores.specifics}, relevance {answer.scores.relevance}{answer.delivery ? `. ${answer.delivery}` : ""}</dd>
        </dl>
        {onPractice && <button className="btn-link" onClick={() => onPractice(answer.question)}>Practice this again</button>}
      </details></li>)}</ul>
    </>}
    {open.length > 0 && <><h3>Is this true?</h3><ul className="review-facts">{open.map((item) => <li key={item.id}>
      <p>{item.fact}</p><q className="muted">{item.quote}</q>
      <div className="line-choices"><button className="btn-quiet btn-small" onClick={() => void decide(item.id, true)}>Add</button><button className="btn-link" onClick={() => void decide(item.id, false)}>Not true</button></div>
    </li>)}</ul></>}
    {review.overall.etiquette.length > 0 && <details className="review-etiquette"><summary>Etiquette</summary><ul>{review.overall.etiquette.map((note) => <li key={note}>{note}</li>)}</ul></details>}
  </div>;
}

/** The round's prep beside the mock (#263): prep, questions, and company research drawn from the round's JSON with the
 * round page's panels (#320, ledger U140); a file the user edited by hand shows as its Markdown instead. */
function MockPrepPanel({ jobId, roundId, onClose }: { jobId: string; roundId: string; onClose: () => void }) {
  type DocData = Awaited<ReturnType<typeof window.sensei.interviews.docData>>;
  type Texts = { research: string | null; prep: string | null; questions: string | null };
  const [docs, setDocs] = useState<{ data: DocData | null; texts: Texts } | null>(null);
  const [tab, setTab] = useUiState<"prep" | "research" | "questions">("mock:prep-tab", "prep");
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
