// Get better (U204): one coaching list for the candidate, kept current from every interview and mock they record.
// Agy edits it as each transcript is read (it returns the whole list, rewritten: items updated, marked improving or
// done, merged, dropped, or added); the app checks that every new moment is the transcript's own words and writes
// profile/get_better.json. The same file holds what the candidate should keep doing (with the phrases that sound like
// them) and the questions interviewers ask, most asked first. Interview prep, mocks, letters, and answers read it.
import { z } from "zod";
import { questionSimilarity } from "./similarity";

export const GET_BETTER_PATH = "profile/get_better.json";
export const COACHING_STATUSES = ["new", "improving", "done"] as const;
export type CoachingStatus = (typeof COACHING_STATUSES)[number];
/** How many active and done items the file keeps; the editor keeps the list short, this only guards it. */
const ACTIVE_LIMIT = 10;
const DONE_LIMIT = 5;
const KEEP_DOING_LIMIT = 10;
const QUESTION_LIMIT = 60;
/** Two questions this alike are the same question asked twice. */
const SAME_QUESTION = 0.5;

const text = (limit: number) => z.string().transform((value) => value.replace(/\s+/g, " ").trim().slice(0, limit));
const momentSchema = z.object({ quote: z.string(), from: z.string(), date: z.string() });
export const coachingItemSchema = z.object({
  id: z.string(),
  /** What to do better, in a few words. */
  better: z.string(),
  /** How, in one line. */
  how: z.string(),
  /** The moment in an interview that shows it: the candidate's words, which interview, and when. Null for an item carried over from older files. */
  moment: momentSchema.nullable(),
  status: z.enum(COACHING_STATUSES),
  firstSeen: z.string().nullable(),
  lastSeen: z.string().nullable(),
});
export type CoachingItem = z.infer<typeof coachingItemSchema>;
export const keepDoingSchema = z.object({ line: z.string(), /** The candidate's own words, for letters and answers to reuse. */ phrase: z.boolean() });
export type KeepDoing = z.infer<typeof keepDoingSchema>;
export const askedQuestionSchema = z.object({ question: z.string(), times: z.number().int().min(1), lastAsked: z.string().nullable() });
export type AskedQuestion = z.infer<typeof askedQuestionSchema>;

export const getBetterSchema = z.object({
  schemaVersion: z.literal(1),
  updatedAt: z.string(),
  items: z.array(coachingItemSchema),
  keepDoing: z.array(keepDoingSchema),
  questions: z.array(askedQuestionSchema),
});
export type GetBetter = z.infer<typeof getBetterSchema>;
export const emptyGetBetter = (now = new Date()): GetBetter => ({ schemaVersion: 1, updatedAt: now.toISOString(), items: [], keepDoing: [], questions: [] });

/** Agy's edit of the list (lenient: an item that can't be read is left out, not the whole reply). */
const replyItem = z.object({
  id: z.unknown().transform((value) => (typeof value === "string" && value.trim() ? value.trim() : null)),
  better: text(160).pipe(z.string().min(3)),
  how: text(300).default(""),
  quote: text(400).default(""),
  status: z.unknown().transform((value): CoachingStatus => (COACHING_STATUSES as readonly string[]).includes(String(value)) ? value as CoachingStatus : "new"),
});
const replyKeep = z.object({ line: text(200).pipe(z.string().min(2)), phrase: z.boolean().default(false), quote: text(400).default("") });
const lenient = <T extends z.ZodTypeAny>(schema: T, limit: number) => z.array(z.unknown()).transform((items) => items.flatMap((item) => { const parsed = schema.safeParse(item); return parsed.success ? [parsed.data as z.infer<T>] : []; }).slice(0, limit));
export const coachingReplySchema = z.unknown().transform((value) => {
  if (!value || typeof value !== "object") return null;
  const raw = value as { items?: unknown; keepDoing?: unknown };
  if (!Array.isArray(raw.items)) return null;
  return { items: lenient(replyItem, 20).parse(raw.items), keepDoing: lenient(replyKeep, 20).parse(Array.isArray(raw.keepDoing) ? raw.keepDoing : []) };
});
export type CoachingReply = NonNullable<z.infer<typeof coachingReplySchema>>;
export const questionsReplySchema = z.array(z.unknown()).transform((items) => items.flatMap((item) => (typeof item === "string" && item.trim().length >= 8 ? [item.replace(/\s+/g, " ").trim().slice(0, 240)] : [])).slice(0, 25)).default([]);

/** The JSON schema parts for `agy -p` (debrief and mock reviews both use them). */
export const COACHING_JSON_SCHEMA = {
  type: "object", required: ["items", "keepDoing"],
  properties: {
    items: { type: "array", items: { type: "object", required: ["id", "better", "how", "quote", "status"], properties: { id: { type: ["string", "null"] }, better: { type: "string" }, how: { type: "string" }, quote: { type: "string" }, status: { type: "string", enum: [...COACHING_STATUSES] } } } },
    keepDoing: { type: "array", items: { type: "object", required: ["line", "phrase", "quote"], properties: { line: { type: "string" }, phrase: { type: "boolean" }, quote: { type: "string" } } } },
  },
} as const;
export const QUESTIONS_JSON_SCHEMA = { type: "array", items: { type: "string" } } as const;

