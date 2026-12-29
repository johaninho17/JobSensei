// The first line of every prompt the app sends to Agy on its own, in the background. The prompt builders take their
// first line from here (`promptOpening`), and the clean-up and the list of conversations recognize the app's own ones by it
// (`backgroundPrompt`), so the two can't drift apart. A gap is written {}. When a first line changes, its old wording
// moves to `before`, so conversations from then are still recognized.
const STAFF = "Read nothing else and run no commands; reply with JSON only.";
const GET_BETTER = ".agents/workflows/jobsensei-get-better.md";

const OPENINGS = {
  search: {
    says: "Looked for jobs",
    opening: "Find up to {} companies in the United States that are hiring now for the roles below, quickly",
    before: ["Find up to {} current job postings, quickly (a few searches, no more than a few minutes) in the United States that match the search below."],
  },
  ratings: { says: "Rated the jobs it found", opening: "Rate how well this candidate fits each job below, from 1 (poor) to 5 (excellent).", before: [] },
  questions: { says: "Answered application questions", opening: "You are helping the candidate with the written questions on their application for {}. Reply with JSON only, matching the schema.", before: [] },
  filing: { says: "Filed your answers", opening: `Follow .agents/workflows/jobsensei-file-answers.md to file these answers. ${STAFF}`, before: [] },
  analysis: { says: "Looked through your files", opening: `Follow .agents/workflows/jobsensei-data-analysis.md. ${STAFF}`, before: [] },
  recording: { says: "Reviewed a recording", opening: `Follow .agents/workflows/jobsensei-debrief-review.md and ${GET_BETTER}. ${STAFF}`, before: [`Follow .agents/workflows/jobsensei-debrief-review.md. ${STAFF}`] },
  practice: { says: "Reviewed a practice interview", opening: `Follow .agents/workflows/jobsensei-mock-review.md and ${GET_BETTER}. ${STAFF}`, before: [`Follow .agents/workflows/jobsensei-mock-review.md. ${STAFF}`] },
  line: { says: "Rewrote one line", opening: "Rewrite ONE line of a candidate's {} as they ask. Read no files and run no commands; everything you need is here.", before: [] },
  letter: { says: "Wrote your base letter", opening: "Write {}'s base cover letter: the letter every job's letter will start from. Return JSON only:", before: [] },
} as const;

export type BackgroundPrompt = keyof typeof OPENINGS;
export const BACKGROUND_PROMPTS = Object.keys(OPENINGS) as BackgroundPrompt[];
export const backgroundSays = (kind: BackgroundPrompt): string => OPENINGS[kind].says;

/** The first line of a background prompt, its gaps filled in order. */
export function promptOpening(kind: BackgroundPrompt, ...values: Array<string | number>): string {
  let at = 0;
  return OPENINGS[kind].opening.replace(/\{\}/g, () => String(values[at++] ?? ""));
}

const pattern = (opening: string) => new RegExp(`^${opening.split("{}").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^\\n]{1,300}?")}`);
const PATTERNS = BACKGROUND_PROMPTS.flatMap((kind) => [OPENINGS[kind].opening, ...OPENINGS[kind].before].map((opening) => [kind, pattern(opening)] as const));

/** Which background prompt this is; null for anything else, also when the same words come later in it. */
export function backgroundPrompt(prompt: string): BackgroundPrompt | null {
  return PATTERNS.find(([, starts]) => starts.test(prompt))?.[0] ?? null;
}
