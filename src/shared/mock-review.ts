import { z } from "zod";
import type { MockSession } from "./mock-interview";
import type { Story } from "./story-bank";

/**
 * Agy's review of one mock interview (#258, decision U125). Agy answers in this fixed JSON (rules for Agy:
 * .agents/workflows/jobsensei-mock-review.md); the app validates it, checks the evidence proposals, and saves it next to
 * the mock as `<mock>-review.json`, so every review looks the same however Agy words it.
 */

const text = z.string().transform((value) => value.replace(/\s+/g, " ").trim());
/**
 * Agy words things a little differently each run (#284): a long line is cut, an extra item is trimmed, a score is
 * rounded into 1–5, and an unknown story ID or label falls back, instead of the whole review failing.
 */
const line = text.transform((value) => value.slice(0, 400)).pipe(z.string().min(1));
const lines = (limit: number) => z.array(text).transform((items) => items.filter(Boolean).map((item) => item.slice(0, 400)).slice(0, limit));
const score = z.coerce.number().transform((value) => Math.min(5, Math.max(1, Math.round(Number.isFinite(value) ? value : 3))));
const storyId = z.unknown().transform((value) => (typeof value === "string" && /^S\d+$/i.test(value.trim()) ? value.trim().toUpperCase() : null));
const label = <T extends readonly [string, ...string[]]>(values: T, fallback: T[number]) =>
  z.unknown().transform((value): T[number] => {
    const key = String(value ?? "").toLowerCase().trim().replace(/[\s_]+/g, "-");
    return (values as readonly string[]).includes(key) ? key as T[number] : fallback;
  });
export const VERDICTS = ["likely-pass", "borderline", "not-yet"] as const;

/** One answer's review: shared by mock reviews and real-debrief reviews (src/shared/debrief-review.ts, U134). */
export const reviewAnswerSchema = z.object({
  question: line,
  /** 1–5 each: structure (clear, situation to result), specifics (their own part, real details, results), relevance (answers what was asked, ties to the role). */
  scores: z.object({ structure: score, specifics: score, relevance: score }),
  worked: line,
  improve: line,
  /** Points from the prep card for this question, or the posting's must-haves, that the answer left out (up to 3). */
  didntSay: lines(3).default([]),
  /** How to open the answer next time: a cue, not a script. */
  nextTime: line,
  /** The story-bank ID (S1, S2, …) that fits this question best, or null when none fits. */
  bestStory: storyId.default(null),
  /** Must-have terms from the posting the answer could have named and didn't. */
  missedKeywords: lines(6).default([]),
  /** Pacing and filler notes, from the numbers the app computed. */
  delivery: line,
});
export const reviewOverallSchema = z.object({
  /** Whether this round, answered like this, would likely move the candidate forward. */
  verdict: label(VERDICTS, "borderline"),
  verdictReason: line,
  topFixes: lines(3).pipe(z.array(z.string()).min(1)),
  etiquette: lines(4).default([]),
});
export const evidenceProposalsSchema = z.array(z.object({ id: z.string().min(1).transform((value) => value.slice(0, 20)), kind: label(["skill", "tool", "story", "outcome"] as const, "skill"), fact: line, quote: line })).transform((items) => items.slice(0, 8)).default([]);
export { label as reviewLabel, line as reviewLine, text as reviewText };

/**
 * A whole story the candidate told (U174), proposed for the story bank: what happened, what they did, how it ended (null
 * when they didn't say), what it shows about how they work, and their exact words. Up to 4 per recording.
 */
export const storyProposalSchema = z.object({
  id: z.string().min(1).transform((value) => value.slice(0, 20)),
  title: line.transform((value) => value.slice(0, 80)),
  when: text.default(""),
  situation: line,
  did: line,
  result: z.unknown().transform((value) => (typeof value === "string" && value.replace(/\s+/g, " ").trim() ? value.replace(/\s+/g, " ").trim().slice(0, 400) : null)),
  shows: line,
  themes: lines(4).default([]),
  quotes: lines(4).pipe(z.array(z.string()).min(1)),
});
export type StoryProposal = z.infer<typeof storyProposalSchema>;
export const storyProposalsSchema = z.array(z.unknown()).transform((items) => items.flatMap((item) => { const parsed = storyProposalSchema.safeParse(item); return parsed.success ? [parsed.data] : []; }).slice(0, 4)).default([]);
export const storyItemSchema = storyProposalSchema.extend({
  status: z.enum(["open", "accepted", "declined"]).default("open"),
  /** The story-bank ID it was added as. */
  addedAs: z.string().nullable().default(null),
});
export type StoryItem = z.infer<typeof storyItemSchema>;

