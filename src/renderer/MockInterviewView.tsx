// Interviews → Mock Interview (#257): pick a job and round, add instructions if you want, and talk with a Gemini
// interviewer. The call lives on this page (src/renderer/mock/live-call.ts); every ending saves the session to
// debrief/mocks, where Agy reviews it (#258) and "Learn from new recordings" reads its transcript.
import { useEffect, useRef, useState } from "react";
import type { JobFolderSummary } from "../shared/schemas";
import { MOCK_MODEL, type MockSession, type MockTurn } from "../shared/mock-interview";
import { LiveCall, MicSource, RecordedSource } from "./mock/live-call";
import { PageHead } from "./BentoPrimitives";

const errorText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}`;
const ENDED: Record<MockSession["endedBy"], string> = { gemini: "Completed", user: "Ended by you", time: "Time limit", quota: "Quota reached", error: "Connection failed" };

export function MockInterviewView({ jobs, onToast, onOpenFile }: { jobs: JobFolderSummary[]; onToast: (message: string) => void; onOpenFile: (path: string) => void }) {
  const [jobId, setJobId] = useState(jobs[0]?.id ?? "");
  const [rounds, setRounds] = useState<Array<{ id: string; label: string }>>([]);
  const [roundId, setRoundId] = useState("");
  const [instructions, setInstructions] = useState("");
  const [phase, setPhase] = useState<"setup" | "connecting" | "live" | "saving">("setup");
  const [turns, setTurns] = useState<MockTurn[]>([]);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [muted, setMuted] = useState(false);
  const [problem, setProblem] = useState("");
  const [mocks, setMocks] = useState<Array<{ file: string; session: MockSession }>>([]);
  const call = useRef<LiveCall | null>(null);
  const captions = useRef<HTMLDivElement | null>(null);

  const loadMocks = () => void window.sensei.mock.list().then(setMocks).catch(() => setMocks([]));
  useEffect(loadMocks, []);
  useEffect(() => {
    setRounds([]);
    setRoundId("");
    if (!jobId) return;
    void window.sensei.mock.rounds(jobId).then((list) => { setRounds(list); setRoundId(list[0]?.id ?? ""); }).catch(() => undefined);
  }, [jobId]);
  useEffect(() => {
    if (phase !== "live") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [phase]);
  useEffect(() => { captions.current?.scrollTo({ top: captions.current.scrollHeight }); }, [turns]);
  // Leaving the page ends the call and still saves it.
  useEffect(() => () => call.current?.end(), []);

  const job = jobs.find((candidate) => candidate.id === jobId);
  const round = rounds.find((candidate) => candidate.id === roundId);

  async function start() {
    setProblem("");
    setTurns([]);
    try {
      const key = await window.sensei.mock.keyStatus();
      if (!key.usable) throw new Error("Add your Gemini API key in Settings → Interview first.");
      // Development only: a recorded answer stands in for the mic (main returns none in a packaged app).
      const recorded = await window.sensei.mock.devAudio().catch(() => null);
      if (!recorded && !(await window.sensei.mock.prepareMic())) throw new Error("JobSensei can't use the microphone. Allow it in System Settings → Privacy & Security → Microphone.");
      setPhase("connecting");
      const session = await window.sensei.mock.start({ jobId, roundId, instructions });
      const live = new LiveCall(recorded ? new RecordedSource(recorded) : new MicSource(), {
        onTurns: setTurns,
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
    setPhase("saving");
    if (result.message) setProblem(result.reason === "quota" ? "Gemini's free-tier limit was reached. What you said so far is saved." : `The call stopped: ${result.message}`);
    try {
      if (result.turns.some((turn) => turn.speaker === "candidate")) {
        await window.sensei.mock.save({
          schemaVersion: 1, jobId, company: job?.company ?? null, title: job?.title ?? null, roundId, roundLabel: round?.label ?? roundId,
          model: MOCK_MODEL, instructions, startedAt: result.startedAt, endedAt: result.endedAt, endedBy: result.reason, message: result.message, turns: result.turns,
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

  return <section className="jobs-home mock-page">
    <PageHead title="Mock interview" />
    {phase === "setup" || phase === "saving" ? <section className="context-block mock-setup" aria-label="Start a mock interview">
      {!jobs.length ? <p className="muted">Jobs you are interviewing for appear here.</p> : <>
        <div className="mock-pickers">
          <label className="search-field"><span>Job</span><select value={jobId} onChange={(event) => setJobId(event.target.value)}>
            {jobs.map((candidate) => <option key={candidate.id} value={candidate.id}>{[candidate.company, candidate.title].filter(Boolean).join(", ") || candidate.name}</option>)}
          </select></label>
          <label className="search-field"><span>Round</span><select value={roundId} onChange={(event) => setRoundId(event.target.value)} disabled={!rounds.length}>
            {rounds.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.label}</option>)}
          </select></label>
        </div>
        <label className="search-field mock-instructions"><span>Your instructions (optional)</span>
          <textarea rows={3} value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="e.g. Push me on SQL. Be a tough interviewer." />
        </label>
        <div className="mock-actions">
          <button className="btn-primary" disabled={!jobId || !roundId || phase === "saving"} onClick={() => void start()}>{phase === "saving" ? "Saving…" : "Start mock"}</button>
        </div>
      </>}
      {problem && <p className="inline-error" role="alert">{problem}</p>}
    </section>
    : <section className="context-block mock-live" aria-label="Mock interview in progress">
      <div className="mock-live-head">
        <strong>{[job?.company, round?.label].filter(Boolean).join(" · ")}</strong>
        <span className="mock-timer" aria-label="Elapsed time">{phase === "live" ? clock(now - startedAt) : "Connecting…"}</span>
        <button className="btn-quiet btn-small" aria-pressed={muted} disabled={phase !== "live"} onClick={() => { setMuted(!muted); call.current?.setMuted(!muted); }}>{muted ? "Unmute" : "Mute"}</button>
        <button className="btn-quiet btn-small" onClick={() => call.current?.end()}>End</button>
      </div>
      <div className="mock-captions" ref={captions} aria-live="polite">
        {turns.map((turn, index) => <p key={index} className={`mock-turn is-${turn.speaker}`}><span>{turn.speaker === "interviewer" ? "Interviewer" : "You"}</span>{turn.text}</p>)}
      </div>
    </section>}
    {mocks.length > 0 && <section className="context-block mock-history" aria-labelledby="mock-history-title">
      <h2 id="mock-history-title">Past mocks</h2>
      <ul>{mocks.map(({ file, session }) => <li key={file}>
        <button className="btn-link" onClick={() => onOpenFile(`debrief/mocks/${file.replace(/\.json$/, ".md")}`)}>{[session.company, session.roundLabel].filter(Boolean).join(" · ")}</button>
        <span className="muted">{new Date(session.startedAt).toLocaleDateString([], { month: "short", day: "numeric" })} · {Math.max(1, Math.round((Date.parse(session.endedAt) - Date.parse(session.startedAt)) / 60_000))} min · {ENDED[session.endedBy]}</span>
      </li>)}</ul>
    </section>}
  </section>;
}
