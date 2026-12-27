// What the Jobs page says and in which order (U229): the group of a job, the one fact on its row, the sentence at the
// top, and what comes after the row a person is on. Pure, so tests/jobs-list.test.ts checks it without a window.
// JobsHome.tsx draws it; the statuses themselves are src/shared/tracker.ts.
import { jobSettingsScore } from "../shared/agy-behavior";
import { theirWords } from "../shared/whose";
import { makePdfsLabel } from "./next-step";
import { localDay, parseDay } from "../shared/dates";
import { surelyNamed } from "../shared/tool-names";
import { shortDay, type InboxItem } from "../shared/job-search";
import { dayWords, roundAction, roundDay, stepWhen, type InterviewStep } from "../shared/interview-progress";
import { normalPayText } from "../shared/pay";
import type { JobFolderSummary, TrackerStatus } from "../shared/schemas";
import { STATUS_GROUPS, TRACKER_LABELS, appliedToday, draftedLabel, effectiveAppliedAt, effectiveStatus, isArchived, readyToSend, reachedInterview, staleApplications, statusGroupOf, type StatusGroup } from "../shared/tracker";
import { jobCompany, plural } from "./app-shared";

/** In the order they stand on the page (U233): what is dated, what is new, what was sent, then drafts still to send. */
export type GroupId = "interviews" | "new" | "applied" | "ready" | "saved" | "archived";
export const GROUP_TITLES: Record<GroupId, string> = {
  // The same word as the status and the board: "Drafted", or "Ready to send" for a recruiter.
  get ready() { return draftedLabel(); }, new: "New", interviews: FEATURES.interviews ? "Interviews and offers" : "Interviewing and offers",
  applied: "Applied", saved: "Saved", archived: "Archived",
};
/** An added job nobody decided about is new for this long; after that it stands under Saved. A draft is recent as long. */
export const NEW_DAYS = 14;
/** How many rows a group shows until the person asks for the rest: enough that Interviews, New and Applied are all in sight. */
const FIRST: Partial<Record<GroupId, number>> = { interviews: 4, new: 5, applied: 5, saved: 0, archived: 0 };
const FIRST_READY = 3;
/** With the groups in one column New is shorter, so Applied under it comes into view. */
const FIRST_NEW_STACKED = 3;
/** Drafts nobody sent for weeks are counted in the heading and never take room by themselves. */
export const firstRows = (group: GroupId, entries: Entry[], now = new Date(), stacked = false): number | undefined => stacked && group === "new" ? FIRST_NEW_STACKED : group === "ready" ? Math.min(FIRST_READY, entries.filter((entry) => entry.kind === "job" && recent(entry.job, now)).length) : FIRST[group];
/** The Recruiter Edition writes a resume only, so its job has one PDF. */
const MAKE_PDFS = makePdfsLabel({ one: !FEATURES.coverLetters, marks: false });
export const RESULTS_FIRST = 60;

/** What waits on a job: "check" lines, "pdfs" to make, "send" once they are made, or a "posting" to add. */
export type NeedKind = "check" | "pdfs" | "send" | "posting";
const NEED_ORDER: NeedKind[] = ["check", "send", "pdfs", "posting"];

/** Flagged lines still open per job. A job that is missing here has not been read yet. */
export type OpenLines = Record<string, number>;

const beforeApplying = (job: JobFolderSummary) => effectiveStatus(job) === "saved" && !isArchived(job);
/** Added, or its files written, within the last two weeks. */
const recent = (job: JobFolderSummary, now: Date) => now.getTime() - Math.max(Date.parse(job.createdAt), Date.parse(job.modifiedAt) || 0) < NEW_DAYS * 86_400_000;
const fresh = (job: JobFolderSummary, now: Date) => job.tracker === null && now.getTime() - Date.parse(job.createdAt) < NEW_DAYS * 86_400_000;

/** What a job needs from the person, or null. Drafts first; a posting nobody could read only while the job is new. */
export function needOf(job: JobFolderSummary, lines: OpenLines, now = new Date()): NeedKind | null {
  if (!beforeApplying(job)) return null;
  if (readyToSend(job)) return (lines[job.id] ?? 0) > 0 ? "check" : job.hasPdfs ? "send" : "pdfs";
  return job.health?.posting === "missing" && fresh(job, now) ? "posting" : null;
}

