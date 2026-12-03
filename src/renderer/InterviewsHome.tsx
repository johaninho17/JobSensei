import { useEffect, useMemo, useState } from "react";
import { isRecordingPath, splitWaiting, usedInText, type RecordingKind } from "../shared/recordings";
import { DebriefReviewBlock, useDebriefReviews } from "./DebriefReview";
import { type ContentReviewInfo, type RecordingInfo, type InterviewOverview, type JobFolderSummary } from "../shared/schemas";
import { effectiveStatus } from "../shared/tracker";
import { computeLearnings, STAGE_LABELS } from "../shared/learnings";
import { type JobAction } from "./job-actions";
import { SubTabPanel, SubTabs } from "./SubTabs";
import { Section } from "./Section";
import { TunePanel } from "./TunePanel";
import { interviewIsPast, nextInterviewStep } from "../shared/interview-progress";
import { storyTitles } from "./interview-cards";
import { TrackerPill, displayJobName, messageOf, plural } from "./app-shared";
import { PageHead } from "./BentoPrimitives";
import { isArchived } from "../shared/tracker";
import type { MockReview } from "../shared/mock-review";
import { reviewTrend, type TrendInput } from "../shared/review-trend";

export function InterviewsHome({ jobs, allJobs, unreadRecordings, onRecordingsChanged, onSendPrompt, onOpen, onOpenFile }: { jobs: JobFolderSummary[]; allJobs: JobFolderSummary[]; /** Recordings worth reading that Learn hasn't read (U134). */ unreadRecordings: number; onRecordingsChanged: () => void; onSendPrompt: (action: Pick<JobAction, "prompt" | "label">) => void; onOpen: (jobId: string, roundId?: string) => void; onOpenFile: (path: string) => void }) {
  // Another page can ask for a subtab once (the Agy page opens Your content).
  // Current processes, past ones, and what you've learned (#270). Another page can ask for "learned" (old "content").
  const [view, setView] = useState<"active" | "past" | "learned">(() => {
    try { const asked = window.sessionStorage.getItem("sensei-interviews-view"); window.sessionStorage.removeItem("sensei-interviews-view"); return asked === "content" || asked === "learned" ? "learned" : "active"; } catch { return "active"; }
  });
  // Current interviews without prep yet count too: they are processes with a first round to prepare.
  const processJobs = useMemo(() => [...jobs, ...allJobs.filter((job) => !jobs.some((other) => other.id === job.id) && effectiveStatus(job) === "interviewing" && !isArchived(job))], [jobs, allJobs]);
  const [mockScores, setMockScores] = useState<Record<string, number[]>>({});
  useEffect(() => {
    if (!FEATURES.mockInterview) return;
    const load = () => void Promise.all([window.sensei.mock.list(), window.sensei.mock.reviews()]).then(([mocks, reviews]) => {
      const out: Record<string, number[]> = {};
      for (const mock of [...mocks].reverse()) { const review: MockReview | null | undefined = reviews[mock.file]?.review; if (review) (out[mock.session.jobId] ??= []).push(review.score); }
      setMockScores(out);
    }).catch(() => setMockScores({}));
    load();
    return window.sensei.mock.onChanged(load);
  }, []);
  const [overviews, setOverviews] = useState<Record<string, InterviewOverview | null>>({});
  useEffect(() => {
    let cancelled = false;
    void Promise.all(processJobs.map(async (job) => [job.id, await window.sensei.interviews.getOverview(job.id).catch(() => null)] as const))
      .then((entries) => { if (!cancelled) setOverviews(Object.fromEntries(entries)); });
    return () => { cancelled = true; };
  }, [processJobs]);
  const rows = processJobs.map((job) => {
    const overview = overviews[job.id];
    // The round that's actually next (after interviews the user recorded), else the one last opened.
    const next = overview ? nextInterviewStep({ rounds: overview.rounds, knownProcess: overview.knownProcess, recorded: job.tracker?.interviews ?? [] }) : null;
    const round = (next?.kind === "practice" ? overview?.rounds.find((candidate) => candidate.id === next.roundId) : null)
      ?? overview?.rounds.find((candidate) => candidate.id === overview.currentRoundId) ?? overview?.rounds.at(-1) ?? null;
    return { job, overview, round };
  }).sort((a, b) => Number(interviewIsPast(a.job)) - Number(interviewIsPast(b.job)) || (a.round?.scheduledDate ?? "9999").localeCompare(b.round?.scheduledDate ?? "9999") || Date.parse(b.job.modifiedAt) - Date.parse(a.job.modifiedAt));
  const closed = interviewIsPast;
  /** The one thing to do next for a process: prepare its first round, practice the round, or debrief it. */
  const nextAction = (job: JobFolderSummary, round: (typeof rows)[number]["round"]) => {
    if (!round) return { label: "Prepare first round", run: () => onSendPrompt({ prompt: `Prepare ${job.company ?? displayJobName(job.name)} ${job.title ?? ""} recruiter interview (job: ${job.id})`.replace(/\s+/g, " "), label: "Prepare recruiter interview" }) };
    const open = (tab: string) => () => { try { window.sessionStorage.setItem("sensei-round-view", tab); } catch { /* opens on Questions */ } onOpen(job.id, round.id); };
    if (round.status === "completed") return { label: "Debrief", run: open("debrief") };
    if (FEATURES.mockInterview) return { label: "Mock interview", run: open("mock") };
    return { label: "Open prep", run: open("questions") };
  };
  const renderRows = (list: typeof rows) => <>
    {list.length > 0 && <ul className="process-cards">{list.map(({ job, overview, round }) => {
      const scores = mockScores[job.id] ?? [];
      const latest = scores.at(-1);
      const action = nextAction(job, round);
      return <li key={job.id} className={`process-card ${interviewIsPast(job) ? "is-closed" : ""}`}>
        <button className="process-main" onClick={() => onOpen(job.id, round?.id)}>
          <span className="process-title"><strong>{job.company ?? displayJobName(job.name)}</strong><span>{job.title ?? "Role not recorded"}</span></span>
          <span className="process-round"><strong>{round?.label ?? "No rounds yet"}</strong><span>{round ? (round.scheduledDate ?? (round.status === "prep_ready" ? "Prep ready" : round.status.replace("_", " "))) : "Prepare the first one"}</span></span>
          <span className="interview-row-steps" aria-label={`${overview?.rounds.length ?? 0} rounds`}>{(overview?.rounds ?? []).map((candidate) => <i key={candidate.id} className={`is-${candidate.status} ${candidate.id === round?.id ? "is-current" : ""}`} />)}</span>
          {latest !== undefined && <span className="process-mock" title={`Mock scores, oldest first: ${scores.map((value) => value.toFixed(1)).join(", ")}`}><span className={`mock-score ${latest >= 4 ? "is-good" : latest >= 3 ? "is-mid" : "is-low"}`}>{latest.toFixed(1)}</span>{scores.length > 1 && <span className="muted">{scores.slice(-4).map((value) => value.toFixed(1)).join(" → ")}</span>}</span>}
        </button>
        {!interviewIsPast(job) && <button className="btn-quiet btn-small process-action" onClick={action.run}>{action.label}</button>}
      </li>;
    })}</ul>}
    {!list.length && <p className="doc-inline-empty">Nothing here.</p>}
  </>;
  return <section className="jobs-home">
    <PageHead title="Interviews" status={rows.filter((row) => !closed(row.job)).length ? `${rows.filter((row) => !closed(row.job)).length} in progress` : null} tip="One card per interview process: its next round, your mock scores, and the next thing to do." />
    <SubTabs<"active" | "past" | "learned">
      idPrefix="ivhome"
      label="Interviews"
      value={view}
      onChange={setView}
      tabs={[{ id: "active", label: "Current", count: rows.filter((row) => !closed(row.job)).length }, { id: "past", label: "Past", count: rows.filter((row) => closed(row.job)).length }, { id: "learned", label: "What you've learned", count: unreadRecordings || null }]}
    />
    <SubTabPanel idPrefix="ivhome" value={view}>
      {view === "active" && renderRows(rows.filter((row) => !closed(row.job)))}
      {view === "past" && renderRows(rows.filter((row) => closed(row.job)))}
      {view === "learned" && <div className="learned">
        <YourContent jobs={allJobs} onSendPrompt={onSendPrompt} onChanged={onRecordingsChanged} onOpenFile={onOpenFile} />
        <LearningsView jobs={allJobs} overviews={overviews} onOpenFile={onOpenFile} />
      </div>}
    </SubTabPanel>
  </section>;
}

