import { stat } from "node:fs/promises";
import { join } from "node:path";
import { assertInsideWorkspace } from "./workspace";
import { normalLocation, US_STATES } from "../src/shared/posting-fields";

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
 * A bare "Title:" label, for a posting that names its role nowhere else (#677): only among the first lines and with the
 * value on the same line, since the label can also stand for something else ("Title: Exempt").
 */
function openingTitleLabel(markdown: string): string | null {
  const first = markdown.split(/\r?\n/).filter((line) => line.trim()).slice(0, 10);
  return first.flatMap((line) => /^\s*(?:[-*+]\s+)?title\s*:\s*(\S.*)$/i.exec(line.replace(/\*\*/g, ""))?.[1]?.trim() ?? [])[0] ?? null;
}

/** "Now Hiring: Certified Nursing Assistant": the role is what follows. */
const HIRING_LEAD = /^(?:(?:we(?:'|’)re |we are )?(?:now |urgently )?hiring|job opening|vacancy)\s*[:!–—-]\s*(?=\S)/i;

/** A line of a list ("- Lead a team", "2) Keep stock") is never the title (#759). */
const LIST_LINE = /^\s*(?:[-*+•·‣◦▪●]|\d{1,2}[.)])\s+/;

/**
 * A pasted posting usually starts with the role name on its own line ("Customer Solutions Engineer"), with no `#`
 * heading. That line is the title when it is short, has no label, and is not a sentence.
 */
export function firstLineTitle(markdown: string): string | null {
  const line = markdown.replace(/\r\n?/g, "\n").split("\n").map((value) => value.replace(/^#+\s*/, "").replace(/\*\*/g, "").trim()).find(Boolean)?.replace(HIRING_LEAD, "");
  if (!line || line.length > 90 || line.length < 3 || LIST_LINE.test(line)) return null;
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

/** Role words the opening block also accepts; a title without one leaves the company empty rather than guessed. */
const MORE_ROLES = /\b(?:trainer|driver|clerk|partner|worker|supervisor|instructor|therapist|cashier|mechanic|electrician|welder|chef|cook|barista|bartender|foreman|planner|bookkeeper|receptionist|paralegal|dispatcher|machinist|carpenter|plumber|caregiver|custodian|merchandiser)s?\b/i;
const isRole = (text: string) => ROLE_WORD.test(text) || MORE_ROLES.test(text);
const REGIONS = [...Object.keys(US_STATES), ...Object.values(US_STATES), "USA", "US", "United States", "UK", "United Kingdom", "Canada", "Ireland", "Germany", "France", "Spain", "Netherlands", "India", "Australia", "Mexico", "Brazil", "Japan", "Singapore", "Poland"].join("|");
const CITY_LINE = new RegExp(`^[A-Z][\\p{L}.'’ -]{1,40},\\s*(?:${REGIONS})(?:,\\s*(?:${REGIONS}))?$`, "u");

/** A line that is only a place ("Tacoma, WA (Hybrid)", "Remote (US)"), in the normal form, or null. */
function placeLine(text: string | undefined): string | null {
  // A ZIP code after the state ("Salem, OR 97301", as Indeed writes it) is not part of the place.
  const place = (text ?? "").replace(/(,\s*[A-Z]{2})\s+\d{5}(?:-\d{4})?(?=\s*(?:\(|$))/, "$1");
  const bare = place.replace(/\s*\([^)]*\)\s*$/, "").trim();
  return CITY_LINE.test(bare) || /^remote$/i.test(bare) ? normalLocation(place) : null;
}

/** Words of a posting's own parts, never a company on its own line. */
const NOT_A_NAME = /\b(?:team|department|shift|schedule|about|overview|summary|requirements|responsibilities|description|posted|apply|salary|pay|full|part|time|location|job|role|position|hiring)\b/i;
/** A firm's own plural ("Cedar Ridge Health Partners", "Hill & Associates") at the end of its name is not a role;
 * "Sales Associates" still is. */
const FIRM_ENDING = /\s+(?:partners|(?:&|and)\s+(?:associates|partners|advisors|consultants|architects|engineers))$/i;
const companyLine = (text: string | undefined) => Boolean(text && text.length >= 2 && text.length <= 60 && /^[A-Z0-9]/.test(text) && text.split(/\s+/).length <= 6
  && !text.includes(":") && !/[!?]$/.test(text) && !isRole(text.replace(FIRM_ENDING, "")) && !NOT_A_COMPANY.test(text) && !NOT_A_NAME.test(text) && !placeLine(text));

/**
 * The block a plain paste opens with (#609): "Title / Company / City, ST", "Title / Company · City, ST (Hybrid)" or
 * "Company / Title / City, ST". A company is read only beside a place, so it need not be named again. The place is kept
 * when the line above it can't be told to be a company.
 */
function openingBlock(lines: string[]): { title: string | null; company: string | null; location: string | null } {
  const [opening = "", second = "", third = ""] = lines;
  const first = LIST_LINE.test(opening) ? "" : opening.replace(HIRING_LEAD, "");
  const [name, ...rest] = second.split(/\s+[·•|—–-]\s+/);
  const beside = rest.map(placeLine).find(Boolean) ?? null;
  if (isRole(first) && beside && companyLine(name)) return { title: first, company: name!, location: beside };
  // "Fernhollow Public Schools, Boise, ID": only a name that says what kind of place it is, so a second town never is one.
  const joined = /^(.+?),\s*([^,]+,\s*[^,]+)$/.exec(second);
  if (isRole(first) && joined && ORGANISATION.test(joined[1]!) && companyLine(joined[1]) && placeLine(joined[2])) return { title: first, company: joined[1]!, location: placeLine(joined[2]) };
  const below = placeLine(third);
  if (isRole(first) && below && companyLine(second)) return { title: first, company: second, location: below };
  if (below && companyLine(first) && isRole(second) && !LIST_LINE.test(second) && !/[.!?]$/.test(second)) return { title: second, company: first, location: below };
  return { title: null, company: null, location: isRole(first.split(/\s+[-–—]\s+/)[0]!) ? placeLine(second) ?? placeLine(name) ?? beside ?? below : null };
}

/** Words that make a name an employer's. */
const ORGANISATION = /\b(?:schools?|university|college|academy|hospital|clinic|medical|health(?:care)?|cent(?:er|re)|bank|church|museum|library|county|agency|group|foundation|institute|services|solutions|systems|foods|hotels?|restaurant|LLP|LLC|Inc|Ltd|Corp)\b/i;

/** An ending only a firm's name has. */
const LEGAL_ENDING = /[\s,](?:LLP|LLC|PLLC|Inc|Ltd|Corp|GmbH|PLC)\.?$/i;

/** What an employer calls itself ("a family-owned bakery"): not "a key market", and not "a team in our company". */
const EMPLOYER_KIND = "(?:(?!(?:in|of|for|at|our|the|to|by|with|and)\\b)[\\w'-]+,? ){0,5}(?:company|firm|agency|startup|start-up|manufacturer|retailer|nonprofit|non-profit|charity|bakery|restaurant|clinic|hospital|school|university|bank|studio|consultancy|cooperative|co-op)\\b";

/**
 * "Senior Bookkeeper - Harrow & Pike LLP": what follows the dash is the company when its ending says so, or when the
 * posting calls it a company, a firm or the like. A team, a place or a schedule after the dash stays part of the title.
 */
function roleDashCompany(line: string, markdown: string): { title: string; company: string } | null {
  const [, title = "", company = ""] = /^(.{3,80}?)\s+[-–—]\s+([^|]{2,60})$/.exec(line) ?? [];
  if (LIST_LINE.test(line) || !isRole(title) || !companyLine(company) || new RegExp(`^(?:${REGIONS})$`).test(company)) return null;
  const word = escape(company);
  const employer = new RegExp(`^\\s*(?:#+\\s*)?(?:\\*\\*)?about ${word}\\s*:?(?:\\*\\*)?\\s*$|\\b${word} is an? ${EMPLOYER_KIND}`, "im").test(markdown);
  return LEGAL_ENDING.test(company) || employer ? { title: title.trim(), company: company.trim() } : null;
}

/** What a job site puts between the company and the place: its stars and review count, and its buttons. */
const SITE_LINE = /^(?:\d(?:\.\d)?(?: out of 5(?: stars)?| stars?)?|[\d,]+ reviews?|(?:easy )?apply(?: now)?|save|share|follow)$/i;
const openingLines = (markdown: string) => markdown.replace(/\r\n?/g, "\n").split("\n").map((value) => value.replace(/^#+\s*/, "").replace(/\*\*/g, "").trim()).filter((value) => value && !SITE_LINE.test(value)).slice(0, 5);

/**
 * The role and company a plain paste opens with (#503; replaces U26's "a short first line is the title"):
 * "Solutions Engineer, Northstar" or "Solutions Engineer at Northstar" gives both when the posting names that company;
 * a first line that is the company ("Northstar" over "Solutions Engineer") is never the title.
 */
export function pastedIdentity(markdown: string): { title: string | null; company: string | null } {
  const lines = openingLines(markdown);
  for (const line of lines) {
    const split = /^(.{3,80}?)\s*(?:,|\s+at\s+|\s*@\s*)\s*([^,|@]{2,40}?)\s*$/.exec(line);
    if (split && !LIST_LINE.test(line) && line.length <= 120 && ROLE_WORD.test(split[1]!) && namedCompany(split[2]!.trim(), markdown)) return { title: split[1]!.trim(), company: split[2]!.trim() };
  }
  const dashed = roleDashCompany(lines[0] ?? "", markdown);
  if (dashed) return dashed;
  const first = firstLineTitle(markdown);
  if (first && !ROLE_WORD.test(first) && namedCompany(first, markdown)) {
    const role = lines.slice(1).find((line) => line.length <= 90 && !LIST_LINE.test(line) && ROLE_WORD.test(line) && !/[.!?]$/.test(line) && !/^[^:]{1,30}:\s/.test(line));
    return { title: role ?? null, company: first };
  }
  const block = openingBlock(lines);
  return block.company ? { title: block.title, company: block.company } : { title: first, company: null };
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

/** Headings that name where the job is: "Location", "LOCATIONS", "Work location", "Where you'll work" (#528). */
const LOCATION_HEADING = /^(?:job |work |office )?locations?$|^where you(?:'|’| wi)ll (?:work|be(?: based)?)$/i;
const WORK_WORD = /^(?:fully |100% )?(?:remote|hybrid|on[- ]?site|in[- ]office|in[- ]person)\b/i;
/** "San Francisco, CA" or "San Francisco, CA, USA": capitalized words, a comma, a region, maybe a country. */
const CITY_REGION = /\b[A-Z][\w.'’-]*(?:\s+[A-Z][\w.'’-]*){0,3},\s*[A-Z][\w.]*(?:\s+[A-Z][\w.]*){0,2}(?:,\s*[A-Z][\w.]*(?:\s+[A-Z][\w.]*){0,2})?/;

/** The first line under a location heading, as written (bullet and bold removed), or null (#528). */
export function locationHeadingLine(markdown: string): string | null {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const heading = lines[index]!.replace(/^#+\s*/, "").replace(/\*\*/g, "").replace(/:\s*$/, "").trim();
    if (!LOCATION_HEADING.test(heading)) continue;
    let next = index + 1;
    while (next < lines.length && !lines[next]!.trim()) next += 1;
    const line = lines[next]?.replace(/\*\*/g, "").replace(/^\s*[-*•]\s*/, "").trim();
    if (line && line.length <= 160) return line;
  }
  return null;
}

/**
 * The place a location line names (#528): "Hybrid: 3 days in the office in San Francisco, CA, USA" → "San Francisco,
 * CA"; "Remote (US)" and "London" as they are; null for a setup alone ("Hybrid") or a sentence naming no place.
 */
export function placeIn(line: string): string | null {
  // A setup label ("Hybrid: …") and a street address ("1 Front St, …", "…, 94111") are not the place.
  const rest = line.replace(/^(?:fully |100% )?(?:remote|hybrid|on[- ]?site|in[- ]office|in[- ]person)\s*[:\-–]\s*/i, "")
    .replace(/^\d+[A-Za-z]?\s+(?:[A-Z][\w.]*\s*){1,4},\s*/, "").replace(/,\s*\d{4,6}(?:-\d{4})?(?=,|$)/g, "").trim();
  const place = CITY_REGION.exec(rest)?.[0]
    ?? /\b(?:in|from)\s+([A-Z][\w.'’-]*(?:\s+[A-Z][\w.'’-]*){0,3})\s*\.?$/.exec(rest)?.[1]
    ?? (rest.length <= 40 && rest.split(/\s+/).length <= 5 && /^[A-Z][\w .,'’()-]*$/.test(rest) && (!WORK_WORD.test(rest) || /^remote\b/i.test(rest)) ? rest : null);
  return normalLocation(place);
}

/** The "Location:" value; one that states a setup first ("Hybrid: 3 days in the office in Austin, TX") gives its place. */
function labeledLocation(markdown: string): string | null {
  const value = labeledValue(markdown, ["Location"]);
  // "Job Location:" often holds a street address: only its town is the place.
  const address = value ? null : labeledValue(markdown, ["Job Location", "Work Location"]);
  if (address) return placeIn(address.replace(/\.$/, "").replace(/\s+\d{5}(?:-\d{4})?$/, ""));
  return value && /^(?:hybrid|on[- ]?site|in[- ]office|in[- ]person)\s*:/i.test(value) ? placeIn(value) ?? value : value;
}

/** Parses labeled metadata. `headingFallback` (job postings only) takes the title from the first `#` heading, else a title-like first line. */
export function parseJobDescriptionMetadata(markdown: string, options: { headingFallback?: boolean } = { headingFallback: true }): JobDescriptionMetadata {
  const pasted = options.headingFallback && !/^#\s/m.test(markdown) ? pastedIdentity(markdown) : null;
  return {
    company: labeledValue(markdown, ["Company", "Employer", "Company Name", "Employer Name"]) ?? pasted?.company ?? (options.headingFallback ? aboutHeadingCompany(markdown) : null),
    title: labeledValue(markdown, ["Job Title", "Position Title", "Role Title", "Role", "Position"]) ?? (options.headingFallback ? headingTitle(markdown) ?? pasted?.title ?? openingTitleLabel(markdown) : null),
    location: labeledLocation(markdown) ?? (options.headingFallback ? placeIn(locationHeadingLine(markdown) ?? "") : null)
      ?? (pasted ? openingBlock(openingLines(markdown)).location : null),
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
