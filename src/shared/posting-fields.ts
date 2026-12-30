// One normal form for the facts every posting has (issue #53): company, title, location, employment type, posted date.
// Used by the posting record (electron/posting-record.ts) for every source, by Job Search (jobKey), and by the
// recruiter's candidate matching (sameCompany), so the same job found two ways reads the same. Pay has its own owner
// (src/shared/pay.ts, parsePay in posting-record.ts); its text as written is kept beside the numbers.

const LEGAL_SUFFIX = /[,\s]+(?:inc|incorporated|llc|l\.l\.c|ltd|limited|corp|corporation|co|company|gmbh|ag|plc|s\.?a|s\.?a\.?s|b\.?v|n\.?v|pty|s\.? de r\.?l\.?(?: de c\.?v)?|sas|srl|oy|ab)\.?$/i;
const SITE_WORDS = /\s*(?:[-–|:]\s*)?(?:candidate experience(?: page)?|careers?(?: site| page)?|jobs?(?: site| page| board)?|job openings|hiring|recruiting)\s*$/i;

/** The company as people say it: legal suffixes, career-site words, and entity codes removed ("Acme, Inc." → "Acme"). */
export function normalCompany(value: string | null | undefined): string | null {
  let name = (value ?? "").replace(/\s+/g, " ").trim();
  if (!name) return null;
  name = name.replace(/^\d{2,}\s+/, "");
  for (let pass = 0; pass < 3; pass += 1) {
    const next = name.replace(SITE_WORDS, "").replace(LEGAL_SUFFIX, "").replace(/[,\s]+$/, "").trim();
    if (next === name) break;
    name = next;
  }
  return name.length >= 2 ? name : null;
}

