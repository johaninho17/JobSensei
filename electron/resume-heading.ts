// Reads one job's heading lines on a base resume into title, employer, place and dates (#579). Only used to name the
// parts: the heading lines themselves are kept word for word on every tailored resume (canonical-resume.ts).
import type { ResumeDoubt } from "../src/shared/readiness";
import { displayText, resumeSections } from "./resume-sections";

const MONTH = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
const POINT = `(?:(?:\\b${MONTH}\\s+|\\b(?:\\d{1,2}/){1,2})?\\b(?:19|20)\\d{2}\\b|\\b${MONTH}\\s+['’]\\d{2}\\b)`;
const TO = "\\s*(?:-|–|—|\\bto\\b|\\buntil\\b)\\s*";
// Also a season written with one year ("May - August 2018") and a short second year ("2019-20").
const RANGE = new RegExp(`(?:${POINT}|\\b${MONTH}(?=${TO}${MONTH}\\s))${TO}(?:(?:(?:the\\s+)?Present|Current|Now|Today|Ongoing)\\b|${POINT}|\\d{2}\\b(?![/-]))`, "i");

/** The first date range in a heading ("2019 - present", "Mar 2020 to Jun 2022"), as written. */
export function headingDates(text: string): string | null {
  return RANGE.exec(text)?.[0] ?? null;
}

// Words a job title ends with (or starts with, before "of"). A title that isn't here is not guessed: the heading is then
// shown once, as written. Any field: trades, care, food, retail, office, technical, public service.
const ROLE = "(?:accountant|administrator|advisor|adviser|advocate|agent|aide|ambassador|analyst|architect|artist|assembler|assistant|associate|attendant|attorney|auditor|baker|barback|barista|bartender|bookkeeper|broker|buyer|captain|caregiver|carpenter|cashier|chef|chief|cleaner|clerk|coach|consultant|controller|cook|coordinator|counselor|custodian|dean|designer|developer|director|dishwasher|dispatcher|driver|editor|educator|electrician|engineer|estimator|executive|fellow|firefighter|foreman|generalist|guard|handler|handyman|head|host|hostess|housekeeper|inspector|installer|instructor|intern|interpreter|janitor|journeyman|laborer|landscaper|lead|librarian|lifeguard|machinist|manager|mechanic|medic|merchandiser|nanny|nurse|officer|operator|owner|packer|painter|paralegal|paramedic|partner|pharmacist|photographer|physician|picker|planner|plumber|porter|president|principal|producer|programmer|receptionist|recruiter|registrar|representative|researcher|rep|scientist|secretary|senior|server|specialist|stocker|strategist|superintendent|supervisor|surveyor|teacher|technician|technologist|teller|therapist|trainer|translator|tutor|veterinarian|vp|waiter|waitress|warden|welder|worker|writer)s?";
const TITLE = new RegExp(`\\b${ROLE}(?:\\s+(?:[IVX]{1,4}|\\d))?$|^${ROLE}\\s+of\\b|\\b(?:director|head|vp|vice president|manager|dean|chief)\\s+of\\b`, "i");
const REGION = "(?:A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|P[AR]|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY]|AB|BC|MB|NB|NL|NS|ON|PE|QC|SK|UK|USA?|U\\.S\\.A?\\.?)";
const REGION_NAME = /^(?:Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|United States|United Kingdom|Canada|Ontario|Quebec|British Columbia|Alberta)$/i;
/** A state, province or country as a place names it: "CO", "Colorado", "USA". */
export const isRegion = (text: string): boolean => new RegExp(`^${REGION}$`).test(text) || REGION_NAME.test(text);
export const readsAsJobTitle = (text: string): boolean => TITLE.test(text);
const COMPANY_SUFFIX = /^(?:inc|llc|ltd|limited|co|corp|corporation|lp|llp|pllc|plc|gmbh)\.?$/i;

