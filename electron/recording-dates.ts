// Corrects dates the app wrote before it read a recording's own date (#730): until then every recording without a date in
// its name carried the day its file was added, in Get better, in the interview facts, and in story notes. A date is
// changed only where the app wrote it for that recording: `.sensei/interview-updates.json` holds the files as they were
// before each recording, so what each one wrote is known. The copies Undo uses are corrected the same way, so Undo still
// works. Words are never touched, and a second run finds nothing to change.
import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import { localDay, parseDay } from "../src/shared/dates";
import { GET_BETTER_PATH } from "../src/shared/get-better";
import { recordingLabel } from "../src/shared/recordings";
import { questionSimilarity } from "../src/shared/similarity";
import { backupContentFile } from "./content-refresh";
import { allDebriefReviews } from "./debrief-review";
import { FILES, FILES_LOCK, UPDATES, factsOfRecording, readUpdates, type InterviewUpdate } from "./get-better";
import { readJson, readTextFile, writeJsonAtomic, writeTextAtomic } from "./persistence";
import { INTERVIEW_STORIES_RECORD, STORY_BANK_FILE } from "./story-bank-write";
import { CAREER_LOCK, withWriteLock } from "./write-lock";
import { assertInsideWorkspace, workspaceFile } from "./workspace";

/** The whole change, written before any file changes, so one cut off halfway is finished at the next start. */
const JOURNAL = ".sensei/recording-dates.json";

type Files = Record<string, string | null>;
type Item = { id?: unknown; moment?: { quote?: unknown; from?: unknown; date?: unknown } | null; firstSeen?: unknown; lastSeen?: unknown };
type Question = { question?: unknown; times?: unknown; lastAsked?: unknown };
type List = { items?: Item[]; questions?: Question[] };
/** A recording whose own date is known: its day, the day the app wrote before (`wrote`), and what it was called. */
type Known = { day: string; wrote: Set<string>; title: string | null; oldLabel: string; words: string };
/** Which recording wrote each date in the list, at one point in time. */
type Origin = { first: Map<string, string>; last: Map<string, string>; asked: Map<string, { base: string | null; by: Array<{ path: string; wrote: string }> }>; stories: Map<string, string> };

const file = (workspace: string, path: string) => assertInsideWorkspace(workspace, workspaceFile(workspace, path));
const read = (workspace: string, path: string) => readTextFile(file(workspace, path)).catch(() => null);
const sha = (value: string | null) => (value === null ? null : createHash("sha256").update(value).digest("hex"));
const flat = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const str = (value: unknown): string | null => (typeof value === "string" ? value : null);
const parseList = (text: string | null): List | null => { try { const value = JSON.parse(text ?? "null") as List | null; return value && typeof value === "object" ? value : null; } catch { return null; } };
const items = (list: List | null) => (Array.isArray(list?.items) ? list.items.filter((item) => item && typeof item.id === "string") : []);
const questions = (list: List | null) => (Array.isArray(list?.questions) ? list.questions.filter((entry) => entry && typeof entry.question === "string") : []);

