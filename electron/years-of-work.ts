/**
 * Years asked against years of matching work (#435). A requirement such as "5+ years in sales engineering" is checked
 * against the months in the candidate's dated records whose work matches it: what the work is (capabilities), weighted
 * 65%, and the title held, 35% (no title on record counts as a match). A month with records but no matching work earns
 * nothing, whatever the title; a month with no work records at all is judged by the title alone. Records that span many years (a resume role dated by the
 * whole tenure) only count for months no narrower record covers, so a later phase at the same employer can't lend its
 * work to an earlier one. The shortfall caps the rating; the cut-offs follow the fit strictness setting.
 */
import { capabilitiesIn } from "../src/shared/capabilities";
import type { FitStrictness } from "../src/shared/fit-credit";
import type { EvidenceSnapshot } from "../src/shared/schemas";

type Classification = "direct" | "strong_transferable" | "adjacent_transferable" | "unclear" | "gap";
type Row = EvidenceSnapshot["evidenceRows"][number];

export const WORK_SHARE = 0.65;
export const TITLE_SHARE = 0.35;
/** A record dated over more than this many months is too broad to say when within it the work happened. */
const BROAD_MONTHS = 24;

const WORD_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15 };
const YEARS_ASKED = /(?<!\d|\d\.)\b(\d{1,2}(?:\.\d)?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen)\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*(?:\d{1,2}(?:\.\d)?)\s*\+?\s*)?(?:years?|yrs?)\b(?!\s+(?:old|of age))/i;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DATE_TOKEN = /\b(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?((?:19|20)\d{2})\b/gi;
const OPEN_END = /\b(?:present|current|now|today|ongoing)\b/i;
const STUDY = /\b(?:coursework|course|thesis|student|semester|class project|bachelor'?s?|master'?s|degree|university|college|graduated)\b/i;
const TITLE_PHRASE = /\b(?:held the title|titled|title(?:d)? was|job title)\s*:?\s*["“]?([A-Z][A-Za-z&/\- ]{2,60}?)["”]?(?=\s*(?:[.,;:(]|$|\son\b|\sat\b|\sfrom\b|\sin\b))/;
/** Words that say nothing about which work is asked ("years of professional experience in a related field"). */
const GENERIC = new Set(["experience", "experienced", "professional", "work", "working", "related", "relevant", "using", "field", "role", "roles", "industry", "least", "minimum", "preferably", "ideally", "similar", "equivalent", "including", "environment", "position", "plus", "strong", "proven", "demonstrated", "hands", "years", "year"]);
const TITLE_NOISE = new Set(["senior", "junior", "staff", "principal", "associate", "intern", "lead", "head", "chief", "and", "the", "for", "with", "contract"]);

/** The years a requirement asks for (the lower bound of a range), or null. */
export function yearsAsked(requirement: string): number | null {
  const match = YEARS_ASKED.exec(requirement);
  if (!match) return null;
  const value = WORD_NUMBERS[match[1]!.toLowerCase()] ?? Number(match[1]);
  return value >= 1 && value <= 30 ? value : null;
}

/** A record's dates as [first month, last month] (months since year 0), or null when it has none. */
export function monthSpan(text: string, now: Date): [number, number] | null {
  const nowMonth = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const tokens = [...text.matchAll(DATE_TOKEN)].map((match) => ({ year: Number(match[2]), month: match[1] ? MONTHS.indexOf(match[1].toLowerCase().slice(0, 3)) : null }));
  if (!tokens.length) return null;
  const first = tokens[0]!;
  const start = first.year * 12 + (first.month ?? 0);
  const last = tokens.length > 1 ? tokens[tokens.length - 1]! : null;
  const end = OPEN_END.test(text) ? nowMonth : last ? last.year * 12 + (last.month ?? 11) : first.year * 12 + (first.month ?? 11);
  const bounded = Math.min(end, nowMonth);
  return start <= bounded ? [start, bounded] : null;
}

/** A word's stem for title matching: "nursing"/"nurse", "engineering"/"engineer", "architecture"/"architect", "auditor"/"audit". */
const stem = (word: string) => { const cut = word.replace(/(?:ings?|ers?|ors?|ures?|ions?|ists?|es|s|e)$/, ""); return cut.length >= 3 ? cut : word; };
const stems = (text: string) => new Set((text.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((word) => !TITLE_NOISE.has(word) && !GENERIC.has(word)).map(stem));

/** Whether a title names the same work as the requirement: a shared capability or a shared word stem. */
function titleMatches(title: string, workText: string, workCapabilities: string[]): boolean {
  if (capabilitiesIn(title).some((id) => workCapabilities.includes(id))) return true;
  const asked = stems(workText);
  return [...stems(title)].some((stem) => asked.has(stem));
}

type Dated = { span: [number, number]; months: number; works: boolean };

export type YearsCheck = { asked: number; years: number; ceiling: Classification | null; note: string };

const CUTOFFS: Record<Exclude<FitStrictness, "custom">, Array<[number, Classification]>> = {
  generous: [[0.75, "strong_transferable"], [0.3, "adjacent_transferable"]],
  balanced: [[0.85, "strong_transferable"], [0.4, "adjacent_transferable"]],
  strict: [[0.6, "adjacent_transferable"]],
};

/** The cap a shortfall puts on a rating: none when the years are met; otherwise by the share of the years shown. */
export function yearsCeiling(share: number, strictness: FitStrictness = "balanced"): Classification | null {
  if (share >= 1) return null;
  for (const [cutoff, ceiling] of CUTOFFS[strictness === "custom" ? "balanced" : strictness]) if (share >= cutoff) return ceiling;
  return "gap";
}

function roundedYears(years: number): string {
  if (years < 0.75) return years < 0.1 ? "no" : "under a year of";
  const half = Math.round(years * 2) / 2;
  return `about ${half % 1 ? half.toFixed(1) : half} ${half === 1 ? "year" : "years"} of`;
}

/**
 * The years-of-work check for one requirement, or null when it asks for no number of years or names no kind of work
 * the app can recognise.
 */
export function checkYearsOfWork(requirement: string, snapshot: EvidenceSnapshot, strictness: FitStrictness = "balanced"): YearsCheck | null {
  const asked = yearsAsked(requirement);
  if (asked === null) return null;
  const workText = requirement.replace(YEARS_ASKED, " ");
  const workCapabilities = capabilitiesIn(workText).filter((id) => id !== "degree");
  // Work the app has no kind for ("ICU nursing", "welding") is matched by the requirement's own words instead.
  const workWords = workCapabilities.length ? null : stems(workText);
  if (workWords && !workWords.size) return null;
  // A record matches when it shares two of the kinds of work asked (one when only one is named), or half of a long list.
  const needed = Math.max(Math.min(workCapabilities.length, 2), Math.ceil(workCapabilities.length / 2));
  const now = new Date(snapshot.generatedAt);
  const usable = snapshot.evidenceRows.filter((row: Row) => row.eligibility !== "blocked" && !row.evidenceId.startsWith("job:") && !STUDY.test(`${row.project} ${row.claim}`) && !capabilitiesIn(`${row.project} ${row.claim}`).includes("degree"));
  const work: Dated[] = [];
  const titles: Array<{ span: [number, number]; matches: boolean }> = [];
  for (const row of usable) {
    const dated = monthSpan(row.year, now);
    const span: [number, number] | null = dated && row.isOngoing ? [dated[0], Math.max(dated[1], now.getUTCFullYear() * 12 + now.getUTCMonth())] : dated;
    if (span) {
      const text = `${row.project} ${row.claim}`;
      const works = workWords ? [...stems(text)].some((word) => workWords.has(word)) : capabilitiesIn(text).filter((id) => workCapabilities.includes(id)).length >= needed;
      // The candidate's own "three years of …" covers that many years up to the record's end; how broad the record
      // is still comes from its dates.
      const stated = works ? yearsAsked(row.claim) : null;
      const counted: [number, number] = stated ? [Math.min(span[0], span[1] - stated * 12 + 1), span[1]] : span;
      work.push({ span: counted, months: span[1] - span[0] + 1, works });
    }
    const title = TITLE_PHRASE.exec(row.claim)?.[1];
    const titleSpan = title ? span ?? monthSpan(row.claim, now) : null;
    if (title && titleSpan) titles.push({ span: titleSpan, matches: titleMatches(title, workText, workCapabilities) });
  }
  for (const employer of snapshot.canonicalResume?.employers ?? []) {
    const span = employer.title && employer.dateRange ? monthSpan(employer.dateRange, now) : null;
    if (span) titles.push({ span, matches: titleMatches(employer.title!, workText, workCapabilities) });
  }
  const covering = <T extends { span: [number, number] }>(items: T[], month: number) => items.filter((item) => item.span[0] <= month && month <= item.span[1]);
  const all = [...work.map((item) => item.span), ...titles.map((item) => item.span)];
  if (!all.length) return { asked, years: 0, ceiling: yearsCeiling(0, strictness), note: `${asked}+ years asked; no dated records of matching work` };
  let credit = 0;
  for (let month = Math.min(...all.map((span) => span[0])); month <= Math.max(...all.map((span) => span[1])); month += 1) {
    const records = covering(work, month);
    const narrow = records.filter((record) => record.months <= BROAD_MONTHS);
    const inScope = narrow.length ? narrow : records;
    const held = covering(titles, month);
    const titled = held.some((title) => title.matches) ? 1 : 0;
    // No title on record for the month is not a mismatch: the work then counts in full.
    if (inScope.length) credit += inScope.some((record) => record.works) ? WORK_SHARE + TITLE_SHARE * (held.length ? titled : 1) : 0;
    else credit += titled;
  }
  const years = credit / 12;
  const ceiling = yearsCeiling(years / asked, strictness);
  return { asked, years, ceiling, note: `${asked}+ years asked; ${roundedYears(years)} matching work in your records` };
}
