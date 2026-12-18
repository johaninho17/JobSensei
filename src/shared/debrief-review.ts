import { z } from "zod";
import { evidenceProposalsSchema, evidenceItemSchema, reviewAnswerSchema, reviewLabel, reviewLine, reviewOverallSchema, reviewText, storyItemSchema, storyProposalsSchema } from "./mock-review";
import { COACHING_JSON_SCHEMA, QUESTIONS_JSON_SCHEMA, coachingReplySchema, questionsReplySchema } from "./get-better";

/**
 * Agy's review of one real interview debrief (#288, decision U134), in the same shape as a mock review so the app shows
 * and scores both the same way. Agy first says what the file is; the app then keeps only what that kind allows
 * (`settleDebriefReview`): an interview with turns gets answer scores; notes get an overall read only; an answer
 * assistant's log and a file that isn't an interview get neither. Agy also returns the Get better list rewritten, the
 * questions asked, and the facts and stories to add, update, or drop; the app checks them and writes them on its own,
 * with Undo (U203, U204, electron/get-better.ts).
 * Rules for Agy: .agents/workflows/jobsensei-debrief-review.md.
 */
export const DEBRIEF_KINDS = ["interview", "notes", "assistant-log", "not-interview"] as const;
export type DebriefKind = (typeof DEBRIEF_KINDS)[number];

/** A debrief has no timings, so delivery notes come from the words alone and may be empty. */
const debriefAnswerSchema = reviewAnswerSchema.extend({ delivery: reviewText.default("") });

export const debriefReviewReplySchema = z.object({
  kind: reviewLabel(DEBRIEF_KINDS, "notes"),
  kindReason: reviewLine,
  answers: z.array(debriefAnswerSchema).transform((answers) => answers.slice(0, 15)).default([]),
  /** The overall read; an unusable one (no fixes) becomes null instead of failing the review. */
  overall: z.unknown().transform((value) => { const parsed = reviewOverallSchema.safeParse(value); return parsed.success ? parsed.data : null; }),
  evidenceProposals: evidenceProposalsSchema,
  /** Whole stories for the story bank (U174). */
  storyProposals: storyProposalsSchema,
  /** The Get better list, rewritten after this interview (U204); null when the file has nothing to coach. */
  coaching: coachingReplySchema.catch(null),
  /** The questions the interviewer asked, as asked, shortened (U204). */
  questions: questionsReplySchema,
  /** Interview stories rows this interview shows are wrong or not worth keeping (their IDs). */
  dropFacts: z.array(z.unknown()).transform((items) => items.filter((item): item is string => typeof item === "string" && item.startsWith("context:interview-stories:"))).default([]),
});
export type DebriefReviewReply = z.infer<typeof debriefReviewReplySchema>;

export const debriefReviewSchema = z.object({
  /** 2 since U203; 3 since U204 (written to Get better). A version-1 review (never filed) is reviewed again. */
  schemaVersion: z.union([z.literal(2), z.literal(3)]),
  /** The recording's workspace path and the content hash it was reviewed at: a changed file is reviewed again. */
  path: z.string(),
  hash: z.string(),
  reviewedAt: z.string(),
  kind: z.enum(DEBRIEF_KINDS),
  kindReason: z.string(),
  /** The average of the answers' scores (0 when there are none), computed by the app. */
  score: z.number().min(0).max(5),
  answers: z.array(debriefAnswerSchema),
  overall: reviewOverallSchema.nullable(),
  evidence: z.array(evidenceItemSchema).default([]),
  /** Story proposals that passed the checks, each open, added to the story bank, or declined (U174). */
  stories: z.array(storyItemSchema).default([]),
  dropped: z.array(z.object({ id: z.string(), reason: z.string() })).default([]),
  /** What it changed, in one line, and the ID Undo uses (U204); null on reviews from before. */
  update: z.object({ id: z.string(), summary: z.string(), undone: z.boolean().default(false) }).nullable().default(null),
});
export type DebriefReview = z.infer<typeof debriefReviewSchema>;

/** What each kind may keep (I19 step 7: an assistant's answers are not the candidate's words). */
export function settleDebriefReview(reply: DebriefReviewReply): DebriefReviewReply {
  if (reply.kind === "not-interview") return { ...reply, answers: [], overall: null, evidenceProposals: [], storyProposals: [], coaching: null, questions: [], dropFacts: [] };
  // From an assistant's log, only what the interviewer asked is the real interview's (I19 step 7).
  if (reply.kind === "assistant-log") return { ...reply, answers: [], evidenceProposals: [], storyProposals: [], coaching: null, dropFacts: [] };
  // Notes are a summary, so they have no scored answers.
  if (reply.kind === "notes") return { ...reply, answers: [] };
  return reply;
}

/** The JSON schema handed to `agy -p`. */
export const DEBRIEF_REVIEW_JSON_SCHEMA = JSON.stringify({
  type: "object",
  required: ["kind", "kindReason", "answers", "overall", "evidenceProposals", "storyProposals", "coaching", "questions", "dropFacts"],
  properties: {
    kind: { type: "string", enum: [...DEBRIEF_KINDS] },
    kindReason: { type: "string" },
    answers: { type: "array", items: { type: "object", required: ["question", "scores", "worked", "improve", "didntSay", "nextTime", "bestStory", "missedKeywords", "delivery"], properties: {
      question: { type: "string" },
      scores: { type: "object", required: ["structure", "specifics", "relevance"], properties: { structure: { type: "integer" }, specifics: { type: "integer" }, relevance: { type: "integer" } } },
      worked: { type: "string" }, improve: { type: "string" }, didntSay: { type: "array", items: { type: "string" } }, nextTime: { type: "string" },
      bestStory: { type: ["string", "null"] }, missedKeywords: { type: "array", items: { type: "string" } }, delivery: { type: "string" } } } },
    overall: { type: ["object", "null"], properties: { verdict: { type: "string", enum: ["likely-pass", "borderline", "not-yet"] }, verdictReason: { type: "string" }, topFixes: { type: "array", items: { type: "string" } }, etiquette: { type: "array", items: { type: "string" } } } },
    evidenceProposals: { type: "array", items: { type: "object", required: ["id", "kind", "fact", "quote"], properties: { id: { type: "string" }, kind: { type: "string", enum: ["skill", "tool", "story", "outcome"] }, fact: { type: "string" }, quote: { type: "string" } } } },
    storyProposals: { type: "array", items: { type: "object", required: ["id", "title", "when", "situation", "did", "result", "shows", "themes", "quotes"], properties: {
      id: { type: "string" }, title: { type: "string" }, when: { type: "string" }, situation: { type: "string" }, did: { type: "string" }, result: { type: ["string", "null"] },
      shows: { type: "string" }, themes: { type: "array", items: { type: "string" } }, quotes: { type: "array", items: { type: "string" } } } } },
    coaching: { anyOf: [COACHING_JSON_SCHEMA, { type: "null" }] },
    questions: QUESTIONS_JSON_SCHEMA,
    dropFacts: { type: "array", items: { type: "string" } },
  },
});

/** Which recordings are read (U203): any added transcript or notes long enough to learn from; in-app mocks have their own review. */
export function reviewableDebrief(recording: { path: string; kind: "interview" | "practice" | "notes"; words: number; state: string }, minWords: number): boolean {
  return recording.words >= minWords && recording.state !== "skipped" && recording.state !== "duplicate" && !/(^|\/)mocks?\//.test(recording.path);
}
