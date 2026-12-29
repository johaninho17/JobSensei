// What each Behavior setting changes in a draft, and what it leaves alone (#801), true to the code that reads it:
// framingInstruction and FRAMING_MAX_LEVEL (agy-behavior.ts, application-validation.ts), the bullet rule in
// electron/evidence-snapshot.ts, the score and the bar in electron/fit-scoring.ts, and rankParts in job-search.ts.
import type { AgyBehavior, BehaviorSetting, FramingStop } from "./agy-behavior";

/** `leaves`: a part of the draft a person may expect it to change, and it doesn't; null when nothing needs saying. */
export type BehaviorEffect = { changes: string; leaves: string | null };

const FRAMING: Record<FramingStop, string> = {
  "as-written": "Reworded bullets stay close to your files' own words",
  reworded: "Bullets get words that fit the job, at the same strength",
  framed: "Bullets are worded as strongly as your files support",
  beyond: "Bullets may claim more than your files say, and each such line is listed for you",
};
const SCORE_ONLY = "The wording of the resume and letter";

export const BEHAVIOR_EFFECTS: Record<BehaviorSetting | "weights" | "ranking", (behavior: AgyBehavior) => BehaviorEffect> = {
  framing: (behavior) => ({ changes: FRAMING[behavior.framing], leaves: null }),
  "fit-credit": () => ({ changes: "The fit score: more credit, higher score", leaves: SCORE_ONLY }),
  "fit-gate": () => ({ changes: `Whether a job counts as "At or above your bar" or "Below your bar"`, leaves: "The fit score" }),
  "lines-reworked": (behavior) => behavior.linesReworked === 0
    ? { changes: "Only the skills lines are tailored", leaves: "Every bullet" }
    : { changes: `At most ${behavior.linesReworked} ${behavior.linesReworked === 1 ? "bullet is" : "bullets are"} reworded for the job`, leaves: "The other bullets" },
  weights: () => ({ changes: "Which requirements count most in the fit score", leaves: SCORE_ONLY }),
  ranking: () => ({ changes: "The order of matches in Job Search", leaves: "Drafts and fit scores" }),
};