/** One part of a heading without the marks left around it. A bracket goes only when its other half is not in the part. */
function withoutLooseEnds(piece: string): string {
  let text = piece;
  for (;;) {
    const next = text.replace(/^[\s,–—-]+|[\s,–—-]+$/g, "").replace(/\(\s*\)/g, "");
    const extra = (next.match(/\(/g)?.length ?? 0) - (next.match(/\)/g)?.length ?? 0);
    const cut = extra > 0 ? next.replace(/^\(|\($/, "") : extra < 0 ? next.replace(/^\)|\)$/, "") : next;
    if (cut === text) return text;
    text = cut;
  }
}

/** True for a line that is a job title, such as "Project Manager". */
export function isJobTitle(text: string): boolean {
  return TITLE.test(text);
}

export type JobHeading = { title: string; employer: string; place: string | null };

/** Title, employer and place of a job heading, or null when the parts can't be told apart for certain. */
export function jobHeadingParts(lines: string[]): JobHeading | null {
  const text = lines.map((line) => displayText(line
    .replace(/\*\*\s*\*\*/g, " ")
    .replace(/\*\*([^*]+)\*\*/g, "$1 | ")
    .replace(/\t+|[ \u00A0]{2,}/g, " | "))).join(" | ");
  const dates = headingDates(text);
  const pieces = (dates ? text.replace(dates, " | ") : text)
    .split(/\s*\|\s*|\s+[–—-]\s+|\s*[·•]\s*|,\s*/)
    .map(withoutLooseEnds)
    .filter(Boolean);
  const parts: string[] = [];
  let place: string | null = null;
  for (const piece of pieces) {
    if (COMPANY_SUFFIX.test(piece) && parts.length) { parts.push(`${parts.pop()}, ${piece}`); continue; }
    // "Columbus, OH": the piece before a region is its city.
    if (place === null && parts.length && (new RegExp(`^${REGION}$`).test(piece) || REGION_NAME.test(piece))) { place = `${parts.pop()}, ${piece}`; continue; }
    if (place === null && (new RegExp(`^[A-Z][\\w.'’ -]*\\s${REGION}$`).test(piece) || /^(?:remote|hybrid)$/i.test(piece))) { place = piece; continue; }
    parts.push(piece);
  }
  if (parts.length !== 2) return null;
  const [first, second] = parts as [string, string];
  if (TITLE.test(first) === TITLE.test(second)) return null;
  return TITLE.test(first) ? { title: first, employer: second, place } : { title: second, employer: first, place };
}

/** A job as the setup page reads it back: the title, then employer, place and dates; or the heading once, as written. */
export function jobReadBack(lines: string[]): { title: string; detail: string | null } {
  // Sentences below a whole heading are no part of its title.
  const heading = jobHeadingParts(lines) ?? (toldInSentences(lines) ? jobHeadingParts(lines.slice(0, lines.findIndex((line) => readsAsText(displayText(line))))) : null);
  const written = lines.map(displayText).filter(Boolean);
  // Every other role and its dates under one employer are shown too, so none seems left out.
  if (!heading) return { title: [...written.slice(0, 2), ...written.slice(2).filter((line) => headingDates(line))].join(" · "), detail: null };
  const dates = headingDates(written.join(" | "));
  return { title: heading.title, detail: [[heading.employer, heading.place].filter(Boolean).join(", "), dates].filter(Boolean).join(" · ") };
}

/** A whole job on one line: its own dates, and a title and an employer that can be told apart. */
export function isOneLineJob(line: string): boolean {
  const text = displayText(line);
  return headingDates(text) !== null && !/[.!;]$/.test(text) && !/^(?:promoted|moved|transferred|returned|formerly|previously|also)\b/i.test(text) && jobHeadingParts([line]) !== null;
}

/**
 * The jobs under Experience: each heading's lines and the bullets below them. A job ends at its bullets, or, when it
 * has none, where one whole job on a line is followed by another (#610), or where a whole heading follows a job told in
 * sentences (#698). Nothing else is split: `doubtfulPlace` says it.
 */