export const mockReviewReplySchema = z.object({
  answers: z.array(reviewAnswerSchema).transform((answers) => answers.slice(0, 12)),
  overall: reviewOverallSchema,
  progress: z.array(z.object({ item: line, status: label(["improved", "same", "worse"] as const, "same"), quote: text.default("") })).transform((items) => items.slice(0, 8)).default([]),
  evidenceProposals: evidenceProposalsSchema,
});
export type MockReviewReply = z.infer<typeof mockReviewReplySchema>;

export const evidenceItemSchema = z.object({
  id: z.string(), kind: z.enum(["skill", "tool", "story", "outcome"]), fact: z.string(), quote: z.string(),
  status: z.enum(["open", "accepted", "declined"]).default("open"),
});
export const mockReviewSchema = mockReviewReplySchema.omit({ evidenceProposals: true }).extend({
  schemaVersion: z.literal(1),
  mockFile: z.string(),
  /** The average of every answer's three scores (1–5), computed by the app. */
  score: z.number().min(0).max(5),
  reviewedAt: z.string(),
  evidence: z.array(evidenceItemSchema).default([]),
  /** Proposals the checks dropped, with why (kept for checking, never shown as choices). */
  dropped: z.array(z.object({ id: z.string(), reason: z.string() })).default([]),
});
export type MockReview = z.infer<typeof mockReviewSchema>;

/** The JSON schema handed to `agy -p`. */
export const MOCK_REVIEW_JSON_SCHEMA = JSON.stringify({
  type: "object",
  required: ["answers", "overall", "progress", "evidenceProposals"],
  properties: {
    answers: { type: "array", items: { type: "object", required: ["question", "scores", "worked", "improve", "didntSay", "nextTime", "bestStory", "missedKeywords", "delivery"], properties: {
      question: { type: "string" },
      scores: { type: "object", required: ["structure", "specifics", "relevance"], properties: { structure: { type: "integer" }, specifics: { type: "integer" }, relevance: { type: "integer" } } },
      worked: { type: "string" }, improve: { type: "string" }, didntSay: { type: "array", items: { type: "string" } }, nextTime: { type: "string" },
      bestStory: { type: ["string", "null"] }, missedKeywords: { type: "array", items: { type: "string" } }, delivery: { type: "string" } } } },
    overall: { type: "object", required: ["verdict", "verdictReason", "topFixes", "etiquette"], properties: { verdict: { type: "string", enum: [...VERDICTS] }, verdictReason: { type: "string" }, topFixes: { type: "array", items: { type: "string" } }, etiquette: { type: "array", items: { type: "string" } } } },
    progress: { type: "array", items: { type: "object", required: ["item", "status", "quote"], properties: { item: { type: "string" }, status: { type: "string", enum: ["improved", "same", "worse"] }, quote: { type: "string" } } } },
    evidenceProposals: { type: "array", items: { type: "object", required: ["id", "kind", "fact", "quote"], properties: { id: { type: "string" }, kind: { type: "string", enum: ["skill", "tool", "story", "outcome"] }, fact: { type: "string" }, quote: { type: "string" } } } },
  },
});

const FILLERS = ["um", "uh", "er", "like", "you know", "basically", "actually", "literally", "sort of", "kind of", "i mean"];

/** Pacing for each of the candidate's answers, computed here so Agy never does arithmetic. */
export function pacingFacts(session: Pick<MockSession, "turns">): Array<{ answer: number; seconds: number; words: number; wordsPerMinute: number; fillers: Record<string, number> }> {
  return session.turns.filter((turn) => turn.speaker === "candidate").map((turn, index) => {
    const seconds = Math.max(1, Math.round((Date.parse(turn.endedAt) - Date.parse(turn.startedAt)) / 1000));
    const lower = ` ${turn.text.toLowerCase().replace(/[^a-z' ]+/g, " ")} `;
    const words = turn.text.split(/\s+/).filter(Boolean).length;
    const fillers = Object.fromEntries(FILLERS.map((filler) => [filler, lower.split(` ${filler} `).length - 1]).filter(([, count]) => (count as number) > 0));
    return { answer: index + 1, seconds, words, wordsPerMinute: Math.round((words / seconds) * 60), fillers };
  });
}

