// Pipeline (Recruiter Edition, plan R5): every job across candidates, filtered by candidate and status, optionally
// grouped by posting, with CSV export and status changes for several jobs at once. Rendered only when
// FEATURES.candidates is on.
import { jobCompany, jobLabel } from "../shared/job-company";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PipelineRow } from "../shared/candidate-match";
import { pipelineToCsv } from "../shared/jobs-csv";
import { TRACKER_STATUSES, type TrackerStatus } from "../shared/schemas";
import { TRACKER_LABELS, effectiveAppliedAt, effectiveStatus, statusGroupLabel, statusGroupOf, statusLabel, type StatusGroup } from "../shared/tracker";
import { dayWords } from "../shared/interview-progress";
import { jobSettingsScore } from "../shared/agy-behavior";
import { FitBadge } from "./app-shared";
import { GroupedList, type ListGroup, type ListRow } from "./GroupedList";
import { AppPage } from "./Templates";
import { EmptyLine, Loading, Problem } from "./States";

/** What waits for the recruiter first, what is closed last. */
const ORDER: StatusGroup[] = ["drafted", "interviewing", "offer", "applied", "saved", "rejected", "withdrawn"];
const PIPELINE_FIRST = 12;
const beforeApplying = (row: PipelineRow) => ["saved", "drafted"].includes(statusGroupOf(row));
const keyOf = (row: Pick<PipelineRow, "candidateId" | "id">) => `${row.candidateId}/${row.id}`;
const postingKey = (row: PipelineRow) => `${jobCompany(row).toLowerCase()}|${(row.title ?? "").toLowerCase()}`;