const VERDICT_LABEL: Record<string, string> = { "likely-pass": "Likely pass", borderline: "Borderline", "not-yet": "Not yet" };
const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : "±"}${Math.abs(value).toFixed(1)}`;

/**
 * How your answers score over time (U134, #289): every reviewed real interview and mock, oldest first, with the
 * average structure, specifics, and relevance; with four or more, how the latest three compare with the ones before.
 */
function ScoreTrend() {
  const [inputs, setInputs] = useState<TrendInput[] | null>(null);
  useEffect(() => {
    const load = () => void Promise.all([
      FEATURES.mockInterview ? Promise.all([window.sensei.mock.list(), window.sensei.mock.reviews()]) : Promise.resolve(null),
      FEATURES.contentRefresh ? window.sensei.content.debriefReviews() : Promise.resolve({} as Awaited<ReturnType<typeof window.sensei.content.debriefReviews>>),
    ]).then(([mock, real]) => {
      const mocks: TrendInput[] = mock ? mock[0].flatMap((entry) => { const review = mock[1][entry.file]?.review; return review ? [{ reviewedAt: review.reviewedAt, source: "mock" as const, label: `${entry.session.company ?? "Mock"} · ${entry.session.roundLabel}`, answers: review.answers, verdict: review.overall.verdict }] : []; }) : [];
      const reals: TrendInput[] = Object.entries(real).flatMap(([path, entry]) => entry.review ? [{ reviewedAt: entry.review.reviewedAt, source: "real" as const, label: (path.split("/").pop() ?? path).replace(/\.[^.]+$/, ""), answers: entry.review.answers, verdict: entry.review.overall?.verdict ?? null }] : []);
      setInputs([...mocks, ...reals]);
    }).catch(() => setInputs([]));
    load();
    const offMock = FEATURES.mockInterview ? window.sensei.mock.onChanged(load) : () => undefined;
    const offReal = FEATURES.contentRefresh ? window.sensei.content.onDebriefReviewsChanged(load) : () => undefined;
    return () => { offMock(); offReal(); };
  }, []);
  const { rows, change } = useMemo(() => reviewTrend(inputs ?? []), [inputs]);
  if (!rows.length) return null;
  return <Section id="learn-scores" title="How your answers score" count={rows.length} defaultOpen={true}>
    {change && <p className="learn-note">Your latest {change.recent} against the {change.earlier} before: structure {signed(change.structure)}, specifics {signed(change.specifics)}, relevance {signed(change.relevance)}.</p>}
    <div className="score-trend-wrap"><table className="learn-table score-trend"><thead><tr><th>Date</th><th>Interview</th><th>Structure</th><th>Specifics</th><th>Relevance</th><th>Score</th><th>Verdict</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={`${row.source}${row.reviewedAt}${row.label}`}>
        <td className="tabular">{new Date(row.reviewedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</td>
        <td><span className="score-trend-label">{row.label}</span><small>{row.source === "real" ? "Real interview" : "Mock"} · {plural(row.answers, "answer")}</small></td>
        <td className="tabular">{row.structure.toFixed(1)}</td><td className="tabular">{row.specifics.toFixed(1)}</td><td className="tabular">{row.relevance.toFixed(1)}</td>
        <td className="tabular"><strong>{row.score.toFixed(1)}</strong></td><td>{row.verdict ? VERDICT_LABEL[row.verdict] ?? row.verdict : "—"}</td>
      </tr>)}</tbody></table></div>
  </Section>;
}

/**
 * What the search so far says: how far applications got, whether fit predicted interviews, the questions asked most
 * (role memory), delivery fixes, and which stories the prep used most. Computed from the workspace; nothing is saved.
 */
/** A role-memory section's list lines as a plain numbered list (#320): no Markdown block on the page. */
function QuestionLines({ markdown, limit }: { markdown: string; limit: number }) {
  const lines = markdown.split("\n").filter((line) => /^\s*(?:[-*]|\d+[.)])\s+/.test(line)).map((line) => line.replace(/^\s*(?:[-*]|\d+[.)])\s+/, "").replace(/[*_`]/g, "").trim()).filter(Boolean).slice(0, limit);
  if (!lines.length) return <p className="muted">None recorded yet.</p>;
  return <ol className="ivd-list">{lines.map((line) => <li key={line}>{line}</li>)}</ol>;
}