export function jobBlocks(lines: string[]): Array<{ heading: string[]; bullets: string[] }> {
  const blocks: Array<{ heading: string[]; bullets: string[] }> = [{ heading: [], bullets: [] }];
  const written = lines.map((line) => line.trim()).filter(Boolean);
  // Jobs that are list items themselves, with their bullets one level down: the first line under Experience is one.
  const listed = isListedJob(written[0] ?? "");
  for (const [index, own] of written.entries()) {
    const line = listed && isListedJob(own) ? own.replace(/^[-*+]\s+/, "") : own;
    const block = blocks.at(-1)!;
    if (/^[-*+]\s+/.test(line)) { block.bullets.push(line.replace(/^[-*+]\s+/, "").trim()); continue; }
    if (block.heading.length && (block.bullets.length || (isOneLineJob(block.heading[0]!) && isOneLineJob(line)) || (toldInSentences(block.heading) && startsJob(line, written[index + 1] ?? "")))) blocks.push({ heading: [line], bullets: [] });
    else block.heading.push(line);
  }
  return blocks;
}

/** A list item with a job's dates that isn't a sentence. */
function isListedJob(line: string): boolean {
  const text = displayText(line);
  return /^[-*+]\s/.test(line) && headingDates(text) !== null && !/[.!;]$/.test(text);
}

/** A whole job, with its title, employer and dates, that sentences follow. */
function toldInSentences(heading: string[]): boolean {
  const text = heading.findIndex((line) => readsAsText(displayText(line)));
  return text > 0 && headingDates(heading.slice(0, text).join(" | ")) !== null && jobHeadingParts(heading.slice(0, text)) !== null;
}

/** A whole job heading on this line, or on this one and the next. */
function startsJob(line: string, next: string): boolean {
  if (isOneLineJob(line)) return true;
  const [text, below] = [displayText(line), displayText(next)];
  return !headingDates(text) && !readsAsText(text) && !/[.!;:]$/.test(text) && !/^[-*+]\s/.test(next) && headingDates(below) !== null && !/[.!;]$/.test(below) && jobHeadingParts([line, next]) !== null;
}

/** The bullets under Experience, as the parser reads them. */
export function experienceBulletLines(markdown: string): { all: string[]; firstEmployer: string[] } {
  const blocks = jobBlocks(resumeSections(markdown).sections.find((section) => section.key === "experience")?.lines ?? []);
  return { all: blocks.flatMap((block) => block.bullets), firstEmployer: blocks[0]!.bullets };
}

/** A last word whose full stop isn't a sentence's: "Inc.", "L.L.C.". */
const ABBREVIATION = /\b(?:inc|llc|ltd|co|corp|jr|sr|[a-z])\.$/i;

/** A line that reads like work done, not like a job's heading: a sentence, or a long line without dates. */
function readsAsText(line: string): boolean {
  const words = line.split(/\s+/).length;
  if (headingDates(line) || line.includes("|")) return false;
  return words >= 9 || (words >= 4 && /[.!;]$/.test(line) && !ABBREVIATION.test(line));
}

type ReadJob = { protectedLines: string[]; originalBullets: string[] };
/** A part of the resume outside Experience, as it was read. */
export type OtherPart = { heading: string; lines: string[]; education?: boolean; /** Its heading is written like a job's, not like the Experience heading, so jobs may follow it. */ amongJobs?: boolean };