export function groupOf(job: JobFolderSummary, now = new Date()): GroupId {
  if (isArchived(job)) return "archived";
  if (readyToSend(job)) return "ready";
  const status = effectiveStatus(job);
  if (status === "interviewing" || status === "offer") return "interviews";
  if (status === "applied") return "applied";
  return fresh(job, now) ? "new" : "saved";
}

// ---- What a row says ----

const clean = (text: string) => text.trim().replace(/^[-•*]\s*/, "").replace(/\s+/g, " ").replace(/\.$/, "");
const NO_CLEARANCE = /\b(?:no|not|without|isn't|aren't)\b[^.]*\bclearance\b|\bclearance\b[^.]*\b(?:not (?:be )?(?:required|needed|necessary)|optional|preferred|a plus)\b/i;
/** The posting's own line, when it asks for a clearance or citizenship. */
const mustHold = (line: string | null | undefined) => line && (/\bclearance\b/i.test(line) && !NO_CLEARANCE.test(line) || /\bmust be (?:a |an )?(?:u\.?s\.?|united states|\w+) citizens?\b/i.test(line)) ? clean(line) : null;
/** With a comma: the reading keeps the names, not whether the posting said "and" or "or" (#771). */
const namedTools = (tools: string[]) => tools.filter(surelyNamed).slice(0, 2).join(", ") || null;

type PostingFacts = Pick<JobFolderSummary, "role" | "location" | "health">;
const toolsOrYears = (job: PostingFacts) => {
  if (job.health?.posting === "missing") return null;
  const experience = job.role?.experience ? clean(job.role.experience) : "";
  return namedTools(job.role?.tools ?? []) ?? (/^[\d+–—-]+ years?$/.test(experience) ? `${experience} of experience` : experience && experience.length <= 60 ? experience : null);
};
/** What a new job's posting asks for, in its own words: a clearance, else tools, else years. Null when the reading isn't sure. */
export const postingAsk = (job: PostingFacts): string | null => job.health?.posting === "missing" ? null : mustHold(job.role?.workAuthorization) ?? toolsOrYears(job);
/** The same for a match of the job search, from the requirements it was matched on. */
export const matchAsk = (item: Pick<InboxItem, "fit">): string | null => namedTools(item.fit.gaps);

/** The place column: nothing for a job whose posting nobody could read. */
export const placeWords = (job: Pick<JobFolderSummary, "location" | "health">): string | null => job.health?.posting === "missing" ? null : job.location;

/** Clashes with what the person typed in the search settings, in words that name the posting's side. */
const FLAG_WORDS: Array<[RegExp, (value: string) => string]> = [
  [/^Work setup: (.+)$/, (setup) => `${setup === "onsite" ? "On-site" : setup.charAt(0).toUpperCase() + setup.slice(1)}, not a setup you search for`],
  [/^Level: (.+)$/, (level) => `${level.charAt(0).toUpperCase() + level.slice(1)} level, not one you search for`],
  [/^(5 days in the office|Contract or temporary|Travel: .+)$/, (text) => text],
];
export function matchFlag(item: Pick<InboxItem, "fit">): string | null {
  for (const [pattern, words] of FLAG_WORDS) for (const flag of item.fit.flags) { const found = pattern.exec(flag); if (found) return words(found[1]!); }
  return null;
}

/** What the app knows about an open match, each fact once and the clash with the search settings first. */
export function matchFacts(item: Pick<InboxItem, "fit" | "pay" | "location" | "postedAt">): string[] {
  const pay = normalPayText(item.pay) ?? item.pay;
  const low = item.fit.flags.map((flag) => /^Pay below your floor \((.+)\)$/.exec(flag)?.[1]).find(Boolean);
  const paid = low ? `Pays ${pay ?? normalPayText(low) ?? low}, under your minimum` : pay;
  return [low ? paid : matchFlag(item), low ? null : paid, item.location, item.postedAt ? `Posted ${shortDay(item.postedAt) ?? item.postedAt}` : null, item.fit.gaps.length ? `Asks for ${item.fit.gaps.slice(0, 5).join(", ")}` : null].filter((fact): fact is string => Boolean(fact));
}

/** An interviewing job's next round, read by the page: the step, and the interview day when one is set. */
export type NextRound = InterviewStep | null;