/** A key that matches the same company however it is written. */
export function companyKey(value: string | null | undefined): string {
  return (normalCompany(value) ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/**
 * A printed page's mark at the end of a line: "… Page 1", "Page 2 of 3" (#527). A PDF repeats its running header with
 * one on every page; it is never part of a posting's words.
 */
export const PAGE_MARK = /(?:^|\s+(?:[-–—|·]\s*)?)page\s*\d{1,3}(?:\s*(?:of|\/)\s*\d{1,3})?\s*$/i;
/** A line holding only a page number: "- 4 -", "3 of 5", "3 / 5". */
const PAGE_NUMBER_LINE = /^(?:-\s*\d{1,3}\s*-|\d{1,3}\s*(?:of|\/)\s*\d{1,3})$/i;

/** A line that is only a page mark, or a short running header ending in one ("Northstar | Role Page 2"). */
export const isPageMarkLine = (line: string): boolean => {
  const text = line.replace(/\*\*/g, "").replace(/^#+\s*/, "").trim();
  return PAGE_NUMBER_LINE.test(text) || (text.length <= 140 && PAGE_MARK.test(text));
};

/**
 * The job title without the site, company, or page mark glued on (#527): "Support Engineer | Acme Careers" →
 * "Support Engineer"; "Acme | Support Engineer — Billing Page 1" (with company Acme) → "Support Engineer - Billing".
 */
export function normalTitle(value: string | null | undefined, company?: string | null): string | null {
  let title = (value ?? "").replace(/\s+/g, " ").trim().replace(PAGE_MARK, "").trim();
  if (!title) return null;
  title = title.replace(/^(?:job application for|apply for|job:)\s+/i, "");
  const key = companyKey(company);
  const isCompany = (part: string) => !!key && companyKey(part) === key;
  const parts = title.split(/\s+(?:\||–|—|-|@| at )\s+/);
  if (parts.length > 1) {
    let kept = parts.filter((part, index) => index === 0 || !(SITE_WORDS.test(` ${part}`) || /careers?|jobs?$/i.test(part) || isCompany(part)));
    // The company before the role ("Acme | Support Engineer"), never the only part left.
    if (kept.length > 1 && isCompany(kept[0]!)) kept = kept.slice(1);
    title = kept.join(" - ");
  }
  return title.trim() || null;
}

const WORK_NOTE = /\s*\((?=[^)]*\b(?:remote|telecommute|hybrid|on[- ]?site|in[- ]office)\b)[^)]*\)\s*$/i;

/** The work setup a location's parenthetical note states ("… (Remote / Telecommute)" → remote), or null. */
export function workSetupInLocation(value: string | null | undefined): "remote" | "hybrid" | "onsite" | null {
  const note = WORK_NOTE.exec((value ?? "").trim())?.[0] ?? "";
  return /hybrid/i.test(note) ? "hybrid" : /remote|telecommute/i.test(note) ? "remote" : /on[- ]?site|in[- ]office/i.test(note) ? "onsite" : null;
}

const WORK_LABEL = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" } as const;

/** What a "Work setup" field shows: the setup in one word, or nothing when the posting states none (#718). */
export function workSetupWord(mode: keyof typeof WORK_LABEL | null | undefined): string | null { return mode ? WORK_LABEL[mode] : null; }

/** A work-setup phrase as a mode ("Work setup: On-site", "Our team works fully in-person…" → onsite), or null. */
export function workModeOf(text: string | null | undefined): "remote" | "hybrid" | "onsite" | null {
  const value = text ?? "";
  if (/hybrid/i.test(value)) return "hybrid";
  if (/remote|telecommute|work from home|wfh/i.test(value)) return "remote";
  if (/on[- ]?site|in[- ]office|in[- ]person|office/i.test(value)) return "onsite";
  return null;
}

/** One line for a job's place: "San Francisco, CA · Remote" (the setup left out when the place already says it). */
export function locationLine(location: string | null, workMode: "remote" | "hybrid" | "onsite" | null): string | null {
  const setup = workMode ? WORK_LABEL[workMode] : null;
  if (!location) return setup;
  return setup && !new RegExp(setup.replace("-", "[- ]?"), "i").test(location) ? `${location} · ${setup}` : location;
}

/** US state names as their two-letter codes, so "San Francisco, California" reads "San Francisco, CA". */
export const US_STATES: Record<string, string> = { "Alabama": "AL", "Alaska": "AK", "Arizona": "AZ", "Arkansas": "AR", "California": "CA", "Colorado": "CO", "Connecticut": "CT", "Delaware": "DE", "Florida": "FL", "Georgia": "GA", "Hawaii": "HI", "Idaho": "ID", "Illinois": "IL", "Indiana": "IN", "Iowa": "IA", "Kansas": "KS", "Kentucky": "KY", "Louisiana": "LA", "Maine": "ME", "Maryland": "MD", "Massachusetts": "MA", "Michigan": "MI", "Minnesota": "MN", "Mississippi": "MS", "Missouri": "MO", "Montana": "MT", "Nebraska": "NE", "Nevada": "NV", "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM", "New York": "NY", "North Carolina": "NC", "North Dakota": "ND", "Ohio": "OH", "Oklahoma": "OK", "Oregon": "OR", "Pennsylvania": "PA", "Rhode Island": "RI", "South Carolina": "SC", "South Dakota": "SD", "Tennessee": "TN", "Texas": "TX", "Utah": "UT", "Vermont": "VT", "Virginia": "VA", "Washington": "WA", "West Virginia": "WV", "Wisconsin": "WI", "Wyoming": "WY", "District of Columbia": "DC" };

/** Three-letter country codes some boards write as the whole place ("SGP"), as names. */
const COUNTRY_CODES: Record<string, string> = { ARE: "United Arab Emirates", ARG: "Argentina", AUS: "Australia", AUT: "Austria", BEL: "Belgium", BRA: "Brazil", CAN: "Canada", CHE: "Switzerland", CHL: "Chile", CHN: "China", COL: "Colombia", CRI: "Costa Rica", CZE: "Czechia", DEU: "Germany", DNK: "Denmark", EGY: "Egypt", ESP: "Spain", EST: "Estonia", FIN: "Finland", FRA: "France", GBR: "United Kingdom", GRC: "Greece", HKG: "Hong Kong", HUN: "Hungary", IDN: "Indonesia", IND: "India", IRL: "Ireland", ISR: "Israel", ITA: "Italy", JPN: "Japan", KEN: "Kenya", KOR: "South Korea", LTU: "Lithuania", LUX: "Luxembourg", LVA: "Latvia", MAR: "Morocco", MEX: "Mexico", MYS: "Malaysia", NGA: "Nigeria", NLD: "Netherlands", NOR: "Norway", NZL: "New Zealand", PER: "Peru", PHL: "Philippines", POL: "Poland", PRT: "Portugal", ROU: "Romania", SAU: "Saudi Arabia", SGP: "Singapore", SRB: "Serbia", SVK: "Slovakia", SWE: "Sweden", THA: "Thailand", TUR: "Turkey", TWN: "Taiwan", UKR: "Ukraine", VNM: "Vietnam", ZAF: "South Africa" };

const COUNTRY = /^(?:united states(?: of america)?|usa|us|u\.s\.a?\.?)$/i;

/**
 * The location as "City, Region" (US) or "City, Country": "Philadelphia, PA, United States" → "Philadelphia, PA",
 * "Mexico - Mexico City" → "Mexico City, Mexico", "Remote - US" → "Remote (US)".
 */
export function normalLocation(value: string | null | undefined): string | null {
  // A work-setup note in parentheses belongs to the work setup, not the place (#209):
  // "San Francisco, CA (Remote / Telecommute - United States)" → "San Francisco, CA".
  let text = (value ?? "").replace(/\s+/g, " ").trim().replace(WORK_NOTE, "").trim();
  if (!text) return null;
  // A raw value ("san_francisco", "new-york") in words: "San Francisco", "New York" (#503).
  if (/^[a-z0-9]+(?:[_-][a-z0-9]+)+$/.test(text)) text = text.split(/[_-]/).map((word) => word.length <= 2 && word !== "of" ? word.toUpperCase() : `${word[0]!.toUpperCase()}${word.slice(1)}`).join(" ");
  const remote = text.match(/^remote\b(.*)$/i);
  if (remote) {
    // "Remote (US) / New York City": a list of places, each in its own form.
    const list = /^\s*(\([^()]*\))\s*\/\s*(.+)$/.exec(remote[1]!);
    if (list) return [`Remote ${list[1]!}`, ...list[2]!.split(/\s+\/\s+/)].map((place) => normalLocation(place) ?? place).join(" / ");
    // "Remote / Hybrid (US)", "Remote or Flexible (US)": the other setup is not part of the place.
    const other = /^\s*(?:\/|or\b)\s*(hybrid|flexible)\b(.*)$/i.exec(remote[1]!);
    const setup = other?.[1]!.toLowerCase() === "hybrid" ? "Remote or hybrid" : "Remote";
    const where = (other ? other[2]! : remote[1]!).trim().replace(/^[\s,:\-–]+/, "").replace(/^\(([^()]*)\)$/, "$1").replace(/^in\s+/i, "")
      // One pair of brackets only: "US East Coast (Eastern Time)" → "US East Coast, Eastern Time".
      .replace(/\s*\(/g, ", ").replace(/\)/g, "").replace(/^[\s,]+/, "").trim();
    return where ? `${setup} (${COUNTRY.test(where) ? "US" : where})` : setup;
  }
  // "Country - City" (Workday) becomes "City, Country".
  const dashed = text.match(/^([A-Za-z .]+?)\s+-\s+([A-Za-z .]+)$/);
  if (dashed && !/,/.test(text)) return `${dashed[2]!.trim()}, ${dashed[1]!.trim()}`;
  const parts = text.split(/\s*,\s*/).filter(Boolean).map((part) => part.replace(/\s+office$/i, "")).map((part) => COUNTRY_CODES[part] ?? part);
  if (parts.length >= 2 && COUNTRY.test(parts.at(-1)!)) parts.pop();
  if (parts.length >= 2) parts[parts.length - 1] = US_STATES[parts.at(-1)!.replace(/\b\w/g, (c) => c.toUpperCase())] ?? parts.at(-1)!;
  return parts.join(", ");
}

export const EMPLOYMENT_TYPES = ["Full-time", "Part-time", "Contract", "Temporary", "Internship"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

/** Full time / FULL_TIME / FT → "Full-time"; null when the text names none. */
export function normalEmploymentType(value: string | null | undefined): EmploymentType | null {
  const text = (value ?? "").toLowerCase().replace(/[_-]+/g, " ");
  if (/\bintern(?:ship)?\b/.test(text)) return "Internship";
  if (/\b(?:contract(?:or)?|freelance|1099)\b/.test(text)) return "Contract";
  if (/\b(?:temp(?:orary)?|seasonal)\b/.test(text)) return "Temporary";
  if (/\bpart time\b|\bpt\b/.test(text)) return "Part-time";
  if (/\bfull time\b|\bft\b|\bpermanent\b|\bregular\b/.test(text)) return "Full-time";
  return null;
}

/** A posted date as YYYY-MM-DD from an ISO date or a written one ("Nov 13, 2026"); null for relative words. */
export function normalPostedDate(value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  const iso = text.match(/\b(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1]!;
  const parsed = /\b\d{4}\b/.test(text) ? new Date(text.replace(/^posted(?: on)?:?\s*/i, "")) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}` : null;
}

/** How a list of offices is written: " / " (structured data), "; " (job boards), or " | ". */
const LOCATION_LIST = /\s+\/\s+|\s*;\s*|\s+\|\s+/;

/**
 * A posting with many offices (#249): the one in the user's area, else the first, plus "Multiple locations".
 * `areas` are lowercase place names from the user's Job Search places (`areasFor` in src/shared/job-search.ts).
 * Two places or fewer stay as they are. The full list stays in the saved posting.
 */
export function focusLocation(value: string | null | undefined, areas: string[]): string | null {
  const parts = (value ?? "").split(LOCATION_LIST).map((part) => part.trim()).filter(Boolean);
  if (parts.length <= 2) return normalLocation(value);
  const pick = parts.find((part) => areas.some((area) => part.toLowerCase().includes(area))) ?? parts[0]!;
  return `${normalLocation(pick) ?? pick} · Multiple locations`;
}
