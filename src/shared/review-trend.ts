// How answers score over time across real interviews and mocks (U134, #289). Built only from saved reviews
// (src/shared/mock-review.ts, src/shared/debrief-review.ts); nothing here asks Agy anything.
type Scores = { structure: number; specifics: number; relevance: number };
export type TrendInput = { reviewedAt: string; source: "real" | "mock"; label: string; answers: Array<{ scores: Scores }>; verdict: string | null };
export type TrendRow = { reviewedAt: string; source: "real" | "mock"; label: string; answers: number; verdict: string | null } & Scores & { score: number };
export type TrendChange = Scores & { recent: number; earlier: number };

const DIMENSIONS = ["structure", "specifics", "relevance"] as const;
const round1 = (value: number) => Math.round(value * 10) / 10;
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * One row per review with scored answers, oldest first: the average of each dimension and of all three. With four or
 * more, `change` compares the latest three with the ones before them (positive = better).
 */
export function reviewTrend(inputs: TrendInput[]): { rows: TrendRow[]; change: TrendChange | null } {
  const rows = inputs.filter((input) => input.answers.length > 0).sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt)).map((input) => {
    const averages = Object.fromEntries(DIMENSIONS.map((dimension) => [dimension, round1(mean(input.answers.map((answer) => answer.scores[dimension])))])) as Scores;
    return { reviewedAt: input.reviewedAt, source: input.source, label: input.label, answers: input.answers.length, verdict: input.verdict, ...averages, score: round1(mean(DIMENSIONS.map((dimension) => averages[dimension]))) };
  });
  if (rows.length < 4) return { rows, change: null };
  const recent = rows.slice(-3);
  const earlier = rows.slice(0, -3);
  const delta = (dimension: (typeof DIMENSIONS)[number]) => round1(mean(recent.map((row) => row[dimension])) - mean(earlier.map((row) => row[dimension])));
  return { rows, change: { structure: delta("structure"), specifics: delta("specifics"), relevance: delta("relevance"), recent: recent.length, earlier: earlier.length } };
}

