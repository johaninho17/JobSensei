import { displayJobName } from "../shared/job-company";
import type { ApplicationStatus, InterviewOverview, InterviewStage, JobFolderSummary } from "../shared/schemas";
import { nextInterviewStep } from "../shared/interview-progress";
import { effectiveStatus, isArchived, readyToSend } from "../shared/tracker";

export type JobActionGroup = "Recommended" | "Interview" | "Application";

export type JobAction = {
  id: string;
  label: string;
  prompt: string;
  group: JobActionGroup;
  recommended: boolean;
  jobId: string;
  company: string;
};

function companyName(job: JobFolderSummary): string {
  return (job.company?.trim() || job.title || displayJobName(job.name)).replace(/,\s*(inc|llc|ltd)\.?$/i, "").trim();
}

function stageWords(stage: InterviewStage): string {
  const map: Record<InterviewStage, string> = {
    recruiter_screen: "recruiter interview",
    hiring_manager: "hiring manager interview",
    technical: "technical interview",
    practical_evaluation: "practical evaluation",
    technical_challenge: "technical challenge",
    take_home: "take-home practice",
    onsite: "onsite interview",
    final_panel: "team panel interview",
    executive: "executive interview",
    unknown: "interview",
  };
  return map[stage] ?? "interview";
}

/** The action the app runs itself (the job goes to the queue) instead of sending its text to Agy. */
export const DRAFT_ACTION_ID = "draft-application";

export function buildJobActions(job: JobFolderSummary | null, interview: InterviewOverview | null, application: ApplicationStatus | null, /** Waiting for Agy or being drafted: no action offers to draft it again (#595). */ inLine = false): JobAction[] {
  if (!job) return [];
  const company = companyName(job);
  // Company + title + job ID, so two jobs at the same company can never be confused.
  const named = job.company?.trim() && job.title ? `${company} ${job.title}` : company;
  const actions: JobAction[] = [];
  const add = (id: string, label: string, text: string, group: JobActionGroup, recommended = false) => {
    if (inLine && id === DRAFT_ACTION_ID) return;
    const prompt = `${text} (job: ${job.id})`;
    if (!actions.some((action) => action.prompt.toLowerCase() === prompt.toLowerCase())) {
      actions.push({ id, label, prompt, group, recommended, jobId: job.id, company });
    }
  };
  const current = interview?.rounds.find((round) => round.id === interview.currentRoundId) ?? interview?.rounds.at(-1) ?? null;
  // What comes next (src/shared/interview-progress.ts): after the furthest round done, counting interviews the user
  // recorded in the tracker; earlier rounds that were skipped are never suggested.
  const recorded = job.tracker?.interviews ?? [];
  const next = nextInterviewStep({ rounds: interview?.rounds ?? [], knownProcess: interview?.knownProcess ?? [], recorded });
  const nextRound = next.kind === "practice" ? interview?.rounds.find((round) => round.id === next.roundId) ?? null : null;
  const debriefRound = [...(interview?.rounds ?? [])].reverse().find((round) => round.debriefSourcePaths.length && !round.artifactPaths.debriefAnalysis) ?? null;

  // A job with a posting and no drafts yet (saved for later): drafting it is the next step, through the queue.
  const neverDrafted = !job.hasApplicationMaterials;
  // A rejected, withdrawn or archived job is over: nothing is recommended for it (U207). Its actions stay listed.
  const closed = isArchived(job);
  // Interview steps are recommended only once a job is in an interview process: Interviewing or Offer, or with a dated
  // round or an interview recorded. A drafted or applied job has no Agy next step; its next step is the
  // user's (make the PDFs, apply): the header's Make PDFs.
  // Prep made ahead is not an invitation (#827): a round counts once it has a date or its interview was recorded.
  const inProcess = ["interviewing", "offer"].includes(effectiveStatus(job)) || recorded.length > 0 || Boolean(interview?.rounds.some((round) => round.scheduledDate || round.status === "debriefed" || round.debriefSourcePaths.length));
  // A draft older than the career files it read (the check's "stale" state, U135) is drafted again through the same
  // queue path as a first draft; the drafts land in the job's own folder (U207). It is the next step only while the job
  // is Drafted: once it was sent, redrafting is listed below and never takes the place of interview prep.
  const stale = !neverDrafted && !closed && application?.state === "stale";
  if (stale && readyToSend(job)) add(DRAFT_ACTION_ID, "Draft again", `Draft the application for ${named} again`, "Recommended", true);
  if (neverDrafted && !closed && !inProcess) add(DRAFT_ACTION_ID, "Draft now", `Draft the application for ${named}`, "Recommended", true);

  // Interview prep, mocks, and debriefs exist only where interviews do (the Recruiter Edition stops at applying).
  if (FEATURES.interviews) {
    if (!inProcess || closed) {
      // Nothing recommended here; the interview actions below stay listed for a user who got an invite.
    } else if (debriefRound) {
      add("analyze-debrief", `Analyze ${company} debrief`, `${named} debrief`, "Recommended", true);
    } else if (nextRound?.stage === "technical_challenge" && !nextRound.artifactPaths.practiceLabs) {
      add("prepare-current-challenge", `Prepare ${company} technical challenge`, `${named} technical challenge`, "Recommended", true);
    } else if (nextRound) {
      const words = stageWords(nextRound.stage);
      // Named like the Mock interview tab it opens (U207): one name for the practice everywhere.
      add("start-current-mock", `Mock interview: ${words.replace(/ interview$/, "")}`, `Start ${named} ${words} mock`, "Recommended", true);
    } else if (next.kind === "prepare") {
      const words = stageWords(next.stage);
      add("prepare-next-round", `Prepare ${words}`, `Prepare ${named} ${words}`, "Recommended", true);
    } else {
      add("evaluate-application", "Evaluate application", `Evaluate ${named} application`, "Recommended", true);
    }

    add("recruiter-interview", "Prepare recruiter interview", `Prepare ${named} recruiter interview`, "Interview");
    add("hiring-manager-interview", "Prepare hiring manager interview", `Prepare ${named} hiring manager interview`, "Interview");
    add("technical-interview", "Prepare technical interview", `Prepare ${named} technical interview`, "Interview");
    add("technical-challenge", "Prepare technical challenge", `${named} technical challenge`, "Interview");
    add("team-panel-interview", "Prepare team panel interview", `Prepare ${named} team panel interview`, "Interview");
    if (current) add("mock-interview", "Start current-round mock", `Start ${named} ${stageWords(current.stage)} mock`, "Interview");
    if (current?.debriefSourcePaths.length) add("debrief", "Analyze latest debrief", `${named} debrief`, "Interview");
  }

  if (neverDrafted) add(DRAFT_ACTION_ID, "Draft now", `Draft the application for ${named}`, "Application");
  if (stale && !readyToSend(job)) add(DRAFT_ACTION_ID, "Draft again", `Draft the application for ${named} again`, "Application");
  if (application?.publicResumePath) add("review-resume", "Review tailored resume", `${named} resume`, "Application");
  if (FEATURES.coverLetters) add("review-cover-letter", "Review cover letter", `${named} cover letter`, "Application");
  add("evaluate-application", "Evaluate application", `Evaluate ${named} application`, "Application");
  return actions;
}