const normal = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const said = (text: string, quote: string) => normal(quote).length >= 3 && normal(text).includes(normal(quote));

/** What Agy is shown of the list: the items with their IDs, so an update names the item it updates. */
export const coachingForAgy = (file: GetBetter) => ({
  items: file.items.map((item) => ({ id: item.id, better: item.better, how: item.how, status: item.status, lastSeen: item.lastSeen })),
  keepDoing: file.keepDoing,
});

/**
 * Applies Agy's rewritten list. An item Agy kept keeps its ID and first-seen date; it takes this interview's moment
 * only when the quote is the transcript's own words. A new item needs that quote (T1: coaching points at what was
 * really said). An item Agy was shown and left out is dropped; one added since it read the list is kept. A phrase is kept only when the candidate said it here or it was
 * already in the list.
 */
export function applyCoaching(file: GetBetter, reply: CoachingReply | null, source: { text: string; from: string; date: string; /** The item IDs Agy was shown; others came in since and are kept. */ shown?: string[] }): { file: GetBetter; added: number; updated: number; done: number; dropped: number; refused: string[] } {
  if (!reply) return { file, added: 0, updated: 0, done: 0, dropped: 0, refused: [] };
  const refused: string[] = [];
  let next = Math.max(0, ...file.items.map((item) => Number(/^c(\d+)$/.exec(item.id)?.[1] ?? 0))) + 1;
  const seen = new Set<string>();
  let added = 0;
  let updated = 0;
  let done = 0;
  const items: CoachingItem[] = [];
  for (const proposal of reply.items) {
    const existing = proposal.id ? file.items.find((item) => item.id === proposal.id && !seen.has(item.id)) : undefined;
    const here = said(source.text, proposal.quote);
    if (!existing) {
      if (!here) { refused.push(`"${proposal.better}": the moment isn't in this interview word for word`); continue; }
      items.push({ id: `c${next++}`, better: proposal.better, how: proposal.how, moment: { quote: proposal.quote, from: source.from, date: source.date }, status: proposal.status === "done" ? "new" : proposal.status, firstSeen: source.date, lastSeen: source.date });
      added += 1;
      continue;
    }
    seen.add(existing.id);
    const item: CoachingItem = {
      ...existing, better: proposal.better, how: proposal.how || existing.how, status: proposal.status,
      moment: here ? { quote: proposal.quote, from: source.from, date: source.date } : existing.moment,
      lastSeen: here ? source.date : existing.lastSeen,
    };
    if (item.status === "done" && existing.status !== "done") done += 1;
    else if (JSON.stringify(item) !== JSON.stringify(existing)) updated += 1;
    items.push(item);
  }
  const shown = new Set(source.shown ?? file.items.map((item) => item.id));
  for (const item of file.items) if (!seen.has(item.id) && !shown.has(item.id)) { items.push(item); seen.add(item.id); }
  const dropped = file.items.filter((item) => !seen.has(item.id)).length;
  const known = new Set(file.keepDoing.filter((entry) => entry.phrase).map((entry) => normal(entry.line)));
  const keepDoing = reply.keepDoing.filter((entry) => {
    if (!entry.phrase || known.has(normal(entry.line)) || said(source.text, entry.quote || entry.line)) return true;
    refused.push(`"${entry.line}": not the candidate's own words here`);
    return false;
  }).map(({ line, phrase }) => ({ line, phrase }));
  const active = items.filter((item) => item.status !== "done").slice(0, ACTIVE_LIMIT);
  const finished = items.filter((item) => item.status === "done").slice(0, DONE_LIMIT);
  return { file: { ...file, items: [...active, ...finished], keepDoing: dedupe(keepDoing).slice(0, KEEP_DOING_LIMIT) }, added, updated, done, dropped, refused };
}

const dedupe = (entries: KeepDoing[]) => entries.filter((entry, index) => entries.findIndex((other) => normal(other.line) === normal(entry.line)) === index);

/** Adds the questions an interview asked: one asked before counts again (its wording kept); most asked first. */
export function mergeQuestions(list: AskedQuestion[], asked: string[], date: string | null): { questions: AskedQuestion[]; added: number; again: number } {
  const questions = list.map((entry) => ({ ...entry }));
  let added = 0;
  let again = 0;
  const counted = new Set<AskedQuestion>();
  for (const question of asked) {
    const match = questions.find((entry) => normal(entry.question) === normal(question) || questionSimilarity(entry.question, question) >= SAME_QUESTION);
    if (match) {
      if (counted.has(match)) continue;
      counted.add(match);
      match.times += 1;
      if (date && (!match.lastAsked || date > match.lastAsked)) match.lastAsked = date;
      again += 1;
      continue;
    }
    const entry = { question, times: 1, lastAsked: date };
    questions.push(entry);
    counted.add(entry);
    added += 1;
  }
  return { questions: sortQuestions(questions).slice(0, QUESTION_LIMIT), added, again };
}
export const sortQuestions = (questions: AskedQuestion[]) => [...questions].sort((a, b) => b.times - a.times || (b.lastAsked ?? "").localeCompare(a.lastAsked ?? "") || a.question.localeCompare(b.question));

