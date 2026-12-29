// The stage of a job (#817): one fixed color per stage, always with its word. The colors are the --stage-* tokens in
// tokens.css; this map is the only place that says which stage has which, and everything that shows a stage is drawn here.
import type { JobFolderSummary, TrackerStatus } from "../shared/schemas";
import { statusChoices, statusGroupLabel, statusGroupOf, statusOfGroup, type StatusGroup } from "../shared/tracker";

/** The class that gives an element its stage's colors: --stage (text and marks), --stage-bg and --stage-ink (the pill). */
export const STAGE_CLASS: Record<StatusGroup, string> = {
  saved: "stage-saved",
  drafted: "stage-drafted",
  applied: "stage-applied",
  interviewing: "stage-interviewing",
  offer: "stage-offer",
  rejected: "stage-rejected",
  withdrawn: "stage-withdrawn",
};

export function StagePill({ stage }: { stage: StatusGroup }) {
  return <span className={`stage-pill ${STAGE_CLASS[stage]}`}>{statusGroupLabel(stage)}</span>;
}

/** The status menu in its stage's color. It offers what the ⋯ menu and the board do (`statusChoices`). */
export function StageSelect({ job, label, onChange }: { job: JobFolderSummary; label: string; onChange: (status: TrackerStatus) => void }) {
  const stage = statusGroupOf(job);
  return <span className={`stage-select ${STAGE_CLASS[stage]}`}><select value={stage} aria-label={label} onChange={(event) => onChange(statusOfGroup(event.target.value as StatusGroup))}>
    {statusChoices(job).map((choice) => <option key={choice} value={choice}>{statusGroupLabel(choice)}</option>)}
  </select></span>;
}
