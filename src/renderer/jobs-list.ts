// What the Jobs page says and in which order (U229): the group of a job, the one fact on its row, the sentence at the
// top, and what comes after the row a person is on. Pure, so tests/jobs-list.test.ts checks it without a window.
// JobsHome.tsx draws it; the statuses themselves are src/shared/tracker.ts.
import { localDay, parseDay } from "../shared/dates";
import { capabilitiesIn } from "../shared/capabilities";
import type { InboxItem } from "../shared/job-search";
import { dayWords, roundAction, roundDay, stepWhen, type InterviewStep } from "../shared/interview-progress";
import { normalPayText } from "../shared/pay";
import type { JobFolderSummary, TrackerStatus } from "../shared/schemas";
import { STATUS_GROUPS, TRACKER_LABELS, appliedToday, effectiveAppliedAt, effectiveStatus, isArchived, readyToSend, reachedInterview, staleApplications, statusGroupOf, type StatusGroup } from "../shared/tracker";
import { jobCompany, plural } from "./app-shared";

export type GroupId = "need" | "new" | "interviews" | "applied" | "saved" | "archived";
export const GROUP_TITLES: Record<GroupId, string> = {
  need: "Needs you", new: "New", interviews: FEATURES.interviews ? "Interviews and offers" : "Interviewing and offers",
  applied: "Applied", saved: "Saved", archived: "Archived",
};
/** How many rows a group shows until the person asks for the rest. */
export const GROUP_FIRST: Partial<Record<GroupId, number>> = { need: 6, new: 8, applied: 8, saved: 0, archived: 0 };
/** An added job nobody decided about is new for this long; after that it stands under Saved. */
export const NEW_DAYS = 14;
export const RESULTS_FIRST = 60;

/** What waits on a job: "check" lines, "pdfs" to make, "send" once they are made, or a "posting" to add. */
export type NeedKind = "check" | "pdfs" | "send" | "posting";
const NEED_ORDER: NeedKind[] = ["check", "send", "pdfs", "posting"];

/** Flagged lines still open per job. A job that is missing here has not been read yet. */
export type OpenLines = Record<string, number>;

const beforeApplying = (job: JobFolderSummary) => effectiveStatus(job) === "saved" && !isArchived(job);
const fresh = (job: JobFolderSummary, now: Date) => job.tracker === null && now.getTime() - Date.parse(job.createdAt) < NEW_DAYS * 86_400_000;

/** What a job needs from the person, or null. Drafts first; a posting nobody could read only while the job is new. */
export function needOf(job: JobFolderSummary, lines: OpenLines, now = new Date()): NeedKind | null {
  if (!beforeApplying(job)) return null;
  if (readyToSend(job)) return (lines[job.id] ?? 0) > 0 ? "check" : job.hasPdfs ? "send" : "pdfs";
  return job.health?.posting === "missing" && fresh(job, now) ? "posting" : null;
}

export function groupOf(job: JobFolderSummary, lines: OpenLines, now = new Date()): GroupId {
  if (isArchived(job)) return "archived";
  if (needOf(job, lines, now)) return "need";
  const status = effectiveStatus(job);
  if (status === "interviewing" || status === "offer") return "interviews";
  if (status === "applied") return "applied";
  return fresh(job, now) ? "new" : "saved";
}

// ---- What a row says ----

