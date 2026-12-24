// The call sheet (#643, U222): live mode's first screen for a recruiter round, made only from what the app already holds.
// Nothing is guessed: a blank logistics answer is listed as missing, and an empty section is left out by the screen.
import { jobCompany } from "./job-company";
import { normalPayText } from "./pay";
import type { InterviewLogistics, JobFolderSummary } from "./schemas";

/** "If they ask", in the order a recruiter tends to ask. */
const ASKED: Array<{ key: keyof InterviewLogistics; label: string }> = [
  { key: "compensation", label: "Pay" },
  { key: "noticePeriod", label: "Notice" },
  { key: "location", label: "Location" },
  { key: "workArrangement", label: "Work setup" },
  { key: "workAuthorization", label: "Work authorization" },
];

export type CallSheet = {
  role: string | null;
  company: string;
  place: string | null;
  postedPay: string | null;
  /** Settings' own words. */
  answers: Array<{ label: string; value: string }>;
  /** Logistics with nothing saved in Settings. */
  missing: string[];
  points: Array<{ text: string; stories: string[] }>;
  questions: string[];
};

export function callSheet({ job, logistics, points, stories, questions }: {
  job: Pick<JobFolderSummary, "title" | "company" | "name" | "location" | "role">;
  /** Null until the profile is read: neither answers nor missing ones are shown. */
  logistics: InterviewLogistics | null;
  /** Prep's key points, each already split from the story and evidence IDs it cites. */
  points: Array<{ text: string; ids: string[] }>;
  /** Story titles by ID. */
  stories: Record<string, string>;
  /** The round's "Ask them" questions. */
  questions: string[];
}): CallSheet {
  const asked = logistics ? ASKED : [];
  return {
    role: job.title?.trim() || null,
    company: jobCompany(job),
    place: job.location?.trim() || null,
    postedPay: normalPayText(job.role?.pay),
    answers: asked.flatMap(({ key, label }) => logistics![key].trim() ? [{ label, value: logistics![key] }] : []),
    missing: asked.filter(({ key }) => !logistics![key].trim()).map(({ label }) => label),
    points: points.slice(0, 3).map((point) => {
      const text = point.text.replace(/\bS\d+\b/g, (id) => stories[id] || id).trim();
      const titles = point.ids.flatMap((id) => stories[id] && !text.includes(stories[id]!) ? [stories[id]!] : []);
      return text ? { text, stories: titles } : { text: titles.join(", "), stories: [] };
    }).filter((point) => point.text),
    questions: questions.slice(0, 3),
  };
}

/** A recruiter is on the call: the recruiter screen, or a round named for one ("Recruiter / hiring manager call"). */
export function recruiterCall(round: { stage: string; label: string }): boolean {
  return round.stage === "recruiter_screen" || /\brecruit(?:er|ing|ment)\b/i.test(round.label);
}

/** The job's tailored resume among its files: the one the job page shows. */
export function resumeFile<File extends { name: string }>(files: File[]): File | undefined {
  return files.find((file) => /_Resume\.md$/i.test(file.name)) ?? files.find((file) => /resume\.md$/i.test(file.name));
}
