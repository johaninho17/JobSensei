// Reads one job's heading lines on a base resume into title, employer, place and dates (#579). Only used to name the
// parts: the heading lines themselves are kept word for word on every tailored resume (canonical-resume.ts).
import { displayText, resumeSections } from "./resume-sections";

const MONTH = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
const POINT = `(?:\\b${MONTH}\\s+|\\b\\d{1,2}/)?\\b(?:19|20)\\d{2}\\b`;
const RANGE = new RegExp(`${POINT}\\s*(?:-|–|—|\\bto\\b|\\buntil\\b)\\s*(?:(?:Present|Current|Now|Today)\\b|${POINT})`, "i");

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
  const heading = jobHeadingParts(lines);
  const written = lines.map(displayText).filter(Boolean);
  if (!heading) return { title: written.slice(0, 2).join(" · "), detail: null };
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
 * has none, where one whole job on a line is followed by another (#610). Nothing else is split: `doubtfulJob` says it.
 */
export function jobBlocks(lines: string[]): Array<{ heading: string[]; bullets: string[] }> {
  const blocks: Array<{ heading: string[]; bullets: string[] }> = [{ heading: [], bullets: [] }];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const block = blocks.at(-1)!;
    if (/^[-*+]\s+/.test(line)) { block.bullets.push(line.replace(/^[-*+]\s+/, "").trim()); continue; }
    if (block.heading.length && (block.bullets.length || (isOneLineJob(block.heading[0]!) && isOneLineJob(line)))) blocks.push({ heading: [line], bullets: [] });
    else block.heading.push(line);
  }
  return blocks;
}

/** The bullets under Experience, as the parser reads them. */
export function experienceBulletLines(markdown: string): { all: string[]; firstEmployer: string[] } {
  const blocks = jobBlocks(resumeSections(markdown).sections.find((section) => section.key === "experience")?.lines ?? []);
  return { all: blocks.flatMap((block) => block.bullets), firstEmployer: blocks[0]!.bullets };
}

/** A line that reads like work done, not like a job's heading: a sentence, or a long line without dates. */
function readsAsText(line: string): boolean {
  const words = line.split(/\s+/).length;
  if (headingDates(line) || line.includes("|")) return false;
  return words >= 9 || (words >= 4 && /[.!;]$/.test(line) && !/\b(?:inc|llc|ltd|co|corp)\.$/i.test(line));
}

/**
 * Whether a job may have swallowed its bullets, or the job after it. Its heading then holds lines that read like text
 * with no bullets below or with other dates after them, or it holds the dates of several jobs. Only a doubt: a heading
 * can hold a company's description, or its dates above the role's, so the user is told and the resume stays usable.
 */
function jobMayHideMore(job: { protectedLines: string[]; originalBulletCount: number }): boolean {
  const lines = job.protectedLines.map(displayText).filter(Boolean);
  const text = lines.findIndex(readsAsText);
  const dated = lines.flatMap((line, index) => headingDates(line) ? [index] : []);
  if (text >= 0 && (job.originalBulletCount === 0 || dated.some((index) => index > text) && dated.some((index) => index < text))) return true;
  return dated.length > 1 && (job.originalBulletCount === 0 || dated.at(-1)! - dated[0]! > 2);
}

/** The first job to doubt, or null. A one-line job is also doubted for lines left between it and the next one-line job. */
export function doubtfulJob<T extends { protectedLines: string[]; originalBulletCount: number }>(jobs: T[]): T | null {
  const place = (line: string) => new RegExp(`[\\s,]${REGION}$`).test(displayText(line)) || REGION_NAME.test(displayText(line).split(/,\s*/).at(-1)!);
  return jobs.find((job, index) => {
    const next = jobs[index + 1]?.protectedLines[0];
    const leftOver = job.originalBulletCount === 0 && next !== undefined && isOneLineJob(job.protectedLines[0]!) && isOneLineJob(next) && job.protectedLines.slice(1).some((line) => !place(line));
    return leftOver || jobMayHideMore(job);
  }) ?? null;
}
