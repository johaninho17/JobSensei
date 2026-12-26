// What a recording says about itself at its top (#730): its title, the day it was made, and who was in it, in the
// layouts transcript tools write (Granola, Otter, Fireflies, Zoom, Teams, notes with a heading). The one reader of these
// facts: the recordings list, the reading that files dates into Get better and the career record, and the correction of
// older dates all use it. A date that can be read two ways (03/04/2026) is never guessed: the added day stands in, and
// `dateFrom` and `dateAsWritten` say so.
import { COMMON_WORDS } from "./common-words";
import { localDay } from "./dates";
import { isPracticeRecording, recordingSpeakers, stageOf } from "./recordings";

export type RecordingDateSource = "file" | "name" | "added";
export type RecordingFacts = {
  /** The title the file gives itself; null when it has none. */
  title: string | null;
  /** The day it was made (YYYY-MM-DD, the user's own day). */
  date: string;
  /** Where the day comes from: the file's text, its name, or, with neither, the day it was added. */
  dateFrom: RecordingDateSource;
  /** A date the file names that can't be read without guessing ("03/04/2026", "Oct 21"), as written. */
  dateAsWritten: string | null;
  /** The other people in it, never the candidate. */
  who: string | null;
};

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH = "(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\.?";
const WEEKDAY = /^(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\.?,?\s+/i;
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";

type ReadDate = { day: string | null; written: string };
function realDay(year: number, month: number, day: number): string | null {
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? localDay(date) : null;
}
const monthNumber = (word: string) => MONTHS.findIndex((month) => month.startsWith(word.toLowerCase().slice(0, 3))) + 1;

/** The date a text starts with; `day` is null when it is a date that can't be read without guessing. */
function dateAtStart(value: string): ReadDate | null {
  const text = value.replace(WEEKDAY, "");
  let match = /^(20\d{2})([-/.])(\d{1,2})\2(\d{1,2})(?!\d)(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?/.exec(text);
  if (match) {
    // A moment with a time zone is the user's own day at that moment.
    const moment = match[5] ? new Date(match[0].replace(" ", "T")) : null;
    return { day: moment && !Number.isNaN(moment.getTime()) ? localDay(moment) : realDay(Number(match[1]), Number(match[3]), Number(match[4])), written: match[0] };
  }
  match = new RegExp(`^${MONTH}\\s+${DAY}(?:,?\\s+(20\\d{2})(?!\\d))?(?![\\w:])`, "i").exec(text);
  if (match) return { day: match[3] ? realDay(Number(match[3]), monthNumber(match[1]!), Number(match[2])) : null, written: match[0] };
  match = new RegExp(`^${DAY}(?:\\s+of)?[\\s-]+${MONTH}(?:,?[\\s-]+(20\\d{2})(?!\\d))?(?![\\w:])`, "i").exec(text);
  if (match) return { day: match[3] ? realDay(Number(match[3]), monthNumber(match[2]!), Number(match[1])) : null, written: match[0] };
  match = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/.exec(text);
  if (match) {
    const [first, second, year] = [Number(match[1]), Number(match[3]), Number(match[4])];
    // Only one order is possible, or both give the same day; a two-digit year could be any of the three numbers.
    const day = year < 2000 ? null : first === second || second > 12 ? realDay(year, first, second) : first > 12 ? realDay(year, second, first) : null;
    return { day, written: match[0] };
  }
  return null;
}

/** A line that is a date and nothing else but a time, a zone, or a length ("Wed, Oct 21, 2026 3:01PM • 32:14"). */
function dateLine(line: string): ReadDate | null {
  const read = dateAtStart(line);
  if (!read) return null;
  const rest = line.replace(WEEKDAY, "").slice(read.written.length)
    .replace(/\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\b\.?)?|\d+\s*(?:hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b|\d{1,2}\s*[ap]m\b/gi, "")
    .replace(/\b(?:at|from|to|utc|gmt|[ecmp][sd]?t)\b/gi, "");
  return /[\p{L}\p{N}]/u.test(rest) ? null : read;
}

/** The day in a file's name: "call-2026-05-06-1010", "Sync-20261021_100000", "call-oct-21-2026". */
function dayInName(path: string): ReadDate | null {
  const name = (path.split("/").pop() ?? "").replace(/\.[a-z0-9]+$/i, "");
  const iso = /(?<!\d)(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})(?!\d{3})/.exec(name);
  if (iso) { const day = realDay(Number(iso[1]), Number(iso[2]), Number(iso[3])); if (day) return { day, written: iso[0] }; }
  const words = name.split(/[\s_-]+/);
  for (let at = 0; at < words.length; at += 1) {
    const three = words.slice(at, at + 3);
    const read = dateAtStart(three.join(" ")) ?? (three.length === 3 && three.every((word) => /^\d+$/.test(word)) ? dateAtStart(three.join("-")) : null);
    if (read?.day || (read && /\d{4}$/.test(read.written))) return read;
  }
  return null;
}

/** The heading the app gives pasted notes: its day is the day they were pasted, not the interview's. */
const PASTED = /^#\s*(?:Practice interview|Interview) notes, (20\d{2}-\d{2}-\d{2})\s*$/;
const TITLE_LABEL = /^(?:meeting title|meeting name|title|topic|subject|meeting)\s*:\s*(.+)$/i;
const DATE_LABEL = /^(?:(?:meeting|interview|call|recording|start)\s+)?(?:date|time)(?:\s*(?:\/|&|and)\s*time)?\s*:\s*(.+)$|^(?:recorded(?: on)?|when|started(?: at)?|start)\s*:\s*(.+)$/i;
const PEOPLE_LABEL = /^(?:(?:meeting|call)\s+)?(?:participants|attendees|speakers|people)\s*:\s*(.+)$/i;
const COMPANY_LABEL = /^company\s*:\s*(.+)$/i;
/** Words that say a file is a recording and nothing about which one. */
const GENERIC = new Set("a ai and audio call chat debrief full google interview live meet meeting my new note notes of on phone raw recording session summary teams the transcript transcription untitled video zoom".split(" "));

const plain = (line: string) => line.replace(/\\([^\w\s])/g, "$1").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
function cleanTitle(value: string): string | null {
  let title = value.replace(/^["'“”]+|["'“”]+$/g, "").replace(/\s*\|\s*(?:AI )?(?:notes|transcript).*$/i, "").replace(/\.(?:vtt|srt|txt|md|docx?|pdf|m4a|mp3|mp4|wav)$/i, "");
  title = title.replace(/[-_ ]20\d{6}[-_]\d{4,6}.*$/, "").replace(/\s*[-–—:]\s*(?:meeting )?(?:transcript|recording)$/i, "");
  if (!/\s/.test(title)) title = title.replace(/_+/g, " ");
  title = title.replace(/\s+/g, " ").trim();
  const words = title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (/^https?:/i.test(title) || title.length > 160 || !words.some((word) => /\p{L}{2}/u.test(word) && !GENERIC.has(word) && !new RegExp(`^${MONTH}$`, "i").test(word))) return null;
  return title;
}

type Head = { title: string | null; date: ReadDate | null; pastedOn: string | null; people: string[]; company: string | null };
/** The lines before the conversation starts. */
function readHead(text: string): Head {
  let pastedOn = null as string | null;
  const lines: Array<{ raw: string; line: string }> = [];
  for (const raw of text.slice(0, 20_000).replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = plain(raw);
    if (!line || /^-{3,}$/.test(line) || /^WEBVTT\b/.test(line)) continue;
    const pasted: RegExpExecArray | null = !lines.length && !pastedOn ? PASTED.exec(line) : null;
    if (pasted) { pastedOn = pasted[1]!; continue; }
    if (/^#*\s*transcript\s*:?$/i.test(line) || line.includes("-->") || /^\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s+\S/.test(line) || /^Speaker \d+\b/.test(line) || lines.length >= 15) break;
    lines.push({ raw, line: line.replace(/^(?:[-*•]\s+)/, "") });
  }
  const labelled = (label: RegExp): string | null => { for (const { line } of lines) { const match = label.exec(line.replace(/^#+\s*/, "")); const value = match?.slice(1).find(Boolean)?.trim(); if (value) return value; } return null; };
  const labelledTitle = labelled(TITLE_LABEL);
  const first = lines[0]?.line ?? "";
  let title = labelledTitle ? cleanTitle(labelledTitle) : null;
  if (!title && /^#\s+\S/.test(first)) title = cleanTitle(first.replace(/^#\s+/, ""));
  // Otter, Fireflies, Teams: the title alone on the first line, its date alone on the next.
  if (!title && lines[1] && dateLine(lines[1].line) && !/^#|[.?!:]$/.test(first) && !dateLine(first)) title = cleanTitle(first);
  let date = null as ReadDate | null;
  for (const { line } of lines) {
    const match = DATE_LABEL.exec(line);
    const read = match ? dateAtStart((match[1] ?? match[2])!.trim().replace(/^["']/, "")) : null;
    if (read && (!date || (!date.day && read.day))) date = read;
  }
  if (!date?.day) for (const { line } of lines.slice(0, 4)) { const read = dateLine(line); if (read && (!date || (!date.day && read.day))) date = read; }
  const people = (labelled(PEOPLE_LABEL) ?? "").split(/\s*[,;]\s*|\s+and\s+/).map((name) => name.replace(/\s*[(<].*$/, "").trim()).filter(Boolean);
  return { title, date, pastedOn, people, company: labelled(COMPANY_LABEL) };
}

/** The day a recording was made. `added`: when the file came into the folder; `latest`: its last change (it can't be from later). */
function dayOf(path: string, head: Head, added: Date, latest: Date): Pick<RecordingFacts, "date" | "dateFrom" | "dateAsWritten"> {
  const limit = localDay(new Date(Math.max(added.getTime(), latest.getTime()) + 86_400_000));
  const possible = (read: ReadDate | null): string | null => (read?.day && read.day <= limit ? read.day : null);
  const said = possible(head.date);
  if (said) return { date: said, dateFrom: "file", dateAsWritten: null };
  const unclear = head.date?.written ?? null;
  if (head.pastedOn) return { date: head.pastedOn, dateFrom: "added", dateAsWritten: unclear };
  const name = dayInName(path);
  const named = possible(name);
  if (named) return { date: named, dateFrom: "name", dateAsWritten: unclear };
  return { date: localDay(added), dateFrom: "added", dateAsWritten: unclear ?? name?.written ?? null };
}

const words = (value: string): string[] => value.toLowerCase().normalize("NFKD").match(/[\p{L}\p{N}]+/gu) ?? [];
const NOBODY = /^(?:you|me|i|unknown|speaker|interviewer|interviewee|participant|candidate|host|guest|them|recruiter|assistant|system|questions?|answers?|sources?|notes?|summary|status|role|topic|action|q|a)\b/i;
const NAME = "\\p{Lu}[\\p{L}'’.-]*(?:\\s+\\p{Lu}[\\p{L}'’-]*){0,2}";

function whoIn(head: Head, text: string, self: string | null): string | null {
  const own = words(self ?? "");
  const isSelf = (name: string) => { const said = words(name); return /['’]s mic\b/i.test(name) || (own.length > 0 && said.length > 0 && said.every((word) => own.includes(word))); };
  const others = (names: string[]) => [...new Set(names.map((name) => name.trim()).filter((name) => name && !NOBODY.test(name) && !isSelf(name)))].slice(0, 3).join(", ") || null;
  const title = head.title ?? "";
  const between = new RegExp(`\\bbetween\\s+(${NAME})\\s+and\\s+(${NAME})`, "u").exec(title);
  const withName = new RegExp(`\\bwith\\s+(${NAME})`, "u").exec(title)?.[1];
  const inTitle = between ? others([between[1]!, between[2]!]) : withName !== undefined && words(withName).join(" ") !== words(head.company ?? "").join(" ") ? others([withName]) : null;
  return inTitle ?? others(head.people) ?? others(recordingSpeakers(text).filter((speaker) => speaker.turns >= 3).slice(0, 4).map((speaker) => speaker.name));
}

export function recordingFacts(input: { path: string; text: string; added: Date; latest?: Date; /** The candidate's name, so it is never the other person. */ self?: string | null }): RecordingFacts & { company: string | null } {
  const head = readHead(input.text);
  return { title: head.title, ...dayOf(input.path, head, input.added, input.latest ?? input.added), who: whoIn(head, input.text, input.self ?? null), company: head.company };
}

// ---- A job to suggest --------------------------------------------------------------------------------------
export type RecordingJob = { id: string; company: string | null; title: string | null; interviewing?: boolean; /** Its interview days (YYYY-MM-DD). */ dates?: string[] };
/** Company names that are also words in most interview titles; alone they say nothing. */
const ROLE_WORDS = new Set("account ai analyst associate business call career client customer data deployed design developer engineer engineering field forward founding interview job lead manager marketing meeting operations opportunity partner product program project recruiter role sales search senior software solutions specialist success support team technical with".split(" "));
const companyWords = (company: string) => { const all = words(company); const short = all.filter((word) => !["inc", "llc", "ltd", "corp", "gmbh", "co"].includes(word)); return short.length ? short : all; };

/** A company of one everyday word: the word alone doesn't say the company. */
export const isOrdinaryName = (company: string): boolean => { const all = companyWords(company); return all.length === 1 && COMMON_WORDS.has(all[0]!); };

/** Whether a title writes a word as a name: with a capital, somewhere other than the start of a sentence, and not
 * after "a" or "an" ("Building a Bridge"). */
function writtenAsName(title: string, word: string): boolean {
  return [...title.matchAll(/[\p{L}\p{N}]+/gu)].some((match) => match[0].toLowerCase() === word && /^\p{Lu}/u.test(match[0]) && /[^.?!\s"'“(#*]\s*["'“(]?$|[^.?!]\s+["'“(]?$/.test(title.slice(0, match.index)) && !/\ban?\s+["'“(]?$/i.test(title.slice(0, match.index)));
}

/** Something besides an everyday word that points at the job: a word of its title, a named round, or a day near one of its interviews. */
function secondSign(recording: Said, job: RecordingJob, company: string): boolean {
  const title = recording.title ?? "";
  const said = new Set(words(title));
  if (words(job.title ?? "").some((word) => word !== company && word.length > 1 && !GENERIC.has(word) && !/^(?:at|for|in|of|on|or|to)$/.test(word) && said.has(word))) return true;
  const stage = stageOf(title);
  if (stage && !stage.startsWith("interview")) return true;
  if (!recording.date || recording.dateFrom === "added") return false;
  return (job.dates ?? []).some((day) => Math.abs(Date.parse(day) - Date.parse(recording.date!)) <= 2 * 86_400_000);
}

type Said = { path: string; title: string | null; company?: string | null; date?: string; dateFrom?: RecordingDateSource };

/**
 * The job a recording names, to suggest and never to link (#730): the one whose company its title, company line, or file
 * name says. An everyday word counts only when the company line says it, or the title writes it as a name and there is a
 * second sign. With several jobs at that company, the one whose role it says, or the only one interviewing; else none.
 */
export function suggestJob(recording: Said, jobs: RecordingJob[]): string | null {
  if (isPracticeRecording(recording.path)) return null;
  const said = [recording.title, recording.company ?? null, (recording.path.split("/").pop() ?? "").replace(/\.[a-z0-9]+$/i, "")].map((value) => words(value ?? ""));
  // "product-board" and "Productboard" are one company, so words are compared joined.
  const names = (text: string[], key: string) => text.some((_, start) => { let joined = ""; for (let end = start; end < text.length && joined.length < key.length; end += 1) { joined += text[end]!; if (joined === key) return true; } return false; });
  let best = 0;
  let found: RecordingJob[] = [];
  for (const job of jobs) {
    const company = companyWords(job.company ?? "");
    const key = company.join("");
    if (key.length < 2 || company.every((word) => ROLE_WORDS.has(word)) || key.length < best || !said.some((text) => names(text, key))) continue;
    // "Bridge Account Executive": the company's name with the job's title right after it can only mean the job.
    const role = words(job.title ?? "").join("");
    const followed = role !== "" && said.some((text) => names(text, key + role));
    if (isOrdinaryName(job.company!) && !followed && !names(said[1]!, key) && !(writtenAsName(recording.title ?? "", key) && secondSign(recording, job, key))) continue;
    if (key.length > best) { best = key.length; found = []; }
    found.push(job);
  }
  if (found.length <= 1) return found[0]?.id ?? null;
  const all = new Set(said.flat());
  const scores = found.map((job) => { const role = [...new Set(words(job.title ?? ""))]; return role.length ? role.filter((word) => all.has(word)).length / role.length : 0; });
  const top = Math.max(...scores);
  const byRole = found.filter((_, index) => top > 0 && scores[index] === top);
  if (byRole.length === 1) return byRole[0]!.id;
  const open = (byRole.length ? byRole : found).filter((job) => job.interviewing);
  return open.length === 1 ? open[0]!.id : null;
}
