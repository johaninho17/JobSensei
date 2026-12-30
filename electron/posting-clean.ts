// One cleanup for every posting the app saves (pastes and fetched links), so Agy, the requirement parser, the
// question answerer, and the posting page all read the same text: the application form is split off (its questions
// are kept apart for the Questions tab), invisible characters and button text are removed, and a plain paste gets a
// header (title, company, location, source) and real headings.
import { isJobSiteName } from "../src/shared/boards";
import { normalTitle } from "../src/shared/posting-fields";

/** A job's application form text, split off its posting (`jobs/<id>/.sensei/application_form.md`). */
export const APPLICATION_FORM_FILE = ".sensei/application_form.md";

/** Where a posting turns into the board's application form (Greenhouse, Lever, Ashby, Workday). */
export const APPLICATION_FORM = /^\s*#{0,6}\s*\**\s*(?:apply for this job|apply for this position|submit (?:your )?application|application form|voluntary self-identification|\*?\s*indicates a required field)\b/im;
/** Zero-width and other invisible characters that break heading matches ("Key R͏esponsibilities"). */
const INVISIBLE = /[­͏؜ᅟᅠ឴឵᠎​-‏‪-‮⁠-⁤⁪-⁯﻿]/g;
/** Lines that are page buttons or navigation, not posting text. */
const BUTTON_LINE = /^\s*(?:apply(?: now| here| today| for this (?:job|position))?|back to (?:jobs|all jobs|search)|save(?: job)?|share(?: this job)?|print|view all jobs|see all jobs)\s*$/i;
/** Labels whose value sits on the next line in copied career pages ("Job Category" / "Software Engineering"). */
const LABELS = ["job identification", "job id", "requisition id", "req id", "job category", "category", "business unit", "department", "team", "posting date", "date posted", "posted", "location", "locations", "apply before", "closing date", "job schedule", "schedule", "employment type", "job type", "base pay/salary", "base pay", "salary", "pay range", "compensation", "work arrangement", "workplace type", "experience level", "seniority level"];

/** The posting and, when the text ends in an application form, that form's text. */
export function splitApplicationForm(text: string): { posting: string; form: string | null } {
  for (const match of text.matchAll(new RegExp(APPLICATION_FORM.source, "gim"))) {
    const [before, rest] = [text.slice(0, match.index), text.slice(match.index)];
    if (opensForm(before, rest)) return { posting: before.trimEnd(), form: rest.trim() };
  }
  return { posting: text, form: null };
}

