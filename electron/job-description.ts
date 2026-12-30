import { stat } from "node:fs/promises";
import { join } from "node:path";
import { assertInsideWorkspace } from "./workspace";
import { boardOf } from "../src/shared/boards";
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
  let heading = /^#\s+(.+?)\s*$/m.exec(markdown)?.[1]?.replace(/\*\*/g, "").trim();
  // "Job Advert": the site's name for the page. The role is the first heading under it that names one.
  if (heading && /^(?:job|vacancy) (?:advert(?:isement)?|details?|posting|listing)$/i.test(heading)) heading = [...markdown.matchAll(/^##\s+(.+?)\s*$/gm)].slice(0, 3).map((match) => match[1]!.replace(/\*\*/g, "").trim()).find(isRole) ?? heading;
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

/** "Dental Hygienist - Sign-On Bonus!", "Line Cook ($500 hiring bonus)": what comes with the job is not its title (#796). */
const BONUS_NOTE = /\s*[-–—|,(]\s*(?:up to\s+)?(?:[$£€]\s?[\d,]+[kK]?\s+)?(?:sign(?:ing)?[- ]?on|signing|hiring|retention)\s+bonus[^-–—|]*$/i;

/** The line without that opening or note; "Now hiring: Line Cook!" also loses its exclamation mark when a role is left. */
function withoutHiringLead(line: string): string {
  const rest = line.replace(HIRING_LEAD, "").replace(BONUS_NOTE, "");
  return rest !== line && isRole(rest) ? rest.replace(/\s*!+$/, "") : rest;
}

/** A line of a list ("- Lead a team", "2) Keep stock") is never the title (#759). */
const LIST_LINE = /^\s*(?:[-*+•·‣◦▪●]|\d{1,2}[.)])\s+/;

/**
 * A pasted posting usually starts with the role name on its own line ("Customer Solutions Engineer"), with no `#`
 * heading. That line is the title when it is short, has no label, and is not a sentence.
 */
export function firstLineTitle(markdown: string): string | null {
  const opening = markdown.replace(/\r\n?/g, "\n").split("\n").map((value) => value.replace(/^#+\s*/, "").replace(/\*\*/g, "").trim()).find(Boolean);
  const line = opening && withoutHiringLead(opening);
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
const MORE_ROLES = /\b(?:trainer|driver|clerk|partner|worker|supervisor|instructor|therapist|cashier|mechanic|electrician|welder|chef|cook|barista|bartender|foreman|planner|bookkeeper|receptionist|paralegal|dispatcher|machinist|carpenter|plumber|caregiver|custodian|merchandiser|librarian|hygienist|dentist|pharmacist|veterinarian|housekeeper|janitor|landscaper|tutor)s?\b/i;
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
  const first = LIST_LINE.test(opening) ? "" : withoutHiringLead(opening);
  const [name, ...rest] = second.split(/\s+[·•|—–-]\s+/);
  const beside = rest.map(placeLine).find(Boolean) ?? null;
  if (isRole(first) && beside && companyLine(name)) return { title: first, company: name!, location: beside };
  // "Fernhollow Public Schools, Boise, ID": only a name that says what kind of place it is, so a second town never is one.
  const joined = /^(.+?),\s*([^,]+,\s*[^,]+)$/.exec(second);
  if (isRole(first) && joined && ORGANISATION.test(joined[1]!) && companyLine(joined[1]) && placeLine(joined[2])) return { title: first, company: joined[1]!, location: placeLine(joined[2]) };
  // LinkedIn puts the posting's age and applicants behind the place: "Memphis, TN · 2 weeks ago · Over 100 applicants".
  const below = placeLine(third) ?? (/\bago\b|\bapplicants?\b/i.test(third) ? placeLine(third.split(/\s+[·•|]\s+/)[0]) : null);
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

/** "Invites applications for the position of": the employer is before it, the role after it, on the line or beside it. */
const INVITES = /^(.*?)\s*\b(?:(?:is )?(?:now )?(?:invites|inviting|accepting|accepts)) applications for (?:the |an? )?(?:position|post|role|job)s? of\s*:?\s*(.*)$/i;

function invitedRole(lines: string[]): { title: string; company: string | null } | null {
  const at = lines.findIndex((line) => INVITES.test(line));
  if (at < 0) return null;
  const [, before = "", after = ""] = INVITES.exec(lines[at]!)!;
  const title = (after || lines[at + 1] || "").replace(/[.!]$/, "").trim();
  const company = (before || lines[at - 1] || "").trim();
  return title.length >= 3 && title.length <= 90 && !title.includes(":") && !LIST_LINE.test(title) ? { title, company: companyLine(company) ? company : null } : null;
}

/** A place people go to work ("a busy neighborhood kitchen"): its own town is where the job is, unlike a company's. */
const PREMISES = "(?:kitchen|restaurant|caf[eé]|coffee shop|bakery|bar|brewery|shop|store|salon|spa|gym|hotel|inn|farm|clinic|hospital|school|library|(?:dental|medical|family|veterinary|law|therapy) practice|pharmacy|daycare|museum|theat(?:er|re))";
/** "The Copper Ladle is a busy neighborhood kitchen on Fourth Street in Asheville, NC": the name, and the town when it is stated. */
const EMPLOYER_SENTENCE = new RegExp(`^((?:The )?[A-Z0-9][\\w&'’.-]*(?: (?:(?:of|and|&) )?[A-Z0-9][\\w&'’.-]*){0,4}) is an? (?:${EMPLOYER_KIND}|(?:(?!(?:in|of|for|at|our|the|to|by|with|and)\\b)[\\w'-]+,? ){0,5}(${PREMISES}))(?=[,.;]| (?:on|in|at|with|that|which|serving|located|near)\\b)`, "u");

/** The employer a plain paste introduces in the first lines, when nothing else names it. */
function introducedEmployer(markdown: string): { company: string; location: string | null } | null {
  for (const line of openingLines(markdown)) {
    const sentence = line.split(/(?<=[.!?])\s+(?=[A-Z])/)[0]!;
    const match = EMPLOYER_SENTENCE.exec(sentence);
    if (!match || /^(?:this|it|he|she|there|we|our|here|what)\b/i.test(match[1]!) || !companyLine(match[1])) continue;
    const town = new RegExp(`\\bin ([A-Z][\\p{L}.'’-]*(?: [A-Z][\\p{L}.'’-]*){0,3},\\s*(?:${REGIONS}))\\b`, "u").exec(sentence)?.[1];
    const premises = match[2] && !/\b(?:based|headquartered|headquarters)\b/i.test(sentence);
    return { company: match[1]!, location: premises ? placeLine(town) : null };
  }
  return null;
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
  const invited = invitedRole(lines);
  if (invited) return invited;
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

/** The posting's own words, without the header lines a fetch or paste writes over them. */
const belowHeader = (markdown: string) => markdown.replace(/^[\s\S]{0,1200}?^\*{0,2}Source(?: URL)?:?\*{0,2}:?[^\n]*$/im, "");

/**
 * The employer a career site belongs to, as the page writes it: the site's own domain ("jobs.northwindclinic.org")
 * named in the text ("Northwind Clinic"). Null on a job board's domain, or when the text never says it.
 */
function siteCompany(url: string | null, markdown: string): string | null {
  const host = /^https?:\/\/([^/?#:]+)/i.exec(url ?? "")?.[1]?.toLowerCase().split(".") ?? [];
  if (host.length < 2) return null;
  // A known board has its own ID; any other site comes back as its host.
  if (!boardOf(url)?.includes(".")) return null;
  const label = (host.length > 2 && /^(?:co|com|org|ac|gov|net)$/.test(host.at(-2)!) ? host.at(-3)! : host.at(-2)!).replace(/-/g, "");
  if (label.length < 3) return null;
  const found = new Map<string, number>();
  for (const run of belowHeader(markdown).match(/\p{Lu}[\p{L}\d&'’]*(?:[ -]\p{Lu}[\p{L}\d&'’]*)*/gu) ?? []) {
    const words = run.split(/[ -]/);
    for (let from = 0; from < words.length; from += 1) for (let to = from + 1; to <= Math.min(words.length, from + 4); to += 1) {
      const name = words.slice(from, to).join(" ").replace(/['’]s?$/, "");
      if (name.toLowerCase().replace(/[^\p{L}\d]/gu, "") === label) found.set(name, (found.get(name) ?? 0) + 1);
    }
  }
  return [...found].sort((left, right) => right[1] - left[1])[0]?.[0] ?? null;
}

/** The name as the text goes on with it: "Northwind" is "Northwind Clinic" when most of its mentions say so. */
function fullName(name: string, text: string): string {
  const mentions = text.split(name).length - 1;
  const next = new Map<string, number>();
  for (const match of text.matchAll(new RegExp(`(?<![\\p{L}\\d])${escape(name)} (\\p{Lu}\\p{Ll}+)`, "gu"))) next.set(match[1]!, (next.get(match[1]!) ?? 0) + 1);
  const [word, count] = [...next].sort((left, right) => right[1] - left[1])[0] ?? ["", 0];
  return count >= 2 && count * 5 >= mentions * 3 ? `${name} ${word}` : name;
}

/** Who the text itself says you would work for ("Join Northwind", "We at Northwind"), named at least three times. */
function spokenCompany(text: string): string | null {
  const names = new Map<string, number>();
  for (const match of text.matchAll(/\b(?:[Ww]e at|[Hh]ere at|[Jj]oin|JOIN|[Ww]ork(?:ing)? (?:at|for)|[Cc]areers? (?:at|with)) (\p{Lu}[\p{L}\d&'’.-]*)/gu)) {
    const name = match[1]!.replace(/['’]s$|[.'’]$/g, "");
    if (name.length >= 3 && !NOT_A_NAME.test(name) && !ABOUT_NOT_COMPANY.test(name) && !isRole(name)) names.set(name, (text.match(new RegExp(`(?<![\\p{L}\\d])${escape(name)}(?![\\p{L}\\d])`, "gu")) ?? []).length);
  }
  const best = [...names].sort((left, right) => right[1] - left[1])[0];
  return best && best[1] >= 3 ? fullName(best[0], text) : null;
}

/**
 * Who says they are hiring, in German, French or Spanish: "Das Klinikum Seeblick sucht", "La Maison Verte recrute",
 * "deine Arbeit bei Seeblick" (#829). A name after "bei" or "chez" has to stand in the text a second time.
 */
function hiringCompany(text: string): string | null {
  const NAME = "(\\p{Lu}[\\p{L}\\d&'’.-]*(?: (?:(?:de|du|des|la|del|der|und|et|y|&) )?\\p{Lu}[\\p{L}\\d&'’.-]*){0,4})";
  const says = new RegExp(`(?:^|[.!?*]\\s*|\\b(?:[Dd]as|[Dd]ie|[Dd]er|[Ll]e|[Ll]a|[Ee]l) )${NAME} (?:sucht|recrute|recherche|busca|contrata|selecciona)\\b`, "mu").exec(text)?.[1];
  const clean = (name: string) => name.replace(/^(?:Das|Die|Der|Le|La(?= \p{Lu}\p{L}+ (?:sucht|busca))|El) /u, "").replace(/[.'’-]+$/, "");
  const usable = (name: string) => name.length >= 3 && !NOT_A_NAME.test(name) && !isRole(name) && !/^(?:Wir|Nous|On|Uns|Vous|Sie|Nuestr\w+|Notre|Unser\w*|Unternehmen|Société|Empresa|Entreprise)\b/.test(name);
  if (says && usable(clean(says))) return clean(says);
  for (const match of text.matchAll(new RegExp(`\\b(?:bei(?: der| dem)?|beim|chez) ${NAME}`, "gu"))) {
    const name = clean(match[1]!);
    if (usable(name) && text.split(name).length > 2) return name;
  }
  return null;
}

/** What a board adds to the employer's name: "Northwind External", "Northwind US". */
const BOARD_ENDING = /\s+(?:[-–|]\s*)?(?:[Ee]xternal|EXTERNAL|[Ii]nternal|INTERNAL|\([A-Z][\w &-]+\)|US|USA|U\.S\.|UK|EMEA|APAC|LATAM|North America|Global)$/;
const A_REGION = new RegExp(`^(?:${REGIONS}|EMEA|APAC|LATAM|Europe|Asia|North America|Global|Worldwide|Remote|External|Internal)$`, "i");

/**
 * The employer a posting's "company" names: never a region or a country, and never a board's own version of the name
 * ("Northwind External") when the page itself says who it is (#829).
 */
export function employerName(named: string | null, markdown: string, url: string | null): string | null {
  const name = named?.trim() || null;
  if (name && !A_REGION.test(name) && !BOARD_ENDING.test(name)) return name;
  const text = belowHeader(markdown);
  const says = (value: string) => new RegExp(`(?<![\\p{L}\\d])${escape(value)}(?![\\p{L}\\d])`, "u").test(text);
  if (name && !A_REGION.test(name) && says(name)) return name;
  const bare = name && !A_REGION.test(name) ? name.replace(BOARD_ENDING, "").trim() : null;
  return siteCompany(url, markdown) ?? (bare && says(bare) ? fullName(bare, text) : null) ?? (name ? aboutHeadingCompany(markdown) ?? spokenCompany(text) : null) ?? (bare && /\s(?:external|internal)$/i.test(name!) ? bare : bare ? name : null);
}

/** "Account Executive - Austin, Texas, United States; Remote": a place at the end of a title that names no other. */
function titlePlace(title: string | null): { title: string; location: string } | null {
  const [, role = "", place = ""] = /^(.{3,}?)\s+(?:[-–—|]|in)\s+([^–—|]+)$/.exec(title ?? "") ?? [];
  const parts = place.split(/\s*[;/]\s*/).filter(Boolean);
  const read = parts.map((part) => placeLine(part) ?? (COUNTRY_TAIL.test(part) ? normalLocation(part) : null));
  return isRole(role) && read.length > 0 && read.every(Boolean) ? { title: role, location: read.join("; ") } : null;
}
const COUNTRY_TAIL = new RegExp(`^[A-Z][\\p{L}.'’ -]{1,40},\\s*[A-Z][\\p{L} ]+,\\s*(?:${REGIONS})$`, "u");

/** A line under the title that is only a place, in a page whose data states none. */
function openingPlace(markdown: string): string | null {
  const lines = belowHeader(markdown).split("\n").map((line) => line.replace(/^#+\s*/, "").replace(/\*\*/g, "").trim()).filter(Boolean).slice(0, 10);
  return lines.map((line) => line.split(/\s*;\s*/).map((part) => placeLine(part) ?? (COUNTRY_TAIL.test(part) ? normalLocation(part) : null))).find((parts) => parts[0])?.filter(Boolean).join("; ") ?? null;
}

/** Headings that name where the job is: "Location", "LOCATIONS", "Work location", "Where you'll work" (#528). */
const LOCATION_HEADING = /^(?:job |work |office )?locations?$|^where you(?:'|’| wi)ll (?:work|be(?: based)?)$/i;
const WORK_WORD = /^(?:fully |100% )?(?:remote|hybrid|on[- ]?site|in[- ]office|in[- ]person)\b/i;
/** "San Francisco, CA" or "San Francisco, CA, USA": capitalized words, a comma, a region, maybe a country. */
const CITY_REGION = /\b[A-Z][\w.'’-]*(?:\s+[A-Z][\w.'’-]*){0,3},\s*[A-Z][\w.]*(?:\s+[A-Z][\w.]*){0,2}(?:,\s*[A-Z][\w.]*(?:\s+[A-Z][\w.]*){0,2})?/;

const UK_COUNTY = /(?:shire|sussex|kent|essex|surrey|norfolk|suffolk|devon|cornwall|dorset|somerset|cumbria|merseyside|greater \w+|west midlands)$/i;
/** The first line under a location heading, as written (bullet and bold removed), or null (#528). */
export function locationHeadingLine(markdown: string): string | null {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const heading = lines[index]!.replace(/^#+\s*/, "").replace(/\*\*/g, "").replace(/:\s*$/, "").trim();
    if (!LOCATION_HEADING.test(heading)) continue;
    let next = index + 1;
    while (next < lines.length && !lines[next]!.trim()) next += 1;
    const line = lines[next]?.replace(/\*\*/g, "").replace(/^\s*[-*•]\s*/, "").trim();
    // An address written line by line ("Harbour Clinic" / "2 Quay Street" / "Hove" / "BN3 1AA"): the town stands before the postcode.
    const address = lines.slice(next, next + 8).map((value) => value.trim()).filter(Boolean);
    const postcode = address.findIndex((value) => /^[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}$/.test(value));
    if (postcode >= 2) return address.slice(1, postcode).reverse().find((value) => !UK_COUNTY.test(value)) ?? line ?? null;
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
  const value = labeledValue(markdown, ["Location"]) ?? labeledValue(markdown, ["Standort", "Arbeitsort", "Einsatzort", "Lieu de travail", "Lieu", "Ubicación", "Lugar de trabajo"]);
  // "Job Location:" often holds a street address: only its town is the place.
  const address = value ? null : labeledValue(markdown, ["Job Location", "Work Location"]);
  if (address) return placeIn(address.replace(/\.$/, "").replace(/\s+\d{5}(?:-\d{4})?$/, ""));
  // "Where: Joliet, Illinois": only when the value is a place, since the word can open any line.
  const where = value ? null : labeledValue(markdown, ["Where"]);
  if (where) return placeLine(where) ?? placeLine(placeIn(where) ?? undefined);
  return value && /^(?:hybrid|on[- ]?site|in[- ]office|in[- ]person)\s*:/i.test(value) ? placeIn(value) ?? value : value;
}

/** Parses labeled metadata. `headingFallback` (job postings only) takes the title from the first `#` heading, else a title-like first line. */
export function parseJobDescriptionMetadata(markdown: string, options: { headingFallback?: boolean } = { headingFallback: true }): JobDescriptionMetadata {
  const pasted = options.headingFallback && !/^#\s/m.test(markdown) ? pastedIdentity(markdown) : null;
  const introduced = pasted && !pasted.company ? introducedEmployer(markdown) : null;
  const url = [labeledValue(markdown, ["Source URL", "Job URL", "URL"]), labeledValue(markdown, ["Source"])].find((value) => value && /^https?:\/\//i.test(value)) ?? null;
  const company = labeledValue(markdown, ["Company", "Employer", "Company Name", "Employer Name"]) ?? pasted?.company ?? (options.headingFallback ? aboutHeadingCompany(markdown) : null) ?? introduced?.company ?? (options.headingFallback ? hiringCompany(belowHeader(markdown)) : null);
  const title = labeledValue(markdown, ["Job Title", "Position Title", "Role Title", "Role", "Position"]) ?? (options.headingFallback ? headingTitle(markdown) ?? pasted?.title ?? openingTitleLabel(markdown) : null);
  const location = labeledLocation(markdown) ?? (options.headingFallback ? placeIn(locationHeadingLine(markdown) ?? "") : null)
    ?? (pasted ? openingBlock(openingLines(markdown)).location : null) ?? introduced?.location ?? null;
  const placed = options.headingFallback && !location ? titlePlace(title) : null;
  return {
    company: options.headingFallback ? employerName(company, markdown, url) : company,
    title: placed?.title ?? title,
    location: location ?? placed?.location ?? (options.headingFallback && !pasted ? openingPlace(markdown) : null),
    jobId: labeledValue(markdown, ["Job ID", "Requisition ID"]),
    url,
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
