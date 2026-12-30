// Builds the posting record (src/shared/posting.ts) from a saved posting. This is the one place the app reads a
// posting's structure: requirements, pay, work setup, and the rest. Screens and checks call `postingRecordFor`
// (memoized by content) or `readPostingRecord` (also saves `.sensei/posting.json`), never their own regexes.
import { boardOf } from "../src/shared/boards";
import { normalCompany, normalEmploymentType, normalLocation, normalPostedDate, normalTitle, US_STATES } from "../src/shared/posting-fields";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { readJson, writeJsonAtomic } from "./persistence";
import { isGroupHeading, isHeadingLike, isProse, jobRequirements, postingBody, sectionHeadingText, unratedRequired } from "./fit-scoring";
import { languageOf, LEGAL, postingLists, PROCESS_LINE, sectionKind } from "./posting-lists";
import { locationHeadingLine, parseJobDescriptionMetadata } from "./job-description";
import { postingReading } from "../src/shared/posting-reading";
import { POSTING_BOARDS, POSTING_EXPECTED_FIELDS, type PostingBlock, type PostingSection, type PostingSectionKind, POSTING_SCHEMA_VERSION, postingRecordSchema, type PostingPay, type PostingRecord, type PostingWorkSetup } from "../src/shared/posting";
import { mistypedAmount, salaryInThousands, HOURLY, periodOf, sharedThousandsAfter, writtenThousands, sharedThousands } from "../src/shared/pay";

/** Bump when any parsing rule changes: saved records with an older version are rebuilt. */
export const POSTING_PARSER_VERSION = 30;
export { sectionKind };
export const POSTING_RECORD_FILE = ".sensei/posting.json";

type SectionKind = PostingSectionKind;
type Section = { heading: string; kind: SectionKind; items: string[]; prose: string[] };

const BULLET = /^\s*(?:[-*•▪◦]|\d+[.)])\s+(.*)$/;
/** Header lines the fetch or paste adds ("Source URL: …", "- Location: …"): facts, never overview or company prose. */
const META_LINE = /^(?:[-*•]\s*)?(?:\*\*)?(?:source(?: url)?|url|job url|company|employer|location|job id|requisition id|posted(?: on)?|date posted|department|team|employment type|job type|standort|arbeitsort|einsatzort|lieu(?: de travail)?|ubicaci[oó]n|lugar de trabajo|vertragsart|type de contrat|tipo de contrato)(?:\*\*)?\s*:|https?:\/\//i;
/** Header facts with a value ("**Pay:** $90,000–$120,000/year"): facts, never section headings (issue #173). */
const FACT_LINE = /^(?:[-*•]\s*)?(?:\*\*)?(?:work ?(?:setup|setting)|workplace type|remote type|pay|compensation|salary|time type|gehalt|salaire|salario)(?:\*\*)?\s*:(?:\*\*)?\s*\S/i;
const clean = (line: string) => line.replace(/[*_`]/g, "").replace(/([a-z])\.([A-Z])/g, "$1. $2").replace(/\s+/g, " ").trim();
const isTag = (line: string) => /^#[A-Za-z][\w-]*$/.test(line.trim());

const GROUPS = new Set<SectionKind>(["requirements", "responsibilities", "preferred"]);

/** The posting split at its headings. Lines before the first heading form an untitled "role" section. */
function sections(body: string): Section[] {
  const out: Section[] = [{ heading: "", kind: "role", items: [], prose: [] }];
  // Titled groups under a duty or requirement heading take its kind (`isGroupHeading`).
  let group: SectionKind | null = null;
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (!line || isTag(line) || META_LINE.test(line) || FACT_LINE.test(line)) continue;
    const item = BULLET.exec(raw)?.[1];
    if (item) { out.at(-1)!.items.push(clean(item)); continue; }
    // "Shift: Nights" / "Department: Operations" carry a value: facts in the section, not new headings (issue #174).
    const labelValue = !/^#/.test(line) && /^(?:\*\*)?[^:*]{2,40}(?:\*\*)?:(?:\*\*)?\s*[^*\s]/.test(line);
    if (isHeadingLike(raw) && !labelValue && !/^#\s/.test(line)) {
      const heading = sectionHeadingText(raw);
      let kind = sectionKind(heading);
      const last = out.at(-1)!;
      if (kind === "other" && isGroupHeading(raw)) {
        if (!group && last.heading && !last.items.length && !last.prose.length && GROUPS.has(last.kind)) group = last.kind;
        if (group) kind = group;
      } else group = null;
      out.push({ heading, kind, items: [], prose: [] });
      continue;
    }
    if (/^#\s/.test(line)) continue;
    out.at(-1)!.prose.push(clean(line));
  }
  // A requirements heading over paragraphs ("What we're looking for" + prose) describes the role.
  for (const section of out) if (section.kind === "requirements" && !section.items.length && isProse(section.prose)) section.kind = "role";
  return out;
}

// ---- The posting as the app shows it (#501) ------------------------------------------------------------------
/** Site furniture a fetched page carries: never part of the posting. */
const JUNK_LINE = /^(?:log ?in|sign ?in|sign ?up|apply(?: now| for this job| here)?|share(?: this job)?|save(?: this)? job|back to (?:all )?jobs(?: new)?|view all (?:jobs|openings)|powered by\b.*|privacy policy|cookie (?:policy|settings)|report (?:this )?job)$/i;
/** Headings that open site furniture ("Similar Jobs", "Create a Job Alert"): dropped up to the next known section. */
const JUNK_HEADING = /^(?:similar jobs|more jobs|other jobs|related jobs|jobs you may like|create a job alert|job alerts?|people also viewed|recommended jobs)$/i;
/** A short line naming a section in a plain paste: "Tech stack", "About the team", "Equity". */
const titleLike = (text: string) => text.length <= 48 && /^[A-Z]/.test(text) && !/[.!?,;]$/.test(text)
  && (text.split(/\s+/).length <= 4 || (text.split(/\s+/).length <= 8 && sectionKind(text) !== "other"));
/** "Relocation: No · Travel: one onsite": a short label and value on one line. */
const LABEL_VALUE = /^(?:\*\*)?([A-Z][^:*]{1,30}?)(?:\*\*)?\s*:(?:\*\*)?\s+(\S.{0,79})$/;
/** A line the copy cut from somewhere else ("interview performance.)"): lower case, short, no sentence. */
const FRAGMENT = /^[a-z][^.]{0,40}[.)]{0,2}$/;
/** Markup out, words kept: "san_francisco" and "snake_case" keep their underscores. */
const shown = (line: string) => line.replace(/\*\*|__|[*`]|(?<!\w)_|_(?!\w)/g, "").replace(/\s+/g, " ").trim();

/**
 * The whole posting as blocks under its headings, in its own order and words (#501). The header facts the paste or
 * fetch writes are left out (the job header shows them); wrapped lines are joined; a heading holding one short value
 * ("Equity" / "No equity included") is a fact; short unmarked lines in a row are a list; site furniture is dropped.
 */