const isPlace = (text: string) => new RegExp(`[\\s,]${REGION}$`).test(text) || REGION_NAME.test(text.split(/,\s*/).at(-1)!);
/** A job title anywhere on the line, between its commas, bars and dates. */
const namesTitle = (text: string) => text.replace(headingDates(text) ?? "", " | ").split(/\s*[|,;:(·•]\s*|\s+[–—-]\s+|\s+at\s+/).some((piece) => isJobTitle(withoutLooseEnds(piece)));
/** One date that is a whole job's: "Summer 2019", "since 2020", "…, 2019". */
const ONE_DATE = new RegExp(`(?:\\b(?:${MONTH}|spring|summer|fall|autumn|winter|season|since)|[,|(–—-])\\s*(?:19|20)\\d{2}\\)?$`, "i");
const jobDated = (text: string) => headingDates(text) !== null || (ONE_DATE.test(text) && !/^(?:promoted|moved|transferred|returned)\b/i.test(text));

/** Whether the first line's dates hold the second's, by year: an employer's dates hold those of each role there. */
function holds(outer: string, inner: string): boolean {
  const years = (line: string) => {
    const dates = headingDates(line)!;
    const found = [...dates.matchAll(/(?:19|20)\d{2}/g)].map((match) => Number(match[0]));
    return [found[0] ?? 0, /[a-z]$/i.test(dates) ? Infinity : found.at(-1) ?? 0] as const;
  };
  return years(outer)[0] <= years(inner)[0] && years(outer)[1] >= years(inner)[1];
}

/** Two jobs run together on one line: dates, then more than a second stay's dates before the next ones. */
function holdsTwoJobs(line: string): boolean {
  const dates = headingDates(line);
  if (!dates) return false;
  const rest = line.slice(line.indexOf(dates) + dates.length);
  const next = headingDates(rest);
  return next !== null && (rest.slice(0, rest.indexOf(next)).replace(/\b(?:and|again|also|then|returned|from)\b/gi, "").match(/[A-Za-z][\w'’&.-]+/g)?.length ?? 0) > 1;
}

/** How many date ranges the lines hold. */
const rangeCount = (text: string) => [...text.matchAll(new RegExp(RANGE.source, "gi"))].length;

/**
 * Whether a job may have swallowed its bullets, or another job. Its heading then holds lines that read like text with no
 * bullets below or with other dates after them, or it holds the dates of several jobs, or a bullet is a whole job. Only
 * a doubt, so the resume stays usable. Not doubted: one employer's dates above the roles held there.
 */
function jobMayHideMore(job: ReadJob): boolean {
  const lines = job.protectedLines.map(displayText).filter(Boolean);
  const text = lines.findIndex(readsAsText);
  const dated = lines.flatMap((line, index) => headingDates(line) ? [index] : []);
  // The last net, whatever the shape: more jobs' dates in the text than setup shows.
  const shown = jobReadBack(job.protectedLines);
  if (lines.reduce((sum, line) => sum + rangeCount(line), 0) > rangeCount(`${shown.title} | ${shown.detail ?? ""}`)) return true;
  if (lines.some(holdsTwoJobs) || job.originalBullets.some(isOneLineJob)) return true;
  if (!job.originalBullets.length) return text > 0 || lines.filter(jobDated).length > 1 || lines.filter((line) => jobHeadingParts([line])).length > 1;
  if (dated.length < 2) return false;
  const [first, last] = [dated[0]!, dated.at(-1)!];
  if (!lines.slice(0, first + 1).some(namesTitle) && dated.every((index) => holds(lines[first]!, lines[index]!))) return false;
  // Roles listed right below their employer's name are one job there. Any other line between two dates may be a job's.
  return first === 0 || namesTitle(lines[0]!) || lines.slice(first, last).some((line) => !headingDates(line) && !isPlace(line));
}

/** A section that says by its name that it lists something other than jobs. */
const NOT_JOBS = /^volunteer(?:ing)?\s*(?:&|and\b)|\b(?:certifications?|certificates?|licen[sc]es?|projects?|volunteer(?:ing)?|awards?|honou?rs|publications?|languages|interests|activities|leadership|affiliations?|memberships?|training|references|information|achievements|courses|coursework|qualifications)$|\b(?:volunteer|community|projects?)\s+(?:work|experience|service|roles?|positions?|history|involvement)$/i;
/** A heading over more jobs: "Additional Experience", "Earlier Roles", "Employment". */
const MORE_JOBS = /^(?:[a-z]+\s+(?:&\s+|and\s+)?){0,3}(?:experience|employment|(?:work|job|career|employment)\s+history|jobs|roles|positions)$|^(?:earlier|previous|prior|past|other|additional|further)\s+work$/i;
const SCHOOLING = /\b(?:diploma|degree|bachelor|master'?s|school|university|college|institute|academy|tech|training|program(?:me)?|course|apprentice(?:ship)?|certifi\w+|licen[sc]\w+|student|thesis)\b/i;

/** Where a job may stand outside Experience: the line that names it, or null. */
function jobOutside({ heading, lines, education, amongJobs }: OtherPart): string | null {
  const name = displayText(heading);
  const text = lines.filter((line) => !/^\s*[-*+]\s/.test(line)).map(displayText).filter(Boolean);
  // Named by the job below it: the heading alone isn't one.
  if (MORE_JOBS.test(name) && !NOT_JOBS.test(name)) return text.find((line) => headingDates(line)) ?? null;
  const more = text.findIndex((line) => MORE_JOBS.test(line) && !NOT_JOBS.test(line));
  const below = more < 0 ? undefined : text.slice(more + 1).find((line) => headingDates(line));
  if (below) return below;
  if (isJobTitle(name)) return name;
  // Among the jobs, the first entry is the section's own and a later one may be the next job.
  if (NOT_JOBS.test(name) && !amongJobs) return null;
  return text.find((line, index) => {
    if (NOT_JOBS.test(name) && !text.slice(0, Math.max(0, index - 1)).some(jobDated)) return false;
    if (!headingDates(line) || /[.!;]$/.test(line) || line.split(/\s+/).length > 16) return false;
    // The title is on the dated line, or on a line of its own right above or below it.
    const near = [line, ...[text[index - 1], text[index + 1]].filter((other) => other !== undefined && !headingDates(other) && !readsAsText(other))] as string[];
    return near.some(namesTitle) && !(education && near.some((other) => SCHOOLING.test(other)));
  }) ?? null;
}

/**
 * Whether a job's first line may not be a job's at all, but the end of the bullet above it or a small section's name.
 * The job it really belongs to is then hidden behind it, or cut in two.
 */
function startsOddly(job: ReadJob, others: ReadJob[]): boolean {
  const lines = job.protectedLines.map(displayText).filter(Boolean);
  const first = lines[0]!;
  const dated = (other: ReadJob, reads: (line: string) => unknown) => other.protectedLines.some((line) => reads(displayText(line)));
  if (readsAsText(first) || /^(?:and|or|of|to|for|with|in|on|at|the|a|an|by|from|that|which|while)\s/.test(first)) return true;
  if (/[.!;]$/.test(first) && !ABBREVIATION.test(first) && first.split(/\s+/).length > 3) return true;
  if (NOT_JOBS.test(first) && !/\s(?:volunteer|leadership|honou?rs)$/i.test(first)) return true;
  // Neither a date nor a title, on a resume whose other jobs have dates.
  return !dated(job, jobDated) && !lines.some(namesTitle) && others.filter((other) => dated(other, headingDates)).length * 2 > others.length;
}

/**
 * The one guard against a job lost in silence (#698): the first place to doubt, or null. It looks at all the text that
 * was read, not at how the jobs were split: a job that may hold another or that may not be one, then a job outside
 * Experience. A one-line job is also doubted for lines left between it and the next one-line job.
 */
export function doubtfulPlace(jobs: ReadJob[], others: OtherPart[]): { heading: string; doubt: ResumeDoubt } | null {
  const odd = (candidate: ReadJob) => startsOddly(candidate, jobs.filter((other) => other !== candidate));
  const job = jobs.find((candidate, index) => {
    const next = jobs[index + 1]?.protectedLines[0];
    const leftOver = candidate.originalBullets.length === 0 && next !== undefined && isOneLineJob(candidate.protectedLines[0]!) && isOneLineJob(next) && candidate.protectedLines.slice(1).some((line) => !isPlace(displayText(line)));
    return leftOver || odd(candidate) || jobMayHideMore(candidate);
  });
  if (job) return { heading: jobReadBack(job.protectedLines.slice(0, 1)).title, doubt: odd(job) && !jobMayHideMore(job) ? "heading" : "bullets" };
  const outside = others.map(jobOutside).find((line) => line !== null);
  return outside ? { heading: outside, doubt: "outside" } : null;
}
