// The one next step of a job's page (U229), from facts alone. What it says about a resume is resumeStep's
// (next-step.ts); this adds the steps before a draft, at an interview, and for an offer.
import type { JobFolderSummary } from "../shared/schemas";
import { appliedToday, effectiveStatus, isArchived } from "../shared/tracker";
import type { RoundAction } from "../shared/interview-progress";
import { resumeStep } from "./next-step";

export type JobStepKind = "queued" | "write" | "check" | "found" | "pdfs" | "mark" | "applied" | "offer" | "round" | "prepare";
export type JobStep = { kind: JobStepKind; sentence: string; detail?: string; /** None while the job waits for Agy. */ action?: string };
export type PdfState = "none" | "stale" | "current";

const ROUND: Partial<Record<RoundAction, string>> = { debrief: "Write down how it went", live: "Open your notes", mock: "Practice out loud" };

export function jobStep(input: {
  job: JobFolderSummary;
  posting: boolean;
  queue: { state: "waiting" | "running" | "stopped"; text: string } | null;
  letters: boolean;
  /** The documents as read; null while they are being read or can't be. */
  documents: { toCheck: number; notOpened: number; /** False when the job's resume is empty or gone. */ resume: boolean } | null;
  /** What the check says must be fixed and is in neither document. */
  otherErrors: number;
  /** Null until read. */
  pdf: PdfState | null;
  /** Only a resume goes out, so there is one PDF. */
  onePdf: boolean;
  round: { label: string; when: string; action: RoundAction } | null;
  /** What Agy is asked for before the next interview, when it isn't prepared. */
  prepare: string | null;
  now?: Date;
}): JobStep | null {
  const { job, queue, documents, pdf } = input;
  const status = effectiveStatus(job);
  if (isArchived(job)) return null;
  if (appliedToday(job, input.now)) return resumeStep({ toCheck: 0, notOpened: 0, pdfs: true, job, now: input.now })!;
  if (status === "offer") {
    const result = job.tracker?.outcome?.result;
    return result === "accepted" || result === "declined" ? null : { kind: "offer", sentence: "You have an offer. What did you answer?", action: "I accepted it" };
  }
  if (queue && queue.state !== "stopped") return { kind: "queued", sentence: queue.text };
  if (status === "saved" && !job.hasApplicationMaterials) return input.posting ? {
    kind: "write", sentence: `Write a resume${input.letters ? " and letter" : ""} for this job`,
    detail: queue ? `Last time it stopped: ${queue.text}` : "Agy, the AI writer in this app, writes a draft. You look it over next to the posting.", action: input.letters ? "Write them" : "Write it",
  } : null;
  if (status === "saved") {
    if (!documents) return null;
    if (!documents.resume) return { kind: "write", sentence: "This job's resume is empty or missing", action: "Write it again" };
    if (documents.toCheck) return resumeStep({ ...documents, pdfs: false, job, now: input.now });
    if (input.otherErrors) return { kind: "found", sentence: "The check found something to fix", action: "Show what it found" };
    if (pdf === null) return null;
    if (pdf === "current") return { kind: "mark", sentence: input.onePdf ? "The PDF is made" : "The PDFs are made", detail: `Drag ${input.onePdf ? "it" : "them"} into the application. Then mark the job applied.`, action: "Mark applied" };
    const step = resumeStep({ ...documents, pdfs: false, job, now: input.now })!;
    if (input.onePdf) return { ...step, sentence: pdf === "stale" ? "The PDF is older than your last change" : "The PDF isn't made yet", action: "Make the PDF" };
    return pdf === "stale" ? { ...step, sentence: "The PDFs are older than your last change" } : step;
  }
  if (input.round && ROUND[input.round.action]) return { kind: "round", sentence: `${input.round.label}, ${input.round.when}`, action: ROUND[input.round.action]! };
  if (input.prepare) return { kind: "prepare", sentence: input.prepare, action: "Ask Agy" };
  return null;
}
