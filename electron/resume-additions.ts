// A section the base resume doesn't have, typed by the user during setup (#576, #579): its skills, or its education.
// Kept beside the profile, one entry per resume file, so the resume file itself is never changed. canonical-resume.ts
// is the only reader; a section the file does have always wins. The contact details the user changed since (#705,
// contact-changes.ts) are kept here too, for the candidate and not for one file: they go wherever the old detail stands.
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { workspaceFile } from "./layout";
import { readJson, writeJsonAtomic } from "./persistence";
import { withContactChanges, type ContactChanges } from "./contact-details";
import { displayText, resumeSections } from "./resume-sections";
import type { TypedSection } from "../src/shared/readiness";

export const RESUME_ADDITIONS_PATH = "profile/resume_additions.json";
const contactChangeSchema = z.object({ to: z.string(), was: z.array(z.string()) }).optional();
const additionsSchema = z.object({
  schemaVersion: z.literal(1),
  resumes: z.record(z.string(), z.object({
    skills: z.string().optional(),
    education: z.string().nullable().optional(),
  })),
  contact: z.object({ phone: contactChangeSchema, email: contactChangeSchema, location: contactChangeSchema }).optional(),
});
/** `education: null`: the user said there is none to list (#610). */
export type ResumeAdditions = { skills?: string; education?: string | null; contact?: ContactChanges };

const readAll = async (workspace: string): Promise<z.infer<typeof additionsSchema>> => {
  const parsed = additionsSchema.safeParse(await readJson<unknown>(workspaceFile(workspace, RESUME_ADDITIONS_PATH)).catch(() => null));
  return parsed.success ? parsed.data : { schemaVersion: 1, resumes: {} };
};
async function writeAll(workspace: string, next: z.infer<typeof additionsSchema>): Promise<void> {
  const path = workspaceFile(workspace, RESUME_ADDITIONS_PATH);
  await mkdir(dirname(path), { recursive: true });
  await writeJsonAtomic(path, next);
}

/** `asWritten`: only the typed sections, without the contact details changed since. */
export async function readResumeAdditions(workspace: string, resumePath: string, asWritten = false): Promise<ResumeAdditions> {
  const { resumes, contact } = await readAll(workspace);
  return { ...resumes[resumePath], ...(contact && !asWritten ? { contact } : {}) };
}

export const readContactChanges = async (workspace: string): Promise<ContactChanges> => (await readAll(workspace)).contact ?? {};

export async function saveContactChanges(workspace: string, contact: ContactChanges): Promise<void> {
  const { contact: before, ...rest } = await readAll(workspace);
  const some = Object.keys(contact).length > 0;
  if (before || some) await writeAll(workspace, { ...rest, ...(some ? { contact } : {}) });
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
  const all = await readAll(workspace);
  await writeAll(workspace, { ...all, resumes: { ...all.resumes, [resumePath]: { ...all.resumes[resumePath], [section]: none ? null : value } } });
}

/** The resume's text with the contact details the user changed and the typed sections it lacks: Skills just above the jobs, Education at the end, headed like the jobs are. */
export function withTypedSections(source: string, typed: ResumeAdditions): string {
  const markdown = typed.contact ? withContactChanges(source, typed.contact, "resume", "file") : source;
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