/** The app's own source note on a record row; nothing else writes this form. */
const LOCATOR = /Interview debrief (\d{4}-\d{2}-\d{2}) \((debrief\/[^)]+)\)/g;
const locators = (text: string | null) => [...(text ?? "").matchAll(LOCATOR)].map((match) => ({ date: match[1]!, path: match[2]!, whole: match[0] }));
const storyBlocks = (text: string) => text.split(/(?=^##\s+S\d+\b)/m);
const storyId = (block: string) => /^##\s+(S\d+)\b/.exec(block)?.[1] ?? null;

export async function correctRecordingDates(workspace: string, now = new Date()): Promise<{ changed: string[] }> {
  return withWriteLock(FILES_LOCK, () => withWriteLock(CAREER_LOCK, async () => {
    const finished = await applyJournal(workspace, now);
    const current: Files = Object.fromEntries(await Promise.all(FILES.map(async (path) => [path, await read(workspace, path)] as const)));
    if (FILES.every((path) => current[path] === null)) return { changed: finished };
    const updates = await readUpdates(workspace);
    const next = await corrected(workspace, current, updates);
    const files: Journal["files"] = FILES.filter((path) => next.current[path] !== current[path]).map((path) => ({ path, was: sha(current[path] ?? null), text: next.current[path]! }));
    if (JSON.stringify(next.updates) !== JSON.stringify(updates)) files.unshift({ path: UPDATES, was: sha(await read(workspace, UPDATES)), text: `${JSON.stringify({ updates: next.updates }, null, 2)}\n` });
    if (!files.length) return { changed: finished };
    await writeJsonAtomic(file(workspace, JOURNAL), { files });
    return { changed: [...new Set([...finished, ...await applyJournal(workspace, now)])] };
  }));
}

type Journal = { files: Array<{ path: string; was: string | null; text: string }> };
/** Writes what the journal holds, except a file something else changed since; then forgets it. */
async function applyJournal(workspace: string, now: Date): Promise<string[]> {
  const journal = await readJson<Journal>(file(workspace, JOURNAL)).catch(() => null);
  const changed: string[] = [];
  const allowed: string[] = [UPDATES, ...FILES];
  for (const entry of Array.isArray(journal?.files) ? journal.files : []) {
    if (!allowed.includes(entry?.path) || typeof entry.text !== "string") continue;
    if (sha(await read(workspace, entry.path)) !== entry.was) continue;
    if (entry.path !== UPDATES) await backupContentFile(workspace, entry.path, now);
    await writeTextAtomic(file(workspace, entry.path), entry.text);
    changed.push(entry.path);
  }
  if (journal) await rm(file(workspace, JOURNAL), { force: true });
  return changed;
}

/** The current files and the updates' copies with every date the app got wrong put right. */
async function corrected(workspace: string, current: Files, updates: InterviewUpdate[]): Promise<{ current: Files; updates: InterviewUpdate[] }> {
  // Oldest first, without the undone ones: those left no trace.
  const chain = updates.filter((update) => !update.undone).reverse();
  const states: Files[] = [...chain.map((update) => update.before), current];
  /** The file after update `at` is exactly what the app left. */
  const verified = (at: number, path: string) => sha(states[at + 1]![path] ?? null) === chain[at]!.after[path];
  const reviews = (await allDebriefReviews(workspace)).filter((review) => !review.path.startsWith("debrief/mocks/"));

  const known = new Map<string, Known>();
  const paths = new Set([...chain.map((update) => update.source), ...reviews.map((review) => review.path), ...states.flatMap((state) => locators(state[INTERVIEW_STORIES_RECORD] ?? null).map((entry) => entry.path))]);
  for (const path of paths) {
    if (!path.startsWith("debrief/") || path.startsWith("debrief/mocks/") || path.split("/").includes("..")) continue;
    const facts = await factsOfRecording(workspace, path).catch(() => null);
    if (!facts || facts.dateFrom === "added") continue;
    known.set(path, { day: facts.date, wrote: new Set([facts.dayBefore]), title: facts.title, oldLabel: recordingLabel(path, null), words: flat(facts.text) });
  }
  if (!known.size) return { current, updates };

  // What each update wrote, from the difference it made.
  const wroteAt = chain.map((update, at) => {
    const [before, after] = [states[at]!, states[at + 1]!];
    const found: string[] = [];
    if (verified(at, INTERVIEW_STORIES_RECORD)) { const old = new Set(locators(before[INTERVIEW_STORIES_RECORD] ?? null).map((entry) => entry.whole)); found.push(...locators(after[INTERVIEW_STORIES_RECORD] ?? null).filter((entry) => entry.path === update.source && !old.has(entry.whole)).map((entry) => entry.date)); }
    if (verified(at, GET_BETTER_PATH)) {
      const [was, is] = [parseList(before[GET_BETTER_PATH] ?? null), parseList(after[GET_BETTER_PATH] ?? null)];
      const asked = new Set(questions(was).map((entry) => entry.question));
      const moments = new Map(items(was).map((item) => [item.id, JSON.stringify(item.moment)]));
      found.push(...questions(is).filter((entry) => !asked.has(entry.question)).flatMap((entry) => str(entry.lastAsked) ?? []));
      found.push(...items(is).filter((item) => item.moment && JSON.stringify(item.moment) !== moments.get(item.id)).flatMap((item) => str(item.moment?.date) ?? []));
    }
    if (found[0]) known.get(update.source)?.wrote.add(found[0]);
    return found[0] ?? known.get(update.source)?.wrote.values().next().value ?? null;
  });

  // The start of the history: older dates are matched to a recording by its own words, or stay as they are.
  const base: Origin = { first: new Map(), last: new Map(), asked: new Map(), stories: new Map() };
  const start = parseList(states[0]![GET_BETTER_PATH] ?? null);
  for (const item of items(start)) {
    const { quote, date } = item.moment ?? {};
    const from = [...known].filter(([, facts]) => str(quote) && facts.words.includes(flat(quote as string)) && facts.wrote.has(String(date)));
    if (from.length !== 1) continue;
    base.last.set(String(item.id), from[0]![0]);
    if (item.firstSeen === date) base.first.set(String(item.id), from[0]![0]);
  }
  for (const entry of questions(start)) {
    // A list started from older reviews carried the day each was read (`startGetBetter`).
    const by = reviews.flatMap((review) => {
      const facts = known.get(review.path);
      const wrote = str(entry.lastAsked);
      const dated = facts && wrote && (facts.wrote.has(wrote) || (!review.update && localDay(parseDay(review.reviewedAt)) === wrote));
      return dated && review.answers.some((answer) => flat(answer.question) === flat(String(entry.question)) || questionSimilarity(answer.question, String(entry.question)) >= 0.5) ? [{ path: review.path, wrote }] : [];
    });
    base.asked.set(String(entry.question), { base: by.length ? null : str(entry.lastAsked), by });
  }

  // Walk the updates, noting which recording each date came from, and correct every state with what is known by then.
  let origin = base;
  const fixed: Files[] = [];
  states.forEach((state, at) => {
    if (at > 0) origin = after(origin, states[at - 1]!, state, chain[at - 1]!.source, wroteAt[at - 1] ?? null);
    fixed.push({
      ...state,
      ...(state[GET_BETTER_PATH] ? { [GET_BETTER_PATH]: correctList(state[GET_BETTER_PATH]!, origin, known) } : {}),
      ...(state[INTERVIEW_STORIES_RECORD] ? { [INTERVIEW_STORIES_RECORD]: correctRecord(state[INTERVIEW_STORIES_RECORD]!, known) } : {}),
      ...(state[STORY_BANK_FILE] ? { [STORY_BANK_FILE]: correctStories(state[STORY_BANK_FILE]!, state[INTERVIEW_STORIES_RECORD] ?? "", origin, known) } : {}),
    });
  });
  const byId = new Map(chain.map((update, at) => [update.id, {
    ...update, before: fixed[at]! as InterviewUpdate["before"],
    // A state that isn't what the app left keeps its old mark, so Undo still refuses it.
    after: Object.fromEntries(Object.keys(update.after).map((path) => [path, verified(at, path) ? sha(fixed[at + 1]![path] ?? null) : update.after[path]!])),
  }]));
  return { current: fixed.at(-1)!, updates: updates.map((update) => (update.undone ? update : byId.get(update.id) ?? update)) };
}

function after(origin: Origin, was: Files, is: Files, source: string, wrote: string | null): Origin {
  const next: Origin = { first: new Map(origin.first), last: new Map(origin.last), asked: new Map(origin.asked), stories: new Map(origin.stories) };
  const [before, now] = [parseList(was[GET_BETTER_PATH] ?? null), parseList(is[GET_BETTER_PATH] ?? null)];
  const old = new Map(items(before).map((item) => [item.id, item]));
  for (const item of items(now)) {
    const id = String(item.id);
    const earlier = old.get(item.id);
    if (!earlier) { next.first.set(id, source); next.last.set(id, source); }
    else if (item.moment && JSON.stringify(item.moment) !== JSON.stringify(earlier.moment)) next.last.set(id, source);
  }
  const asked = new Map(questions(before).map((entry) => [entry.question, entry]));
  for (const entry of questions(now)) {
    const key = String(entry.question);
    const earlier = asked.get(entry.question);
    if (earlier && Number(entry.times) <= Number(earlier.times)) continue;
    const from = earlier ? next.asked.get(key) ?? { base: str(earlier.lastAsked), by: [] } : { base: null, by: [] };
    next.asked.set(key, wrote ? { base: from.base, by: [...from.by, { path: source, wrote }] } : { base: str(entry.lastAsked), by: [] });
  }
  const stories = new Set(storyBlocks(was[STORY_BANK_FILE] ?? "").map(storyId));
  for (const block of storyBlocks(is[STORY_BANK_FILE] ?? "")) { const id = storyId(block); if (id && !stories.has(id)) next.stories.set(id, source); }
  return next;
}

const latest = (days: Array<string | null>) => days.filter((day): day is string => Boolean(day)).sort().at(-1) ?? null;

function correctList(text: string, origin: Origin, known: Map<string, Known>): string {
  const list = parseList(text);
  if (!list) return text;
  let changed = false;
  /** The right day for a date one recording wrote; the same date when it was right or isn't the app's. */
  const right = (path: string | undefined, date: unknown) => { const facts = path ? known.get(path) : undefined; return facts && facts.wrote.has(String(date)) ? facts.day : date; };
  const set = <T extends object>(target: T, key: keyof T, value: unknown) => { if (target[key] !== value) { target[key] = value as T[keyof T]; changed = true; } };
  for (const item of items(list)) {
    const from = origin.last.get(String(item.id));
    const facts = from ? known.get(from) : undefined;
    if (item.moment && facts && facts.words.includes(flat(String(item.moment.quote)))) {
      if (facts.title && facts.wrote.has(String(item.moment.date)) && item.moment.from === facts.oldLabel) set(item.moment, "from", facts.title);
      set(item.moment, "date", right(from, item.moment.date));
    }
    set(item, "lastSeen", right(from, item.lastSeen));
    set(item, "firstSeen", right(origin.first.get(String(item.id)), item.firstSeen));
  }
  for (const entry of questions(list)) {
    const from = origin.asked.get(String(entry.question));
    // Only the day the app itself worked out is replaced: the latest of every time it was asked.
    if (from?.by.length && entry.lastAsked === latest([from.base, ...from.by.map((ask) => ask.wrote)])) set(entry, "lastAsked", latest([from.base, ...from.by.map((ask) => known.get(ask.path)?.day ?? ask.wrote)]));
  }
  return changed ? `${JSON.stringify(list, null, 2)}\n` : text;
}

function correctRecord(text: string, known: Map<string, Known>): string {
  return text.split("\n").map((line) => {
    if (!/^\|\s*context:/.test(line)) return line;
    const first = locators(line)[0];
    let next = line.replace(LOCATOR, (whole, date: string, path: string) => { const facts = known.get(path); return facts?.wrote.has(date) ? `Interview debrief ${facts.day} (${path})` : whole; });
    // A fact with no year in its words took the year of that wrong date (`fileFacts`).
    const facts = first ? known.get(first.path) : undefined;
    if (first && facts?.wrote.has(first.date) && facts.day.slice(0, 4) !== first.date.slice(0, 4)) {
      const cells = next.split("|");
      const quote = /^\s*As said in an interview: "([^"]*)/.exec(cells[5] ?? "")?.[1];
      if (cells[2]?.trim() === first.date.slice(0, 4) && quote !== undefined && !/\b(?:19|20)\d{2}\b/.test(quote)) { cells[2] = ` ${facts.day.slice(0, 4)} `; next = cells.join("|"); }
    }
    return next;
  }).join("\n");
}

function correctStories(text: string, record: string, origin: Origin, known: Map<string, Known>): string {
  const rows = record.split("\n").filter((line) => /^\|\s*context:/.test(line)).map((line) => ({ id: line.split("|")[1]!.trim().toLowerCase(), from: locators(line)[0]?.path }));
  return storyBlocks(text).map((block) => {
    const id = storyId(block);
    const path = (id && origin.stories.get(id)) || rows.find((row) => row.from && block.toLowerCase().includes(row.id))?.from;
    const facts = path ? known.get(path) : undefined;
    return facts ? block.replace(/As told in an interview \((\d{4}-\d{2}-\d{2})\)/, (whole, date: string) => (facts.wrote.has(date) ? `As told in an interview (${facts.day})` : whole)) : block;
  }).join("");
}
