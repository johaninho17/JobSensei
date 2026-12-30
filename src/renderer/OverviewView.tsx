/** Dashboard (#490, named Overview until #839): how your search is going, from data the app already has. Not a Today page (U91): no tasks, only
 * what needs you when something does, your numbers, and Agy's quota. The app still opens on Jobs. */
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { StagePill } from "./StagePill";
import { TASK_DEFAULTS, poolLabel } from "../shared/agy-models";
import { formatElapsed } from "../shared/duration";
import { computeLearnings } from "../shared/learnings";
import { computeOverview, overviewLayout } from "../shared/overview";
import { asJob } from "../shared/application-history";
import { TRACKER_LABELS, draftedLabel, effectiveAppliedAt, effectiveStatus } from "../shared/tracker";
import type { AgyUsageView, JobFolderSummary, RememberedApplication } from "../shared/schemas";
import { Section } from "./Section";
import { formatJobDate } from "./app-shared";
import { AppPage, Panel, PanelGrid, Stat } from "./Templates";
import { LearningsView } from "./InterviewsHome";
import type { JobsFilter, JobsTab } from "./JobsHome";

const pct = (value: number | null) => value === null ? "—" : `${Math.round(value * 100)}%`;

/** "Company, title (rejected, applied Dec 3)": one application in words. */
export function describeApplication(job: JobFolderSummary): string {
  const applied = effectiveAppliedAt(job);
  const status = effectiveStatus(job);
  return `${[job.company, job.title].filter(Boolean).join(", ") || job.name} (${[!(applied && status === "applied") && TRACKER_LABELS[status].toLowerCase(), applied && `applied ${formatJobDate(applied)}`].filter(Boolean).join(", ")})`;
}