/** Where a job stands, in plain words that need no heading: in search results and in an open row. */
export function stateWords(job: JobFolderSummary, lines: OpenLines, rounds: Record<string, NextRound> = {}, now = new Date()): string {
  const today = localDay(now);
  if (job.tracker?.archivedAt && effectiveStatus(job) === "saved") return "Not for me";
  if (isArchived(job)) return job.tracker?.archivedAt && !["rejected", "withdrawn"].includes(effectiveStatus(job)) ? `${TRACKER_LABELS[effectiveStatus(job)]}, archived` : TRACKER_LABELS[effectiveStatus(job)];
  const need = needOf(job, lines, now);
  if (need) return need === "check" ? `Check ${plural(lines[job.id]!, "line")}` : need === "pdfs" ? MAKE_PDFS : need === "send" ? "Not sent yet" : "Add the posting";
  const status = effectiveStatus(job);
  if (status === "offer") return "Offer";
  if (groupOf(job, now) === "interviews") {
    const step = rounds[job.id];
    return step ? `${step.label}: ${lowerFirst(stepWhen(step, today))}` : TRACKER_LABELS[status];
  }
  if (status === "applied") {
    if (appliedToday(job, now)) return "Applied today";
    const at = effectiveAppliedAt(job);
    return at ? `Applied ${at === today ? "today" : dateWords(at, today)}` : "Applied";
  }
  return fresh(job, now) ? "New" : "Saved";
}
/** "Not prepared" reads on after a colon; a weekday keeps its capital. */
const lowerFirst = (text: string) => /^(?:Not prepared|Prep ready|Done|Closed|Debriefed|Today)/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;

const dateWords = (day: string, today: string) => dayWords(day, today).replace(/^\w{3} /, "");

/**
 * The last column of a row in its group: what is different about this job. What the whole group shares is said once in
 * its heading (groupHead); `said` is what a screen reader hears before a bare date. `quiet` marks a plain fact among rows that ask for something.
 */
export function rowFact(group: GroupId, job: JobFolderSummary, head: GroupHead, lines: OpenLines, rounds: Record<string, NextRound> = {}, now = new Date()): { text: string; quiet?: boolean; said?: "Added" | "Applied" } {
  const words = stateWords(job, lines, rounds, now), today = localDay(now);
  if (group === "ready") return head.note && needOf(job, lines, now) === "pdfs" ? { text: dateWords(localDay(new Date(job.createdAt)), today), quiet: true, said: "Added" } : { text: words };
  if (group === "new") return { text: newFact(job.createdAt, needOf(job, lines, now) ? words : postingAsk(job), now), said: "Added" };
  if (group === "saved") return { text: dateWords(localDay(new Date(job.createdAt)), today), said: "Added" };
  if (group === "applied") return { text: words === "Applied" ? "" : sentenceStart(words.replace(/^Applied /, "")), said: "Applied" };
  return { text: words };
}
/** A new row says when it came, then what it asks for: the newest is what people look for. */
export function newFact(since: string, words: string | null, now = new Date()): string {
  const day = localDay(new Date(since)), today = localDay(now);
  return [day === today ? "Today" : dateWords(day, today), words].filter(Boolean).join(" · ");
}
const sentenceStart = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export type GroupHead = { note?: string; label?: string };
/** What a heading says for all its rows: the step most of them share, and what the last column holds. */
export function groupHead(group: GroupId, entries: Entry[], lines: OpenLines, now = new Date()): GroupHead {
  if (group === "ready") {
    const pdfs = entries.filter((entry) => entry.kind === "job" && needOf(entry.job, lines, now) === "pdfs").length;
    return pdfs < 2 ? {} : { note: `${MAKE_PDFS}${pdfs === entries.length ? "." : ", unless the row says something else."}`, label: "Added" };
  }
  // The heading names only what its rows show.
  const asks = entries.some((entry) => entry.kind === "match" ? matchAsk(entry.item) : !needOf(entry.job, lines, now) && postingAsk(entry.job));
  const dated = entries.some((entry) => entry.kind === "job" && effectiveAppliedAt(entry.job));
  return { label: { new: asks ? "Added, and what it asks for" : "Added", interviews: "Where it stands", applied: dated ? theirWords("Day you applied") : undefined, saved: "Added", archived: "How it ended" }[group] };
}

// ---- The groups ----

export type Entry = { kind: "job"; id: string; job: JobFolderSummary } | { kind: "match"; id: string; item: InboxItem };
export type ListedGroup = { id: GroupId; entries: Entry[] };
export const SORTS = ["added", "fit", "company", "role"] as const;
export type JobsSort = (typeof SORTS)[number];

