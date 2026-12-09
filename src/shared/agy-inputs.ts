// The list of everything Agy can read, in one shape for every candidate (#381). Each source is always listed, in the
// same order, as present (with a count) or empty, so the app draws it the same way and Agy never guesses what a missing
// file would have said. Built by electron/agy-inputs.ts; written into each job's application_context.json and shown
// in Settings → What Agy sees.
import { z } from "zod";

export const AGY_INPUT_KEYS = [
  "baseResume", "otherResumes", "linkedin", "careerContext", "baseCoverLetter", "voiceProfile", "denylist",
  "outsideWork", "storyBank", "interviewVoice", "interviewBank", "answerBank", "bulletBank",
] as const;
export type AgyInputKey = (typeof AGY_INPUT_KEYS)[number];

export const AGY_INPUT_LABEL: Record<AgyInputKey, { label: string; unit: string }> = {
  baseResume: { label: "Base resume", unit: "file" },
  otherResumes: { label: "Other resumes", unit: "files" },
  linkedin: { label: "LinkedIn profile", unit: "file" },
  careerContext: { label: "Career files", unit: "files" },
  baseCoverLetter: { label: "Base cover letter", unit: "paragraphs" },
  voiceProfile: { label: "Voice profile", unit: "file" },
  denylist: { label: "Never say", unit: "rules" },
  outsideWork: { label: "Outside work", unit: "notes" },
  storyBank: { label: "Story bank", unit: "stories" },
  interviewVoice: { label: "Interview voice", unit: "notes" },
  interviewBank: { label: "Interview bank", unit: "questions" },
  answerBank: { label: "Saved answers", unit: "answers" },
  bulletBank: { label: "Reusable bullets", unit: "bullets" },
};

export const agyInputSchema = z.object({
  key: z.enum(AGY_INPUT_KEYS),
  label: z.string().min(1),
  path: z.string().nullable(),
  status: z.enum(["present", "empty"]),
  count: z.number().int().min(0),
  unit: z.string().min(1),
});
export const agyInputsSchema = z.object({ schemaVersion: z.literal(1), sources: z.array(agyInputSchema) });
export type AgyInputs = z.infer<typeof agyInputsSchema>;

/** Every key, in order; a key with no count is empty. */
export function agyInputs(found: Partial<Record<AgyInputKey, { path: string | null; count: number }>>): AgyInputs {
  return {
    schemaVersion: 1,
    sources: AGY_INPUT_KEYS.map((key) => {
      const entry = found[key] ?? { path: null, count: 0 };
      const count = Math.max(0, Math.floor(entry.count));
      return { key, ...AGY_INPUT_LABEL[key], path: entry.path, status: count > 0 ? "present" as const : "empty" as const, count };
    }),
  };
}

/** One line per source for a page or Agy: "Story bank: 7 stories" or "Story bank: empty". */
export function agyInputLine(source: AgyInputs["sources"][number]): string {
  return `${source.label}: ${source.status === "empty" ? "empty" : `${source.count} ${source.count === 1 ? source.unit.replace(/s$/, "") : source.unit}`}`;
}
