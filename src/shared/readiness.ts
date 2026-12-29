// Setup readiness: what JobSensei needs before it can run (required) and what makes its drafts better (recommended).
// electron/setup-readiness.ts computes it; Get Started, the Setup page, the job queue, and the snapshot all read it,
// so the app (not Agy) is the first to say what is missing, always in the same words.
import { z } from "zod";

export const READINESS_ACTIONS = ["profile", "resume", "agy", "context", "story", "logistics", "private-names", "voice", "other-resumes", "targets", "facts", "folder", "none"] as const;

export const readinessItemSchema = z.object({
  id: z.string(),
  level: z.enum(["required", "recommended"]),
  /** "later" = filled by the app on its own (the story bank is made on the first interview prep). */
  state: z.enum(["done", "missing", "problem", "later"]),
  title: z.string(),
  /** What is set up now, or what is wrong, in one line. */
  detail: z.string(),
  /** What this improves, in one line. */
  improves: z.string(),
  /** Extra lines to show under the detail (the base resume: what the app read from it). */
  lines: z.array(z.string()).default([]),
  /** The fields still empty, each on its own, when the step is a form that is partly filled in (#800). */
  missing: z.array(z.string()).default([]),
  action: z.enum(READINESS_ACTIONS),
  /** The workspace path this item lives at, for "Show in Finder/Explorer". */
  path: z.string().nullable(),
});
export type ReadinessItem = z.infer<typeof readinessItemSchema>;

/** A section the user can type during setup when the resume has none; the file itself is not changed. */
export type TypedSection = "skills" | "education";

/** What the app read from the base resume, for the user to check (first setup). */
export const resumeReadSchema = z.object({
  name: z.string(),
  jobs: z.array(z.object({ title: z.string(), detail: z.string().nullable() })),
  skills: z.string(),
  education: z.string(),
  /** Said beside the jobs when one of them may hide another; null when every job reads clearly. */
  note: z.string().nullable().default(null),
  /** The one section the resume lacks and the user can type; null when nothing is missing. */
  missing: z.enum(["skills", "education"]).nullable(),
  /** The sections the user typed because the resume lacks them, as saved, so setup can open them for editing (#598). Education is null when there is none to list (#610). */
  typed: z.object({ skills: z.string().optional(), education: z.string().nullable().optional() }).default({}),
});
export type ResumeRead = z.infer<typeof resumeReadSchema>;

export const readinessSchema = z.object({
  items: z.array(readinessItemSchema),
  /** True when every required item is done: the app may send jobs to Agy. */
  ready: z.boolean(),
  /** One sentence naming the first required step that is missing, for the Add jobs box and the snapshot. */
  blocker: z.string().nullable(),
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  /** What was read from the base resume, also when one section is missing; null when nothing could be read. */
  resume: resumeReadSchema.nullable().default(null),
  /** False when Agy's program isn't on this computer (as opposed to not signed in yet). */
  agyInstalled: z.boolean().default(true),
  /** Google's installer is running now (#646). */
  agyInstalling: z.boolean().default(false),
});
export type Readiness = z.infer<typeof readinessSchema>;

/** The words used everywhere a base resume can't be read (Get Started, Setup, the snapshot that Agy sees). Both editions read PDFs (#356). */
export const RESUME_FORMAT_HELP = "JobSensei reads a base resume from a Word (.docx), Markdown (.md), or PDF file. A PDF must have selectable text (not a scan); check what JobSensei read after adding it.";

/** True when getting Agy is the only required step left (#646), so the message is about Agy and not the resume or profile. */
export function needsOnlyAgy(readiness: Pick<Readiness, "agyInstalled" | "items">): boolean {
  const left = readiness.items.filter((item) => item.level === "required" && item.state !== "done");
  return !readiness.agyInstalled && left.length > 0 && left.every((item) => item.id === "agy");
}

/**
 * Why a base resume can't be used yet (#579): only the first thing that is wrong, with the heading to add or the file
 * to choose. One owner for Setup, first setup, the job queue, and the snapshot Agy sees.
 */
export const RESUME_PROBLEM = {
  empty: "This file is empty. Choose the file with your resume in it.",
  jobs: "JobSensei found no jobs on this resume. Put the heading Work Experience above the jobs, save the file, and choose it again.",
  header: "This resume needs a name and a contact line, such as an email or phone, above its first heading. Add them, save the file, and choose it again.",
  skills: "This resume has no Skills section. Add the heading Skills with the skills under it, save the file, and choose it again.",
  education: "This resume has no Education section. Add the heading Education with a school or course under it, save the file, and choose it again.",
  scan: "This PDF is a picture, so JobSensei can't read it. Choose the Word file, or save it as a PDF again from Word.",
} as const;
/** What setup is unsure of: a job that may hold another, a line that may not start a job, or a job outside Experience. */
export type ResumeDoubt = "bullets" | "heading" | "outside";

/** Not every job can be told apart on every resume; this says so instead of leaving one out without a word. */
export const resumeJobsNote = (heading: string, pdf: boolean, doubt: ResumeDoubt = "bullets"): string => {
  const save = `${pdf ? "in the document this PDF was made from, save it as a PDF again," : "in the file, save it,"} and choose it again.`;
  if (doubt === "outside") return `A job may be missing. “${heading}” isn't with your jobs in this resume. If it is a job, move it under Work Experience ${save}`;
  if (doubt === "heading") return `A job may be missing. “${heading}” was read as the start of a job, and it may not be one. If it isn't, put it on the line it belongs to, or under its own heading, ${save}`;
  return `A job or its bullets may be missing. The lines under “${heading}” don't read as a bulleted list. If something is missing here, make them a bulleted list ${save}`;
};
/** A .doc can't be read; said in one line wherever a resume is chosen (#610). */
export const OLD_WORD_FILE = "This is an old Word file (.doc). Open it in Word, save it as .docx or PDF, and choose that file.";

export type ResumeProblemCode = keyof typeof RESUME_PROBLEM;

// First setup's own calls (#576). Declared here, beside the types they use, and merged into the window's API.
declare module "./schemas" {
  interface SenseiApi {
    firstSetup: {
      /** Copies a dropped resume into resumes/ and makes it the base resume. */
      useResumeFile(path: string): Promise<import("./schemas").Settings>;
      /** Saves a section the resume doesn't have; the file is not changed. Null: no education to list. */
      saveResumeSection(section: TypedSection, text: string | null): Promise<void>;
      /** Runs Google's own installer for Agy; ends when Agy is on this computer. */
      installAgy(): Promise<void>;
    };
  }
}

/** Whether Agy is installed and signed in: the green dot on the Agy button and the Jobs page's sign-in line (#597). */
export const agySignedIn = (readiness: Readiness | null): boolean =>
  readiness?.items.find((item) => item.id === "agy")?.state === "done";