/** What a form asks for right after it opens: its fields and their marks. */
const FORM_FIELD = /\b(?:first name|last name|full name|legal name|e-?mail|phone|resume|cv|cover letter|linkedin|attach|upload|autofill|required fields?|gender|veteran|disability)\b|[*✱]\s*$|\?\s*[*✱]?\s*$/im;
/** Headings only a posting has: its duties, what it asks for, what it is about. */
const POSTING_HEADING = /^\s*(?:#{1,6}\s*|\*\*\s*)?(?:(?:job|role|position) (?:summary|description|purpose)|about (?:the|this) (?:role|job|position)|(?:\w+ ){0,2}(?:responsibilities|duties|requirements|qualifications)|main duties.*|person specification|essential|desirable|what you(?:'|’)?ll do|what you(?:'|’)?ll need|(?:deine|ihre) aufgaben|(?:dein|ihr) profil|(?:vos|tes) missions|(?:votre|ton) profil|funciones|requisitos)\s*:?\s*(?:\*\*)?\s*$/gim;
/**
 * Whether "Apply for this job" opens the form. The same words are a button at the top of many pages: there the posting
 * itself still follows, so nothing is cut (#829).
 */
function opensForm(before: string, rest: string): boolean {
  const headings = (part: string) => (part.match(POSTING_HEADING) ?? []).length;
  const lists = (part: string) => (part.match(/^\s*[-*•]\s*\S/gm) ?? []).length;
  // The posting is still to come: its headings stand after the button, and hardly anything of it before.
  if (headings(rest) > headings(before) && rest.length > before.length) return false;
  if (FORM_FIELD.test(rest.split("\n").slice(1, 25).join("\n"))) return true;
  return rest.length <= before.length || lists(rest) <= lists(before);
}

export function stripInvisible(text: string): string {
  return text.replace(INVISIBLE, "");
}

const isAllCaps = (line: string) => line.length <= 60 && /[A-Z]{3}/.test(line) && !/[a-z]/.test(line) && !/^\s*[-*•]/.test(line);
const sentenceCase = (line: string) => line.charAt(0).toUpperCase() + line.slice(1).toLowerCase();

/**
 * Plain pasted text → readable Markdown: ALL-CAPS lines and short "Label:" lines become headings, a known label with
 * its value on the next line becomes one "**Label:** value" line. Text that already has Markdown headings is kept.
 */
export function formatPlainPosting(text: string): string {
  if (/^#{1,3}\s/m.test(text)) return text;
  const lines = text.split("\n");
  const out: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!.trim();
    const label = line.replace(/:$/, "");
    const next = lines.slice(index + 1).find((candidate) => candidate.trim())?.trim();
    // A bullet under the label is a section's list, never the label's value ("LOCATION" / "- Hybrid: …", #528).
    if (LABELS.includes(label.toLowerCase()) && next && next.length <= 100 && !/^[-*•]\s/.test(next) && !LABELS.includes(next.replace(/:$/, "").toLowerCase()) && !isAllCaps(next)) {
      out.push(`**${label}:** ${next}  `);
      index = lines.indexOf(lines.slice(index + 1).find((candidate) => candidate.trim())!, index + 1);
      continue;
    }
    if (isAllCaps(line)) { out.push("", `## ${sentenceCase(line.replace(/:$/, ""))}`, ""); continue; }
    if (/^[A-Z][^.!?]{2,58}:$/.test(line) && !/^\s*[-*•]/.test(line)) { out.push("", `### ${line.replace(/:$/, "")}`, ""); continue; }
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}


export type CleanPosting = { markdown: string; form: string | null };

/**
 * The saved posting: form split off, invisible characters and button lines removed, and (for plain pastes) a header
 * and headings. `header` is added only when the text has no top-level heading of its own.
 */
export function cleanPosting(text: string, header: { title: string | null; company: string | null; location: string | null; source: string }): CleanPosting {
  const normalized = stripInvisible(text.replace(/\r\n?/g, "\n"));
  const { posting, form } = splitApplicationForm(normalized);
  const kept = posting.split("\n").filter((line) => !BUTTON_LINE.test(line)).join("\n").trim();
  if (/^#\s/m.test(kept)) return { markdown: `${kept}\n`, form };
  // The first line is left out when it is the title, even with the company or a page mark around it (#527).
  const first = /^\s*([^\n]*)\n/.exec(kept)?.[1] ?? "";
  const repeatsTitle = !!header.title && (first.trim() === header.title || normalTitle(first, header.company) === header.title);
  const body = formatPlainPosting(repeatsTitle ? kept.replace(/^\s*[^\n]*\n/, "") : kept);
  const lines = [
    `# ${header.title ?? "Job Description"}`,
    "",
    ...(header.company ? [`**Company:** ${header.company}  `] : []),
    ...(header.location ? [`**Location:** ${header.location}  `] : []),
    `**Source:** ${header.source}`,
    "",
  ];
  return { markdown: `${lines.join("\n")}\n${body}\n`, form };
}


/**
 * A link to a board's apply page → the posting itself (Lever `/apply`, Ashby `/application`, Greenhouse `#app`),
 * so the description is fetched instead of the form.
 */
export function postingUrl(url: string): string {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return url; }
  if (/^jobs\.(?:eu\.)?lever\.co$/i.test(parsed.hostname)) parsed.pathname = parsed.pathname.replace(/\/apply\/?$/, "");
  if (/^jobs\.ashbyhq\.com$/i.test(parsed.hostname)) parsed.pathname = parsed.pathname.replace(/\/application\/?$/, "");
  if (/greenhouse\.io$/i.test(parsed.hostname) && parsed.hash === "#app") parsed.hash = "";
  return parsed.toString();
}

/** A page title's trailing job site (" | Built In", " - LinkedIn Jobs"): the site's name, or null. */
export function titleJobSite(title: string): string | null {
  const site = title.trim().match(/\s+(?:\||–|—|-|·)\s+([^|–—·]+?)\s*$/)?.[1];
  return site && isJobSiteName(site) ? site : null;
}

/**
 * Board page titles that wrap the role → the role and company: "Job Application for Data Analyst at Northstar", and
 * job sites' titles ("Role - Company | Built In", "Company hiring Role in Place | LinkedIn", "Role at Company |
 * Wellfound"), whose site name is never the company (#415).
 */
export function splitPageTitle(title: string): { title: string; company: string | null } {
  let text = title.trim();
  const site = titleJobSite(text);
  if (site) text = text.slice(0, text.lastIndexOf(site)).replace(/\s+(?:\||–|—|-|·)\s*$/, "").trim();
  const application = /^job application for (.+?) at (.+)$/i.exec(text);
  if (application) return { title: application[1]!.trim(), company: application[2]!.trim() };
  if (!site) return { title: text, company: null };
  const hiring = /^(.+?) hiring (.+?)(?: in .+)?$/i.exec(text);
  const split = hiring ? [hiring[2]!, hiring[1]!] : text.split(/\s+(?:\||–|—|-|@|at)\s+/i);
  const company = split.length > 1 ? split.at(-1)!.replace(/\s+(?:jobs?|careers)$/i, "").trim() : null;
  if (!company || isJobSiteName(company)) return { title: text, company: null };
  return { title: split.slice(0, -1).join(" - ").trim(), company };
}

/** Questions written in a form's text (lines asking something), with required-field markers removed. */
export function formQuestionLines(form: string): string[] {
  return form.split("\n")
    .map((line) => line.replace(/^\s*(?:#{1,6}\s*|[-*•]\s*|\d+[.)]\s*)/, "").replace(/\s*[✱*]+\s*$/, "").replace(/\*\*/g, "").trim())
    .filter((line) => line.length >= 12 && (/\?/.test(line) || /^(?:tell|describe|explain|share|walk|give|please (?:describe|tell|share|explain))\b/i.test(line)));
}
