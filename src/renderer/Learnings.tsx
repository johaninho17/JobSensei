// What the search so far says (U134, #289, #490): how your answers score, how far applications got, whether fit predicted
// interviews, and why applications ended. Computed from the workspace; nothing is saved.
import { useMemo } from "react";
import { STAGE_LABELS, type Learnings } from "../shared/learnings";
import type { OverviewLayout } from "../shared/overview";
import { reviewTrend } from "../shared/review-trend";
import { useTrendInputs } from "./GetBetter";
import { Section } from "./Section";
import { plural } from "./app-shared";

const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : "±"}${Math.abs(value).toFixed(1)}`;

/**
 * How your answers score over time (U134, #289): every reviewed real interview and mock, oldest first, with the
 * average structure, specifics, and relevance; with four or more, how the latest three compare with the ones before.
 */
function ScoreTrend() {
  const inputs = useTrendInputs();
  const { rows, change } = useMemo(() => reviewTrend(inputs ?? []), [inputs]);
  if (!rows.length) return null;
  return <Section id="learn-scores" title="How your answers score" count={rows.length} defaultOpen={false}>
    {change && <p className="learn-note">Your latest {change.recent} against the {change.earlier} before: structure {signed(change.structure)}, specifics {signed(change.specifics)}, relevance {signed(change.relevance)}.</p>}
    <div className="score-trend-wrap"><table className="learn-table score-trend"><thead><tr><th>Date</th><th>Interview</th><th>Structure</th><th>Specifics</th><th>Relevance</th><th>Score</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={`${row.source}${row.reviewedAt}${row.label}`}>
        <td className="tabular">{new Date(row.reviewedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</td>
        <td><span className="score-trend-label">{row.label}</span><small>{row.source === "real" ? "Real interview" : "Mock"} · {plural(row.answers, "answer")}</small></td>
        <td className="tabular">{row.structure.toFixed(1)}</td><td className="tabular">{row.specifics.toFixed(1)}</td><td className="tabular">{row.relevance.toFixed(1)}</td>
        <td className="tabular"><strong>{row.score.toFixed(1)}</strong></td>
      </tr>)}</tbody></table></div>
  </Section>;
}

/** Learnings across applications; shown with the numbers (#490). */
export function LearningsView({ learn, layout }: { learn: Learnings; layout: OverviewLayout }) {
  const percent = (part: number, whole: number) => whole ? ` · ${Math.round((part / whole) * 100)}%` : "";
  const money = (value: number | null) => value === null ? "—" : `$${Math.round(value / 1000)}k`;
  return <div className="learnings">
    <ScoreTrend />
    {!layout.empty && <Section id="learn-1" title="How far applications got" defaultOpen={true}>
      <dl className="learn-stats">
        <div><dt>Applied</dt><dd className="tabular">{learn.applied}</dd></div>
        <div><dt>Got an interview</dt><dd className="tabular">{learn.interviewed}<small>{percent(learn.interviewed, learn.applied)}</small></dd></div>
        {layout.funnel.filter((row) => row.stage !== "recruiter").map((row) => <div key={row.stage}><dt>Reached {STAGE_LABELS[row.stage].toLowerCase()}</dt><dd className="tabular">{row.count}<small>{percent(row.count, learn.interviewed)}</small></dd></div>)}
      </dl>
      {layout.unrecorded > 0 && <p className="learn-note">{plural(layout.unrecorded, "job")} with interview prep {layout.unrecorded === 1 ? "has" : "have"} no recorded interviews yet, so {layout.unrecorded === 1 ? "it isn't" : "they aren't"} counted here. Record them in each job's "What happened?" (Jobs ⋯ → Data health lists them).</p>}
    </Section>}
    {layout.fitByStage.length > 0 && <Section id="learn-2" title="Did fit predict how far you got?" defaultOpen={true}>
      <table className="learn-table"><thead><tr><th>Furthest stage</th><th>Jobs</th><th>Average fit</th></tr></thead>
        <tbody>{layout.fitByStage.map((row) => <tr key={row.stage}><td>{STAGE_LABELS[row.stage]}</td><td className="tabular">{row.jobs}</td><td className="tabular">{row.averageFit?.toFixed(2) ?? "—"}</td></tr>)}</tbody></table>
    </Section>}
    {(learn.bySetup.length > 0 || learn.pay.interviewed !== null) && <Section id="learn-3" title="Which jobs gave interviews" defaultOpen={false}>
      {learn.bySetup.length > 0 && <table className="learn-table"><thead><tr><th>Jobs</th><th>Applied</th><th>Got an interview</th></tr></thead>
        <tbody>{learn.bySetup.map((row) => <tr key={row.label}><td>{row.label}</td><td className="tabular">{row.applied}</td><td className="tabular">{row.interviewed}{percent(row.interviewed, row.applied)}</td></tr>)}</tbody></table>}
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
  </div>;
}
