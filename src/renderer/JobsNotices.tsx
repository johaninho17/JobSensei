// The line about setup above the jobs, and the window that lists what is missing in their data.
import { useState } from "react";
import { agySignedIn, needsOnlyAgy, type Readiness } from "../shared/readiness";
import type { JobFolderSummary } from "../shared/schemas";
import { TRACKER_LABELS, effectiveStatus } from "../shared/tracker";
import { RECORD_PLACE } from "./words";
import { jobCompany, plural } from "./app-shared";
import { Dialog } from "./Dialog";
import { readSaved, writeSaved } from "./ui-state";

const HEALTH_GROUPS: Array<{ id: string; title: string; help: string; match: (job: JobFolderSummary) => boolean }> = [
  { id: "tracking", title: "Interviews not recorded", help: "Prep exists or the job reached interviews, but the real interviews and how it ended aren't recorded. This feeds Learnings.", match: (job) => job.health?.tracking === "missing" || job.health?.tracking === "partial" },
  { id: "evaluation-missing", title: "Not rated", help: "No evaluation yet. Send the job to Agy.", match: (job) => job.health?.evaluation === "missing" || job.health?.evaluation === "partial" },
  { id: "evaluation-older", title: "Rated in an older format", help: "The score doesn't rate the posting's own requirements as the app reads them now. A fresh run replaces it.", match: (job) => job.health?.evaluation === "older" },
  { id: "documents", title: "Drafts missing", help: "Rated above the gate, but the resume or cover letter is missing.", match: (job) => job.health?.documents === "missing" || job.health?.documents === "partial" },
  { id: "posting", title: "Posting incomplete", help: "No saved posting, or a posting with no requirement sections.", match: (job) => job.health?.posting === "missing" || job.health?.posting === "partial" },
];

/** Data health: which jobs have gaps in their data, grouped by what's missing, each with the way to fill it. */
export function DataHealthPanel({ jobs, onOpenJob, onClose }: { jobs: JobFolderSummary[]; onOpenJob: (jobId: string) => void; onClose: () => void }) {
  const complete = jobs.filter((job) => !HEALTH_GROUPS.some((group) => group.match(job))).length;
  return <Dialog title="Data health" size="m" className="health-panel" closeOnOutside onClose={onClose} actions={<button className="btn-quiet" onClick={onClose}>Close</button>}>
      <p className="muted">{complete} of {plural(jobs.length, "job")} have complete data.</p>
      {HEALTH_GROUPS.map((group) => {
        const matching = jobs.filter(group.match);
        if (!matching.length) return null;
        return <details key={group.id} className="health-group" open={group.id === "tracking"}>
          <summary><strong>{group.title}</strong> <span>{matching.length}</span></summary>
          <p className="muted">{group.help}</p>
          <ul>{matching.map((job) => <li key={job.id}><button className="btn-link" onClick={() => { onClose(); onOpenJob(job.id); }}>{jobCompany(job)}{job.title ? `, ${job.title}` : ""}</button> <span className="muted">{TRACKER_LABELS[effectiveStatus(job)]}</span></li>)}</ul>
        </details>;
      })}
  </Dialog>;
}

const SETUP_LINE_KEY = "sensei-setup-line-dismissed";
/** One line on the Jobs page while setup isn't complete: what is missing, and a link to Setup. */
export function SetupLine({ readiness, onOpen, agyOpen, onAgy }: {
  readiness: Readiness | null;
  onOpen: () => void;
  /** The Agy panel is on screen: it holds the button for the missing step, so the line points there. */
  agyOpen: boolean;
  onAgy: () => void;
}) {
  // Jobs can always be saved, so no line says they can't be added; what is missing only holds up the drafts (#597).
  // The "make your drafts better" line can be dismissed; it comes back when the missing steps change (U79). The
  // blocking line ("Finish setup") can't be dismissed.
  const [dismissed, setDismissed] = useState(() => { try { return readSaved(SETUP_LINE_KEY) ?? ""; } catch { return ""; } });
  if (!readiness) return null;
  const missing = readiness.items.filter((item) => item.level === "recommended" && item.state === "missing");
  const recommended = missing.length;
  const agyStep = needsOnlyAgy(readiness) ? readiness.agyInstalling
    ? { title: "Finish setup to get drafts", text: "Getting Agy from Google. This can take a few minutes." }
    : { title: "Finish setup to get drafts", text: "Agy isn't on this computer yet.", inPanel: "Agy isn't on this computer yet. Get it in the Agy panel.", action: "Get Agy from Google" }
    : readiness.ready && !agySignedIn(readiness) ? { title: "Agy isn't signed in", text: "You can add jobs now. Agy writes the drafts once you sign in.", inPanel: "You can add jobs now. Agy writes the drafts once you sign in, in the Agy panel.", action: "Sign in to Agy" } : null;
  if (agyStep) return <section className="setup-banner is-blocking" aria-labelledby="setup-banner-title">
    <strong id="setup-banner-title">{agyStep.title}</strong>
    <span>{agyOpen && agyStep.inPanel || agyStep.text}</span>
    {agyStep.action && !agyOpen && <button className="btn-link" onClick={onAgy}>{agyStep.action}</button>}
  </section>;
  if (readiness.ready && !recommended) return null;
  const signature = missing.map((item) => item.id).join(",");
  if (readiness.ready && dismissed === signature) return null;
  const dismiss = () => { setDismissed(signature); writeSaved(SETUP_LINE_KEY, signature); };
  return <section className={`setup-banner${readiness.ready ? "" : " is-blocking"}`} aria-labelledby="setup-banner-title">
    <strong id="setup-banner-title">{readiness.ready ? "Make your drafts better" : "Finish setup to get drafts"}</strong>
    <span>{readiness.ready ? `${plural(recommended, "recommended step")} left: ${readiness.items.filter((item) => item.level === "recommended" && item.state === "missing").map((item) => item.title.charAt(0).toLowerCase() + item.title.slice(1)).slice(0, 3).join("; ")}${recommended > 3 ? ", …" : ""}.` : readiness.blocker}</span>
    <button className="btn-link" onClick={onOpen}>{FEATURES.candidates ? "Open their page" : `Open ${RECORD_PLACE}`}</button>
    {readiness.ready && <button className="setup-banner-close" aria-label="Hide this until the missing steps change" title="Hide" onClick={dismiss}>×</button>}
  </section>;
}