/** The phrases letters and answers reuse: the candidate's own words from Keep doing. */
export const spokenPhrases = (file: GetBetter | null) => (file?.keepDoing ?? []).filter((entry) => entry.phrase).map((entry) => entry.line);
/** What prep and mocks work on: the active items, newest first seen last. */
export const activeCoaching = (file: GetBetter | null) => (file?.items ?? []).filter((item) => item.status !== "done");

/** One plain line for what a transcript changed ("Coaching: 1 added, 2 updated · 1 fact added · 4 questions"). */
export function updateSummary(counts: { coaching: { added: number; updated: number; done: number; dropped: number }; facts: { added: number; updated: number; dropped: number }; stories: { added: number; updated: number }; questions: { added: number; again: number } }): string {
  const part = (label: string, entries: Array<[number, string]>) => {
    const said = entries.filter(([count]) => count > 0).map(([count, word]) => `${count} ${word}`);
    return said.length ? `${label}: ${said.join(", ")}` : null;
  };
  const parts = [
    part("Get better", [[counts.coaching.added, "new"], [counts.coaching.updated, "updated"], [counts.coaching.done, "done"], [counts.coaching.dropped, "dropped"]]),
    part("Facts", [[counts.facts.added, "added"], [counts.facts.updated, "updated"], [counts.facts.dropped, "dropped"]]),
    part("Stories", [[counts.stories.added, "added"], [counts.stories.updated, "updated"]]),
    part("Questions", [[counts.questions.added, "new"], [counts.questions.again, "asked again"]]),
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Nothing new";
}

/**
 * The first list for a candidate with interview files from before U204, built by the app with no Agy call: the fixes
 * recent reviews asked for and the delivery fixes in the old voice file (no moment: none is known), the phrases and
 * answer habits from that file, and the questions in role memory and reviews. The next transcript's edit tidies it.
 */
/**
 * An older fix as what to do better and how. An old delivery fix ("Shorter openers — Now: … — Aim: one sentence")
 * keeps its aim as the how; a review's long fix splits at its first dash, colon, or semicolon, else its first comma.
 * Nothing is cut mid-word.
 */
function splitFix(line: string): { better: string; how: string } {
  const parts = line.split(/\s+[—–]\s+|\s+-\s+/);
  if (parts.length > 1 && parts.slice(1).some((part) => /^(now|aim|status)\b/i.test(part))) {
    const aim = parts.find((part) => /^aim\b/i.test(part))?.replace(/^aim\s*:?\s*/i, "") ?? "";
    return { better: parts[0]!.trim(), how: sentence(aim) };
  }
  // A dash between numbers is a range ("60–90 seconds"), not a break.
  const at = [/(?<!\d)[—–](?!\d)/, /:\s/, /;\s/, /,\s/].map((pattern) => pattern.exec(line)).find((match) => match && match.index >= 12 && match.index <= 110);
  if (!at) return { better: line, how: "" };
  return { better: line.slice(0, at.index).trim(), how: sentence(line.slice(at.index + at[0].length).trim()) };
}
const sentence = (value: string) => (value ? value[0]!.toUpperCase() + value.slice(1) : "");

export function seedGetBetter(input: { fixes: string[]; deliveryFixes: string[]; phrases: string[]; structure: string[]; questions: Array<{ question: string; times: number; lastAsked: string | null }> }, now = new Date()): GetBetter {
  const items: CoachingItem[] = [];
  for (const fix of [...input.fixes, ...input.deliveryFixes]) {
    const { better, how } = splitFix(fix.replace(/\s*\([^()]*\d{4}[^()]*\)\s*$/, "").trim());
    if (better.length < 3 || items.some((item) => questionSimilarity(item.better, better) >= 0.5) || items.length >= 8) continue;
    items.push({ id: `c${items.length + 1}`, better, how, moment: null, status: "new", firstSeen: null, lastSeen: null });
  }
  const strip = (value: string) => value.replace(/^["“]|["”]$/g, "").replace(/["“”]?\s*\([^()]*\)\s*$/, "").trim();
  const keepDoing = dedupe([...input.phrases.slice(0, 6).map((line) => ({ line: strip(line), phrase: true })), ...input.structure.slice(0, 4).map((line) => ({ line: strip(line), phrase: false }))].filter((entry) => entry.line.length >= 2));
  let questions: AskedQuestion[] = [];
  for (const entry of input.questions) {
    const merged = mergeQuestions(questions, [entry.question], entry.lastAsked);
    questions = merged.questions;
    const match = questions.find((question) => questionSimilarity(question.question, entry.question) >= SAME_QUESTION || normal(question.question) === normal(entry.question));
    if (match && entry.times > 1) match.times += entry.times - 1;
  }
  return { schemaVersion: 1, updatedAt: now.toISOString(), items, keepDoing, questions: sortQuestions(questions).slice(0, QUESTION_LIMIT) };
}
