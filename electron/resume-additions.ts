// A section the base resume doesn't have, typed by the user during setup (#576, #579): its skills, or its education.
// Kept beside the profile, one entry per resume file, so the resume file itself is never changed. canonical-resume.ts
// is the only reader; a section the file does have always wins.
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { workspaceFile } from "./layout";
import { readJson, writeJsonAtomic } from "./persistence";
import { displayText, resumeSections } from "./resume-sections";
import type { TypedSection } from "../src/shared/readiness";

export const RESUME_ADDITIONS_PATH = "profile/resume_additions.json";
const additionsSchema = z.object({
  schemaVersion: z.literal(1),
  resumes: z.record(z.string(), z.object({ skills: z.string().optional(), education: z.string().nullable().optional() })),
});
/** `education: null`: the user said there is none to list (#610). */
export type ResumeAdditions = { skills?: string; education?: string | null };

export async function readResumeAdditions(workspace: string, resumePath: string): Promise<ResumeAdditions> {
  const parsed = additionsSchema.safeParse(await readJson<unknown>(workspaceFile(workspace, RESUME_ADDITIONS_PATH)).catch(() => null));
  return parsed.success ? parsed.data.resumes[resumePath] ?? {} : {};
}

/** Plain lines: no Markdown marks or bullets, and nothing that would read as a section heading of its own. */
function plainLines(text: string): string[] {
  return text.split(/\r?\n/)
    .map((line) => displayText(line.replace(/^\s*[-*+•]\s+/, "")).replace(/^[\s,;]+|[\s,;]+$/g, ""))
    .filter(Boolean);
}
const notHeading = (line: string) => line === line.toUpperCase() || resumeSections(line).sections.length ? `${line.replace(/[.:]+$/, "")}.` : line;

export async function saveResumeAddition(workspace: string, resumePath: string, section: TypedSection, text: string | null): Promise<void> {
  const lines = plainLines((text ?? "").slice(0, 2000));
  const none = section === "education" && text === null;
  const value = section === "skills" ? lines.length ? notHeading(lines.join(", ")) : "" : lines.map(notHeading).join("\n");
  if (!value && !none) throw new Error(section === "skills" ? "Type at least one skill." : "Type what your Education section should say.");
  const path = workspaceFile(workspace, RESUME_ADDITIONS_PATH);
  const current = additionsSchema.safeParse(await readJson<unknown>(path).catch(() => null));
  const resumes = current.success ? current.data.resumes : {};
  await mkdir(dirname(path), { recursive: true });
  await writeJsonAtomic(path, { schemaVersion: 1, resumes: { ...resumes, [resumePath]: { ...resumes[resumePath], [section]: none ? null : value } } });
}

/** The resume's text with the typed sections it lacks: Skills just above the jobs, Education at the end, headed like the jobs are. */
export function withTypedSections(markdown: string, typed: ResumeAdditions): string {
  if (!typed.skills && !typed.education) return markdown;
  const { sections } = resumeSections(markdown);
  const has = (key: string) => sections.some((section) => section.key === key);
  const jobs = sections.find((section) => section.key === "experience")?.headingLine;
  if (!jobs) return markdown;
  const label = displayText(jobs);
  const heading = (name: string) => jobs.includes(label) ? jobs.replace(label, label === label.toUpperCase() ? name.toUpperCase() : name) : `**${name}**`;
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  if (typed.skills && !has("skills")) lines.splice(lines.findIndex((line) => line.trim() === jobs), 0, heading("Skills"), "", typed.skills, "");
  if (typed.education && !has("education")) lines.push("", heading("Education"), "", ...typed.education.split("\n"));
  return lines.join("\n");
}
