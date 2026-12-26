/**
 * The languages a candidate speaks, on the skills lines of a resume (#738). They are personal facts, so the base
 * resume's words stand: a draft can't add one or raise its level. They are told from every other skill by what a line
 * holds, never by its label, because "Languages: Python, SQL" is a list of skills like any other.
 */
import type { CanonicalResumeBaseline } from "../src/shared/schemas";
import { joinSkills, splitSkills } from "./skills-line";

/** Names people write that the standard list gives under another name. */
const OTHER_NAMES = ["Mandarin", "Mandarin Chinese", "Hokkien", "Taiwanese", "Farsi", "Tagalog", "Bengali", "Castilian", "Gaelic", "Panjabi", "Kiswahili", "Twi", "Haitian", "Sign Language", "ASL", "British Sign Language", "BSL"];
/** Varieties with a name of their own ("Brazilian Portuguese", "Flemish"). */
const VARIETIES = ["pt-BR", "pt-PT", "es-MX", "es-ES", "es-419", "fr-CA", "fr-CH", "en-US", "en-GB", "en-AU", "en-CA", "de-AT", "de-CH", "nl-BE", "zh-Hans", "zh-Hant"];

const key = (text: string) => text.replace(/[*_`]/g, "").toLowerCase().replace(/[’ʼ']/g, "'").replace(/\s+/g, " ").trim();

let known: Map<string, "common" | "rare"> | null = null;
/**
 * Every natural language by its English name, from the runtime's own list. `common` has a two-letter code; the hundreds
 * of `rare` ones hold false friends ("Mongo" is spoken in Congo), so on their own they don't make a line a spoken one.
 */
function languageNames(): Map<string, "common" | "rare"> {
  if (known) return known;
  known = new Map();
  const names = new Intl.DisplayNames("en", { type: "language", fallback: "none" });
  const letters = [..."abcdefghijklmnopqrstuvwxyz"];
  const pairs = letters.flatMap((a) => letters.map((b) => a + b));
  const add = (codes: string[], kind: "common" | "rare") => codes.forEach((code) => { const name = names.of(code); if (name && !known!.has(key(name))) known!.set(key(name), kind); });
  add([...pairs, ...VARIETIES], "common");
  OTHER_NAMES.forEach((name) => known!.set(key(name), "common"));
  add(["yue", "fil", "haw", "ase"], "common");
  add(pairs.flatMap((pair) => letters.map((letter) => pair + letter)), "rare");
  return known;
}

/** How well a language is spoken; the first that fits counts. Only used to see that a draft doesn't claim more than the base resume. */
const LEVELS: Array<[RegExp, number]> = [
  [/\b(?:near|semi)\b|\bc[12]\b|\bfluen|\bfull\b/, 4],
  [/\b(?:native|bilingual|mother|first)\b/, 5],
  [/\b(?:a1|a2|basic|beginner|elementary|novice|some)\b/, 1],
  [/\b(?:b1|intermediate|conversational|limited)\b/, 2],
  [/\b(?:b2|advanced|proficien\w*|professional|business|working)\b/, 3],
];
const level = (text: string) => LEVELS.find(([pattern]) => pattern.test(text))?.[1] ?? 0;
/** Words that may stand beside a language's name without making it something else. */
const BESIDE = /\b(?:a1|a2|b1|b2|c1|c2|basic|beginner|elementary|novice|some|intermediate|conversational|limited|working|advanced|proficien\w*|professional|business|fluen\w*|full|near|semi|native|bilingual|mother|first|second|heritage|tongue|speaker|language|level|knowledge|in|read|write|speak|reading|writing|speaking|spoken|written|verbal|oral|comprehension|and|or|both)\b/g;

type Spoken = { names: string[]; level: number; /** Told by a common name or a stated level, so not a false friend. */ sure: boolean };

/** One item as spoken languages ("French (Native)", "English & Spanish, fluent"), or null when it is anything else. */
export function spokenItem(item: string): Spoken | null {
  const text = key(item);
  // "Spanish (DELE B2)", "French: native", "German – B1": what follows the name can only describe it.
  const names: string[] = [];
  let sure = false;
  let rest = text.replace(/\([^)]*\)|\s*[:–—]\s.*$|\s-\s.*$/g, " ").replace(/[^\p{L}\p{N}'+#.]+/gu, " ").replace(/\.(?=\s|$)/g, "").trim();
  const words = rest.split(" ");
  const left: string[] = [];
  for (let at = 0; at < words.length;) {
    let size = Math.min(4, words.length - at);
    while (size && !languageNames().has(words.slice(at, at + size).join(" "))) size -= 1;
    if (!size) { left.push(words[at]!); at += 1; continue; }
    const name = words.slice(at, at + size).join(" ");
    names.push(name);
    if (languageNames().get(name) === "common") sure = true;
    at += size;
  }
  rest = left.join(" ").replace(BESIDE, " ").trim();
  if (!names.length || rest) return null;
  const rank = level(text);
  return { names, level: rank, sure: sure || rank > 0 };
}

type Item = { text: string; spoken: Spoken | null };
/** A line's items, each spoken or not. One that joins both ("Python and Spanish") is taken apart. */
function itemsOf(skills: string[]): Item[] {
  const items = skills.flatMap((text): Item[] => {
    const spoken = spokenItem(text);
    if (spoken) return [{ text, spoken }];
    const parts = text.split(/\s+(?:and|&)\s+(?![^()]*\))|\s*\/\s*(?![^()]*\))/).map((part) => ({ text: part, spoken: spokenItem(part) }));
    return parts.some((part) => part.spoken?.sure) ? parts : [{ text, spoken: null }];
  });
  // Rare names alone are languages only when nothing on the line says otherwise.
  const others = items.some((item) => !item.spoken);
  return items.map((item) => item.spoken && !item.spoken.sure && others ? { ...item, spoken: null } : item);
}

const labelOf = (line: string) => key(splitSkills(line).start).replace(/^[-+]\s*/, "").replace(/\s*:$/, "").trim();
const isLanguagesLine = (line: string) => labelOf(line) === "languages";
/** Whether a line speaks of languages at all: "Cuisines: French, Italian" names two and means food. */
const aboutLanguages = (line: string) => { const label = labelOf(line); return !label || /\b(?:languages?|spoken|bilingual|multilingual)\b/.test(label); };
/** A line's items; a language counts on a line about languages, elsewhere only with a level ("English (Native)"). */
const lineItems = (line: string): Item[] => {
  const items = itemsOf(splitSkills(line).skills);
  return aboutLanguages(line) ? items : items.map((item) => item.spoken?.level ? item : { ...item, spoken: null });
};
/** A line that lists nothing but spoken languages. */
const isSpokenLine = (line: string) => { const items = lineItems(line); return items.length > 0 && items.every((item) => item.spoken); };

/** The items a line lists. "Portuguese: fluent" is a language with its level, not a label with a skill. */
const skillsOf = (line: string) => { const whole = line.replace(/^\s*[-*+]\s+/, ""); return spokenItem(whole) ? [whole] : splitSkills(line).skills; };

/** Each language the base resume names anywhere outside the jobs, with the highest level it gives. */
function baseLanguages(baseline: CanonicalResumeBaseline): Map<string, number> {
  const levels = new Map<string, number>();
  const lines = [...baseline.originalSkillsLines, ...baseline.educationLines ?? [], ...(baseline.extraSections ?? []).flatMap((section) => section.lines), ...baseline.originalSummaryLines ?? [], ...baseline.headerLines ?? []];
  for (const line of lines) for (const { spoken } of itemsOf(skillsOf(line))) {
    for (const name of spoken?.names ?? []) levels.set(name, Math.max(levels.get(name) ?? 0, spoken!.level));
  }
  return levels;
}

export type SkillsLine = { text: string; /** Where it stands in the draft; null for the base resume's own line. */ from: number | null };

/**
 * The skills lines a resume gets: the draft's, with the base resume's spoken languages as the base writes them.
 * `leftOut` names every language of the draft that the resume then doesn't say, or says at a lower level.
 */
export function withBaseLanguages(baseline: CanonicalResumeBaseline, drafted: string[]): { lines: SkillsLine[]; leftOut: string[] } {
  const base = baseLanguages(baseline);
  const more = (spoken: Spoken) => spoken.names.some((name) => !base.has(name) || spoken.level > base.get(name)!);
  const leftOut: string[] = [];
  // The base resume's own words for them: whole lines, and the spoken ones on a "Languages:" line with other skills.
  const own = baseline.originalSkillsLines.filter(isSpokenLine);
  const mixed = baseline.originalSkillsLines.find((line) => isLanguagesLine(line) && !isSpokenLine(line) && lineItems(line).some((item) => item.spoken));
  const ownItems = mixed ? lineItems(mixed).filter((item) => item.spoken).map((item) => item.text) : [];
  // What the resume says in the base resume's words whatever the draft does: those are never drafted a second time.
  const stated = new Set([...own, ...ownItems, ...baseline.educationLines ?? [], ...(baseline.extraSections ?? []).flatMap((section) => section.lines), ...baseline.headerLines ?? []]
    .flatMap((line) => itemsOf(skillsOf(line))).flatMap((item) => item.spoken?.names ?? []));
  const placed = new Set<string>();
  const lines = drafted.flatMap((text, from): SkillsLine[] => {
    const items = lineItems(text);
    // Already in the base resume's words, so running this twice changes nothing.
    if (mixed && isLanguagesLine(text) && !placed.has(mixed) && items.some((item) => !item.spoken) && items.filter((item) => item.spoken).map((item) => key(item.text)).join() === ownItems.map(key).join()) { placed.add(mixed); return [{ text, from }]; }
    if (!items.some((item) => item.spoken)) return [{ text, from }];
    const ownLine = own.find((line) => labelOf(line) === labelOf(text));
    const languages = isLanguagesLine(text) || Boolean(ownLine);
    // On a line with another label only a claim the base resume doesn't make goes; the rest stays as drafted.
    const kept = items.filter(({ text: item, spoken }) => {
      if (!spoken) return true;
      const claims = more(spoken);
      if (claims) leftOut.push(item);
      return !claims && !languages && !spoken.names.every((name) => stated.has(name));
    }).map((item) => item.text);
    if (isLanguagesLine(text) && mixed && !placed.has(mixed) && kept.length) { kept.push(...ownItems); placed.add(mixed); }
    if (kept.length) {
      const same = kept.length === items.length && items.every((item, at) => item.text === kept[at]);
      return [{ text: same ? text : joinSkills({ ...splitSkills(text), skills: kept }), from }];
    }
    // "Languages:" closes the skills, as it always has; a line the base resume calls something else keeps its place.
    if (!ownLine || isLanguagesLine(ownLine) || placed.has(ownLine)) return [];
    placed.add(ownLine);
    return [{ text: ownLine, from: null }];
  });
  const missing = own.filter((line) => !placed.has(line));
  if (mixed && !placed.has(mixed)) missing.push(joinSkills({ ...splitSkills(mixed), skills: ownItems }));
  return { lines: [...lines, ...missing.map((text) => ({ text, from: null }))], leftOut };
}
