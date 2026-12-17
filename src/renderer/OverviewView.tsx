/** Overview (#490): how your search is going, from data the app already has. Not a Today page (U91): no tasks, only
 * what needs you when something does, your numbers, and Agy's quota. The app still opens on Jobs. */
import { useEffect, useMemo, useState } from "react";
import { TASK_DEFAULTS, poolLabel } from "../shared/agy-models";
import { formatElapsed } from "../shared/duration";
import { computeLearnings } from "../shared/learnings";
import { computeOverview, overviewLayout } from "../shared/overview";
import type { AgyUsageView, JobFolderSummary } from "../shared/schemas";
import { BentoCard, PageHead } from "./BentoPrimitives";
import { LearningsView } from "./InterviewsHome";

const pct = (value: number | null) => value === null ? "—" : `${Math.round(value * 100)}%`;

export function OverviewView({ jobs, unreadRecordings, onOpenJobs, onOpenInterviews }: { jobs: JobFolderSummary[]; unreadRecordings: number; onOpenJobs: () => void; onOpenInterviews: () => void }) {
  const view = useMemo(() => computeOverview(jobs), [jobs]);
  const learn = useMemo(() => computeLearnings(jobs), [jobs]);
  const layout = overviewLayout(view, learn);
  const [usage, setUsage] = useState<AgyUsageView | null>(null);
  useEffect(() => { void window.sensei.terminal.usage?.().then(setUsage).catch(() => undefined); }, []);
  const needs = [
    view.readyToSend > 0 && { text: `${view.readyToSend} ready to send`, action: "Open jobs", go: onOpenJobs },
    view.stale > 0 && { text: `${view.stale} applied over 30 days ago with no news`, action: "Review", go: onOpenJobs },
    FEATURES.interviews && unreadRecordings > 0 && { text: `${unreadRecordings} new recording${unreadRecordings === 1 ? "" : "s"}`, action: "Open", go: onOpenInterviews },
  ].filter((item): item is { text: string; action: string; go: () => void } => Boolean(item));
  const peak = Math.max(1, ...view.months.map((month) => month.applied));
  const tasks = (usage?.tasks ?? []).filter((task) => task.runs > 0).sort((a, b) => b.runs - a.runs);

  return <section className="bento-page ov-page">
    <PageHead title="Overview" status={layout.empty ? undefined : `${view.applied} applied · ${view.interviewed} reached an interview`} />
    {needs.length > 0 && <div className="ov-needs" role="status" aria-label="Needs you">
      {needs.map((item) => <span key={item.text} className="ov-need">{item.text} <button className="btn-link" onClick={item.go}>{item.action}</button></span>)}
    </div>}
    {/* Nothing applied yet: one line and one action, no cards of zeros (U191). The needs line already offers Jobs. */}
    {layout.empty && <p className="empty-line">Nothing applied yet.{needs.length === 0 && <button className="btn-quiet" onClick={onOpenJobs}>Go to Jobs</button>}</p>}
    <div className="bento">
      {!layout.empty && <>
      <BentoCard className="ov-kpi"><p className="ov-kpi-value tabular">{view.appliedThisMonth}</p><p className="ov-kpi-label">Applied this month</p><p className="ov-kpi-sub">{view.appliedLastMonth} last month</p></BentoCard>
      <BentoCard className="ov-kpi"><p className="ov-kpi-value tabular">{pct(view.rateRecent)}</p><p className="ov-kpi-label">Reached an interview, last 3 months</p><p className="ov-kpi-sub">{pct(view.rateEarlier)} before that</p></BentoCard>
      <BentoCard className="ov-kpi"><p className="ov-kpi-value tabular">{view.active}</p><p className="ov-kpi-label">Live applications</p><p className="ov-kpi-sub">{view.interviewingNow} interviewing now</p></BentoCard>
      <BentoCard className="ov-kpi"><p className="ov-kpi-value tabular">{view.interviewed}</p><p className="ov-kpi-label">Reached an interview, all time</p><p className="ov-kpi-sub">{pct(view.applied ? view.interviewed / view.applied : null)} of {view.applied}</p></BentoCard>

      </>}
      {layout.chart && <BentoCard title="Applications and interviews by month" span={2}>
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
        <p className="ov-legend"><span className="ov-dot is-applied" />Applied <span className="ov-dot is-interviewed" />Reached an interview (by month applied)</p>
      </BentoCard>}

      {layout.byFit && <BentoCard title="What reaches interviews" span={2}>
        <table className="learn-table"><thead><tr><th>Fit</th><th>Applied</th><th>Interview</th></tr></thead>
          <tbody>{view.byFit.map((row) => <tr key={row.label}><td>{row.label}</td><td className="tabular">{row.applied}</td><td className="tabular">{row.interviewed} · {pct(row.applied ? row.interviewed / row.applied : null)}</td></tr>)}</tbody>
        </table>
      </BentoCard>}

      {usage && <BentoCard title="Agy" span={4}>
        <div className="ov-agy">
          <ul className="ov-quota">{usage.limits.map((limit) => <li key={`${limit.pool}-${limit.window}`}><span>{poolLabel(limit.pool)}, {limit.window === "weekly" ? "this week" : "5 hours"}</span><span className="ov-meter" aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(100, limit.remaining))}%` }} /></span><span className="tabular">{limit.remaining}% left</span></li>)}</ul>
          {tasks.length > 0 && <table className="learn-table"><thead><tr><th>Task</th><th>Runs</th><th>Average time</th></tr></thead>
            <tbody>{tasks.map((task) => <tr key={task.task}><td>{TASK_DEFAULTS[task.task].label}</td><td className="tabular">{task.runs}{task.failed ? ` · ${task.failed} failed` : ""}</td><td className="tabular">{task.runs ? formatElapsed(task.seconds / task.runs) : "—"}</td></tr>)}</tbody>
          </table>}
        </div>
      </BentoCard>}
    </div>
    {FEATURES.learnings && <LearningsView learn={learn} layout={layout} />}
  </section>;
}