const newest = (a: JobFolderSummary, b: JobFolderSummary) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || jobCompany(a).localeCompare(jobCompany(b));
function chosenOrder(sort: JobsSort): (a: JobFolderSummary, b: JobFolderSummary) => number {
  if (sort === "company") return (a, b) => jobCompany(a).localeCompare(jobCompany(b), undefined, { sensitivity: "base" });
  if (sort === "role") return (a, b) => (a.title ?? "").localeCompare(b.title ?? "", undefined, { sensitivity: "base" });
  if (sort === "fit") return (a, b) => (b.rating ?? -1) - (a.rating ?? -1);
  return () => 0;
}

/** A match a person has open stays where it was opened, whatever they decide on it, until they go on. A job opens its page. */
export type HeldRow = { id: string; group: GroupId; at: number };

/** Every job and new match in its group and order. Matches come ranked; the person's own new jobs stand before them. */
export function listGroups({ jobs, matches = [], lines, rounds = {}, sort = "added", held = null, waiting = new Set(), now = new Date() }: {
  jobs: JobFolderSummary[]; matches?: InboxItem[]; lines: OpenLines; rounds?: Record<string, NextRound>; sort?: JobsSort; held?: HeldRow | null;
  /** Jobs in the queue for Agy: the queue above the list names them, so no group does. */
  waiting?: Set<string>; now?: Date;
}): ListedGroup[] {
  const groups: Record<GroupId, Entry[]> = { interviews: [], new: [], applied: [], ready: [], saved: [], archived: [] };
  const chosen = chosenOrder(sort);
  const day = (job: JobFolderSummary) => { const step = rounds[job.id]; return step && step.state !== "done" ? roundDay(step.date) ?? "9999" : "9999"; };
  const kind = new Map(jobs.map((job) => [job.id, needOf(job, lines, now)]));
  const applied = new Map(jobs.map((job) => [job.id, effectiveAppliedAt(job) ?? ""]));
  const today = new Set(jobs.filter((job) => appliedToday(job, now)).map((job) => job.id));
  const order: Partial<Record<GroupId, (a: JobFolderSummary, b: JobFolderSummary) => number>> = {
    ready: (a, b) => Number(recent(b, now)) - Number(recent(a, now)) || NEED_ORDER.indexOf(kind.get(a.id)!) - NEED_ORDER.indexOf(kind.get(b.id)!),
    interviews: (a, b) => Number(effectiveStatus(b) === "offer") - Number(effectiveStatus(a) === "offer") || day(a).localeCompare(day(b)),
    // Marked applied today stands first for the rest of the day: "I didn't send it" is on its row (lead-changes 17a).
    applied: (a, b) => Number(today.has(b.id)) - Number(today.has(a.id)) || (sort === "added" ? applied.get(b.id)!.localeCompare(applied.get(a.id)!) : 0),
  };
  for (const job of jobs) if (!waiting.has(job.id) || !beforeApplying(job)) groups[groupOf(job, now)].push({ kind: "job", id: job.id, job });
  for (const id of Object.keys(groups) as GroupId[]) groups[id].sort((a, b) => a.kind === "job" && b.kind === "job" ? order[id]?.(a.job, b.job) || chosen(a.job, b.job) || newest(a.job, b.job) : 0);
  groups.new.push(...matches.filter((item) => item.status === "new").map((item): Entry => ({ kind: "match", id: item.id, item })));
  // The newest day first, whoever found the job; within a day the person's own, then the matches, best fit first.
  if (sort === "added") { const came = (entry: Entry) => localDay(new Date(entry.kind === "job" ? entry.job.createdAt : entry.item.foundAt)); groups.new.sort((a, b) => came(b).localeCompare(came(a))); }
  if (held) keepPlace(groups, held, matches);
  return (Object.keys(groups) as GroupId[]).map((id) => ({ id, entries: groups[id] }));
}

function keepPlace(groups: Record<GroupId, Entry[]>, held: HeldRow, matches: InboxItem[]): void {
  const item = matches.find((candidate) => candidate.id === held.id);
  if (!item) return;
  for (const id of Object.keys(groups) as GroupId[]) groups[id] = groups[id].filter((entry) => entry.id !== held.id);
  groups[held.group].splice(held.at, 0, { kind: "match", id: item.id, item });
}

/** Where a row stands now, to hold it there while it is open. */
export function placeOfRow(groups: ListedGroup[], id: string): HeldRow | null {
  for (const group of groups) { const at = group.entries.findIndex((entry) => entry.id === id); if (at >= 0) return { id, group: group.id, at }; }
  return null;
}