export function PipelineView({ activeId, onOpenJob, onOpenCandidate, onToast }: { activeId: string | null; onOpenJob: (candidateId: string, jobId: string) => void; onOpenCandidate: (candidateId: string) => void; onToast: (message: string, undo?: () => void) => void }) {
  const [rows, setRows] = useState<PipelineRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [candidate, setCandidate] = useState("all");
  const [status, setStatus] = useState<"all" | TrackerStatus>("all");
  const [grouped, setGrouped] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const lastClicked = useRef<string | null>(null);
  const load = () => window.sensei.candidates.pipeline().then(setRows, (caught: unknown) => setError(caught instanceof Error ? caught.message : "Couldn't read the pipeline."));
  useEffect(() => { void load(); }, []);

  const candidates = useMemo(() => [...new Map((rows ?? []).map((row) => [row.candidateId, row.candidateName])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [rows]);
  const shown = useMemo(() => {
    const filtered = (rows ?? []).filter((row) => (candidate === "all" || row.candidateId === candidate) && (status === "all" || effectiveStatus(row) === status));
    return grouped ? [...filtered].sort((a, b) => postingKey(a).localeCompare(postingKey(b)) || a.candidateName.localeCompare(b.candidateName)) : filtered;
  }, [rows, candidate, status, grouped]);

  function toggle(row: PipelineRow, range: boolean) {
    const key = keyOf(row);
    setSelected((current) => {
      const next = new Set(current);
      if (range && lastClicked.current) {
        const keys = shown.map(keyOf);
        const [from, to] = [keys.indexOf(lastClicked.current), keys.indexOf(key)].sort((a, b) => a - b);
        if (from >= 0) keys.slice(from, to + 1).forEach((value) => next.add(value));
      } else if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
    lastClicked.current = key;
  }

  async function setChosenStatus(next: TrackerStatus) {
    const entries = shown.filter((row) => selected.has(keyOf(row))).map((row) => ({ candidateId: row.candidateId, jobId: row.id }));
    try {
      const done = await window.sensei.candidates.setPipelineStatus(entries, next);
      setSelected(new Set());
      await load();
      onToast(`Marked ${done.length} job${done.length === 1 ? "" : "s"} as ${TRACKER_LABELS[next].toLowerCase()}`, () => {
        void (async () => {
          for (const previous of TRACKER_STATUSES) {
            const back = done.filter((entry) => entry.previous === previous).map(({ candidateId, jobId }) => ({ candidateId, jobId }));
            if (back.length) await window.sensei.candidates.setPipelineStatus(back, previous);
          }
          await load();
        })();
      });
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Couldn't change those jobs."); }
  }

  async function exportCsv() {
    const path = await window.sensei.jobs.exportCsv(pipelineToCsv(shown, { interviews: FEATURES.interviews })).catch(() => null);
    if (path) onToast(`Saved ${shown.length} job${shown.length === 1 ? "" : "s"} to ${path.split(/[\\/]/).pop()}`);
  }

  const rowOf = (row: PipelineRow): ListRow => {
    const key = keyOf(row);
    const day = effectiveAppliedAt(row);
    return {
      id: key, title: row.title ?? "Role not recorded", place: jobCompany(row), onOpen: () => onOpenJob(row.candidateId, row.id),
      state: <>{[grouped || !day ? statusLabel(row) : null, day && dayWords(day).replace(/^\w{3} /, ""), row.submission ? `sent via ${row.submission.platform ?? "a recorded site"}` : null].filter(Boolean).join(", ")}{beforeApplying(row) && row.rating !== null && <> <FitBadge rating={row.rating} gate={jobSettingsScore(row.settingsScore).behavior.fit.gate} /></>}</>,
      actions: <>
        <button className="btn-link" title={`Open ${row.candidateName}`} onClick={() => onOpenCandidate(row.candidateId)}>{row.candidateName}{row.candidateId === activeId ? " (open)" : ""}</button>
        <input type="checkbox" className="job-select" aria-label={`Select ${row.candidateName}: ${jobCompany(row)}`} checked={selected.has(key)} onChange={() => undefined} onClick={(event) => toggle(row, event.shiftKey)} />
      </>,
    };
  };
  const groups: ListGroup[] = grouped
    ? [...new Map(shown.map((row) => [postingKey(row), row])).entries()].map(([key, first]) => ({ id: key, title: jobLabel(first), rows: shown.filter((row) => postingKey(row) === key).map(rowOf) }))
    : ORDER.map((group) => ({ id: group, title: statusGroupLabel(group), first: PIPELINE_FIRST, rows: shown.filter((row) => statusGroupOf(row) === group).map(rowOf) }));

  return <AppPage className="pipeline-home" title="Pipeline">
    <div className="pipeline-toolbar">
      <label><span>Candidate</span><select value={candidate} onChange={(event) => setCandidate(event.target.value)}><option value="all">All candidates</option>{candidates.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <label><span>Status</span><select value={status} onChange={(event) => setStatus(event.target.value as typeof status)}><option value="all">Any status</option>{TRACKER_STATUSES.map((value) => <option key={value} value={value}>{TRACKER_LABELS[value]}</option>)}</select></label>
      <label className="setup-check"><input type="checkbox" checked={grouped} onChange={(event) => setGrouped(event.target.checked)} /> Group by posting</label>
      {shown.length > 0 && <button className="btn-link" onClick={() => setSelected(shown.every((row) => selected.has(keyOf(row))) ? new Set() : new Set(shown.map(keyOf)))}>{shown.every((row) => selected.has(keyOf(row))) ? "Select none" : `Select all ${shown.length}`}</button>}
      <button className="btn-quiet" disabled={!shown.length} onClick={() => void exportCsv()}>Export CSV</button>
    </div>
    {selected.size > 0 && <div className="select-bar" role="toolbar" aria-label="Change selected jobs">
      <strong>{selected.size} selected</strong>
      {TRACKER_STATUSES.map((value) => <button key={value} className="btn-quiet" onClick={() => void setChosenStatus(value)}>Mark {TRACKER_LABELS[value].toLowerCase()}</button>)}
      <button className="btn-link" onClick={() => setSelected(new Set())}>Clear</button>
    </div>}
    {error && <Problem>{error}</Problem>}
    {!rows && !error && <Loading>Reading every candidate's jobs…</Loading>}
    {rows && !shown.length && <EmptyLine>No jobs match.</EmptyLine>}
    {shown.length > 0 && <GroupedList label="Pipeline" storeKey={grouped ? "pipeline-postings" : "pipeline"} groups={groups} />}
  </AppPage>;
}