export function readingSections(posting: string): PostingSection[] {
  const lines = postingBody(postingReading(posting).body).split("\n");
  const out: PostingSection[] = [{ heading: "", kind: "role", items: 0, sub: false, blocks: [] }];
  let group: SectionKind | null = null;
  let junk = false;
  const metadata = parseJobDescriptionMetadata(posting);
  const title = (normalTitle(metadata.title, normalCompany(metadata.company)) ?? "").toLowerCase().replace(/\s+/g, " ");
  const blank = (index: number) => index >= lines.length || !lines[index]!.trim();
  const nextFilled = (index: number) => { let next = index + 1; while (next < lines.length && !lines[next]!.trim()) next += 1; return next; };
  const headingText = (raw: string) => shown(raw.replace(/^\s*#+\s*/, "")).replace(/:\s*$/, "");
  const marked = (raw: string) => /^\s*(?:#{1,6}\s|\*\*[^*]+\*\*:?\s*$)/.test(raw);
  // A heading in this view: marked (#, bold), ending in a colon, or a short title-like line in a plain paste.
  const isHeading = (raw: string) => {
    const line = raw.trim();
    if (!line || BULLET.test(raw) || line.length > 80 || LABEL_VALUE.test(line)) return false;
    return marked(raw) || (/:$/.test(line) && line.length <= 70) || titleLike(headingText(raw));
  };
  // A label in a plain paste: an unmarked heading over one short value, then a blank or the next heading. The value
  // may look like a heading itself ("No equity included") unless it is the next label ("Tech stack" over its stack).
  const isLabel = (index: number, depth = 0): boolean => {
    const raw = lines[index]!;
    if (depth > 20 || !isHeading(raw) || marked(raw) || /:$/.test(raw.trim()) || sectionKind(headingText(raw)) !== "other") return false;
    const value = nextFilled(index);
    if (value >= lines.length || BULLET.test(lines[value]!) || JUNK_LINE.test(shown(lines[value]!)) || marked(lines[value]!) || lines[value]!.trim().length > 90) return false;
    if (isHeading(lines[value]!) && isLabel(value, depth + 1)) return false;
    return blank(value + 1) || isHeading(lines[value + 1]!);
  };
  const add = (block: PostingBlock) => {
    const section = out.at(-1)!;
    const last = section.blocks.at(-1);
    if (block.type === "list" && last?.type === "list") last.items.push(...block.items);
    else if (block.type === "facts" && last?.type === "facts") last.items.push(...block.items);
    else section.blocks.push(block);
  };
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index]!;
    const line = raw.trim();
    if (!line || isTag(line) || /^#\s/.test(line) || JUNK_LINE.test(shown(line))) continue;
    const item = BULLET.exec(raw)?.[1];
    if (item) {
      // "- **Equity:** No equity included": a bold label with a short value is a fact, as in a plain paste.
      const fact = /^\*\*([^*:]{1,30}):?\*\*:?\s+(\S.{0,79})$/.exec(item.trim());
      if (!junk && fact && !/\.(?:\s|$)/.test(fact[2]!)) add({ type: "facts", items: [{ label: shown(fact[1]!), value: shown(fact[2]!) }] });
      else if (!junk && shown(item)) add({ type: "list", items: [shown(item)] });
      continue;
    }
    if (isHeading(raw)) {
      const heading = headingText(raw);
      if (JUNK_HEADING.test(heading)) { junk = true; continue; }
      let kind = sectionKind(heading);
      // "Solutions Engineer, Northstar" at the top repeats the job header.
      if (out.length === 1 && !out[0]!.blocks.length && title && heading.length >= 6 && (title.includes(heading.toLowerCase().replace(/\s+/g, " ")) || heading.toLowerCase().replace(/\s+/g, " ").startsWith(title))) continue;
      // "Equity" over "No equity included", then a blank or the next heading: a fact, not a section.
      const value = nextFilled(index);
      if (kind === "other" && isLabel(index)) {
        if (!junk) add({ type: "facts", items: [{ label: heading, value: shown(lines[value]!) }] });
        index = value;
        continue;
      }
      // "Full-time position" right over a label ("Tech stack"): a line of text, not a section.
      if (kind === "other" && !marked(raw) && !/:$/.test(line) && !blank(index + 1) && isLabel(index + 1)) {
        if (!junk) add({ type: "paragraph", text: shown(line) });
        continue;
      }
      const last = out.at(-1)!;
      let sub = false;
      if (kind === "other" && isGroupHeading(raw)) {
        if (!group && last.heading && !last.blocks.length && GROUPS.has(last.kind)) group = last.kind;
        if (group) { kind = group; sub = true; }
      } else group = null;
      if (junk && kind === "other") continue;
      junk = false;
      out.push({ heading: heading.slice(0, 120), kind, items: 0, sub, blocks: [] });
      continue;
    }
    if (junk || FRAGMENT.test(line)) continue;
    const labelValue = LABEL_VALUE.exec(line);
    if (labelValue && !/https?:/.test(labelValue[1]!) && !/\.(?:\s|$)/.test(labelValue[2]!)) { add({ type: "facts", items: [{ label: shown(labelValue[1]!), value: shown(labelValue[2]!) }] }); continue; }
    // Short unmarked lines in a row, none a sentence: a list copied without its bullets.
    const listLine = (text: string) => text.length <= 120 && !/[.!?:]$/.test(text) && !LABEL_VALUE.test(text);
    const next = lines[index + 1]?.trim() ?? "";
    const previousList = out.at(-1)!.blocks.at(-1)?.type === "list" && listLine(line) && !blank(index - 1) && !isHeading(lines[index - 1]!);
    if (listLine(line) && ((next && listLine(next) && !isHeading(lines[index + 1]!) && !BULLET.test(lines[index + 1]!)) || previousList)) { add({ type: "list", items: [shown(line)] }); continue; }
    add({ type: "paragraph", text: shown(line) });
  }
  // A heading with nothing under it (and no groups) is a line of text in the section before it.
  const kept: PostingSection[] = [];
  out.forEach((section, index) => {
    if (section.heading && !section.blocks.length && !out[index + 1]?.sub && kept.length) {
      kept.at(-1)!.blocks.push({ type: "paragraph", text: section.heading });
      return;
    }
    kept.push(section);
  });
  // In a list section, one sentence per line is a list copied without its bullets ("About You", "Bonus").
  const LISTED = new Set<SectionKind>(["requirements", "responsibilities", "preferred", "benefits"]);
  for (const section of kept) {
    if (!LISTED.has(section.kind)) continue;
    const blocks: PostingBlock[] = [];
    for (const block of section.blocks) {
      const last = blocks.at(-1);
      const listable = block.type === "paragraph" && block.text.length <= 300;
      if (listable && last?.type === "list") last.items.push(block.text);
      else if (listable && last?.type === "paragraph" && last.text.length <= 300) blocks[blocks.length - 1] = { type: "list", items: [last.text, block.text] };
      else blocks.push(block);
    }
    section.blocks = blocks;
  }
  for (const section of kept) {
    section.items = section.blocks.reduce((count, block) => count + (block.type === "list" ? block.items.length : 0), 0);
    const prose = section.blocks.flatMap((block) => block.type === "paragraph" ? [block.text] : []);
    if (section.kind === "requirements" && !section.items && isProse(prose)) section.kind = "role";
  }
  return kept.filter((section) => section.heading || section.blocks.length);
}

const MAX_LINE = 280;
const short = (line: string) => line.length > MAX_LINE ? `${line.slice(0, MAX_LINE).replace(/\s+\S*$/, "")}…` : line;
const firstSentence = (text: string) => short((/^(.+?[.!?])(?:\s|$)/.exec(text)?.[1] ?? text).trim());

// ---- Pay -------------------------------------------------------------------------------------------------
const AMOUNT = String.raw`[$£€]\s?\d[\d,]*(?:\.\d+)?\s*[kK]?`;
// LinkedIn writes the period after both ends ("$58K/yr - $66K/yr").
const RANGE = new RegExp(String.raw`(?:between\s+)?(${AMOUNT})\s*(?:USD|GBP|EUR)?(?:\s*\/\s*(?:year|yr|hour|hr|h|month|mo)\b)?\s*(?:[-–—]|to|and)\s*(${AMOUNT.replace("[$£€]\\s?", "[$£€]?\\s?")})(\s*(?:USD|GBP|EUR))?(\s*(?:\/|per|a|an)\s*(?:year|yr|annum|annually|hour|hr|h|month|mo)\b|\s*annually)?`, "i");
const amount = (value: string) => {
  if (mistypedAmount(value)) return null;
  const number = Number(value.replace(/[^\d.]/g, ""));
  return Number.isFinite(number) && number > 0 ? (/k\s*$/i.test(value) ? number * 1000 : number) : null;
};

const PAY_LABEL = /^(?:gehalt|vergütung|salaire|rémunération|salario|retribución|salary|pay|compensation|base salary|pay range|salary range)\b[^:]{0,20}:/i;
const PAY_WORDS = /\b(?:salary|base|compensation|pay|wage|ote|on[- ]target|earnings|per (?:year|hour|annum)|annual(?:ly)?|hourly|\/\s?(?:yr|year|hr|hour)|(?:\w+)?gehalt|stundenlohn|vergütung|brutto|salaire|brut|rémunération|salario|brutos?|pro (?:monat|jahr|stunde)|par (?:mois|an|heure)|al (?:mes|año)|por hora)\b/iu;
/** Money that isn't pay: the company's revenue, funding, valuation, customers' numbers, perks. */
const NOT_PAY = /\b(?:increases?|premium|differential|discounts?|arr|mrr|revenue|raised|raise|funding|funded|series [a-e]|seed|valuation|valued|investors?|backed|customers?|users?|gmv|aum|saved|savings|401\(?k\)?|stipend|reimburse\w*|allowance|bonus of|referral|budget|gutscheine?|zuschuss|umsatz|chiffre d'affaires|tickets?[- ]restaurant|facturaci[oó]n)\b/i;
const MILLIONS = /^\s*(?:m|mm|b|bn|million|billion)\b/i;

/**
 * How likely a line is to state the job's pay: labeled pay lines and pay words count for it; company money (ARR,
 * funding, revenue), perks, millions, and a $0 start count against it. Below 1 it isn't treated as pay.
 */
/** "165,000 USD" / "USD 165,000" written with the currency's sign, so one amount pattern reads every form (#172). */
function withSigns(written: string): string {
  const line = writtenThousands(written);
  const sign: Record<string, string> = { USD: "$", GBP: "£", EUR: "€" };
  return line
    // "3.400 € bis 4.100 €", "de 3.400 à 4.100 €", "€ 3.400 – € 4.100", "3.400,00 €": points between thousands, a comma
    // before the cents, and the words for "to" (#829).
    .replace(/(\d{1,3}(?:\.\d{3})+),\d{2}(?=\s?€)/g, "$1")
    .replace(/€\s?(\d{1,3}(?:\.\d{3})+)(?![\d,.]*\d)/g, (_, value: string) => `€${value.replace(/\./g, ",")}`)
    .replace(/(^|[^\d.,€$£])(\d{1,3}(?:[. \u00a0\u202f]\d{3})+|\d{4,6})(\s?€)?\s*(?:[-–—]|bis(?: zu)?|à|a|y|et)\s*(\d{1,3}(?:[. \u00a0\u202f]\d{3})+|\d{4,6})\s?€(?!\d)/giu, "$1$2 € – $4 €")
    // "$49,850 (Step 1) to $71,300 (Step 12) per year": a note beside an end is not part of the range.
    .replace(new RegExp(String.raw`(${AMOUNT})\s*\([^()$£€]{1,30}\)(\s*(?:[-–—]|to|and)\s*${AMOUNT})(?:\s*\([^()$£€]{1,30}\)(?=\s*(?:\/|per|an?|annually)\b|\s*\/|[,.;]|\s*$))?`, "g"), "$1$2")
    // "48 000 €", "48.000 €": the sign last and a space or point between thousands.
    .replace(/(^|[^\d.,€$£])(\d{1,3}(?:[ .\u00a0\u202f]\d{3})+|\d{4,6})\s?€/g, (_, before: string, value: string) => `${before}€${Number(value.replace(/\D/g, "")).toLocaleString("en-US")}`)
    // "14,50 €": a comma before two decimals; "40-45 k€", "45K€": thousands with the sign last.
    .replace(/(^|[^\d.,€$£])(\d{1,3}),(\d{2})\s?€/g, "$1€$2.$3")
    .replace(/(^|[^\d.,€$£])(\d{2,3})\s?(?:k€?\s?)?(?:[-–—]|à|a|bis|to)\s?(\d{2,3})\s?k\s?€/gi, "$1€$2k–€$3k")
    .replace(/(^|[^\d.,€$£–])(\d{2,3})\s?k\s?€/gi, "$1€$2k")
    // "76,000.00 - 133,000.00 USD": the code after the range is both ends'.
    .replace(/(^|[^$£€\d,.])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{2,7}(?:\.\d+)?)(\s*(?:[-–—]|to)\s*)(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{2,7}(?:\.\d+)?)\s?(USD|GBP|EUR)\b/g, (_, before: string, low: string, dash: string, high: string, code: string) => `${before}${sign[code]}${low}${dash}${sign[code]}${high} ${code}`)
    .replace(/\b(USD|GBP|EUR)\s?(\d[\d,]*(?:\.\d+)?\s*[kK]?)/g, (_, code: string, value: string) => `${sign[code]}${value}`)
    .replace(/(^|[^$£€\d,.])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{4,7}(?:\.\d+)?)\s?(USD|GBP|EUR)\b/g, (_, before: string, value: string, code: string) => `${before}${sign[code]}${value} ${code}`);
}

function payScore(line: string): number {
  if (!/[$£€]\s?\d/.test(line)) return -Infinity;
  const match = RANGE.exec(line) ?? new RegExp(AMOUNT).exec(line);
  if (!match) return -Infinity;
  const after = line.slice((match.index ?? 0) + match[0].length);
  const first = amount(match[1] ?? match[0]);
  let score = 0;
  if (PAY_LABEL.test(line)) score += 5;
  if (PAY_WORDS.test(line)) score += 3;
  // Company-money words count only next to the amount ("$0 to $30M in ARR"), not elsewhere in a long pay sentence.
  const start = match.index ?? 0;
  // Only in the amount's own sentence: "Pay is $38 to $44 per hour. We offer a 401(k) match" still states the pay (#796).
  const before = line.slice(Math.max(0, start - 40), start).split(/[.;!]\s+(?=\p{Lu})/u).at(-1)!;
  if (NOT_PAY.test(before + match[0] + after.slice(0, 40).split(/[.;!]\s+(?=\p{Lu})/u)[0])) score -= 6;
  if (MILLIONS.test(after) || /[$£€]\s?\d[\d,.]*\s*(?:m|b|bn|million|billion)\b/i.test(line)) score -= 8;
  if (first === null) score -= 4;
  else if (first >= 15_000 && first <= 2_000_000) score += 2;
  else if (first >= 10 && first <= 500 && /\b(?:hour|hr|hourly)\b/i.test(line)) score += 2;
  if (RANGE.test(line)) score += 1;
  return score;
}

const OTE_WORD = String.raw`(?:\bOTE\b|\bon[- ]target[- ]earnings\b)\)?`;
const OTE_FIGURE = String.raw`(${AMOUNT}(?:\s*(?:[-–—]|to|and)\s*[$£€]?\s?\d[\d,]*(?:\.\d+)?\s*[kK]?)?)`;
/** "OTE: $95,000" and "$120k OTE" (the amount right beside the word), then "On-target earnings for this role is $130K". */
const OTE_PATTERNS = [
  String.raw`${OTE_WORD}\s*(?:range|of|is|at|between|from|up to)?\s*[:\-–—]?\s*${OTE_FIGURE}`,
  String.raw`${OTE_FIGURE}\s*(?:USD|GBP|EUR)?\s*${OTE_WORD}`,
  String.raw`${OTE_WORD}[^$£€\d.;,/(]{0,30}${OTE_FIGURE}`,
].map((source) => new RegExp(source, "gi"));
/** An amount that is the variable part, not the base. */
const VARIABLE = new RegExp(String.raw`${AMOUNT}\s*(?:in\s+|of\s+)?(?:commission|variable|bonus)\w*`, "gi");

/**
 * The posting's pay. Commission pay keeps the base as the pay (its min and max), with the on-target total named beside
 * it: "… · OTE $130,000–$140,000". A posting stating only the total is labelled "OTE …" and has no base amounts (#611).
 */
export function parsePay(posting: string, place: string | null = null): PostingPay | null {
  const lines = withoutReadPay(posting.split("\n").map((value) => clean(value.replace(BULLET, "$1"))).filter(Boolean));
  let ote: { figure: string; line: string } | null = null;
  const rest = lines.map((value) => {
    let left = withSigns(value);
    let found = false;
    for (const pattern of OTE_PATTERNS) {
      left = left.replace(pattern, (whole, figure: string) => {
        if ((amount(new RegExp(AMOUNT).exec(figure)![0]) ?? 0) < 1000) return whole;
        found = true;
        ote ??= { figure: figure.trim().replace(/[,.]+$/, "").replace(/\s*(?:[-–—]|\bto\b|\band\b)\s*/i, "–"), line: value };
        return " ";
      });
    }
    return found ? left.replace(VARIABLE, " ") : value;
  });
  if (!ote) return basePay(lines, place);
  const total: { figure: string; line: string } = ote;
  // Beside an OTE, only a line that speaks of pay gives the base, and the total repeated on a "Pay:" line is not one.
  const base = basePay(rest.filter((value) => PAY_LABEL.test(value) || PAY_WORDS.test(value)), place);
  const [low, high = low] = [...total.figure.matchAll(/\d[\d,]*(?:\.\d+)?\s*[kK]?/g)].map((match) => amount(match[0]));
  const repeated = base && base.min === low && base.max === high;
  return base && !repeated ? { ...base, text: `${base.text} · OTE ${total.figure}`, line: short(total.line) }
    : { text: `OTE ${total.figure}`, min: null, max: null, currency: currencyOf(total.figure), period: "year", line: short(total.line) };
}

const HEADER_PAY = /^(?:pay|compensation|salary)\s*:/i;
const amountsOf = (line: string) => [...withSigns(line).matchAll(new RegExp(AMOUNT, "g"))].map((match) => amount(match[0])).filter((value) => value !== null);
/**
 * The header's "Pay:" line was often written by the app itself, from the same text. When a line of the posting holds
 * the same amounts, that line is read again instead, with its own words ("per class", "increase"), so a reading an
 * older version got wrong doesn't stay (#829). A header with thousands the posting never wrote loses them (#832).
 * A pay only the board's data gives has no such line and stands.
 */
function withoutReadPay(lines: string[]): string[] {
  const source = lines.findIndex((line) => /^source(?: url)?\s*:/i.test(line));
  const at = lines.slice(0, Math.max(source, 0)).findIndex((line) => HEADER_PAY.test(line));
  if (at < 0) return lines;
  const base = amountsOf(lines[at]!.split(/\s·\s/)[0]!);
  const body = lines.slice(source + 1).filter((line) => !/\bOTE\b|on[- ]target/i.test(line)).map(endsOf);
  if (base.length > 0 && body.some((found) => base.every((value) => found.includes(value)))) return lines.filter((_line, index) => index !== at);
  const all = body.flat();
  const added = base.length > 0 && base.every((value) => value >= 1000 && value < 100_000 && !all.includes(value) && all.includes(value / 1000));
  return added ? lines.map((line, index) => index === at ? line.replace(/(\d)\s?[kK]\b/g, "$1").replace(/\s*(?:\/\s*year\b|\ba year\b)/i, "") : line) : lines;
}
/** A line's signed amounts, and a range's end written without its sign ("$21 - 24"). */
function endsOf(line: string): number[] {
  const signed = withSigns(line);
  const end = RANGE.exec(signed)?.[2];
  const last = end ? amount(end) : null;
  return last === null ? amountsOf(line) : [...amountsOf(line), last];
}
/** "Hourly Pay Range" above the amounts, or the same amounts given by the hour elsewhere ("$35/hr - $40/hr"). */
function hourlyNear(lines: string[], at: number, min: number, max: number): boolean {
  const above = lines[at - 1] ?? "";
  if (HOURLY.test(lines[at]!) || (above.length <= 60 && HOURLY.test(above))) return true;
  const hourly = lines.filter((line) => HOURLY.test(line)).flatMap(endsOf);
  return hourly.includes(min) && hourly.includes(max);
}
const YEAR_WORD = /\b(?:year|yr|annum|annual(?:ly)?)\b/i;

function basePay(originals: string[], place: string | null = null): PostingPay | null {
  // Of two lines that state a pay ("Seattle - $80,000…", "Dallas - $70,000…"), the one naming the job's own town.
  const town = place?.split(/[,;(/]/)[0]?.trim().toLowerCase() ?? "";
  const here = (line: string) => town.length > 2 && !/^remote/.test(town) && line.toLowerCase().includes(town) ? 0.5 : 0;
  // The line most likely to state pay, never the first money in the posting ("scaled sales from $0 to $30M in ARR").
  // Read with currency codes as signs; the posting's own wording is what `line` keeps.
  let line: string | null = null;
  let original = "";
  let index = 0;
  let best = 0;
  for (const [at, value] of originals.entries()) {
    const signed = withSigns(value);
    const score = payScore(signed);
    if (score >= 1 && score + here(signed) > best) { best = score + here(signed); line = signed; original = value; index = at; }
  }
  if (!line || best < 1) return null;
  const match = RANGE.exec(line);
  if (!match) {
    const single = new RegExp(AMOUNT).exec(line)?.[0];
    const at = new RegExp(AMOUNT).exec(line);
    if (!single || !at) return null;
    // One amount keeps its period in the text, as a range does: "$38" alone doesn't say hour or year.
    const unit = unitAfter(line.slice(at.index + at[0].length));
    const near = sentenceAt(line, at.index, at[0].length);
    const value = amount(single);
    const period = unit ? null : periodOf(near, value) ?? (value !== null && value < 1000 && !YEAR_WORD.test(near) && hourlyNear(originals, index, value, value) ? "hour" : null);
    return { text: `${single.trim().replace(/[,.]+$/, "")}${unit ? ` per ${unit}` : period ? `/${period}` : ""}`, min: amount(single), max: amount(single), currency: currencyOf(single), period, line: short(original) };
  }
  let min = amount(match[1]!);
  let max = amount(match[2]!.match(/^[$£€]/) ? match[2]! : `${match[1]!.trim()[0]}${match[2]}`);
  const sentence = sentenceAt(line, match.index, match[0].length);
  const written = (value: string) => value.trim().replace(/[,.]+$/, "");
  let [from, to] = [written(match[1]!), written(match[2]!).replace(/^(?![$£€])/, match[1]!.trim()[0]!)];
  // "$140–$180 a year" is in thousands, and one "K" written for a range covers both ends.
  if (min !== null && max !== null && salaryInThousands(min, max, sentence)) [min, max, from, to] = [min * 1000, max * 1000, `${from}K`, `${to}K`];
  else if (min !== null && max !== null && /k$/i.test(to) && !/k$/i.test(from) && sharedThousands(min, max)) [min, from] = [min * 1000, `${from}K`];
  else if (min !== null && max !== null && /k$/i.test(from) && !/k$/i.test(to) && sharedThousandsAfter(min, max)) [max, to] = [max * 1000, `${to}K`];
  const unit = match[4] ? null : unitAfter(line.slice(match.index + match[0].length));
  let period = unit ? null : periodOf(match[4] ?? sentence, min);
  if (!unit && !period && min !== null && max !== null && max < 1000 && !YEAR_WORD.test(match[4] ?? sentence) && hourlyNear(originals, index, min, max)) period = "hour";
  const text = `${from}–${to}${unit ? ` per ${unit}` : period ? `/${period}` : ""}`;
  return { text, min, max, currency: currencyOf(match[1]!) ?? (match[3]?.trim().toUpperCase() || null), period, line: short(original) };
}
/**
 * The sentence holding the amount (issue #172): a pay paragraph often goes on to benefits, and their period words
 * ("six month paid parental leave", "monthly meal allowance") are not the pay's period.
 */
function sentenceAt(line: string, start: number, length: number): string {
  const before = line.slice(0, start);
  const from = Math.max(before.lastIndexOf(". "), before.lastIndexOf("; "), before.lastIndexOf("! "), before.lastIndexOf("? ")) + 1;
  const stop = line.slice(start + length).search(/[.;!?](?:\s|$)/);
  return line.slice(from, stop < 0 ? line.length : start + length + stop);
}
/** "$60–$80 per class": what the amount is paid for, when that is not an hour, a month or a year. */
const unitAfter = (rest: string): string | null => /^\s*(?:USD|GBP|EUR)?\s*(?:\/|per|an?|each)\s*(class|session|visit|shift|day|week|lesson|game|event|mile|delivery|piece)\b/i.exec(rest)?.[1]?.toLowerCase() ?? null;
const currencyOf = (value: string) => value.includes("$") ? "USD" : value.includes("£") ? "GBP" : value.includes("€") ? "EUR" : null;
// ---- Work setup ------------------------------------------------------------------------------------------
/** The posting's own words for a job done in one place: "This is an on-site role", "FIFO", "not a remote position". */
const PLACED_JOB = /\bwork (?:setting|setup|arrangement|location)\s*:\s*(?:on[- ]?site|in[- ]person|in[- ]office)\b|\b(?:this is an? |fully |100% |(?:role|position|job) is (?:based )?|must (?:be|work) )(?:on[- ]?site|in[- ]person|in[- ]office)\b|\bnot (?:a )?remote\b|\b(?:FIFO|fly[- ]in[ ,/-]+fly[- ]out)\b|\bcannot be (?:done|performed|worked) remotely\b/i;
const REMOTE_JOB = /\b(?:remote(?:ly)? (?:role|position|job|work|first|team)|work(?:ing)? remotely|fully remote|100% remote|work from home|this (?:role|position|job) is remote)\b/i;
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
/** "From one of our hubs or remotely": either, so nobody has to come in. */
const EITHER_PLACE = /\b(?:hubs?|offices?|on[- ]?site|in[- ]person)\b.{0,80}\bor (?:work(?:ing)? )?(?:fully )?remote(?:ly)?\b/i;
export function parseWorkSetup(text: string): PostingWorkSetup | null {
  const tag = /#LI-(Remote|Hybrid|Onsite|On-?site|Office)\b/i.exec(text)?.[1]?.toLowerCase();
  // A stated work setup ("Work setup: Hybrid", from the board's own field or the posting's facts) is the employer's
  // setting, like the tag; sentences are only read when the posting states none (issue #172).
  const stated = /^\s*(?:[-*•]\s*)?\*{0,2}(?:work ?(?:setup|setting|arrangement)|workplace(?: type)?|remote type)\*{0,2}\s*:\*{0,2}\s*(.+)$/im.exec(text)?.[1]?.toLowerCase() ?? "";
  const statedMode: PostingWorkSetup["mode"] = /\bhybrid\b/.test(stated) ? "hybrid" : /\bremote\b/.test(stated) ? "remote" : /\b(?:on[- ]?site|in[- ]office|in[- ]person)\b/.test(stated) ? "onsite" : null;
  const tagMode: PostingWorkSetup["mode"] = tag === "remote" ? "remote" : tag === "hybrid" ? "hybrid" : tag ? "onsite" : null;
  // Plain sentences, plus bullets that label the location or work type ("- Location: Remote (US)") or are a short
  // location line ("- Remote in U.S."); perks bullets ("in-office lunches") are left out.
  const candidates = text.split("\n").flatMap((value) => {
    const item = BULLET.exec(value)?.[1];
    if (item === undefined) return clean(value).split(/(?<=[.!?])\s+/);
    const plain = clean(item);
    return /^(?:location|work(?:place)?(?: type| arrangement| model)?|employment type|remote policy|office)\s*:/i.test(plain) || (plain.split(/\s+/).length <= 6 && /^(?:fully |100% )?(?:remote|hybrid|on[- ]?site|in[- ]office|in[- ]person)\b(?! (?:desktop|support|access|monitoring|sensing|control|tools?|sessions?)\b)/i.test(plain)) ? [plain] : [];
  });
  const line = (statedMode === "onsite" && !tagMode ? candidates.find((value) => value.length <= 200 && value.split(/\s+/).length > 6 && EITHER_PLACE.test(value)) : null) ?? candidates.find((value) => !isTag(value) && value.length <= 200 && /\b(remote(?! desktop)|or remotely|hybrid|on[- ]site|onsite|in[- ]office|in[- ]person|days? (?:in|a week|per week))\b/i.test(value) && !/\b(?:benefit|stipend|reimburse)/i.test(value)) ?? null;
  const days = /\b(\d|one|two|three|four|five)\+?\s+days?\s*(?:a|per|each|\/)\s*week\b/i.exec(line ?? "") ?? /\b(\d|one|two|three|four|five)\s+days?\s+(?:in|at)\s+(?:the|our)\s+office\b/i.exec(line ?? "");
  // Some in-person time plus working from home is hybrid ("some in person meetings, but flexibility to work from home").
  const mixed = !!line && /\b(?:work(?:ing)? from home|wfh|work remotely)\b/i.test(line) && /\b(?:in[- ]person|in[- ]office|on[- ]?site)\b/i.test(line) && !/\b(?:fully|100%) remote\b/i.test(line);
  // A board's "Remote" flag loses to a text that plainly puts the job on a site (#829).
  const placed = statedMode === "remote" && !tagMode && PLACED_JOB.test(text) && !REMOTE_JOB.test(text.replace(/^.*work setup.*$/im, ""));
  // With office days named, the choice between a hub and home is hybrid.
  const either = !!line && EITHER_PLACE.test(line);
  const lineMode: PostingWorkSetup["mode"] = !line ? null : either ? (days || /\bdays?\s*\/\s*week\b/i.test(line) ? "hybrid" : "remote") : /\bhybrid\b/i.test(line) || mixed || (days && /\bremote\b/i.test(line)) ? "hybrid" : /\b(?:fully |100% )?remote\b/i.test(line) && !/\bnot remote\b/i.test(line) ? "remote" : /\b(?:on[- ]?site|in[- ]office|in[- ]person)\b/i.test(line) ? days && Number(WORDS[days[1]!.toLowerCase()] ?? days[1]) < 5 ? "hybrid" : "onsite" : null;
  // The board's own tag (#LI-Hybrid) is the employer's setting; a line that disagrees is about something else.
  // …and its "On-site" flag loses to a line that offers remote work beside the office.
  const offered = statedMode === "onsite" && !tagMode && either ? lineMode : null;
  const mode = placed ? "onsite" : offered ?? tagMode ?? statedMode ?? lineMode;
  if (!mode && !line) return null;
  const daysInOffice = days ? Number(WORDS[days[1]!.toLowerCase()] ?? days[1]) : null;
  const label = mode ? mode === "onsite" ? "On-site" : mode[0]!.toUpperCase() + mode.slice(1) : "";
  const setting = placed ? "onsite" : offered ?? tagMode ?? statedMode;
  const detail = line && (!setting || lineMode === setting) ? line.replace(/^(?:location|work setup|work(?:place)?(?: type| arrangement| model)?|remote (?:policy|type))\s*:\s*/i, "") : "";
  return { mode, daysInOffice: daysInOffice !== null && daysInOffice <= 7 ? daysInOffice : null, text: short(detail || label) };
}

// ---- Smaller facts ---------------------------------------------------------------------------------------
// Read whole or not at all: "1.5+", "3 to 5" and "two to four" are never their last number (#701, #707).
const YEAR_NUMBER = "(?:\\d+(?:[.,]\\d)?(?:\\s\\d/\\d)?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen)";
// A word that ends a longer number ("twenty-five", "a hundred and five", "thirteen to fifteen") is not read at all: it
// would show a number the posting doesn't ask for.
const DASH = "\\u2010-\\u2015-";
const LONGER_NUMBER = `\\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|dozen|half)[\\s${DASH}]+(?:(?:and|or|to|a)[\\s${DASH}]+)*`;
const YEAR_COUNT = `(?<!\\d|\\d[.,/]|\\b\\d\\s\\d/|${LONGER_NUMBER})\\b(${YEAR_NUMBER}\\s*(?:(?:\\+\\s*)?(?:[${DASH}]\\s*(?:to\\s*[${DASH}]\\s*)?|(?:to|or)\\s+)${YEAR_NUMBER})?\\s*(?:\\+\\s*)?years?)`;
const YEARS = new RegExp(`${YEAR_COUNT}\\b(?!\\s+(?:old|of age))`, "i");
const YEARS_OF_EXPERIENCE = new RegExp(`${YEAR_COUNT}\\s+(?:of\\s+)?(?:professional\\s+|relevant\\s+)?experience`, "i");
function experienceOf(required: string[], body: string): string | null {
  const found = required.map((item) => YEARS.exec(item)?.[1]).find(Boolean) ?? YEARS_OF_EXPERIENCE.exec(body)?.[1];
  return found?.replace(/\s+/g, " ") ?? null;
}

export function seniorityOf(title: string | null, experience: string | null): PostingRecord["seniority"] {
  const value = (title ?? "").toLowerCase();
  if (/\bintern(ship)?\b/.test(value)) return "intern";
  if (/\b(?:vp|vice president|chief|head of)\b/.test(value)) return "executive";
  if (/\bdirector\b/.test(value)) return "director";
  if (/\bmanager\b/.test(value) && !/\b(?:account|success|product|program|project)\s+manager\b/.test(value)) return "manager";
  if (/\b(?:staff|principal)\b/.test(value)) return "staff";
  if (/\blead\b/.test(value)) return "lead";
  if (/\b(?:senior|sr\.?)\b/.test(value) || /\b(?:iii|iv)\b/.test(value)) return "senior";
  if (/\b(?:junior|jr\.?|entry|graduate|new grad)\b/.test(value) || /\bi\b$/.test(value)) return "junior";
  const years = Number(/\d+/.exec(experience ?? "")?.[0]);
  if (!Number.isFinite(years) || !experience) return null;
  return years >= 7 ? "senior" : years >= 2 ? "mid" : "junior";
}

// "Sponsor" counts only as immigration sponsorship: a duty naming a sponsor (a project's or an investor) is not (#609).
const AUTHORIZATION = /\b(?:visa|work (?:authori[sz]ation|permit)|(?:authori[sz]ation|authori[sz]ed|eligib\w*|right|entitled|permitted) to (?:legally |lawfully )?work|arbeitserlaubnis|permis de travail|autorisation de travail|permiso de trabajo|(?:without|employer) sponsorship|citizen(?:ship)?|security clearance|clearance|green card|permanent resident|(?:immigration|employment|work|no) sponsorship|sponsorship (?:is |will )?(?:not )?(?:be )?(?:available|offered|provided)|(?:offer|provide|require|need)s? (?:\w+ ){0,2}sponsorship|(?:not|cannot|can't|unable to|able to|can|will|do|does) (?:not )?sponsor(?!\w* (?:the|a|an|our|this) )(?:ship)?|sponsor(?:ship)? (?:for )?(?:work )?visas?)\b/i;
const TRAVEL = /\btravel\b/i;
const NOT_TOOLS = new Set(["US", "USA", "UK", "EU", "EEO", "OTE", "PTO", "HR", "CEO", "CTO", "CFO", "COO", "VP", "II", "III", "IV", "LLC", "INC", "NYC", "SF", "LA", "AM", "PM", "ID", "OK", "TBD", "FAQ", "MS", "BS", "BA", "MBA", "PHD", "GPA", "ADA", "B2B", "B2C", "KPI", "KPIs", "ROI", "AE", "SME", "SOP", "POC",
  // Job titles, sales measures, and licences or certificates: none is a tool (#596).
  "SDR", "BDR", "CSM", "ARR", "MRR", "ACV", "TCV", "CPA", "CFA", "MBA", "PMP", "RN", "LPN", "CNA", "BLS", "ACLS", "CDD", "CDI", "PALS", "CDL"]);
/** A capitalized word right before one of these is part of a title or a programme name ("Float Pool", "Member Services Representative"). */
const TITLE_END = /^(?:coordinator|representative|specialist|associate|assistant|manager|director|nurse|receptionist|pool|program|programme)s?$/i;
const STATE_WORDS = new Set(Object.keys(US_STATES).flatMap((name) => name.toLowerCase().split(" ")));

const TWO_LETTER_SKILLS = new Set(["AI", "ML", "UI", "UX", "QA", "CI", "CD", "BI", "AR", "VR", "R"]);
/** Tool-shaped names (acronyms, CamelCase, letters with digits) in the rated requirements, with the IDs that name them. */
function toolsOf(requirements: PostingRecord["requirements"], company: string | null, language: ReturnType<typeof languageOf>): PostingRecord["tools"] {
  const tools = new Map<string, Set<string>>();
  const companyWords = new Set((company ?? "").toLowerCase().split(/\s+/));
  for (const requirement of requirements) {
    // Sentence starts are capitalized anyway, so a plain capitalized word counts only mid-sentence.
    const words = requirement.text.split(/[\s,;()/]+/);
    words.forEach((raw, index) => {
      const word = raw.replace(/^[^A-Za-z0-9.#]+|[^A-Za-z0-9+#]+$/g, "");
      // Two capital letters are mostly states, titles, or abbreviations (CA, AE, PR); keep the known skill ones.
      // "500K" is an amount.
      if (word.length < 2 || NOT_TOOLS.has(word) || /^\d[\d,.]*[KMB]\+?$/i.test(word) || (/^[A-Z]{2}$/.test(word) && !TWO_LETTER_SKILLS.has(word))) return;
      const shaped = /^(?=[A-Z0-9]*[A-Z])[A-Z0-9]{2,}s?$/.test(word) || /[a-z][A-Z]/.test(word) || (/\d/.test(word) && /[A-Za-z]/.test(word) && !/^\d+\+?(?:years?|yrs?)$/i.test(word));
      const sentenceStart = index === 0 || /[.!?:]$/.test(words[index - 1] ?? "");
      const named = !sentenceStart && /^[A-Z][a-z]+(?:\.js)?$/.test(word) && !COMMON_CAPITALIZED.has(word.toLowerCase()) && !/(?:tion|sion|ship|ment|ness|ity|ing|ist|ance|ence)$/.test(word) && !companyWords.has(word.toLowerCase())
        && !STATE_WORDS.has(word.toLowerCase()) && !(/^[A-Z]/.test(words[index + 1] ?? "") && TITLE_END.test((words[index + 1] ?? "").replace(/[^A-Za-z]+$/, "")));
      // German writes every noun with a capital: there only a name on the list of well-known tools counts.
      if (!shaped && !(language === "de" ? KNOWN_TOOLS.has(word.toLowerCase()) : named && !(language !== "en" && PRONOUNS.has(word.toLowerCase())))) return;
      // "B2-Niveau", "35H", "24/7": a language level or a number of hours. The employer's own name is no tool either.
      if (/^[ABC][12](?:$|-)|^\d+h$/i.test(word) || companyWords.has(word.toLowerCase())) return;
      const name = /^[A-Z0-9]{2,}s$/.test(word) ? word.slice(0, -1) : word;
      if (NOT_TOOLS.has(name)) return;
      if (!tools.has(name)) tools.set(name, new Set());
      tools.get(name)!.add(requirement.id);
    });
  }
  return [...tools].map(([name, ids]) => ({ name, requirementIds: [...ids] }));
}

const PRONOUNS = new Set(["vous", "nous", "tu", "usted", "ustedes"]);
const KNOWN_TOOLS = new Set("excel word outlook powerpoint access teams office windows linux salesforce jira confluence python java figma photoshop indesign illustrator autocad revit solidworks datev lexware navision dynamics oracle tableau docker kubernetes typo wordpress shopify slack zendesk asana miro google adobe microsoft".split(" "));
/** Capitalized words in requirements that are job vocabulary, places, or degrees, not tools or skills. */
const COMMON_CAPITALIZED = new Set(("customer customers success sales product engineering engineer engineers support solutions solution technical account accounts manager management marketing operations team teams "
  + "bachelor bachelors master masters degree degrees computer science english spanish french german business information systems enterprise mid market commercial government public sector federal "
  + "americas america north south east west united states us usa europe european canada california york francisco san city remote hybrid onsite office "
  + "senior junior lead staff principal director partner partners services service cloud data security platform platforms the a an and or of in with for to our your you we "
  + "monday friday january december experience ability strong excellent proven required preferred plus including such "
  + "software development developer developers code implementation analytics architect architects architecture executive executives design designs workspace collaboration agent agents "
  + "optimization managers delivery finance financial professional professionals onboarding health healthcare forward deployed documentation integration integrations testing field "
  + "consultant consultants engagement associate associates consulting fluency skills communication communications client clients execution strategy strategic program project projects "
  + "process processes problem problems framework frameworks library libraries analyst analysts frontend backend fullstack specialist "
  + "generative technology technologies tools tooling systems system modern new series agentic risk legal email "
  + "float flex member members practice coordinator patient patients guest guests front desk clinic center centre night weekend unit nursing receptionist representative pool growth revenue leadership knowledge expertise certification certifications certified fundamentals advanced intermediate basic level tier").split(/\s+/));

/** The board a posting link comes from (src/shared/boards.ts owns detection); other sites are "other". */
function postingBoard(url: string | null): PostingRecord["board"] {
  const id = boardOf(url);
  if (id === null) return null;
  return (POSTING_BOARDS as readonly string[]).includes(id) ? id as PostingRecord["board"] : "other";
}

export const postingHash = (text: string) => createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex");

/** Reads a posting into the record. Pure: the same text always gives the same record. */
/** A labeled fact line ("Employment type: Full time", "**Job ID:** R123"), the value only. */
function labeled(body: string, label: RegExp): string | null {
  for (const raw of body.split("\n")) {
    const line = raw.replace(/\*\*/g, "").replace(/^\s*[-*•]\s*/, "").trim();
    const match = line.match(new RegExp(`^(?:${label.source})\\s*:\\s*(.+)$`, "i"));
    if (match) return match[1]!.trim();
  }
  return null;
}

/** Notices a page prints among its text: visas, a state's rules for applicants, who a line is for. */
const NOTICE = /\bvisa sponsorship\b|^this (?:role|position|job) is (?:a )?(?:fully )?(?:hybrid|remote|on-?site)\b|\bnotifications? for applicants\b|^[^.]{3,60}\bcandidates:|^experience (?:&|and) qualifications\b/i;

/** Statements about fairness, personal data and how to apply: never what the job is. */
const STATEMENT = /\b(?:regardless of|irrespective of|without regard to|equal(?:ity)? (?:opportunit|and diversity)\w*|all (?:applications|applicants|backgrounds)|we (?:are|(?:'|’)re) committed to (?:an? )?(?:divers|inclus|equal|building an? (?:divers|inclus)|creating an? (?:divers|inclus)|board|workforce)\w*|(?:fostering|creating|building) an? (?:inclusive|diverse)|process(?:es|ing)? (?:your|personal) (?:personal )?(?:data|information)|(?:personal|personenbezogene) (?:data|information|daten)|collect personal|donn[ée]es (?:personnelles|pour g[ée]rer)|datos personales|(?:sus|tus) datos|(?:ihre|deine) (?:daten|bewerbung)|(?:votre|ta) candidature|(?:su|tu) candidatura)\b/iu;

/** A line that speaks of the job itself, wherever it stands: "We're looking for an analyst…", "This role…", "As a clerk, you…". */
const ROLE_LINE = /\b(?:looking for|seeking|hiring|searching for|recruiting|in search of) (?:an?|our|another|new|experienced|talented|passionate|motivated)\b|\b(?:this|the) (?:role|position|job)\b|^as (?:an?|our|part of)\b.*\byou\b|\bis responsible for\b|\byou(?:'|’)?(?:ll| will) (?:be|work|help|join|support|lead)\b|\b(?:vous|tu) (?:rejoindr|participer|intégrer|ser)\p{L}+|\ben tant que\b|\bals\b[^.]{3,60}\b(?:sie|du)\b|\bnous recrutons\b|\bcomo\b[^.]{3,40}\b(?:ser[áa]s|tendr[áa]s)\b|\b(?:apoyarás|tendrás|te unirás|serás)\b|\b(?:wirst du|du wirst|unterstützt du)\b|\b(?:wir suchen|suchen wir|nous recherchons|buscamos)\b/iu;

/** A line describing the company itself ("Northwind is the platform for…", "The same principles … our team"), not the role. */
function aboutCompany(line: string, company: string | null): boolean {
  // "Northwind is looking to hire…" is about the role.
  if (/\b(?:is|are) (?:looking|hiring|seeking)\b/i.test(line.slice(0, 80))) return false;
  if (company && line.toLowerCase().startsWith(`${company.toLowerCase()} `) && /^\S+(?:\s+\S+){0,3}?\s+(?:is|was|enables|helps|builds|makes|provides|powers)\b/i.test(line)) return true;
  return /^(?:about (?!(?:the|this|your) (?:role|job|position|team))|the same principles|our (?:mission|values|culture)|we(?:'|’)re (?:proud|a (?:global|remote))|founded in)\b/i.test(line);
}

const isListed = (kind: SectionKind | undefined) => !!kind && GROUPS.has(kind);

export function buildPostingRecord(posting: string): PostingRecord {
  const body = postingBody(posting);
  const metadata = parseJobDescriptionMetadata(posting);
  const all = sections(body);
  const lists = postingLists(posting);
  const required = lists.required;
  const responsibilities = lists.duties.map(clean);
  const requirements = jobRequirements(posting).map((item) => ({ ...item, text: clean(item.text) }));
  // One normal form per field (src/shared/posting-fields.ts), whatever the source.
  const companyName = normalCompany(metadata.company);
  const companySection = all.find((section) => section.kind === "company")?.prose.find((line) => line.length > 40) ?? null;
  const companyPara = companySection ?? body.split("\n").filter((line) => !META_LINE.test(line.trim()) && !BULLET.test(line)).map(clean).find((line) => line.length > 60 && !/\b(?:opportunity|role|position|candidate)\b/i.test(line.slice(0, 80)) && !/^(?:as an? |you\b|in this role)|\b(?:is|are) (?:seeking|looking|hiring)\b/i.test(line)
    && !/\b(?:committed to|equal opportunity|inclusive|accommodations?|diversity|recruitment process|apply)\b/i.test(line)
    && ((companyName && line.toLowerCase().includes(companyName.toLowerCase())) || /^(?:we|our)\b|\b(?:we are|we're|we build|we help)\b/i.test(line))) ?? null;
  // The role overview: prose under role headings (or before any heading), without the company paragraph.
  const overview = (line: string) => line.length > 60 && !LEGAL.test(line.slice(0, 120)) && !PROCESS_LINE.test(line.toLowerCase()) && !NOTICE.test(line) && !STATEMENT.test(line);
  const rolePara = all.filter((section) => section.kind === "role").flatMap((section) => section.prose)
    .filter((line) => overview(line) && line !== companyPara && !(companyName && line.toLowerCase().startsWith(`at ${companyName.toLowerCase()}`)) && !aboutCompany(line, companyName));
  // No role section: the lines that speak of the role, wherever they stand ("About Acme", "Who we are"), then the
  // paragraphs of the company's own section (#829).
  if (!rolePara.length) {
    const prose = all.filter((section) => ["role", "company", "other", "requirements", "responsibilities"].includes(section.kind)).flatMap((section) => section.prose.map((line) => ({ line, kind: section.kind }))).filter(({ line }) => overview(line) && !responsibilities.includes(line) && !required.includes(line));
    const titleWords = (normalTitle(metadata.title, companyName) ?? "").toLowerCase().split(/[^\p{L}]+/u).filter((word) => word.length > 3).slice(0, 3);
    const ofRole = prose.filter(({ line }) => ROLE_LINE.test(line) || (titleWords.length > 1 && titleWords.every((word) => line.toLowerCase().includes(word))));
    rolePara.push(...(ofRole.length ? ofRole : prose.filter(({ line, kind }) => (kind === "company" || kind === "role") && line !== companyPara)).map(({ line }) => line));
  }
  const lines = body.split("\n").map((line) => clean(line.replace(BULLET, "$1"))).filter(Boolean);
  const experience = experienceOf(required, body);
  const record: PostingRecord = {
    schemaVersion: POSTING_SCHEMA_VERSION,
    parserVersion: POSTING_PARSER_VERSION,
    sourceHash: postingHash(posting),
    title: normalTitle(metadata.title, companyName),
    company: companyName,
    location: normalLocation(metadata.location),
    url: metadata.url,
    board: postingBoard(metadata.url),
    summary: rolePara.slice(0, 3).map(short),
    companyLine: companyPara ? firstSentence(companyPara) : null,
    requirements,
    requiredItems: required.map(clean),
    unratedItems: unratedRequired(posting).map(clean),
    responsibilities,
    // Preferred sections, and what a must-have line names as a plus (#796, #829).
    preferred: lists.preferred.map(short),
    benefits: all.filter((section) => section.kind === "benefits" && !isListed(lists.kinds.get(section.heading))).flatMap((section) => section.items).map(short),
    pay: parsePay(body, metadata.location),
    // A setup stated only under a location heading ("LOCATION" / "- Hybrid: 3 days in the office…", #528).
    workSetup: parseWorkSetup(body) ?? parseWorkSetup(`Location: ${locationHeadingLine(posting) ?? ""}`),
    travel: lines.find((line) => TRAVEL.test(line) && line.length <= 200 && !/\b(?:stipend|reimburse|benefit)/i.test(line)) ?? null,
    experience,
    seniority: seniorityOf(metadata.title, experience),
    employmentType: normalEmploymentType(labeled(posting, /employment type|job type|time type|type/) ?? lines.find((line) => line.length <= 120 && /\b(?:full[- ]time|part[- ]time|internship|contract role|contract position)\b/i.test(line)) ?? metadata.title),
    postedAt: normalPostedDate(labeled(posting, /posted(?: on)?|date posted|posting date/)),
    jobId: labeled(posting, /job id|requisition id|req(?:uisition)? ?(?:id|#|number)|job number/)?.slice(0, 40) ?? null,
    workAuthorization: lines.find((line) => AUTHORIZATION.test(line) && line.length <= 300 && !LEGAL.test(line.slice(0, 60))) ?? null,
    tools: toolsOf(requirements, companyName, languageOf(body)),
    // A section whose heading says nothing takes the kind its lines gave it.
    sections: readingSections(posting).map((section) => (section.kind === "other" || (section.kind === "benefits" && isListed(lists.kinds.get(section.heading)))) && lists.kinds.has(section.heading) ? { ...section, kind: lists.kinds.get(section.heading)! } : section),
    missing: [],
  };
  record.missing = POSTING_EXPECTED_FIELDS.filter((field) => {
    const value = record[field];
    return value === null || (Array.isArray(value) && value.length === 0);
  });
  return postingRecordSchema.parse(record);
}

const memo = new Map<string, PostingRecord>();
const MEMO_LIMIT = 400;
/** The record for a posting text, built once per distinct text. */
export function postingRecordFor(posting: string): PostingRecord {
  const key = postingHash(posting);
  const cached = memo.get(key);
  if (cached) return cached;
  const record = buildPostingRecord(posting);
  if (memo.size >= MEMO_LIMIT) memo.delete(memo.keys().next().value!);
  memo.set(key, record);
  return record;
}

/**
 * The job's posting record: `.sensei/posting.json` when it matches the posting and the current parser, otherwise
 * rebuilt and saved. Null when the job has no posting.
 */
export async function readPostingRecord(jobPath: string): Promise<PostingRecord | null> {
  const posting = await readFile(join(jobPath, "original_jd.md"), "utf8").catch(() => readFile(join(jobPath, "original_jd.txt"), "utf8")).catch(() => "");
  if (!posting.trim()) return null;
  const hash = postingHash(posting);
  const saved = postingRecordSchema.safeParse(await readJson<unknown>(join(jobPath, POSTING_RECORD_FILE)));
  if (saved.success && saved.data.sourceHash === hash && saved.data.parserVersion === POSTING_PARSER_VERSION) return saved.data;
  const record = postingRecordFor(posting);
  await writePostingRecord(jobPath, record).catch(() => undefined);
  return record;
}

export async function writePostingRecord(jobPath: string, record: PostingRecord): Promise<void> {
  await writeJsonAtomic(join(jobPath, POSTING_RECORD_FILE), record);
}
