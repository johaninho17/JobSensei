// The phone, email and place in a resume's header (#705): finding each one, and putting a detail the user changed in
// Settings in its place. Only that detail changes; the order, separators, bold and links stay the resume's own. What
// can't be told for certain is left alone, never guessed.
import { US_STATES } from "../src/shared/posting-fields";
import { resumeSections } from "./resume-sections";
import type { ContactKind } from "../src/shared/schemas";

export const CONTACT_KINDS: ContactKind[] = ["phone", "email", "location"];
/** `to`: what the user saved. `was`: what it replaces, in Settings and as the resume writes it. */
export type ContactChange = { to: string; was: string[] };
export type ContactChanges = Partial<Record<ContactKind, ContactChange>>;

type Hit = { line: number; start: number; end: number; text: string; /** Certainly a detail of this kind, whatever Settings said before. */ sure: boolean };

const EMAIL = /(?<![\p{L}\p{N}._%+\\@-])[\p{L}\p{N}._%+\\-]+@[\p{L}\p{N}.\\-]+\.\p{L}{2,}(?![\p{L}\p{N}_@-])/gu;
// "https://…", "www.…", "github.com/alex": nothing inside a web address is a detail. A mailto: or tel: link is not one.
const WEB = /(?:https?:\/\/|www\.)[^\s|)\]>]*|(?<![@\p{L}\p{N}.-])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}\/[^\s|)\]>,;]*/giu;
const PHONE = /\\?\+?\\?\(?\d(?:[^\S\t]|[\d().\\–-]){5,}\d/g;
const EXTENSION = /^\s*(?:ext\.?|x)\s*\d+/i;
const unescaped = (text: string) => text.replaceAll("\\", "").replace(/\s+/g, " ").trim();
const digits = (text: string) => unescaped(text).replace(/(?:ext\.?|x)\s*\d+$/i, "").replace(/\D/g, "");

/** The same detail, however it is spaced or written: phones by their digits, emails and places in any case. */
export function sameDetail(kind: ContactKind, a: string, b: string): boolean {
  if (kind !== "phone") return unescaped(a).replace(/\s/g, "").toLowerCase() === unescaped(b).replace(/\s/g, "").toLowerCase();
  const [first, second] = [digits(a), digits(b)];
  if (first === second) return first !== "" || unescaped(a) === unescaped(b);
  // With and without the country code is one number; two different country codes are not.
  if (unescaped(a).startsWith("+") && unescaped(b).startsWith("+")) return false;
  const [long, short] = [first, second].map((value) => value.replace(/^0+/, "")).sort((x, y) => y.length - x.length) as [string, string];
  return short.length >= 9 && long.endsWith(short);
}

const SEPARATOR = /[|•·●▪■◆∙⋅◦;,/<>[\]\t]|\s[–—-]\s|\s{2,}/;
const OWN_LABEL = {
  phone: /^(?:(?:cell|mobile|home|work)\s+)?(?:(?:tele)?phone|tel|mobile|cell|ph)(?:\s+(?:no|number))?[\s.:()-]*$|^[mpct]\s*[.:)][\s.:()-]*$/i,
  email: /^(?:e-?mail(?:\s+address)?|e|mail)[\s.:()-]*$/i,
};
const BARE_LETTER = /^[mpct]$/i;
/** "NPI, 123…", "License No. - 123…": a label that ends before a separator still names what follows. */
const OTHER_LABEL = /(?:[:#]|\b(?:fax|facsimile|pager|no|nos|num|number|id|npi|nmls|licen[cs]e|certificate|certification|registration|member|account|pin)\.?)$/i;
const FAX_BEFORE = /(?:\b(?:fax|facsimile)(?:\s*(?:no\.?|number|#))?|(?<![\p{L}\p{N}])f\s*[.:)])[\s.:()|,–—-]*$/iu;
const FAX_AFTER = /^\s*(?:[([]\s*(?:fax|f)\s*[)\]]|fax\b(?!\s*[.:]?\s*[\d(+]))/i;

/** What a header says a number or an email is: its own label, none, or other words. */
function labelOf(kind: "phone" | "email", before: string): "own" | "none" | "other" {
  if (/(?:tel|mailto):$/i.test(before)) return "own";
  const parts = before.split(SEPARATOR).map((part) => part.replace(/^[\s(]+|[\s(]+$/g, ""));
  const last = parts.at(-1)!;
  if (OWN_LABEL[kind].test(last)) return "own";
  if (last) return BARE_LETTER.test(last) ? "none" : "other";
  return OTHER_LABEL.test(parts.filter(Boolean).at(-1) ?? "") ? "other" : "none";
}
/** The text before a place in a line without marks; for the first thing on a line, with the line above ("Fax:" on its own line). */
function textBefore(lines: string[], line: number, start: number): string {
  const own = lines[line]!.slice(0, start).replace(/[*_`\\]/g, "");
  const above = /[\p{L}\p{N}]/u.test(own) ? undefined : lines.slice(0, line).filter((text) => text.trim()).at(-1);
  // A line with a number of its own ("555-010-0100 (fax)") is not a label for the next.
  return above === undefined || /\d/.test(above) ? own : `${above.replace(/[*_`\\]/g, "").trim()}, ${own}`;
}
const inside = (spans: Array<{ start: number; end: number }>, start: number, end: number) => spans.some((span) => start < span.end && end > span.start);
const webAddresses = (line: string) => [...line.matchAll(WEB)].map((match) => ({ start: match.index, end: match.index + match[0].length }));

/** "+1 555 010 0100", "(555) 010-0100", "555-010-0100", "555.010.0100": written as only a phone is. */
const writtenAsPhone = (text: string) => /^\+[\d\s().–-]+$/.test(text) ? digits(text).length >= 8
  : /^(?:1[\s.-]?)?(?:\(\d{3}\)[\s.-]?\d{3}[\s.–-]\d{4}|\d{3}([.–-])\d{3}\1\d{4})$/.test(text);
const isDate = (text: string) => /^(?:19|20)\d{2}\s*[.–-]\s*(?:19|20)\d{2}$/.test(text) || /^\d{1,2}[.–-]\d{1,2}[.–-](?:19|20)\d{2}$/.test(text) || /^(?:19|20)\d{2}[.–-]\d{1,2}[.–-]\d{1,2}$/.test(text);

function phones(lines: string[], number: number): Hit[] {
  const line = lines[number]!;
  const web = webAddresses(line);
  return [...line.matchAll(PHONE)].flatMap((match) => {
    let start = match.index;
    let text = match[0];
    // "TX 78701 555-010-0100": the zip code is part of the address.
    const zip = /^\d{5}(?:-\d{4})?\s+/.exec(text);
    if (zip && digits(text.slice(zip[0].length)).length >= 10) { start += zip[0].length; text = text.slice(zip[0].length); }
    // "(555-010-0100)": a bracket around the number is not part of it.
    const bracket = text.includes(")") ? null : /^\\?\(/.exec(text);
    if (bracket) { start += bracket[0].length; text = text.slice(bracket[0].length); }
    if (text.split("(").length !== text.split(")").length) return [];
    const plain = unescaped(text);
    text += EXTENSION.exec(line.slice(start + text.length))?.[0] ?? "";
    const end = start + text.length;
    const count = digits(text).length;
    const inAddress = /[\p{L}\p{N}/@.=%-]$/u.test(line.slice(0, start)) || /^[\p{L}\p{N}/@]/u.test(line.slice(end)) || inside(web, start, end);
    if (count < 7 || count > 15 || inAddress || isDate(plain) || /^\d{5}-\d{4}$/.test(plain)) return [];
    const before = textBefore(lines, number, start);
    if (FAX_BEFORE.test(before) || FAX_AFTER.test(line.slice(end))) return [];
    const label = labelOf("phone", before);
    return [{ line: number, start, end, text, sure: label === "own" || (label === "none" && writtenAsPhone(plain)) }];
  });
}

function emails(lines: string[], number: number): Hit[] {
  const line = lines[number]!;
  const web = webAddresses(line);
  return [...line.matchAll(EMAIL)].map((match) => ({ start: match.index, end: match.index + match[0].length, text: match[0] }))
    .filter(({ start, end }) => !inside(web, start, end))
    .map((hit) => {
      const before = textBefore(lines, number, hit.start);
      // "Reference: lee@example.com" is someone else's.
      return { ...hit, line: number, sure: labelOf("email", before) !== "other" || !/[:#]\s*$/.test(before) };
    });
}

const MARKS = /\*+|__|`|^#+\s|\]\([^)]*\)|\[|<[^>]*>|(?:https?:\/\/|www\.)\S+|\t|[^\S\t]{2,}|[|•·●▪■◆∙⋅◦;/]|\s[–—-]\s/g;

/** The parts of a line between its separators, marks, phones and emails. */
function places(lines: string[], number: number): Hit[] {
  const line = lines[number]!;
  const cuts = [...webAddresses(line), ...[...line.matchAll(MARKS)].map((match) => ({ start: match.index, end: match.index + match[0].length })), ...phones(lines, number), ...emails(lines, number)]
    .sort((a, b) => a.start - b.start);
  const parts: Hit[] = [];
  let from = 0;
  for (const cut of [...cuts, { start: line.length, end: line.length }]) {
    if (cut.start > from) {
      const raw = line.slice(from, cut.start);
      const lead = /^(?:[\s,:()\\-]|(?:address|location|based in)\b)*/i.exec(raw)![0].length;
      const text = raw.slice(lead).replace(/[\s,:()\\-]+$/, "");
      if (text) parts.push({ line: number, start: from + lead, end: from + lead + text.length, text, sure: false });
    }
    from = Math.max(from, cut.end);
  }
  // The first thing on a resume is the name, also when it is a town's ("Austin").
  return parts[0] && !parts[0].text.includes(",") && !lines.slice(0, number).some((text) => text.trim()) ? parts.slice(1) : parts;
}

function find(kind: ContactKind, lines: string[]): Hit[] {
  const read = { phone: phones, email: emails, location: places }[kind];
  return lines.flatMap((_line, index) => read(lines, index));
}

export const usableDetail = (kind: ContactKind, value: string) => kind === "phone" ? digits(value).length >= 7 : kind === "email" ? /^\S+@\S+\.\S+$/.test(value) : Boolean(value.trim());

/** A place without its zip code and "USA", its state as two letters: how a resume may write the same town again. */
function placeKey(value: string): string {
  const [city = "", region = "", ...rest] = unescaped(value).split(/\s*,\s*/);
  const state = region.replace(/\s+\d{5}(?:-\d{4})?$/, "");
  const code = Object.entries(US_STATES).find(([name]) => name.toLowerCase() === state.toLowerCase())?.[1] ?? state;
  return [city, code, ...rest.filter((part) => !/^(?:usa?|u\.s\.a?\.?|united states)$/i.test(part))].join(",").toLowerCase();
}
const wasDetail = (kind: ContactKind, text: string, change: ContactChange) =>
  change.was.some((value) => sameDetail(kind, text, value) || (kind === "location" && placeKey(text) === placeKey(value)));

/**
 * What the header is read for:
 * - "edit": the user just changed a detail. The only phone or email counts too, whatever Settings said before, when it
 *   certainly is one. A place never does: "Excel, MS" looks like a town.
 * - "file": a base resume as it is now. Only a detail an edit replaced; anything else is the file's own and stands.
 * - "compare": a document and what it is held to. As "file", and the new detail is written one way in both.
 */
export type ContactReading = "edit" | "file" | "compare";

function locate(kind: ContactKind, hits: Hit[], change: ContactChange, reading: ContactReading): Hit[] {
  const now = hits.filter((hit) => sameDetail(kind, hit.text, change.to));
  if (now.length) return now;
  const known = hits.filter((hit) => wasDetail(kind, hit.text, change));
  const from = known.length || reading !== "edit" ? known : hits.filter((hit) => hit.sure);
  return from.every((hit) => sameDetail(kind, hit.text, from[0]!.text)) ? from : [];
}

/** The header with each changed detail in its place, and how the header wrote the ones that were found for certain. */
export function applyContactChanges(headerLines: string[], changes: ContactChanges, reading: ContactReading): { lines: string[]; found: Partial<Record<ContactKind, string>> } {
  const lines = [...headerLines];
  const found: Partial<Record<ContactKind, string>> = {};
  for (const kind of CONTACT_KINDS) {
    const change = changes[kind];
    const hits = change && usableDetail(kind, change.to) ? locate(kind, find(kind, lines), change, reading) : [];
    if (!change || !hits.length) continue;
    found[kind] = unescaped(hits[0]!.text);
    // The file already says it, in its own way.
    if (reading === "file" && sameDetail(kind, hits[0]!.text, change.to)) continue;
    // From the end, so earlier positions stay right.
    for (const hit of [...hits].reverse()) {
      const line = lines[hit.line]!;
      const before = line.slice(0, hit.start);
      const text = kind === "phone" && /tel:$/i.test(before) ? change.to.replace(/[^\d+]/g, "") : change.to;
      lines[hit.line] = before + text + line.slice(hit.end);
    }
  }
  return { lines, found };
}

/** The details a finished document still shows as they were before the user changed them. */
export function oldContactDetails(headerLines: string[], changes: ContactChanges): ContactKind[] {
  return CONTACT_KINDS.filter((kind) => {
    const change = changes[kind];
    if (!change) return false;
    const hits = find(kind, headerLines);
    return !hits.some((hit) => sameDetail(kind, hit.text, change.to)) && hits.some((hit) => wasDetail(kind, hit.text, change));
  });
}

/** The lines above a resume's first section, or a letter's first block. */
export function contactHeader(markdown: string, document: "resume" | "letter"): string[] {
  if (document === "resume") return resumeSections(markdown).headerLines;
  const lines = markdown.replaceAll("\r\n", "\n").trimStart().split("\n");
  const end = lines.findIndex((line) => !line.trim());
  return end < 0 ? lines : lines.slice(0, end);
}

/** A document's text with the changed details in its header. */
export function withContactChanges(markdown: string, changes: ContactChanges, document: "resume" | "letter", reading: ContactReading): string {
  const header = contactHeader(markdown, document);
  const next = applyContactChanges(header, changes, reading).lines;
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  header.forEach((line, index) => {
    const at = next[index] === line ? -1 : lines.indexOf(line);
    if (at >= 0) lines[at] = next[index]!;
  });
  return lines.join("\n");
}
