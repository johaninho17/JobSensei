// About you: the interviews of jobs that are over (U229). A row opens the job's Interview tab, where its questions,
// research and debriefs stay.
import { useEffect, useMemo } from "react";
import { interviewIsPast, interviewJobs, interviewSteps, stepWhen } from "../shared/interview-progress";
import type { InterviewOverview, JobFolderSummary } from "../shared/schemas";
import { TRACKER_LABELS, effectiveStatus } from "../shared/tracker";
import { GroupedList } from "./GroupedList";
import { useToday } from "./InterviewView";
import { byMonth } from "./Recordings";
import { EmptyLine } from "./States";
import { jobCompany } from "./app-shared";
import { useUiState } from "./ui-state";

const last = (job: JobFolderSummary) => (job.tracker?.interviews ?? []).map((event) => event.date ?? "").sort().at(-1) || job.modifiedAt;

/** The jobs whose interviews are over, the latest one first: the last recorded day, else when the job last changed. */
export function pastInterviews(jobs: JobFolderSummary[]): JobFolderSummary[] {
  return interviewJobs(jobs).filter(interviewIsPast).sort((a, b) => last(b).localeCompare(last(a)));
}

export function PastInterviews({ jobs, onOpen }: { jobs: JobFolderSummary[]; onOpen: (jobId: string, roundId?: string) => void }) {
  const past = useMemo(() => pastInterviews(jobs), [jobs]);
  const today = useToday();
  const [overviews, setOverviews] = useUiState<Record<string, InterviewOverview | null>>("about:past-overviews", {});
  useEffect(() => {
    let cancelled = false;
    void Promise.all(past.map(async (job) => [job.id, await window.sensei.interviews.getOverview(job.id).catch(() => null)] as const))
      .then((entries) => { if (!cancelled) setOverviews(Object.fromEntries(entries)); });
    return () => { cancelled = true; };
  }, [past]);
  if (!past.length) return <EmptyLine>No past interviews.</EmptyLine>;
  return <GroupedList label="Past interviews" storeKey="past-interviews" groups={byMonth(past, (job) => new Date(last(job).length === 10 ? `${last(job)}T12:00:00` : last(job))).map((month) => ({ ...month, rows: month.rows.map((job) => {
    const steps = interviewSteps(overviews[job.id] ?? null, job.tracker?.interviews ?? [], false, true);
    // What took place counts; prep for a round that never came does not.
    const step = steps.filter((candidate) => candidate.state === "done").at(-1) ?? null;
    return {
      id: job.id,
      title: [jobCompany(job), job.title].filter(Boolean).join(", "),
      place: step ? `${step.label}${step.date ? `, ${stepWhen(step, today)}` : ""}` : "Prepared only",
      state: TRACKER_LABELS[effectiveStatus(job)],
      onOpen: () => onOpen(job.id, step?.round?.id),
    };
  }) }))} />;
}