/** Whether a row still asks for a decision, now that things may have changed under it. */
export const stillWaits = (entry: Entry, now = new Date()) => entry.kind === "match" ? entry.item.status === "new" : ["ready", "new"].includes(groupOf(entry.job, now));

/** The match to open after this one: the next in the list, then from its top. */
export function nextMatch(groups: ListedGroup[], id: string): Entry | null {
  const matches = groups.flatMap((group) => group.entries).filter((entry) => entry.kind === "match");
  const at = matches.findIndex((entry) => entry.id === id);
  return [...matches.slice(at + 1), ...matches.slice(0, Math.max(at, 0))].find((entry) => entry.id !== id && stillWaits(entry)) ?? null;
}

// ---- The sentence at the top ----

export const entryCompany = (entry: Entry) => entry.kind === "job" ? jobCompany(entry.job) : entry.item.company ?? entry.item.title ?? "this job";
export type HeadStep = { id: string; sentence: string; /** "show" unfolds the row in the list; "open" goes to the job. */ act: "show" | "open"; label: string };

export function entrySentence(entry: Entry, lines: OpenLines, now = new Date()): string {
  const name = entryCompany(entry);
  if (entry.kind === "match") return decide(name, matchAsk(entry.item));
  const need = needOf(entry.job, lines, now);
  if (need === "check") return theirWords(`Check ${plural(lines[entry.id]!, "line")} before you apply to ${name}.`);
  if (need === "pdfs") return theirWords(`Finish your application to ${name}.`);
  if (need === "send") return theirWords(`Send your application to ${name}.`);
  if (need === "posting") return `Add the posting for ${name}.`;
  return decide(name, toolsOrYears(entry.job));
}
const decide = (name: string, asks: string | null) => asks ? `Decide on ${name}. It asks for ${asks}.` : `Decide on ${name}.`;

/** The one thing to do next, most urgent first; null when nothing needs the person. */
export function headStep(groups: ListedGroup[], lines: OpenLines, rounds: Record<string, NextRound> = {}, now = new Date()): HeadStep | null {
  const today = localDay(now), tomorrow = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const entries = (id: GroupId) => groups.find((group) => group.id === id)?.entries ?? [];
  // An applied job can have a round coming too: its reminder leads here, wherever its row stands.
  const interviews = [...entries("interviews"), ...entries("applied")].flatMap((entry) => {
    const step = entry.kind === "job" ? rounds[entry.id] : null;
    return step ? [{ entry, step, day: step.state === "done" ? null : roundDay(step.date), action: roundAction(step, FEATURES.mockInterview, today) }] : [];
  });
  const open = (entry: Entry, sentence: string): HeadStep => ({ id: entry.id, sentence, act: "open", label: "Open the job" });
  const soon = interviews.find(({ day }) => day === today || day === tomorrow);
  if (soon) {
    const time = /\bat (.+?)(?:,|$)/.exec(stepWhen(soon.step, today))?.[1];
    return open(soon.entry, `Practice for ${entryCompany(soon.entry)}: interview ${soon.day === today ? "today" : "tomorrow"}${time ? ` at ${time}` : ""}.`);
  }
  // Only a recent draft: one left alone for weeks is not what comes next.
  const ready = entries("ready").find((entry) => entry.kind === "job" && recent(entry.job, now));
  if (ready) return open(ready, entrySentence(ready, lines, now));
  const past = interviews.find(({ action, step }) => action === "debrief" && !step.over);
  if (past) return open(past.entry, `Write down how the ${entryCompany(past.entry)} interview went.`);
  const prepare = interviews.find(({ action }) => action === "prepare");
  if (prepare) return open(prepare.entry, theirWords(`Prepare for your interview with ${entryCompany(prepare.entry)}.`));
  const first = entries("new").find((entry) => stillWaits(entry, now));
  if (!first) return null;
  // A match has no page of its own yet, so it unfolds in the list.
  return first.kind === "job" ? open(first, entrySentence(first, lines, now)) : { id: first.id, sentence: entrySentence(first, lines, now), act: "show", label: "Show it" };
}

// ---- Finding ----

export type Only = "all" | "favorites" | "quiet" | "reached";
export function inOnly(job: JobFolderSummary, only: Only, favorites: Set<string>): boolean {
  return only === "all" || (only === "favorites" ? favorites.has(job.id) : only === "quiet" ? staleApplications([job]).length > 0 : reachedInterview(job));
}

