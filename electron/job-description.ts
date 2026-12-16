import { stat } from "node:fs/promises";
import { join } from "node:path";
import { assertInsideWorkspace } from "./workspace";

export type JobDescriptionMetadata = {
  company: string | null;
  title: string | null;
  location: string | null;
  jobId: string | null;
  url: string | null;
};

function labeledValue(markdown: string, labels: string[]): string | null {
  for (const label of labels) {
    const match = new RegExp(`^\\s*(?:[-*+]\\s*)?(?:\\*\\*)?${label}(?:\\*\\*)?\\s*:\\s*(.+?)\\s*$`, "im").exec(markdown);
    if (match?.[1]) return match[1].replace(/\*\*/g, "").trim();
  }
  return null;
}

/** The posting's first top-level heading (how `jd:fetch` writes the title) when no "Job Title:" label exists. */
function headingTitle(markdown: string): string | null {
  const heading = /^#\s+(.+?)\s*$/m.exec(markdown)?.[1]?.replace(/\*\*/g, "").trim();
  return heading && !/^(?:original\s+)?job\s+description$|evaluation/i.test(heading) ? heading : null;
}

/**
 * A pasted posting usually starts with the role name on its own line ("Customer Solutions Engineer"), with no `#`
 * heading. That line is the title when it is short, has no label, and is not a sentence.
 */
export function firstLineTitle(markdown: string): string | null {
  const line = markdown.replace(/\r\n?/g, "\n").split("\n").map((value) => value.replace(/^#+\s*/, "").replace(/\*\*/g, "").trim()).find(Boolean);
  if (!line || line.length > 90 || line.length < 3) return null;
  if (/[.!?]$/.test(line) || /^[^:]{1,30}:\s/.test(line) || /^(?:original\s+)?job\s+description$|^(?:about|overview|summary|description|apply|job details?)\b/i.test(line)) return null;
  return line;
}

/** Words that name a role: a line holding one can be a title, a line without one is rarely a title. */
const ROLE_WORD = /\b(?:engineer|developer|manager|analyst|designer|scientist|consultant|specialist|director|lead|architect|associate|representative|coordinator|administrator|intern(?:ship)?|officer|executive|head of|vp|president|strategist|advocate|technician|operator|researcher|writer|editor|recruiter|assistant|advisor|counsel|accountant|controller|fde|sre|programmer|nurse|teacher|tutor|agent)s?\b/i;
const NOT_A_COMPANY = /^(?:remote|hybrid|on-?site|in-?office|full[- ]time|part[- ]time|contract|internship|temporary|united states|usa?|us|uk|emea|apac|global|worldwide)\b|,\s*[A-Z]{2}$/i;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The posting names this company in its own text: "About Northstar", "Northstar is …", "At Northstar", or three times. */
function namedCompany(name: string, markdown: string): boolean {
  if (name.length < 2 || ROLE_WORD.test(name) || NOT_A_COMPANY.test(name)) return false;
  const word = escape(name);
  if (new RegExp(`^\\s*(?:#+\\s*)?(?:\\*\\*)?about ${word}\\b|\\bat ${word}\\b|\\b${word}(?:'s|’s| is| was| builds| helps| has)\\b`, "im").test(markdown)) return true;
  return (markdown.match(new RegExp(`\\b${word}\\b`, "g")) ?? []).length >= 3;
}

/**
 * The role and company a plain paste opens with (#503; replaces U26's "a short first line is the title"):
 * "Solutions Engineer, Northstar" or "Solutions Engineer at Northstar" gives both when the posting names that company;
 * a first line that is the company ("Northstar" over "Solutions Engineer") is never the title.
 */
export function pastedIdentity(markdown: string): { title: string | null; company: string | null } {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n").map((value) => value.replace(/^#+\s*/, "").replace(/\*\*/g, "").trim()).filter(Boolean).slice(0, 5);
  for (const line of lines) {
    const split = /^(.{3,80}?)\s*(?:,|\s+at\s+|\s*@\s*)\s*([^,|@]{2,40}?)\s*$/.exec(line);
    if (split && line.length <= 120 && ROLE_WORD.test(split[1]!) && namedCompany(split[2]!.trim(), markdown)) return { title: split[1]!.trim(), company: split[2]!.trim() };
  }
  const first = firstLineTitle(markdown);
  if (first && !ROLE_WORD.test(first) && namedCompany(first, markdown)) {
    const role = lines.slice(1).find((line) => line.length <= 90 && ROLE_WORD.test(line) && !/[.!?]$/.test(line) && !/^[^:]{1,30}:\s/.test(line));
    return { title: role ?? null, company: first };
  }
  return { title: first, company: null };
}

/** Words after "About" that name a part of the posting, never its employer. */
const ABOUT_NOT_COMPANY = /^(?:the|this|our|us|you|your|role|team|job|position|company|opportunity|benefits|compensation|pay|perks|culture|mission)\b/i;

/**
 * The employer from an "About <Name>" heading (#516): a short heading line whose name the posting uses as a company
 * ("<Name> builds…", "at <Name>", or several mentions). Null when no heading names one.
 */
export function aboutHeadingCompany(markdown: string): string | null {
  for (const raw of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.replace(/^#+\s*/, "").replace(/\*\*/g, "").replace(/[:.]\s*$/, "").trim();
    const name = /^about\s+(.{2,40})$/i.exec(line)?.[1]?.trim();
    if (!name || ABOUT_NOT_COMPANY.test(name) || !/^[A-Z0-9]/.test(name) || name.split(/\s+/).length > 4) continue;
    const mentions = (markdown.match(new RegExp(`\\b${escape(name)}\\b`, "g")) ?? []).length;
    if (namedCompany(name, markdown) && mentions >= 2) return name;
  }
  return null;
}

/** Parses labeled metadata. `headingFallback` (job postings only) takes the title from the first `#` heading, else a title-like first line. */
export function parseJobDescriptionMetadata(markdown: string, options: { headingFallback?: boolean } = { headingFallback: true }): JobDescriptionMetadata {
  const pasted = options.headingFallback && !/^#\s/m.test(markdown) ? pastedIdentity(markdown) : null;
  return {
    company: labeledValue(markdown, ["Company", "Employer"]) ?? pasted?.company ?? (options.headingFallback ? aboutHeadingCompany(markdown) : null),
    title: labeledValue(markdown, ["Job Title", "Role", "Position"]) ?? (options.headingFallback ? headingTitle(markdown) ?? pasted?.title ?? null : null),
    location: labeledValue(markdown, ["Location"]),
    jobId: labeledValue(markdown, ["Job ID", "Requisition ID"]),
    url: [labeledValue(markdown, ["Source URL", "Job URL", "URL"]), labeledValue(markdown, ["Source"])].find((value) => value && /^https?:\/\//i.test(value)) ?? null,
  };
}

/** Prefer the readable derivative while keeping legacy TXT workspaces usable. */
export async function resolveJobDescriptionPath(workspacePath: string, jobId: string): Promise<string> {
  for (const name of ["original_jd.md", "original_jd.txt"]) {
    const relativePath = `jobs/${jobId}/${name}`;
    const absolutePath = assertInsideWorkspace(workspacePath, join(workspacePath, relativePath));
    if ((await stat(absolutePath).catch(() => null))?.isFile()) return relativePath;
  }
  throw new Error(`The job workspace is missing original_jd.md or original_jd.txt: jobs/${jobId}.`);
}
