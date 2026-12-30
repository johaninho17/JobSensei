// How answers score over time across real interviews and mocks (U134, #289). Built only from saved reviews
// (src/shared/mock-review.ts, src/shared/debrief-review.ts); nothing here asks Agy anything.
type Scores = { structure: number; specifics: number; relevance: number };
export type TrendInput = { reviewedAt: string; source: "real" | "mock"; label: string; answers: Array<{ scores: Scores }>; verdict: string | null };
export type TrendRow = { reviewedAt: string; source: "real" | "mock"; label: string; answers: number; verdict: string | null } & Scores & { score: number };

const DIMENSIONS = ["structure", "specifics", "relevance"] as const;
const round1 = (value: number) => Math.round(value * 10) / 10;
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** One row per review with scored answers, oldest first: the average of each dimension and of all three. */
export function reviewTrend(inputs: TrendInput[]): TrendRow[] {
  return inputs.filter((input) => input.answers.length > 0).sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt)).map((input) => {
    const averages = Object.fromEntries(DIMENSIONS.map((dimension) => [dimension, round1(mean(input.answers.map((answer) => answer.scores[dimension])))])) as Scores;
    return { reviewedAt: input.reviewedAt, source: input.source, label: input.label, answers: input.answers.length, verdict: input.verdict, ...averages, score: round1(mean(DIMENSIONS.map((dimension) => averages[dimension]))) };
  });
}

/** Reviews with fewer scored answers (a mock stopped after a minute) say nothing about improving. */
export const TREND_MIN_ANSWERS = 3;
export type Improvement = { recent: number; average: number; /** Interviews it is compared with; 0 when there are too few to compare. */ earlier: number; change: number; /** The same comparison for each part of the score. */ parts: Scores };

/** Get better's one line (U208): the last three interviews against up to three before them, from four interviews on. */
export function improvement(rows: TrendRow[]): Improvement | null {
  const scored = rows.filter((row) => row.answers >= TREND_MIN_ANSWERS);
  if (!scored.length) return null;
  if (scored.length < 4) return { recent: scored.length, average: scored.at(-1)!.score, earlier: 0, change: 0, parts: { structure: 0, specifics: 0, relevance: 0 } };
  const last = scored.slice(-3);
  const before = scored.slice(-6, -3);
  const change = (part: (typeof DIMENSIONS)[number] | "score") => round1(round1(mean(last.map((row) => row[part]))) - round1(mean(before.map((row) => row[part]))));
  return { recent: 3, average: round1(mean(last.map((row) => row.score))), earlier: before.length, change: change("score"), parts: { structure: change("structure"), specifics: change("specifics"), relevance: change("relevance") } };
}