const list = (words: string[]) => words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
const clean = (text: string) => text.trim().replace(/^[-•*]\s*/, "").replace(/\s+/g, " ").replace(/\.$/, "");
const NO_CLEARANCE = /\b(?:no|not|without|isn't|aren't)\b[^.]*\bclearance\b|\bclearance\b[^.]*\b(?:not (?:be )?(?:required|needed|necessary)|optional|preferred|a plus)\b/i;
/** The posting's own line, when it asks for a clearance or citizenship. */
const mustHold = (line: string | null | undefined) => line && (/\bclearance\b/i.test(line) && !NO_CLEARANCE.test(line) || /\bmust be (?:a |an )?(?:u\.?s\.?|united states|\w+) citizens?\b/i.test(line)) ? clean(line) : null;
/** Kinds of work whose names are tools or skills. A capitalized word outside them may be a place or the start of a sentence. */
const TOOL_KINDS = new Set(["integrations-apis", "automation-scripting", "data-analysis", "dashboards-bi", "data-engineering", "ai-llm", "ai-agents", "prompt-rag", "software-engineering", "backend-services", "frontend-web", "cloud-devops", "databases", "version-control", "testing-qa", "design-ux"]);
const PLAIN_WORD = /^(?:agents?|apis?|analy\w*|automat\w*|benchmarks?|cloud|coding|containers?|databases?|debug\w*|infrastructure|ingestion|integrations?|metrics|programming|prompts?|prototyp\w*|quer(?:y|ies)|reporting|repositor\w*|rest|retrieval|schemas?|scripts?|scripting|servers?|services?|tests?|testing|usability|visual\w*|warehous\w*)$/i;
/** Tools and skills by name that those kinds of work don't list, in any field. */
const TOOL_NAMES = new Set("Angular Ansible AutoCAD CAD CRM Databricks Datadog Elasticsearch ERP Figma GAAP GCP Grafana HubSpot Illustrator InDesign Jenkins Jira Linux Marketo MATLAB NetSuite Oracle Photoshop Quickbooks Rails Redshift Revit Rust Salesforce SAP Scala SEO ServiceNow Snowflake SolidWorks Splunk SSIS Stata Terraform Unix VBA Vue Windows Workday Zendesk".split(" "));
/** Whether a name the posting reader marked is surely a tool or skill; the reader also marks other capitalized words. */
const surelyNamed = (name: string) => /^[A-Za-z][A-Za-z.+#]*$/.test(name) && name !== "PhD" && (TOOL_NAMES.has(name) || /[a-z][A-Z]/.test(name) || (name === "REST" || !PLAIN_WORD.test(name)) && capabilitiesIn(name).some((kind) => TOOL_KINDS.has(kind)));
const namedTools = (tools: string[]) => list(tools.filter(surelyNamed).slice(0, 2)) || null;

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

/** The pay column: the posting's amounts, short enough for one cell ("$128k to $156k"), or nothing. A year is not said. */
export function payWords(pay: string | null | undefined): string | null {
  const words = normalPayText(pay ?? null);
  if (!words || !/\d/.test(words)) return null;
  return words.replace(/\d{1,3}(?:,\d{3})+(?!\d)/g, (amount) => { const value = Number(amount.replace(/,/g, "")); return value >= 10_000 ? `${value / 1000}k` : amount; })
    .replace(/\s*[–—-]\s*(?=[$£€\d])/g, " to ").replace(/(?:\s*\/\s*| an? )(?:year|yr)\b/g, "");
}
/** The place column: nothing for a job whose posting nobody could read. */
export const placeWords = (job: Pick<JobFolderSummary, "location" | "health">): string | null => job.health?.posting === "missing" ? null : job.location;

/** Clashes with what the person typed in the search settings, in words that name the posting's side. */
const FLAG_WORDS: Array<[RegExp, (value: string) => string]> = [
  [/^Pay below your floor \((.+)\)$/, (pay) => `Pays ${normalPayText(pay) ?? pay}, under your minimum`],
  [/^Work setup: (.+)$/, (setup) => `${setup === "onsite" ? "On-site" : setup.charAt(0).toUpperCase() + setup.slice(1)}, not a setup you search for`],
  [/^Level: (.+)$/, (level) => `${level.charAt(0).toUpperCase() + level.slice(1)} level, not one you search for`],
  [/^(5 days in the office|Contract or temporary|Travel: .+)$/, (text) => text],
];
export function matchFlag(item: Pick<InboxItem, "fit">): string | null {
  for (const [pattern, words] of FLAG_WORDS) for (const flag of item.fit.flags) { const found = pattern.exec(flag); if (found) return words(found[1]!); }
  return null;
}

/** An interviewing job's next round, read by the page: the step, and the interview day when one is set. */
export type NextRound = InterviewStep | null;

/** Where a job stands, in plain words that need no heading: in search results and in an open row. */
export function stateWords(job: JobFolderSummary, lines: OpenLines, rounds: Record<string, NextRound> = {}, now = new Date()): string {
  const today = localDay(now);
  if (job.tracker?.archivedAt && effectiveStatus(job) === "saved") return "Not for me";
  if (isArchived(job)) return job.tracker?.archivedAt && !["rejected", "withdrawn"].includes(effectiveStatus(job)) ? `${TRACKER_LABELS[effectiveStatus(job)]}, archived` : TRACKER_LABELS[effectiveStatus(job)];
  const need = needOf(job, lines, now);
  if (need) return need === "check" ? `Check ${plural(lines[job.id]!, "line")}` : need === "pdfs" ? "Make the PDFs" : need === "send" ? "Not sent yet" : "Add the posting";
  const status = effectiveStatus(job);
  if (status === "offer") return "Offer";
  if (groupOf(job, lines, now) === "interviews") {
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
 * its heading (groupHead). `quiet` marks a plain fact among rows that ask for something.
 */
export function rowFact(group: GroupId, job: JobFolderSummary, head: GroupHead, lines: OpenLines, rounds: Record<string, NextRound> = {}, now = new Date()): { text: string; quiet?: boolean } {
  const words = stateWords(job, lines, rounds, now), today = localDay(now);
  // A row held where it was opened, after its decision, says what it is now.
  if (groupOf(job, lines, now) !== group) return { text: words, quiet: true };
  if (group === "need") return head.note && needOf(job, lines, now) === "pdfs" ? { text: dateWords(localDay(new Date(job.createdAt)), today), quiet: true } : { text: words };
  if (group === "new") return { text: postingAsk(job) ?? "" };
  if (group === "saved") return { text: dateWords(localDay(new Date(job.createdAt)), today) };
  if (group === "applied") return { text: words === "Applied" ? "" : sentenceStart(words.replace(/^Applied /, "")) };
  return { text: words };
}
const sentenceStart = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export type GroupHead = { note?: string; label?: string };
/** What a heading says for all its rows: the step most of them share, and what the last column holds. */
export function groupHead(group: GroupId, entries: Entry[], lines: OpenLines, now = new Date()): GroupHead {
  if (group === "need") {
    const pdfs = entries.filter((entry) => entry.kind === "job" && needOf(entry.job, lines, now) === "pdfs").length;
    return pdfs < 2 ? {} : { note: pdfs === entries.length ? "Written. Make the PDFs." : "Written. Make the PDFs, unless the row says something else.", label: "Added" };
  }
  return { label: { new: "What it asks for", interviews: "Where it stands", applied: "Applied", saved: "Added", archived: "How it ended" }[group] };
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

/** The row a person has open stays where it was opened, whatever they decide on it, until they go on. */
export type HeldRow = { id: string; group: GroupId; at: number };

/** Every job and new match in its group and order. Matches come ranked; the person's own new jobs stand before them. */
export function listGroups({ jobs, matches = [], lines, rounds = {}, sort = "added", held = null, waiting = new Set(), now = new Date() }: {
  jobs: JobFolderSummary[]; matches?: InboxItem[]; lines: OpenLines; rounds?: Record<string, NextRound>; sort?: JobsSort; held?: HeldRow | null;
  /** Jobs in the queue for Agy: the queue above the list names them, so no group does. */
  waiting?: Set<string>; now?: Date;
}): ListedGroup[] {
  const groups: Record<GroupId, Entry[]> = { need: [], new: [], interviews: [], applied: [], saved: [], archived: [] };
  const chosen = chosenOrder(sort);
  const day = (job: JobFolderSummary) => { const step = rounds[job.id]; return step && step.state !== "done" ? roundDay(step.date) ?? "9999" : "9999"; };
  const kind = new Map(jobs.map((job) => [job.id, needOf(job, lines, now)]));
  const applied = new Map(jobs.map((job) => [job.id, effectiveAppliedAt(job) ?? ""]));
  const today = new Set(jobs.filter((job) => appliedToday(job, now)).map((job) => job.id));
  const order: Partial<Record<GroupId, (a: JobFolderSummary, b: JobFolderSummary) => number>> = {
    need: (a, b) => NEED_ORDER.indexOf(kind.get(a.id)!) - NEED_ORDER.indexOf(kind.get(b.id)!),
    interviews: (a, b) => Number(effectiveStatus(b) === "offer") - Number(effectiveStatus(a) === "offer") || day(a).localeCompare(day(b)),
    // Marked applied today stands first for the rest of the day: "Not sent yet" is on its row (lead-changes 17a).
    applied: (a, b) => Number(today.has(b.id)) - Number(today.has(a.id)) || (sort === "added" ? applied.get(b.id)!.localeCompare(applied.get(a.id)!) : 0),
  };
  for (const job of jobs) if (!waiting.has(job.id) || !beforeApplying(job)) groups[groupOf(job, lines, now)].push({ kind: "job", id: job.id, job });
  for (const id of Object.keys(groups) as GroupId[]) groups[id].sort((a, b) => a.kind === "job" && b.kind === "job" ? order[id]?.(a.job, b.job) || chosen(a.job, b.job) || newest(a.job, b.job) : 0);
  groups.new.push(...matches.filter((item) => item.status === "new").map((item): Entry => ({ kind: "match", id: item.id, item })));
  if (held) keepPlace(groups, held, jobs, matches);
  return (Object.keys(groups) as GroupId[]).map((id) => ({ id, entries: groups[id] }));
}

function keepPlace(groups: Record<GroupId, Entry[]>, held: HeldRow, jobs: JobFolderSummary[], matches: InboxItem[]): void {
  const job = jobs.find((candidate) => candidate.id === held.id), item = matches.find((candidate) => candidate.id === held.id);
  if (!job && !item) return;
  for (const id of Object.keys(groups) as GroupId[]) groups[id] = groups[id].filter((entry) => entry.id !== held.id);
  groups[held.group].splice(held.at, 0, job ? { kind: "job", id: job.id, job } : { kind: "match", id: item!.id, item: item! });
}

/** Where a row stands now, to hold it there while it is open. */
export function placeOfRow(groups: ListedGroup[], id: string): HeldRow | null {
  for (const group of groups) { const at = group.entries.findIndex((entry) => entry.id === id); if (at >= 0) return { id, group: group.id, at }; }
  return null;
}

/** Whether a row still asks for a decision, now that things may have changed under it. */
export const stillWaits = (entry: Entry, lines: OpenLines, now = new Date()) => entry.kind === "match" ? entry.item.status === "new" : ["need", "new"].includes(groupOf(entry.job, lines, now));

/** The row to open after this one: further down its group, then from the group's top, then the other group. */
export function nextWaiting(groups: ListedGroup[], id: string, lines: OpenLines, now = new Date()): Entry | null {
  const own = groups.find((group) => group.entries.some((entry) => entry.id === id));
  const at = own?.entries.findIndex((entry) => entry.id === id) ?? -1;
  const others = (["need", "new"] as const).filter((group) => group !== own?.id).flatMap((group) => groups.find((candidate) => candidate.id === group)?.entries ?? []);
  return [...(own?.entries.slice(at + 1) ?? []), ...(own?.entries.slice(0, at) ?? []), ...others].find((entry) => entry.id !== id && stillWaits(entry, lines, now)) ?? null;
}

// ---- The sentence at the top ----

export const entryCompany = (entry: Entry) => entry.kind === "job" ? jobCompany(entry.job) : entry.item.company ?? entry.item.title ?? "this job";
export type HeadStep = { id: string; sentence: string; /** "show" unfolds the row in the list; "open" goes to the job. */ act: "show" | "open"; label: string };

export function entrySentence(entry: Entry, lines: OpenLines, now = new Date()): string {
  const name = entryCompany(entry);
  if (entry.kind === "match") return decide(name, matchAsk(entry.item));
  const need = needOf(entry.job, lines, now);
  if (need === "check") return `Check ${plural(lines[entry.id]!, "line")} before you apply to ${name}.`;
  if (need === "pdfs") return `Finish your application to ${name}.`;
  if (need === "send") return `Send your application to ${name}.`;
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
  const need = entries("need").find((entry) => stillWaits(entry, lines, now));
  if (need) return needOf((need as Extract<Entry, { kind: "job" }>).job, lines, now) === "posting" ? open(need, entrySentence(need, lines, now)) : { id: need.id, sentence: entrySentence(need, lines, now), act: "show", label: "Show it" };
  const past = interviews.find(({ action, step }) => action === "debrief" && !step.over);
  if (past) return open(past.entry, `Write down how the ${entryCompany(past.entry)} interview went.`);
  const prepare = interviews.find(({ action }) => action === "prepare");
  if (prepare) return open(prepare.entry, `Prepare for your interview with ${entryCompany(prepare.entry)}.`);
  const fresh = entries("new").find((entry) => stillWaits(entry, lines, now));
  return fresh ? { id: fresh.id, sentence: entrySentence(fresh, lines, now), act: "show", label: "Show it" } : null;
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
  return ({ ready: "need", drafted: "need", interviewing: "interviews", offer: "interviews", applied: "applied", saved: "saved", archived: "archived" } as Record<string, GroupId>)[status] ?? null;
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

/** Calendar days from a date (a local day, or a moment) to now; a day ahead counts as today. */
function daysSince(value: string, now: Date): number | null {
  const date = parseDay(value);
  if (Number.isNaN(date.getTime())) return null;
  const day = (at: Date) => Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());
  return Math.max(0, Math.round((day(now) - day(date)) / 86_400_000));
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
/** The one fact a card shows, by column: fit before applying, then how long ago, the interview round, or the offer's age. */
export function cardFact(job: JobFolderSummary, now = new Date()): { text: string; title?: string } | null {
  const status = statusGroupOf(job);
  if (status === "saved" || status === "drafted") return job.rating === null ? null : { text: `Fit ${job.rating.toFixed(1)} of 5` };
  if (status === "interviewing") return FEATURES.interviews && job.interviewRoundLabel ? { text: job.interviewRoundLabel } : null;
  if (status !== "applied" && status !== "offer") return null;
  const since = status === "applied" ? effectiveAppliedAt(job) : offerDate(job);
  const days = since ? daysSince(since, now) : null;
  if (days === null) return null;
  const text = days === 0 ? "Today" : days === 1 ? "Yesterday" : `${days} days ago`;
  return { text, title: `${TRACKER_LABELS[status]} ${text.toLowerCase()}` };
}

