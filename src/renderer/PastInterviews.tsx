// Interviews → Past (#798): one table of every interview done, real and practice, recorded or not. What stands in it and
// in which order: src/shared/interviews-page.ts.
import { useEffect, useMemo, useState } from "react";
import { parseDay } from "../shared/dates";
import { pastInterviews, type MockReadings, type Overviews, type PastInterview, type PastResult, type SavedMock } from "../shared/interviews-page";
import { MOCKS_DIR } from "../shared/mock-interview";
import { isRecordingPath } from "../shared/recordings";
import type { JobFolderSummary, RecordingInfo } from "../shared/schemas";
import { RecordingStatus, type DebriefReviewMap } from "./DebriefReview";
import { openRoundView } from "./InterviewView";
import { MockReviewView, Score, VERDICT } from "./MockInterviewView";
import { CompanyMark } from "./Templates";
import { StagePill } from "./StagePill";
import { statusGroupOf } from "../shared/tracker";
import { shortDay, toast } from "./app-shared";
import { useUiState } from "./ui-state";

/** The recordings, kept for the session so the page opens with its list; null until first read. */
export function useRecordings() {
  const [recordings, setRecordings] = useUiState<RecordingInfo[] | null>("interviews:recordings", null);
  useEffect(() => {
    const load = () => void window.sensei.content.recordings().then((next) => setRecordings(next.recordings)).catch(() => setRecordings((known) => known ?? []));
    load();
    // A file added, read or put in the folder by hand shows without a restart (#16).
    const offFiles = window.sensei.workspace.onChanged((paths) => { if (!paths.length || paths.some(isRecordingPath)) load(); });
    const offReviews = window.sensei.content.onDebriefReviewsChanged(load);
    return () => { offFiles(); offReviews(); };
  }, []);
  return recordings;
}

/** Null until everything it is made of is read, so its count never jumps. */
export function usePastInterviews(input: { jobs: JobFolderSummary[]; overviews: Overviews | null; readings: DebriefReviewMap | null; mocks: { list: SavedMock[]; readings: MockReadings } | null; today: string }): PastInterview[] | null {
  const { jobs, overviews, readings, mocks, today } = input;
  const recordings = useRecordings();
  return useMemo(() => recordings && overviews && readings && mocks ? pastInterviews({ jobs, overviews, recordings, readings, mocks: mocks.list, mockReadings: mocks.readings, today }) : null, [jobs, overviews, recordings, readings, mocks, today]);
}

export function Result({ result }: { result: PastResult }) {
  if (result.kind === "score") return <span className={`mock-score ${scoreClass(result.score)}`}>{result.score.toFixed(1)} / 5</span>;
  if (result.kind === "verdict") return <span className={`mock-verdict ${VERDICT[result.verdict].tone}`}>{VERDICT[result.verdict].label}</span>;
  return <span className="past-words" title={result.why ?? undefined}>{result.words}</span>;
}

export function PastInterviews({ rows, jobs, readings, mockReadings, onOpen, onOpenFile }: { rows: PastInterview[]; jobs: JobFolderSummary[]; readings: DebriefReviewMap; mockReadings: MockReadings; onOpen: (jobId: string, roundId?: string) => void; onOpenFile: (path: string) => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (!rows.length) return <p className="doc-inline-empty">Nothing here.</p>;
  const hasReview = (row: PastInterview) => row.result.kind !== "words";
  const file = (row: PastInterview) => row.mock ? `${MOCKS_DIR}/${row.mock.replace(/\.json$/, ".md")}` : row.recordings[0] ?? null;
  const openRound = (row: PastInterview) => { if (row.mock && row.roundId) openRoundView(row.jobId!, "mock"); onOpen(row.jobId!, row.roundId ?? undefined); };
  // The review opens under its row; without one, the round's page, else the file, else the job's interviews.
  const open = (row: PastInterview) => {
    if (hasReview(row)) setOpenId(openId === row.id ? null : row.id);
    else if (row.jobId && row.roundId) openRound(row);
    else if (file(row)) onOpenFile(file(row)!);
    else if (row.jobId) onOpen(row.jobId);
  };
  return <div className="job-list past-list" role="table" aria-label="Past interviews">
    <div className="job-list-head past-row" role="row">
      <span role="columnheader">Date</span><span role="columnheader">Company</span><span role="columnheader">Interview</span><span role="columnheader">Status</span><span role="columnheader">How it went</span><span role="columnheader">First thing to do better</span>
    </div>
    {rows.map((row) => {
      const company = row.company ?? "No company";
      const expanded = openId === row.id;
      const job = jobs.find((candidate) => candidate.id === row.jobId);
      return <div key={row.id} role="rowgroup">
        <div role="row" tabIndex={0} className={`job-row past-row${expanded ? " is-selected" : ""}`} aria-expanded={hasReview(row) ? expanded : undefined} onClick={() => open(row)}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(row); } }}>
          <span role="cell" className="past-date tabular">{row.day ? shortDay(parseDay(row.day)) : <span className="muted">No date</span>}{row.dayAdded && <small>Day added</small>}</span>
          <span role="cell" className="past-company"><CompanyMark name={company} /><span><strong>{company}</strong><small>{row.role ?? (row.jobId ? "Role not recorded" : row.mock ? "" : "Not linked to a job")}</small></span></span>
          <span role="cell" className="past-round"><span>{row.round}</span>{row.held && <small>{row.practice ? "Practice" : "Real interview"}</small>}</span>
          <span role="cell" className="past-status">{job ? <StagePill stage={statusGroupOf(job)} /> : <span className="muted">—</span>}</span>
          <span role="cell" className="past-result"><Result result={row.result} />{row.note && row.result.kind === "words" && <small title={row.note}>{row.note}</small>}</span>
          <span role="cell" className="past-fix">{row.fix ?? <span className="muted">—</span>}</span>
        </div>
        {expanded && <div role="row" className="past-review"><div role="cell">
          <div className="past-links">
            {row.jobId && <button className="btn-quiet btn-small" onClick={() => openRound(row)}>{row.roundId ? "Open the round" : "Open the job"}</button>}
            {(row.mock ? [file(row)!] : row.recordings).map((path, index) => <button key={path} className="btn-quiet btn-small" title={path} onClick={() => onOpenFile(path)}>{index ? `Open file ${index + 1}` : "Open the transcript"}</button>)}
          </div>
          {row.mock ? mockReadings[row.mock]?.review && <MockReviewView open file={row.mock} review={mockReadings[row.mock]!.review!} onToast={toast} onPractice={null} />
            : <RecordingStatus open path={row.recordings[0]!} entry={readings[row.recordings[0]!]} />}
        </div></div>}
      </div>;
    })}
  </div>;
}
