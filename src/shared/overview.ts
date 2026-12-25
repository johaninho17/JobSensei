/**
 * The Overview page's numbers (#490): how applications are going, computed from the job list the app already has.
 * Nothing here is stored or asked of Agy. "Reached an interview" is `reachedInterview` (tracker.ts), the one owner,
 * so archived and rejected jobs that got interviews count (U108).
 */
import type { Learnings } from "./learnings";
import type { JobFolderSummary } from "./schemas";
import { effectiveAppliedAt, effectiveStatus, isArchived, liveApplicationCount, readyToSend, reachedInterview, staleApplications } from "./tracker";

export type MonthRow = { month: string; label: string; applied: number; interviewed: number };
export type BandRow = { label: string; applied: number; interviewed: number };
export type Overview = {
  applied: number;
  interviewed: number;
  appliedThisMonth: number;
  appliedLastMonth: number;
  /** Share of applications that reached an interview: the last three months and all the months before them. */
  rateRecent: number | null;
  rateEarlier: number | null;
  active: number;
  interviewingNow: number;
  readyToSend: number;
  stale: number;
  /** The last six months, oldest first; interviews counted by the month the job was applied to. */
  months: MonthRow[];
  byFit: BandRow[];
};

const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

/** When a job was applied to: its applied date, else its first Applied event, else when it was added. */
export function appliedMonth(job: JobFolderSummary): string {
  const first = job.tracker?.history?.find((event) => event.status === "applied")?.at;
  const at = effectiveAppliedAt(job) ?? first ?? job.createdAt;
  return at.slice(0, 7);
}

const rate = (list: JobFolderSummary[]) => list.length ? list.filter(reachedInterview).length / list.length : null;

/** `deleted`: applications whose job was deleted (#648). They count as applications, but never in a line that opens a job list. */
export function computeOverview(jobs: JobFolderSummary[], deleted: JobFolderSummary[] = [], now = new Date()): Overview {
  const all = [...jobs, ...deleted];
  const applied = all.filter((job) => effectiveStatus(job) !== "saved");
  const thisMonth = monthKey(now);
  const lastMonth = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const recentFrom = monthKey(new Date(now.getFullYear(), now.getMonth() - 2, 1));
  const months: MonthRow[] = [];
  for (let back = 5; back >= 0; back--) {
    const date = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const key = monthKey(date);
    const group = applied.filter((job) => appliedMonth(job) === key);
    months.push({ month: key, label: date.toLocaleDateString(undefined, { month: "short" }), applied: group.length, interviewed: group.filter(reachedInterview).length });
  }
  const bands: Array<[string, (rating: number | null) => boolean]> = [["Fit 4 or more", (r) => r !== null && r >= 4], ["Fit 3 to 4", (r) => r !== null && r >= 3 && r < 4], ["Fit under 3", (r) => r !== null && r < 3], ["Not rated", (r) => r === null]];
  return {
    applied: applied.length,
    interviewed: applied.filter(reachedInterview).length,
    appliedThisMonth: applied.filter((job) => appliedMonth(job) === thisMonth).length,
    appliedLastMonth: applied.filter((job) => appliedMonth(job) === lastMonth).length,
    rateRecent: rate(applied.filter((job) => appliedMonth(job) >= recentFrom)),
    rateEarlier: rate(applied.filter((job) => appliedMonth(job) < recentFrom)),
    active: liveApplicationCount(all),
    interviewingNow: all.filter((job) => effectiveStatus(job) === "interviewing" && !isArchived(job)).length,
    readyToSend: jobs.filter((job) => readyToSend(job) && !isArchived(job)).length,
    stale: staleApplications(jobs.filter((job) => !isArchived(job)), now.getTime()).length,
    months,
    byFit: bands.map(([label, match]) => { const group = applied.filter((job) => match(job.rating)); return { label, applied: group.length, interviewed: group.filter(reachedInterview).length }; }).filter((row) => row.applied > 0),
  };
}

/**
 * What the Overview page shows (U191, extends U82/U95): nothing applied yet is "empty", one line and one action;
 * otherwise each widget only when it has something in it. No all-zero chart, no header-only table, no rows of zeros.
 * The note about jobs with prep but no recorded interview sits in "How far applications got", the numbers it explains.
 */
export type OverviewLayout = {
  empty: boolean;
  chart: boolean;
  byFit: boolean;
  /** Funnel stages someone reached; stages at zero are left out. */
  funnel: Learnings["funnel"];
  /** Furthest-stage rows that have jobs. */
  fitByStage: Learnings["fitByStage"];
  /** Jobs with interview prep and no recorded interview, shown inside the funnel section. */
  unrecorded: number;
};

export function overviewLayout(view: Overview, learn: Learnings): OverviewLayout {
  const empty = view.applied === 0;
  const fitByStage = learn.fitByStage.filter((row) => row.jobs > 0);
  return {
    empty,
    chart: !empty && view.months.some((month) => month.applied > 0),
    byFit: !empty && view.byFit.length > 0,
    funnel: empty ? [] : learn.funnel.filter((row) => row.count > 0),
    // One row would say nothing about whether fit predicted anything.
    fitByStage: empty || fitByStage.length < 2 ? [] : fitByStage,
    unrecorded: empty ? 0 : learn.unrecorded,
  };
}