/** What earlier reviews asked the candidate to work on: their top fixes and the improve notes that came up more than once. */
export function previousFocus(reviews: Array<Pick<MockReview, "overall" | "answers" | "reviewedAt">>): string[] {
  const recent = [...reviews].sort((a, b) => b.reviewedAt.localeCompare(a.reviewedAt)).slice(0, 3);
  const improve = recent.flatMap((review) => review.answers.map((answer) => answer.improve));
  const repeated = improve.filter((item, index) => improve.findIndex((other) => normal(other) === normal(item)) !== index);
  return [...new Set([...recent.flatMap((review) => review.overall.topFixes), ...repeated])].slice(0, 6);
}

const normal = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Names in a fact: capitalized words that don't start a sentence, acronyms, words with digits, and numbers. */
export function namedTerms(value: string): string[] {
  const out = new Set<string>();
  value.split(/(?<=[.!?])\s+/).forEach((sentence) => {
    // Dashes and slashes separate words too ("SQL—mostly" is two words).
    sentence.split(/[\s\u2013\u2014/]+/).forEach((word, index) => {
      const clean = word.replace(/^[^A-Za-z0-9$]+|[^A-Za-z0-9%+#.]+$/g, "").replace(/\.$/, "");
      if (!clean) return;
      if (/\d/.test(clean) || /^[A-Z]{2,}[a-z]?$/.test(clean) || (index > 0 && /^[A-Z][a-zA-Z]+/.test(clean) && clean !== "I")) out.add(clean.toLowerCase());
    });
  });
  return [...out];
}

export const declineKey = (fact: string) => normal(fact).split(" ").sort().join(" ");

/**
 * The checks an evidence proposal must pass before the candidate sees it. Each failure drops it with a reason:
 * the quote must be the candidate's own words; the fact may name nothing the quote doesn't (T1); a fact the records
 * already hold (all its names in one record row) is a duplicate; a fact declined before stays declined.
 */
export function checkEvidence(proposals: MockReviewReply["evidenceProposals"], input: { candidateText: string; recordRows: string[]; declined: Set<string> }) {
  const said = normal(input.candidateText);
  const rows = input.recordRows.map(normal);
  const kept: MockReviewReply["evidenceProposals"] = [];
  const dropped: Array<{ id: string; reason: string }> = [];
  for (const proposal of proposals) {
    const drop = (reason: string) => dropped.push({ id: proposal.id, reason });
    if (!said.includes(normal(proposal.quote))) { drop("quote isn't in the candidate's own words"); continue; }
    const quote = normal(proposal.quote);
    const invented = namedTerms(proposal.fact).find((term) => !quote.includes(normal(term)));
    if (invented) { drop(`"${invented}" isn't in the quote`); continue; }
    if (input.declined.has(declineKey(proposal.fact))) { drop("declined before"); continue; }
    const terms = namedTerms(proposal.fact).map(normal).filter(Boolean);
    const words = new Set(normal(proposal.fact).split(" ").filter((word) => word.length > 3));
    const covered = rows.some((row) => terms.length ? terms.every((term) => row.includes(term)) : [...words].filter((word) => row.includes(word)).length >= Math.max(3, words.size * 0.7));
    if (covered) { drop("your career records already have this"); continue; }
    if (kept.some((other) => declineKey(other.fact) === declineKey(proposal.fact))) { drop("same as another proposal"); continue; }
    kept.push(proposal);
  }
  return { kept, dropped };
}

/** How alike two stories are: shared words of their title and what happened, over all their words. */
function storyLikeness(proposal: Pick<StoryProposal, "title" | "situation">, story: Pick<Story, "title" | "cues">): number {
  return questionSimilarity(`${proposal.title} ${proposal.situation}`, `${story.title} ${story.cues[0] ?? ""}`);
}
/** Two stories this alike are the same story. */
export const SAME_STORY_AT = 0.5;
export const storyDeclineKey = (title: string) => `story ${declineKey(title)}`;

/**
 * The checks a story proposal must pass (U174): every quote is in the file word for word; what happened, what they did,
 * and the result name nothing the quotes don't (T1); a story the bank already has (same title, or as alike as
 * SAME_STORY_AT), one declined before, or a repeat of another proposal is dropped.
 */
export function checkStories(proposals: StoryProposal[], input: { candidateText: string; stories: Array<Pick<Story, "title" | "cues">>; declined: Set<string> }) {
  const said = normal(input.candidateText);
  const kept: StoryProposal[] = [];
  const dropped: Array<{ id: string; reason: string }> = [];
  for (const proposal of proposals) {
    const drop = (reason: string) => dropped.push({ id: proposal.id, reason });
    if (proposal.quotes.some((quote) => !said.includes(normal(quote)))) { drop("a quote isn't in the file word for word"); continue; }
    const quotes = normal(proposal.quotes.join(" "));
    const invented = namedTerms([proposal.situation, proposal.did, proposal.result ?? ""].join(" ")).find((term) => !quotes.includes(normal(term)));
    if (invented) { drop(`"${invented}" isn't in the quotes`); continue; }
    if (input.declined.has(storyDeclineKey(proposal.title))) { drop("declined before"); continue; }
    if (input.stories.some((story) => normal(story.title) === normal(proposal.title) || storyLikeness(proposal, story) >= SAME_STORY_AT)) { drop("your story bank already has this story"); continue; }
    if (kept.some((other) => storyLikeness(proposal, { title: other.title, cues: [other.situation] }) >= SAME_STORY_AT)) { drop("same as another proposal"); continue; }
    kept.push(proposal);
  }
  return { kept, dropped };
}

/** An answer's score: the average of its three scores. */
export const answerScore = (answer: { scores: { structure: number; specifics: number; relevance: number } }) => (answer.scores.structure + answer.scores.specifics + answer.scores.relevance) / 3;
/** The mock's score: the average of its answers, one decimal (0 when nothing was answered). */
export function mockScore(answers: Array<{ scores: { structure: number; specifics: number; relevance: number } }>): number {
  return answers.length ? Math.round((answers.reduce((sum, answer) => sum + answerScore(answer), 0) / answers.length) * 10) / 10 : 0;
}

/** Questions answered weakly before (score under 3.5), weakest first, for a mock that starts with them. */
export function weakQuestions(reviews: Array<Pick<MockReview, "answers">>, limit = 4): string[] {
  const scored = reviews.flatMap((review) => review.answers.map((answer) => ({ question: answer.question, score: answerScore(answer) })))
    .filter((entry) => entry.score < 3.5).sort((a, b) => a.score - b.score);
  return [...new Set(scored.map((entry) => entry.question))].slice(0, limit);
}

const words = (value: string) => new Set(value.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((word) => word.length > 2));
/** How alike two questions are (shared words over all words), 0–1. Reviews shorten questions, so exact text rarely matches. */
export function questionSimilarity(a: string, b: string): number {
  const left = words(a);
  const right = words(b);
  if (!left.size || !right.size) return 0;
  const shared = [...left].filter((word) => right.has(word)).length;
  return shared / new Set([...left, ...right]).size;
}

/**
 * The latest mock score for each question card (#269): the newest review's answer whose question is most like the
 * card's (at least 0.4 alike). Cards no mock asked get no score.
 */
export function cardScores(cards: string[], reviews: Array<Pick<MockReview, "reviewedAt" | "answers">>): Array<{ score: number; reviewedAt: string } | null> {
  const newestFirst = [...reviews].sort((a, b) => b.reviewedAt.localeCompare(a.reviewedAt));
  return cards.map((card) => {
    for (const review of newestFirst) {
      const best = review.answers.map((answer) => ({ answer, alike: questionSimilarity(card, answer.question) })).sort((a, b) => b.alike - a.alike)[0];
      if (best && best.alike >= 0.4) return { score: Math.round(answerScore(best.answer) * 10) / 10, reviewedAt: review.reviewedAt };
    }
    return null;
  });
}
