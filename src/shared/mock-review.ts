import { z } from "zod";
import type { MockSession } from "./mock-interview";

/**
 * Agy's review of one mock interview (#258, decision U125). Agy answers in this fixed JSON (rules for Agy:
 * .agents/workflows/jobsensei-mock-review.md); the app validates it, checks the evidence proposals, and saves it next to
 * the mock as `<mock>-review.json`, so every review looks the same however Agy words it.
 */

const text = z.string().transform((value) => value.replace(/\s+/g, " ").trim());
const line = text.pipe(z.string().min(1).max(400));

export const mockReviewReplySchema = z.object({
  answers: z.array(z.object({
    question: line,
    worked: line,
    improve: line,
    /** A story-bank ID (S1–S99) that would have fit better, or null. */
    betterStory: z.string().regex(/^S\d{1,2}$/).nullable().default(null),
    /** Must-have terms from the posting the answer could have named and didn't. */
    missedKeywords: z.array(line).max(6).default([]),
    /** Pacing and filler notes, from the numbers the app computed. */
    delivery: line,
  })).max(12),
  overall: z.object({ topFixes: z.array(line).min(1).max(3), etiquette: z.array(line).max(4).default([]) }),
  progress: z.array(z.object({ item: line, status: z.enum(["improved", "same", "worse"]), quote: text.default("") })).max(8).default([]),
  evidenceProposals: z.array(z.object({ id: z.string().min(1).max(20), kind: z.enum(["skill", "tool", "story", "outcome"]), fact: line, quote: line })).max(8).default([]),
});
export type MockReviewReply = z.infer<typeof mockReviewReplySchema>;

export const evidenceItemSchema = z.object({
  id: z.string(), kind: z.enum(["skill", "tool", "story", "outcome"]), fact: z.string(), quote: z.string(),
  status: z.enum(["open", "accepted", "declined"]).default("open"),
});
export const mockReviewSchema = mockReviewReplySchema.omit({ evidenceProposals: true }).extend({
  schemaVersion: z.literal(1),
  mockFile: z.string(),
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
    answers: { type: "array", items: { type: "object", required: ["question", "worked", "improve", "betterStory", "missedKeywords", "delivery"], properties: {
      question: { type: "string" }, worked: { type: "string" }, improve: { type: "string" }, betterStory: { type: ["string", "null"] }, missedKeywords: { type: "array", items: { type: "string" } }, delivery: { type: "string" } } } },
    overall: { type: "object", required: ["topFixes", "etiquette"], properties: { topFixes: { type: "array", items: { type: "string" } }, etiquette: { type: "array", items: { type: "string" } } } },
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
