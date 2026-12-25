// A section the base resume doesn't have, typed by the user during setup (#576, #579): its skills, or its education.
// Kept beside the profile, one entry per resume file, so the resume file itself is never changed. canonical-resume.ts
// is the only reader; a section the file does have always wins. The contact details the user changed since (#705,
// contact-changes.ts) are kept here too, for exactly the file they were made on.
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
    contact: z.object({ sourceSha256: z.string(), phone: contactChangeSchema, email: contactChangeSchema, location: contactChangeSchema }).optional(),
  })),
});
/** `education: null`: the user said there is none to list (#610). */
export type ResumeAdditions = { skills?: string; education?: string | null; contact?: ContactChanges };

const readAll = async (workspace: string) => {
  const parsed = additionsSchema.safeParse(await readJson<unknown>(workspaceFile(workspace, RESUME_ADDITIONS_PATH)).catch(() => null));
  return parsed.success ? parsed.data.resumes : {};
};

/** Changed contact details come only with the hash of the file they were made on. */
export async function readResumeAdditions(workspace: string, resumePath: string, sourceSha256: string | null = null): Promise<ResumeAdditions> {
  const { contact, ...typed } = (await readAll(workspace))[resumePath] ?? {};
  if (!contact || contact.sourceSha256 !== sourceSha256) return typed;
  const { sourceSha256: _file, ...changes } = contact;
  return { ...typed, contact: changes };
}

export async function saveContactChanges(workspace: string, resumePath: string, sourceSha256: string, changes: ContactChanges): Promise<void> {
  const resumes = await readAll(workspace);
  const { contact, ...typed } = resumes[resumePath] ?? {};
  if (!contact && !Object.keys(changes).length) return;
  const path = workspaceFile(workspace, RESUME_ADDITIONS_PATH);
  await mkdir(dirname(path), { recursive: true });
  await writeJsonAtomic(path, { schemaVersion: 1, resumes: { ...resumes, [resumePath]: { ...typed, ...(Object.keys(changes).length ? { contact: { sourceSha256, ...changes } } : {}) } } });
}

/** Another base resume was chosen: the newest resume wins over every change made before it. */
export async function clearContactChanges(workspace: string): Promise<void> {
  const resumes = await readAll(workspace);
  if (!Object.values(resumes).some((entry) => entry.contact)) return;
  await writeJsonAtomic(workspaceFile(workspace, RESUME_ADDITIONS_PATH), { schemaVersion: 1, resumes: Object.fromEntries(Object.entries(resumes).map(([path, { contact: _contact, ...typed }]) => [path, typed])) });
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
  const resumes = await readAll(workspace);
  await mkdir(dirname(path), { recursive: true });
  await writeJsonAtomic(path, { schemaVersion: 1, resumes: { ...resumes, [resumePath]: { ...resumes[resumePath], [section]: none ? null : value } } });
}

/** The resume's text with the contact details the user changed and the typed sections it lacks: Skills just above the jobs, Education at the end, headed like the jobs are. */
export function withTypedSections(source: string, typed: ResumeAdditions): string {
  const markdown = typed.contact ? withContactChanges(source, typed.contact) : source;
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