/** Every word typed must be somewhere in the row; a company that starts with the words comes first. */
export function searchEntries(entries: Entry[], query: string): Entry[] {
  const typed = query.trim().toLowerCase();
  const words = typed.split(/\s+/).filter(Boolean);
  const text = (entry: Entry) => (entry.kind === "job"
    ? [entry.job.company, entry.job.title, entry.job.name, entry.job.location, isArchived(entry.job) ? "archived" : "", readyToSend(entry.job) ? "drafted" : effectiveStatus(entry.job), entry.job.interviewRoundLabel, entry.job.tracker?.notes, ...(entry.job.tracker?.tags ?? [])]
    : [entry.item.company, entry.item.title, entry.item.location, "new"]).filter(Boolean).join(" ").toLowerCase();
  const rank = (entry: Entry) => { const name = entryCompany(entry).toLowerCase(); return name.startsWith(typed) ? 0 : name.includes(typed) ? 1 : 2; };
  const time = (entry: Entry) => Date.parse(entry.kind === "job" ? entry.job.createdAt : entry.item.foundAt) || 0;
  return entries.filter((entry) => { const own = text(entry); return words.every((word) => own.includes(word)); }).map((entry) => ({ entry, rank: rank(entry), time: time(entry) })).sort((a, b) => a.rank - b.rank || b.time - a.time).map(({ entry }) => entry);
}

/** The group another page asks for by a status name (Numbers, the search, a saved view). */
export function groupForStatus(status: string): GroupId | null {
  return ({ ready: "ready", drafted: "ready", interviewing: "interviews", offer: "interviews", applied: "applied", saved: "saved", archived: "archived" } as Record<string, GroupId>)[status] ?? null;
}

// ---- Board (#586) ----

/** Closed statuses: they have no column, so they appear as drop targets while a card is dragged. */
export const END_GROUPS: StatusGroup[] = ["rejected", "withdrawn"];
export const BOARD_COLUMNS: StatusGroup[] = STATUS_GROUPS.filter((status) => !END_GROUPS.includes(status));
/** The one place before applying a job can go back to: drafts are what make a job drafted, never a choice. */
const beforeGroup = (job: JobFolderSummary): StatusGroup => job.hasApplicationMaterials ? "drafted" : "saved";
/** The statuses a job can have, in order. Nobody rejects or withdraws what was never sent: "Not for me" archives it. */
export const statusChoices = (job: JobFolderSummary): StatusGroup[] => [beforeGroup(job), "applied", "interviewing", "offer", ...(effectiveStatus(job) === "saved" ? [] : END_GROUPS)];
export function canMoveTo(job: JobFolderSummary, status: StatusGroup): boolean { return status !== statusGroupOf(job) && statusChoices(job).includes(status); }
export const statusOfGroup = (group: StatusGroup): TrackerStatus => group === "drafted" ? "saved" : group;

/** The day of a date (a local day, or a moment) as the list writes it; a day ahead counts as today. */
function dayText(value: string, now: Date): string | null {
  const date = parseDay(value);
  if (Number.isNaN(date.getTime())) return null;
  const day = localDay(date), today = localDay(now);
  return day >= today ? "Today" : dateWords(day, today);
}
/** Longer than the Undo toast stays: leaving Offer and coming back within it is a slip, not a new offer. */
const SLIP_MS = 15_000;
/** When the job last became an offer, from its status history. */
function offerDate(job: JobFolderSummary): string | null {
  const history = job.tracker?.history ?? [];
  let index = history.map((event) => event.status).lastIndexOf("offer");
  while (index >= 2 && history[index - 2]!.status === "offer" && Date.parse(history[index]!.at) - Date.parse(history[index - 1]!.at) < SLIP_MS) index -= 2;
  return index < 0 ? null : history[index]!.at;
}
/** The one fact a card shows, by column: fit before applying, then the day, the interview round, or the day of the offer. */
export function cardFact(job: JobFolderSummary, now = new Date()): { text: string; title?: string } | { rating: number; gate: number } | null {
  const status = statusGroupOf(job);
  if (status === "saved" || status === "drafted") return job.rating === null ? null : { rating: job.rating, gate: jobSettingsScore(job.settingsScore).behavior.fit.gate };
  if (status === "interviewing") return FEATURES.interviews && job.interviewRoundLabel ? { text: job.interviewRoundLabel } : null;
  if (status !== "applied" && status !== "offer") return null;
  const since = status === "applied" ? effectiveAppliedAt(job) : offerDate(job);
  const text = since ? dayText(since, now) : null;
  return text === null ? null : { text, title: `${TRACKER_LABELS[status]} ${text === "Today" ? "today" : text}` };
}