export function OverviewView({ jobs, deleted, onForget, onArchiveQuiet, onOpenJobs, onOpenList, onOpenInterviews }: { jobs: JobFolderSummary[]; /** Applications whose job was deleted: counted here, and listed at the end (#648). */ deleted: RememberedApplication[]; onForget: (application: RememberedApplication) => void; /** Archives applications with no reply, now and from then on (#650); null once that is on. */ onArchiveQuiet: (() => void) | null; onOpenJobs: () => void; /** Opens Jobs on exactly the jobs a line counts. */ onOpenList: (tab: JobsTab, filter?: JobsFilter) => void; onOpenInterviews: () => void }) {
  const view = useMemo(() => computeOverview(jobs, deleted.map(asJob)), [jobs, deleted]);
  const learn = useMemo(() => computeLearnings([...jobs, ...deleted.map(asJob)]), [jobs, deleted]);
  const layout = overviewLayout(view, learn);
  const [usage, setUsage] = useState<AgyUsageView | null>(null);
  useEffect(() => { void window.sensei.terminal.usage?.().then(setUsage).catch(() => undefined); }, []);
  const needs = [
    // Drafted is not checked: the count matches the Drafted view it opens, and never claims the drafts are ready (U207).
    view.readyToSend > 0 && { text: `${view.readyToSend} ${draftedLabel() === "Drafted" ? "drafted, not sent" : "ready to send"}`, shown: <>{view.readyToSend} <StagePill stage="drafted" />{draftedLabel() === "Drafted" && " not sent"}</>, action: "Review", go: () => onOpenList("ready") },
    view.stale > 0 && { text: `${view.stale} applied over 30 days ago with no news`, shown: <>{view.stale} <StagePill stage="applied" /> over 30 days ago with no news</>, action: "Review", go: () => onOpenList("applied", "quiet"), also: onArchiveQuiet && { action: "Archive", go: onArchiveQuiet } },
  ].filter((item): item is { text: string; shown: ReactElement; action: string; go: () => void; also?: { action: string; go: () => void } | null } => Boolean(item));
  const peak = Math.max(1, ...view.months.map((month) => month.applied));
  const tasks = (usage?.tasks ?? []).filter((task) => task.runs > 0).sort((a, b) => b.runs - a.runs);

  return <AppPage className="ov-page" title="Dashboard">
    {needs.length > 0 && <div className="ov-needs" role="status" aria-label="Needs you">
      {needs.map((item) => <span key={item.text} className="ov-need"><span>{item.shown}</span> <button className="btn-link" aria-label={`${item.action} ${item.text}`} onClick={item.go}>{item.action}</button>{item.also && <> <button className="btn-link" aria-label={`${item.also.action} ${item.text}`} onClick={item.also.go}>{item.also.action}</button></>}</span>)}
    </div>}
    {/* Nothing applied yet: one line and one action, no cards of zeros (U191). The needs line already offers Jobs. */}
    {layout.empty && <p className="empty-line">Nothing applied yet.{needs.length === 0 && <button className="btn-quiet" onClick={onOpenJobs}>Go to Jobs</button>}</p>}
    {!layout.empty && <PanelGrid columns={4}>
      <Stat label="Applied this month" value={view.appliedThisMonth} note={`${view.appliedLastMonth} last month`} />
      <Stat label="Reached an interview, last 3 months" value={pct(view.rateRecent)} note={`${pct(view.rateEarlier)} before that`} />
      <Stat label="Live applications" value={view.active} note={`${view.interviewingNow} interviewing now`} />
      <Stat label="Reached an interview, all time" value={view.interviewed} note={`${pct(view.applied ? view.interviewed / view.applied : null)} of ${view.applied}`} />
    </PanelGrid>}
    {(layout.chart || layout.byFit) && <PanelGrid columns={2}>
      {layout.chart && <Panel title="Applications and interviews by month">
        <div className="ov-chart" role="table" aria-label="Applied and reached an interview, by the month applied">
          {view.months.map((month) => <div key={month.month} className="ov-chart-col" role="row">
            <div className="ov-chart-bars" aria-hidden="true">
              <span className="ov-bar is-applied" style={{ height: `${(month.applied / peak) * 100}%` }} />
              <span className="ov-bar is-interviewed" style={{ height: `${(month.interviewed / peak) * 100}%` }} />
            </div>
            <span className="ov-chart-num tabular" role="cell">{month.applied}<small> · {month.interviewed}</small></span>
            <span className="ov-chart-label" role="rowheader">{month.label}</span>
          </div>)}
        </div>
        <p className="ov-legend"><span className="ov-key"><span className="ov-dot is-applied" />Applied</span><span className="ov-key"><span className="ov-dot is-interviewed" />Reached an interview (by month applied)</span></p>
      </Panel>}

      {layout.byFit && <Panel title="What reaches interviews">
        <table className="learn-table"><thead><tr><th>Score</th><th>Applied</th><th>Interview</th></tr></thead>
          <tbody>{view.byFit.map((row) => <tr key={row.label}><td>{row.label}</td><td className="tabular">{row.applied}</td><td className="tabular">{row.interviewed} · {pct(row.applied ? row.interviewed / row.applied : null)}</td></tr>)}</tbody>
        </table>
      </Panel>}
    </PanelGrid>}

    {FEATURES.learnings && <LearningsView learn={learn} layout={layout} />}
    {deleted.length > 0 && <Section id="overview-deleted" title="Deleted jobs, still counted" count={deleted.length} defaultOpen={false}>
      <ul className="learn-fixes">{deleted.map((entry) => <li key={asJob(entry).id}><span>{describeApplication(asJob(entry))}</span><button className="btn-link" aria-label={`Forget ${describeApplication(asJob(entry))}`} onClick={() => onForget(entry)}>Forget</button></li>)}</ul>
    </Section>}
    {/* Your results first; how Agy's runs went comes last. */}
    {usage && (usage.limits.length > 0 || tasks.length > 0) && <Panel title="Agy">
      <div className="ov-agy">
        {usage.limits.length > 0 && <ul className="ov-quota">{usage.limits.map((limit) => <li key={`${limit.pool}-${limit.window}`}><span>{poolLabel(limit.pool)}, {limit.window === "weekly" ? "this week" : "5 hours"}</span><span className="ov-meter" aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(100, limit.remaining))}%` }} /></span><span className="tabular">{limit.remaining}% left</span></li>)}</ul>}
        {tasks.length > 0 && <table className="learn-table"><thead><tr><th>Task</th><th>Runs</th><th>Usual time</th></tr></thead>
          <tbody>{tasks.map((task) => <tr key={task.task}><td>{TASK_DEFAULTS[task.task].label}</td><td className="tabular">{task.runs}{task.failed ? ` · ${task.failed} failed` : ""}</td><td className="tabular">{task.typicalSeconds === null ? "—" : formatElapsed(task.typicalSeconds)}</td></tr>)}</tbody>
        </table>}
      </div>
    </Panel>}
  </AppPage>;
}
