// The Agy page's first view (#562, ledger U202 mock L): one card per run with its steps and time, and at the right the
// queue and the quota that is left. Sending and chatting stay in the Agy panel; the queue is changed on Jobs.
import { useEffect, useState } from "react";
import { formatElapsed } from "../shared/duration";
import { stoppedItem } from "../shared/job-queue";
import type { AgyActivity, AgyUsageView, JobFolderSummary, JobQueue } from "../shared/schemas";
import { poolLabel } from "../shared/agy-models";
import { jobCompany, plural } from "./app-shared";
import { DetailColumns, Panel } from "./Templates";
import { EmptyLine, Loading, Problem } from "./States";

/** A draft that ended with failed checks is "Failed"; one that never reached its check "Stopped"; a search whose Agy part failed "Done in part". */
const resultLabel = (entry: AgyActivity) => entry.result === "running" ? "Running" : entry.result !== "failed" ? (entry.kind === "search" && entry.result === "warnings" ? "Done in part" : "Done") : entry.steps?.some((step) => step.state === "now" || step.state === "next") ? "Stopped" : "Failed";
/** Cards shown before "Show all". */
const FIRST = 15;

const whenText = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const resetText = (iso: string | null) => {
  if (!iso) return "";
  const hours = Math.max(0, (Date.parse(iso) - Date.now()) / 3_600_000);
  return hours < 1 ? "resets within the hour" : hours < 48 ? `resets in ${Math.round(hours)} h` : `resets in ${Math.round(hours / 24)} days`;
};

/** One run: what it was, how it went, and for a draft where its time was spent. */
export function RunCard({ entry, now, onOpen }: { entry: AgyActivity; now: number; onOpen?: (open: AgyActivity["open"]) => void }) {
  const seconds = entry.result === "running" ? (now - Date.parse(entry.at)) / 1000 : entry.durationSeconds;
  return <li className={`run-card is-${entry.kind === "search" && entry.result === "warnings" ? "part" : entry.result}`}>
    <div className="run-card-head">
      <span className="run-card-state">{resultLabel(entry)}</span>
      <strong>{entry.label}</strong>
      {seconds !== null && seconds >= 1 && <span className="run-card-time tabular">{formatElapsed(seconds)}</span>}
    </div>
    {entry.steps && <ol className="run-steps" aria-label="Steps">{entry.steps.map((step) => <li key={step.label} className={`is-${step.state}`}>
      {step.label}{step.seconds !== null && step.seconds > 0 && <span className="tabular"> {formatElapsed(step.seconds)}</span>}
      <span className="sr-only">{step.state === "done" ? ", done" : step.state === "failed" ? ", failed" : step.state === "now" ? ", in progress" : ", not reached"}</span>
    </li>)}</ol>}
    <p className="run-card-foot"><span>{[whenText(entry.at), entry.where === "background" ? "in the background" : null, entry.detail].filter(Boolean).join(" · ")}</span>
      {onOpen && <button className="btn-link" aria-label={`Open ${entry.label}`} onClick={() => onOpen(entry.open)}>Open</button>}</p>
  </li>;
}

/** The queue in a few lines: what runs, what waits, and what stopped it. */
export function QueuePanel({ queue, jobs, onOpenJobs }: { queue: JobQueue; jobs: JobFolderSummary[]; onOpenJobs: () => void }) {
  const items = queue.items.filter((item) => item.status !== "done");
  const stopped = stoppedItem(queue);
  const nameOf = (item: JobQueue["items"][number]) => {
    const job = jobs.find((candidate) => candidate.id === item.jobId);
    return job ? `${jobCompany(job)}, ${job.title ?? "role"}` : item.label ?? item.url ?? "Pasted job description";
  };
  const stateOf = (item: JobQueue["items"][number]) => item.status === "running" ? "Running" : item.status === "needs_attention" ? "Needs attention" : stopped ? "Held" : !queue.autoRun && !item.manual ? "Paused" : "Waiting";
  return <Panel title="Queue" action={items.length ? <button className="btn-link" onClick={onOpenJobs}>Open on Jobs</button> : undefined}>
    {items.length ? <ul className="rail-queue">{items.slice(0, 6).map((item) => <li key={item.id} className={`is-${item.status}`}><span>{nameOf(item)}</span><small>{stateOf(item)}</small></li>)}
      {items.length > 6 && <li><span className="muted">and {items.length - 6} more</span></li>}</ul>
      : <EmptyLine>No jobs waiting.</EmptyLine>}
  </Panel>;
}

export function QuotaPanel() {
  const [usage, setUsage] = useState<AgyUsageView | null>(null);
  const [reading, setReading] = useState(true);
  const load = (fresh: boolean) => { setReading(true); void Promise.resolve(window.sensei.terminal.usage?.(fresh) ?? null).then(setUsage, () => setUsage(null)).finally(() => setReading(false)); };
  useEffect(() => load(false), []);
  return <Panel title="Quota left" action={<button className="btn-link" disabled={reading} onClick={() => load(true)}>{reading ? "Reading…" : "Refresh"}</button>}>
    {usage?.limits.length ? <ul className="rail-quota">{usage.limits.map((limit) => <li key={`${limit.pool}-${limit.window}`}>
      <span>{poolLabel(limit.pool)}, {limit.window === "weekly" ? "this week" : "five hours"}</span><strong className="tabular">{limit.remaining}%</strong>
      <meter min={0} max={100} low={15} high={40} optimum={100} value={limit.remaining} aria-label={`${limit.remaining}% left`} />
      {limit.resetsAt && <small>{resetText(limit.resetsAt)}</small>}
    </li>)}</ul> : <EmptyLine>{reading ? "Reading Agy's quota…" : "Quota isn't available right now."}</EmptyLine>}
  </Panel>;
}

/** Everything Agy did, in the panel and in the background, in one list (#33; data: electron/agy-activity.ts). */
export function AgyRuns({ queue, jobs, onOpenJobs, onOpen }: { queue: JobQueue; jobs: JobFolderSummary[]; onOpenJobs: () => void; onOpen?: (open: AgyActivity["open"]) => void }) {
  const [entries, setEntries] = useState<AgyActivity[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const running = Boolean(entries?.some((entry) => entry.result === "running"));
  useEffect(() => {
    const load = () => void window.sensei.app.agyActivity().then((next) => { setEntries(next); setFailed(false); }, () => setFailed(true));
    load();
    // While something runs, its card moves on within seconds; otherwise a slow look is enough.
    const timer = window.setInterval(load, running ? 4_000 : 15_000);
    return () => window.clearInterval(timer);
  }, [running]);
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [running]);
  const shown = all ? entries ?? [] : (entries ?? []).slice(0, FIRST);
  return <DetailColumns
    main={failed && !entries ? <Problem>Couldn't read Agy's runs.</Problem>
      : !entries ? <Loading>Reading Agy's runs…</Loading>
      : !entries.length ? <EmptyLine>Nothing has run yet. Drafts, interview prep and searches show here.</EmptyLine>
      : <>
        <ul className="run-cards" aria-label="Runs, newest first">{shown.map((entry) => <RunCard key={entry.id} entry={entry} now={now} onOpen={onOpen} />)}</ul>
        {shown.length < entries.length && <button className="btn-quiet" onClick={() => setAll(true)}>Show all {plural(entries.length, "run")}</button>}
      </>}
    rail={<><QueuePanel queue={queue} jobs={jobs} onOpenJobs={onOpenJobs} /><QuotaPanel /></>} />;
}
