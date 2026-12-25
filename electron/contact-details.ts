// The phone, email and place in a resume's header (#705): finding each one, and putting a detail the user changed in
// Settings in its place. Only that detail changes; the order, separators, bold and links stay the resume's own. What
// can't be told for certain is left alone, never guessed.
import { isRegion, readsAsJobTitle } from "./resume-heading";
import { resumeSections } from "./resume-sections";
import type { ContactKind } from "../src/shared/schemas";

export const CONTACT_KINDS: ContactKind[] = ["phone", "email", "location"];
/** `to`: what the user saved. `was`: what it replaces, in Settings and as the resume writes it. */
export type ContactChange = { to: string; was: string[] };
export type ContactChanges = Partial<Record<ContactKind, ContactChange>>;

type Hit = { line: number; start: number; end: number; text: string; plainPlace?: boolean };

const EMAIL = /[\p{L}\p{N}._%+\\-]+@[\p{L}\p{N}.\\-]+\.\p{L}{2,}/gu;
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

function phones(line: string, number: number): Hit[] {
  return [...line.matchAll(PHONE)].flatMap((match) => {
    let start = match.index;
    let text = match[0];
    // "TX 78701 555-010-0100": the zip code is part of the address.
    const zip = /^\d{5}(?:-\d{4})?\s+/.exec(text);
    if (zip && digits(text.slice(zip[0].length)).length >= 10) { start += zip[0].length; text = text.slice(zip[0].length); }
    text += EXTENSION.exec(line.slice(start + text.length))?.[0] ?? "";
    const count = digits(text).length;
    const inAddress = /[\p{L}\p{N}/@.=-]$/u.test(line.slice(0, start)) || /^[\p{L}\p{N}/@]/u.test(line.slice(start + text.length));
    const notPhone = /^(?:19|20)\d{2}\s*[–-]\s*(?:19|20)\d{2}$/.test(text) || /^\d{5}-\d{4}$/.test(text);
    return count < 7 || count > 15 || inAddress || notPhone ? [] : [{ line: number, start, end: start + text.length, text }];
  });
}

const emails = (line: string, number: number): Hit[] =>
  [...line.matchAll(EMAIL)].map((match) => ({ line: number, start: match.index, end: match.index + match[0].length, text: match[0] }));

/** "Denver, CO", "Denver, Colorado", "Denver, CO 80202, USA": a town and its region, and nothing else. */
function isPlainPlace(text: string): boolean {
  const [city = "", region = "", country, ...more] = text.split(/\s*,\s*/);
  return !more.length && (country === undefined || isRegion(country)) && isRegion(region.replace(/\s+\d{5}(?:-\d{4})?$/, ""))
    && /^\p{Lu}[\p{L}.'’ -]*$/u.test(city) && city.split(/\s+/).length <= 4 && !readsAsJobTitle(city);
}

const MARKS = /\*+|__|`|^#+\s|\]\([^)]*\)|\[|<[^>]*>|(?:https?:\/\/|www\.)\S+|\t|[^\S\t]{2,}|[|•·●▪■◆∙⋅◦;/]|\s[–—-]\s/g;

/** The parts of a line between its separators, marks, phones and emails. */
function places(line: string, number: number, firstLine: boolean): Hit[] {
  const cuts = [...[...line.matchAll(MARKS)].map((match) => ({ start: match.index, end: match.index + match[0].length })), ...phones(line, number), ...emails(line, number)]
    .sort((a, b) => a.start - b.start);
  const parts: Hit[] = [];
  let from = 0;
  for (const cut of [...cuts, { start: line.length, end: line.length }]) {
    if (cut.start > from) {
      const raw = line.slice(from, cut.start);
      const lead = /^(?:[\s,:()\\-]|(?:address|location|based in)\b)*/i.exec(raw)![0].length;
      const text = raw.slice(lead).replace(/[\s,:()\\-]+$/, "");
      if (text) parts.push({ line: number, start: from + lead, end: from + lead + text.length, text });
    }
    from = Math.max(from, cut.end);
  }
  // The first thing on a resume is the name: "Alex Morgan, PA" is not a town.
  return parts.map((part, index) => ({ ...part, plainPlace: !(firstLine && index === 0) && isPlainPlace(unescaped(part.text)) }));
}

function find(kind: ContactKind, lines: string[]): Hit[] {
  const first = lines.findIndex((line) => line.trim());
  return lines.flatMap((line, index) => kind === "phone" ? phones(line, index) : kind === "email" ? emails(line, index) : places(line, index, index === first));
}

const usable = (kind: ContactKind, value: string) => kind === "phone" ? digits(value).length >= 7 : kind === "email" ? /^\S+@\S+\.\S+$/.test(value) : Boolean(value.trim());

/** Where the detail stands for certain: as it is now or was, else the only one of its kind (never with `knownOnly`). */
function locate(kind: ContactKind, hits: Hit[], change: ContactChange, knownOnly: boolean): Hit[] {
  const now = hits.filter((hit) => sameDetail(kind, hit.text, change.to));
  if (now.length) return now;
  const known = hits.filter((hit) => change.was.some((value) => sameDetail(kind, hit.text, value)));
  const from = known.length || knownOnly ? known : kind === "location" ? hits.filter((hit) => hit.plainPlace) : hits;
  return from.every((hit) => sameDetail(kind, hit.text, from[0]!.text)) ? from : [];
}

/**
 * The header with each changed detail in its place, and the details that weren't found for certain. `found` is how the
 * header wrote the ones that were. With `knownOnly`, a detail the changes don't name is left as it is.
 */
export function applyContactChanges(headerLines: string[], changes: ContactChanges, knownOnly = false): { lines: string[]; missing: ContactKind[]; found: Partial<Record<ContactKind, string>> } {
  const lines = [...headerLines];
  const missing: ContactKind[] = [];
  const found: Partial<Record<ContactKind, string>> = {};
  for (const kind of CONTACT_KINDS) {
    const change = changes[kind];
    if (!change) continue;
    const hits = usable(kind, change.to) ? locate(kind, find(kind, lines), change, knownOnly) : [];
    if (!hits.length) { missing.push(kind); continue; }
    found[kind] = unescaped(hits[0]!.text);
    // From the end, so earlier positions stay right.
    for (const hit of [...hits].reverse()) {
      const line = lines[hit.line]!;
      const before = line.slice(0, hit.start);
      const text = kind === "phone" && /tel:$/i.test(before) ? change.to.replace(/[^\d+]/g, "") : change.to;
      lines[hit.line] = before + text + line.slice(hit.end);
    }
  }
  return { lines, missing, found };
}

/** The details a finished document still shows as they were before the user changed them. */
export function oldContactDetails(headerLines: string[], changes: ContactChanges): ContactKind[] {
  return CONTACT_KINDS.filter((kind) => {
    const change = changes[kind];
    if (!change) return false;
    const hits = find(kind, headerLines);
    const shows = (value: string) => hits.some((hit) => sameDetail(kind, hit.text, value));
    return !shows(change.to) && change.was.some(shows);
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
export function withContactChanges(markdown: string, changes: ContactChanges, document: "resume" | "letter" = "resume", knownOnly = false): string {
  const header = contactHeader(markdown, document);
  const next = applyContactChanges(header, changes, knownOnly).lines;
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  header.forEach((line, index) => {
    const at = next[index] === line ? -1 : lines.indexOf(line);
    if (at >= 0) lines[at] = next[index]!;
  });
  return lines.join("\n");
}