function LearningsView({ jobs, overviews, onOpenFile }: { jobs: JobFolderSummary[]; overviews: Record<string, InterviewOverview | null>; onOpenFile: (path: string) => void }) {
  const [texts, setTexts] = useState<{ memory: string; voice: string; banks: string[]; stories: Record<string, string> }>({ memory: "", voice: "", banks: [], stories: {} });
  const [memoryPath, setMemoryPath] = useState<string | null>(null);
  const bankPaths = useMemo(() => Object.values(overviews).flatMap((overview) => overview?.rounds.map((round) => round.artifactPaths.questionBank).filter((path): path is string => Boolean(path)) ?? []), [overviews]);
  useEffect(() => {
    let cancelled = false;
    const read = (path: string) => window.sensei.files.preview(path).then((preview) => preview.content ?? "").catch(() => "");
    // Role memory files are listed in the index (one per role family); their patterns are combined here.
    const memoryPaths = read("debrief/interview-memory/role-index.json").then((raw) => { try { return ((JSON.parse(raw) as { roles?: Array<{ path?: string }> }).roles ?? []).map((role) => role.path).filter((path): path is string => Boolean(path)); } catch { return []; } });
    void Promise.all([memoryPaths.then((paths) => Promise.all(paths.map(read))), read("profile/interview_voice.md"), Promise.all(bankPaths.map(read)), read("profile/story_bank.md")])
      .then(([memories, voice, banks, stories]) => { if (!cancelled) setTexts({ memory: memories.join("\n\n"), voice, banks, stories: storyTitles(stories) }); });
    void memoryPaths.then((paths) => { if (!cancelled) setMemoryPath(paths[0] ?? null); });
    return () => { cancelled = true; };
  }, [bankPaths.join("|")]);
  const learn = useMemo(() => computeLearnings(jobs), [jobs]);
  const percent = (part: number, whole: number) => whole ? ` · ${Math.round((part / whole) * 100)}%` : "";
  const money = (value: number | null) => value === null ? "—" : `$${Math.round(value / 1000)}k`;
  const storyCounts = new Map<string, number>();
  for (const bank of texts.banks) for (const match of bank.matchAll(/\*\*(?:Proof|Real example|Closest real experience):?\*\*:?[^\n]*/gi)) for (const id of new Set(match[0].match(/\bS\d{1,2}\b/g) ?? [])) storyCounts.set(id, (storyCounts.get(id) ?? 0) + 1);
  const section = (markdown: string, heading: RegExp) => { const lines = markdown.split("\n"); const start = lines.findIndex((line) => /^##\s/.test(line) && heading.test(line)); if (start < 0) return ""; const end = lines.findIndex((line, index) => index > start && /^##\s/.test(line)); return lines.slice(start + 1, end < 0 ? undefined : end).join("\n"); };
  const fixes = section(texts.voice, /delivery fixes/i).split("\n").filter((line) => /^\s*-\s/.test(line)).map((line) => { const [fix, , , status] = line.replace(/^\s*-\s*/, "").split(/\s+—\s+/); return { fix: fix ?? line, status: (status ?? "").replace(/^Status\s*/i, "") }; });
  const recruiterQuestions = section(texts.memory, /^##\s*recruiter/i);
  const managerQuestions = section(texts.memory, /hiring manager/i);
  return <div className="learnings">
    <ScoreTrend />
    {learn.unrecorded > 0 && <p className="learn-note" role="status">{plural(learn.unrecorded, "job")} with interview prep {learn.unrecorded === 1 ? "has" : "have"} no recorded interviews yet, so {learn.unrecorded === 1 ? "it isn't" : "they aren't"} counted below. Record them in each job's "What happened?" (Jobs ⋯ → Data health lists them).</p>}
    <Section id="learn-1" title="How far applications got" defaultOpen={true}>
      <dl className="learn-stats">
        <div><dt>Applied</dt><dd className="tabular">{learn.applied}</dd></div>
        <div><dt>Got an interview</dt><dd className="tabular">{learn.interviewed}<small>{percent(learn.interviewed, learn.applied)}</small></dd></div>
        {learn.funnel.filter((row) => row.stage !== "recruiter").map((row) => <div key={row.stage}><dt>Reached {STAGE_LABELS[row.stage].toLowerCase()}</dt><dd className="tabular">{row.count}<small>{percent(row.count, learn.interviewed)}</small></dd></div>)}
      </dl>
    </Section>
    <Section id="learn-2" title="Did fit predict how far you got?" defaultOpen={true}>
      <table className="learn-table"><thead><tr><th>Furthest stage</th><th>Jobs</th><th>Average fit</th></tr></thead>
        <tbody>{learn.fitByStage.map((row) => <tr key={row.stage}><td>{STAGE_LABELS[row.stage]}</td><td className="tabular">{row.jobs}</td><td className="tabular">{row.averageFit?.toFixed(2) ?? "—"}</td></tr>)}</tbody></table>
    </Section>
    {(learn.bySetup.length > 0 || learn.pay.interviewed !== null) && <Section id="learn-3" title="Which jobs gave interviews" defaultOpen={false}>
      <table className="learn-table"><thead><tr><th>Jobs</th><th>Applied</th><th>Got an interview</th></tr></thead>
        <tbody>{learn.bySetup.map((row) => <tr key={row.label}><td>{row.label}</td><td className="tabular">{row.applied}</td><td className="tabular">{row.interviewed}{percent(row.interviewed, row.applied)}</td></tr>)}</tbody></table>
      {learn.bySettings.length > 0 && <table className="learn-table"><thead><tr><th>Agy settings the drafts were made under</th><th>Applied</th><th>Got an interview</th></tr></thead>
        <tbody>{learn.bySettings.map((row) => <tr key={row.band}><td>{row.label}</td><td className="tabular">{row.applied}</td><td className="tabular">{row.interviewed}{percent(row.interviewed, row.applied)}</td></tr>)}</tbody></table>}
      <p className="learn-note">Median posted pay: <strong className="tabular">{money(learn.pay.interviewed)}</strong> for jobs with an interview, <strong className="tabular">{money(learn.pay.notInterviewed)}</strong> for the rest.</p>
    </Section>}
    {learn.gapTerms.length > 0 && <Section id="learn-4" title="Gaps in applications that got no interview" defaultOpen={false}>
      <ul className="learn-fixes">{learn.gapTerms.map((row) => <li key={row.term}><span>{row.term}</span><small>{row.noInterview} with no interview · {row.interviewed} with one</small></li>)}</ul>
    </Section>}
    {learn.reasons.length > 0 && <Section id="learn-5" title="Why it ended, in your words" defaultOpen={false}>
      <ul className="learn-fixes">{learn.reasons.map((row) => <li key={row.jobId}><span>{row.company}: {row.reason}</span><small>{row.stage}</small></li>)}</ul>
    </Section>}
    <Section id="learn-6" title="Questions asked most" defaultOpen={false}>
      <div className="learn-columns">
        <div><h4>Recruiter</h4><QuestionLines markdown={recruiterQuestions} limit={10} /></div>
        <div><h4>Hiring manager</h4><QuestionLines markdown={managerQuestions} limit={8} /></div>
      </div>
      {memoryPath && <button className="btn-link" onClick={() => onOpenFile(memoryPath)}>All patterns and interviewer feedback</button>}
    </Section>
    {fixes.length > 0 && <Section id="learn-7" title="Delivery fixes" defaultOpen={false}>
      <ul className="learn-fixes">{fixes.map((item) => <li key={item.fix}><span>{item.fix}</span><small>{item.status || "no status"}</small></li>)}</ul>
      <button className="btn-link" onClick={() => onOpenFile("profile/interview_voice.md")}>Open interview voice</button>
    </Section>}
    {storyCounts.size > 0 && <Section id="learn-8" title="Stories used most in prep" defaultOpen={false}>
      <ul className="learn-fixes">{[...storyCounts.entries()].sort((a, b) => b[1] - a[1]).map(([id, count]) => <li key={id}><span>{id}{texts.stories[id] ? ` · ${texts.stories[id]}` : ""}</span><small>{count} card{count === 1 ? "" : "s"}</small></li>)}</ul>
    </Section>}
  </div>;
}

const RECORDING_STATE: Record<RecordingInfo["state"], string> = { new: "New", changed: "Fuller version", imported: "Imported", duplicate: "Duplicate", skipped: "Skipped" };
const RECORDING_KIND: Record<RecordingInfo["kind"], string> = { interview: "Interview", practice: "Practice", notes: "Notes" };
const addedOn = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", ...(new Date(iso).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
const CONTENT_SOURCES: Array<{ path: string; title: string; what: string }> = [
  { path: "profile/story_bank.md", title: "Story bank", what: "Your best real examples; each prep round uses different ones." },
  { path: "profile/interview_voice.md", title: "Interview voice", what: "Your phrases, how you structure answers, and the delivery fixes you're working on." },
  { path: "debrief/interview-memory", title: "Role memory", what: "Questions asked most in each round, practical formats, and interviewer feedback." },
  { path: "context/structured/interview-stories.md", title: "Interview stories", what: "Work stories you told in interviews, usable as career evidence once checked in Career context." },
];

/**
 * What Agy uses for interview prep, and the recordings that haven't reached it yet. "Update" sends Agy only the new
 * recordings; afterwards the app compares the content with its backup, puts back anything removed without a better
 * replacement, and shows what changed.
 */
function YourContent({ jobs, onSendPrompt, onChanged, onOpenFile }: { jobs: JobFolderSummary[]; onSendPrompt: (action: Pick<JobAction, "prompt" | "label">) => void; onChanged: () => void; onOpenFile: (path: string) => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof window.sensei.content.recordings>> | null>(null);
  const [review, setReview] = useState<ContentReviewInfo | null>(null);
  const [keepOld, setKeepOld] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const load = () => window.sensei.content.recordings().then(setData).catch((caught) => setMessage(messageOf(caught, "Couldn't read your recordings.")));
  // Opening the list means what's in it is no longer new: the sidebar badge clears (U134).
  useEffect(() => { void load(); void window.sensei.content.markSeen().then(onChanged).catch(() => undefined); }, []);
  // Files placed in the recordings folder by hand show up without a restart (#16).
  useEffect(() => window.sensei.workspace.onChanged((paths) => { if (!paths.length || paths.some(isRecordingPath)) { void load(); onChanged(); } }), []);
  const jobName = (id: string | null) => { const job = id ? jobs.find((candidate) => candidate.id === id) : null; return job ? `${job.company ?? displayJobName(job.name)}${job.title ? `, ${job.title}` : ""}` : null; };
  // Newest first; files too short to learn from fold under the list with one Skip (U134).
  const { worth, short } = splitWaiting(data?.recordings ?? []);
  const debriefReviews = useDebriefReviews();
  worth.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  const flagged = (data?.recordings ?? []).filter((recording) => recording.state === "duplicate");
  // Imported recordings and what they were used for, newest import first (#17).
  const imported = (data?.recordings ?? []).filter((recording) => recording.state === "imported").sort((a, b) => (b.importedAt ?? "").localeCompare(a.importedAt ?? ""));
  async function run(task: () => Promise<void>, failure: string) {
    setBusy(true); setMessage("");
    try { await task(); } catch (caught) { setMessage(messageOf(caught, failure)); } finally { setBusy(false); await load(); onChanged(); }
  }
  const check = () => run(async () => { setReview(await window.sensei.content.reviewUpdate()); setKeepOld(new Set()); }, "Couldn't check the update.");
  const finish = () => run(async () => { const { restored } = await window.sensei.content.finishUpdate([...keepOld]); setReview(null); setMessage(restored ? `Update saved. ${plural(restored, "item")} removed without a better replacement ${restored === 1 ? "was" : "were"} put back.` : "Update saved."); }, "Couldn't finish the update.");
  const undo = () => run(async () => { await window.sensei.content.undoUpdate(); setReview(null); setMessage("The update was undone; your content is back as it was."); }, "Couldn't undo the update.");
  const snippet = (text: string) => text.replace(/^#+\s*|^\s*[-*]\s+|^\|\s*/gm, "").replace(/\s+/g, " ").slice(0, 140);
  return <div className="your-content">
    <section className="iv-section">
      <h3>Not read yet{worth.length ? <span className="muted"> {worth.length}</span> : null}</h3>
      {data?.pending ? <div className="onboarding-result" role="status">
        <strong>Update in progress</strong>
        <p>Agy is importing {plural(data.pending.recordings.length, "recording")} (started {new Date(data.pending.startedAt).toLocaleString()}). Confirm its proposals in the Agy panel; once it has saved, review the changes here.</p>
        <ul className="recording-list">{data.pending.recordings.map((recording) => <li key={recording.path}><span className="setup-state">Importing</span><span><strong>{recording.path.replace(/^debrief\//, "")}</strong></span></li>)}</ul>
        <div className="onboarding-actions"><button className="btn-primary" disabled={busy} onClick={() => void check()}>Review changes</button><button className="btn-quiet" disabled={busy} onClick={() => void undo()}>Undo the update</button></div>
      </div> : <>
        {worth.length ? <ul className="recording-list">{worth.map((recording) => <li key={recording.path}>
          <span className="setup-state">{recording.state === "changed" ? RECORDING_STATE.changed : RECORDING_KIND[recording.kind]}</span>
          <span><strong>{recording.path.split("/").pop()}</strong><small>{addedOn(recording.addedAt)} · {jobName(recording.jobId) ?? "Not linked to a job"}</small></span>
          <button className="btn-link" onClick={() => onOpenFile(recording.path)}>Open</button>
          <button className="btn-link" disabled={busy} onClick={() => void run(() => window.sensei.content.skip([recording.path]), "Couldn't skip it.")}>Skip</button>
          {debriefReviews[recording.path] && <div className="recording-review"><DebriefReviewBlock path={recording.path} entry={debriefReviews[recording.path]} /></div>}
        </li>)}</ul> : <p className="muted">Nothing waiting. Add a transcript or your notes below and it shows up here.</p>}
        {short.length > 0 && <details className="recording-short">
          <summary>Too short to learn from ({short.length})</summary>
          <p className="muted">Learn from new recordings still reads these unless you skip them.</p>
          <ul className="recording-list">{short.map((recording) => <li key={recording.path}>
            <span className="setup-state">{recording.words} words</span>
            <span><strong>{recording.path.split("/").pop()}</strong><small>{addedOn(recording.addedAt)}</small></span>
            <button className="btn-link" onClick={() => onOpenFile(recording.path)}>Open</button>
          </li>)}</ul>
          <button className="btn-quiet" disabled={busy} onClick={() => void run(() => window.sensei.content.skip(short.map((recording) => recording.path)), "Couldn't skip them.")}>Skip these</button>
        </details>}
        <RecordingAdder jobs={jobs} onAdded={(message) => { setMessage(message); void load(); onChanged(); }} />
        {flagged.length > 0 && <p className="learn-note">{flagged.map((recording) => `${recording.path.replace(/^debrief\//, "")} is an exact copy of ${recording.duplicateOf?.replace(/^debrief\//, "")}`).join("; ")}. Copies are never imported twice; if one is filed under the wrong company, move or delete it.</p>}
      </>}
      {message && <p role="status" className="export-note">{message}</p>}
    </section>
    {!data?.pending && <TunePanel key={[...worth, ...short].map((recording) => recording.path).join("|")} area="interviews" title="Learn from new recordings" what="Agy suggests updates to your story bank, interview voice, role memory, and interview stories. You pick what to apply." onSendPrompt={onSendPrompt} onOpenFile={onOpenFile} onApplied={() => { void load(); onChanged(); }} />}
    {review && <section className="iv-section content-review" aria-label="What the update changed">
      <h3>What the update changed</h3>
      {!review.changeListFound && <p className="learn-note">Agy didn't write its change list, so anything removed or shortened will be put back.</p>}
      <p>{plural(review.added.length, "addition")} · {plural(review.upgraded.length, "upgrade")} · {plural(review.replaced.length, "replacement")}{review.lost.length ? ` · ${plural(review.lost.length, "item")} removed without a replacement (will be put back)` : ""}</p>
      {review.added.length > 0 && <details><summary>Added</summary><ul>{review.added.slice(0, 30).map((item) => <li key={item.file + item.key}>{snippet(item.text)} <small className="muted">{item.file}</small></li>)}</ul></details>}
      {review.upgraded.length > 0 && <details><summary>Upgraded</summary><ul>{review.upgraded.map(({ after }) => <li key={after.file + after.key}>{snippet(after.text)} <small className="muted">{after.file}</small></li>)}</ul></details>}
      {review.replaced.length > 0 && <div><h4>Replaced by something better</h4><ul className="content-replaced">{review.replaced.map((entry) => { const id = `${entry.before.file}#${entry.before.key}`; return <li key={id}>
        <span><s>{snippet(entry.before.text)}</s> → {snippet(entry.replacement)}{entry.why && <small className="muted"> ({entry.why})</small>}</span>
        <label><input type="checkbox" checked={keepOld.has(id)} onChange={(event) => setKeepOld((current) => { const next = new Set(current); if (event.target.checked) next.add(id); else next.delete(id); return next; })} /> Keep the old version too</label>
      </li>; })}</ul></div>}
      {review.lost.length > 0 && <details open><summary>Removed without a replacement (will be put back)</summary><ul>{review.lost.map(({ before }) => <li key={before.file + before.key}>{snippet(before.text)} <small className="muted">{before.file}</small></li>)}</ul></details>}
      <div className="onboarding-actions"><button className="btn-primary" disabled={busy} onClick={() => void finish()}>Save the update</button><button className="btn-quiet" disabled={busy} onClick={() => void undo()}>Undo everything</button></div>
    </section>}
    {imported.length > 0 && <section className="iv-section">
      <details>
        <summary><h3 className="inline-heading">Imported recordings</h3> <span className="muted">{plural(imported.length, "recording")}</span></summary>
        <ul className="recording-list">{imported.slice(0, 30).map((recording) => <li key={recording.path}>
          <span className="setup-state">{recording.importedAt ? new Date(recording.importedAt).toLocaleDateString() : "Earlier"}</span>
          <span><strong>{recording.path.replace(/^debrief\//, "")}</strong><small>{recording.importedAt ? `Used in: ${usedInText(recording.usedIn ?? [])}${recording.usedInShared ? " (shared)" : ""}` : "Imported before the app kept track"}</small></span>
          <button className="btn-link" onClick={() => onOpenFile(recording.path)}>Open</button>
        </li>)}</ul>
      </details>
    </section>}
    <section className="iv-section">
      <h3>What Agy uses for interview prep</h3>
      <ul className="recording-list">{CONTENT_SOURCES.map((source) => <li key={source.path}>
        <span className="setup-state">{source.path.endsWith(".md") ? "File" : "Folder"}</span>
        <span><strong>{source.title}</strong><small>{source.what}</small></span>
        <button className="btn-link" onClick={() => onOpenFile(source.path)}>Open</button>
      </li>)}</ul>
    </section>
  </div>;
}

/** Interviews → Your content → Add recordings (#16): pick the kind and the job, then Add files or drop them. */
function RecordingAdder({ jobs, onAdded }: { jobs: JobFolderSummary[]; onAdded: (message: string) => void }) {
  const [kind, setKind] = useState<RecordingKind>("interview");
  const [jobId, setJobId] = useState("");
  const [over, setOver] = useState(false);
  const [pasted, setPasted] = useState("");
  // Only jobs that are Interviewing can be linked (#248); a job already picked stays listed.
  const sorted = jobs.filter((job) => effectiveStatus(job) === "interviewing" || job.id === jobId).sort((a, b) => (a.company ?? a.name).localeCompare(b.company ?? b.name));
  async function add(paths?: string[]) {
    try {
      const result = paths ? await window.sensei.content.importRecordingPaths(paths, kind, jobId || null) : await window.sensei.content.addRecordings(kind, jobId || null);
      if (!result.added.length && !result.skipped.length) return;
      const skipped = result.skipped.filter((item) => !item.reason.startsWith("already added"));
      onAdded([result.added.length ? `Added ${plural(result.added.length, "file")}.` : "", ...skipped.map((item) => `${item.name}: ${item.reason}.`)].filter(Boolean).join(" "));
    } catch (caught) { onAdded(messageOf(caught, "Couldn't add those files.")); }
  }
  async function addPasted() {
    try {
      await window.sensei.content.importRecordingText(pasted, kind, jobId || null);
      setPasted("");
      onAdded("Added your notes.");
    } catch (caught) { onAdded(messageOf(caught, "Couldn't add those notes.").replace(/^Error invoking remote method '[^']+': (Error: )?/, "")); }
  }
  return <div className={`context-add${over ? " is-over" : ""}`} aria-label="Add recordings"
    onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setOver(true); } }}
    onDragLeave={() => setOver(false)}
    onDrop={(event) => { event.preventDefault(); setOver(false); const paths = [...event.dataTransfer.files].map((file) => window.sensei.files.pathForFile(file)).filter(Boolean); if (paths.length) void add(paths); }}>
    <div className="segmented" role="group" aria-label="Kind of recording">
      <button aria-pressed={kind === "interview"} onClick={() => setKind("interview")}>Real interview</button>
      <button aria-pressed={kind === "practice"} onClick={() => setKind("practice")}>Practice interview</button>
    </div>
    <textarea className="debrief-paste" value={pasted} onChange={(event) => setPasted(event.target.value)} rows={4} placeholder="Paste notes or a transcript" aria-label="Paste notes or a transcript" />
    {kind === "interview" && sorted.length > 0 && <details className="debrief-job"><summary>{jobId ? `Linked to ${(() => { const job = sorted.find((candidate) => candidate.id === jobId); return job?.company ?? jobId; })()}` : "Link to a job (optional)"}</summary><label className="search-field"><span>Job</span><select value={jobId} onChange={(event) => setJobId(event.target.value)}>
      <option value="">No job</option>
      {sorted.map((job) => <option key={job.id} value={job.id}>{job.company ?? displayJobName(job.name)}{job.title ? `, ${job.title}` : ""}</option>)}
    </select></label></details>}
    <div className="context-add-actions">
      <button className="btn-primary" disabled={!pasted.trim()} onClick={() => void addPasted()}>Add notes</button>
      <button className="btn-quiet" onClick={() => void add()}>Add files</button>
      <span className="muted">or drop files here</span>
    </div>
  </div>;
}
