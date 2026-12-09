// Questions for getting to know a new user (#120, U70): a starter bank for any candidate in any field, asked in
// batches of up to 10, fewer as their sources fill, sometimes none, never on a schedule. How full the sources are
// comes from the source list (src/shared/agy-inputs.ts) and the career story fields, with no AI call. Answers are
// filed into career records like any other answer (electron/answer-filing.ts).
import type { AgyInputs } from "./agy-inputs";

export const STARTER_CATEGORIES = ["goals", "current-role", "stories", "scope", "craft", "path"] as const;
export type StarterCategory = (typeof STARTER_CATEGORIES)[number];
export const STARTER_CATEGORY_LABEL: Record<StarterCategory, string> = {
  goals: "Goals and direction", "current-role": "Your current role", stories: "A story", scope: "Scale and scope", craft: "Tools and methods", path: "Your path",
};
/** A full batch: two goals, two about the current role, three stories, one each of scope, craft, and path. */
export const STARTER_MIX: Record<StarterCategory, number> = { goals: 2, "current-role": 2, stories: 3, scope: 1, craft: 1, path: 1 };
export const STARTER_BATCH = 10;

const q = (category: StarterCategory, n: number, text: string) => ({ id: `starter:${category}:${n}`, category, text });
export const STARTER_QUESTIONS = [
  q("goals", 1, "What kind of work do you want to spend most of your week doing in your next role?"),
  q("goals", 2, "What parts of your current or last job do you want to leave behind?"),
  q("goals", 3, "What kind of company stage or team size brings out your best work?"),
  q("goals", 4, "Why are you looking for a move right now, in your own words?"),
  q("goals", 5, "Are you aiming for individual contributor depth, leading a team, or a mix of both?"),
  q("goals", 6, "Which industries or problems genuinely interest you, and which are a hard no?"),
  q("goals", 7, "Six months into a new job, what would make you feel it was the right move?"),
  q("current-role", 1, "Walk me through what a normal week looks like in your current (or most recent) role."),
  q("current-role", 2, "Of the responsibilities in your current role, which one takes most of your time?"),
  q("current-role", 3, "What are you trusted to own from start to finish without anyone checking your work?"),
  q("current-role", 4, "Who do you work with most closely day to day (customers, leadership, engineers, operations, patients, clients)?"),
  q("current-role", 5, "How has your role changed since the day you started?"),
  q("current-role", 6, "What is the hardest recurring problem people bring to you to solve?"),
  q("current-role", 7, "If a teammate described what you actually do in one sentence, what would they say?"),
  q("current-role", 8, "Is there important work you've done recently that never made it onto your resume?"),
  q("current-role", 9, "When something breaks or goes sideways at work, what is your part in fixing it?"),
  q("current-role", 10, "What have you finished, launched, or delivered in the last three months?"),
  q("stories", 1, "Tell me about a project you are genuinely proud of: what made it hard, and what was your part?"),
  q("stories", 2, "Tell me about a time something went wrong or didn't go as planned. What happened, and what did you change afterward?"),
  q("stories", 3, "Tell me about a time you pushed back on someone who wanted something you knew wouldn't work."),
  q("stories", 4, "Describe a time you fixed a messy problem with incomplete instructions, missing data, or unclear requirements."),
  q("stories", 5, "Tell me about a time two people or teams disagreed, and how you got everyone moving the same way."),
  q("stories", 6, "Describe a tight deadline when something unexpected threatened it. What did you do?"),
  q("stories", 7, "Tell me about a repetitive or broken process you improved so people saved time or avoided mistakes."),
  q("stories", 8, "Tell me about a time you explained something complex to someone without that background so they could decide."),
  q("stories", 9, "Describe a time a customer, client, or user was stuck or unhappy, and you turned it around."),
  q("stories", 10, "Tell me about a time you spotted a pattern in people's problems and got a lasting fix made."),
  q("stories", 11, "Describe a time you had to learn a new tool, standard, or field quickly to deliver real work."),
  q("stories", 12, "Tell me about a time several urgent requests landed at once. How did you decide what came first?"),
  q("scope", 1, "Pick one thing on your resume with no number: roughly how many people, accounts, records, or dollars were involved?"),
  q("scope", 2, "How did you or your manager know you were doing a good job? What did success look like?"),
  q("scope", 3, "How big was your team or organization, and how many customers or people did you support at once?"),
  q("scope", 4, "When you improved a process or project, roughly how much time, cost, or rework did it save? An honest range is fine."),
  q("scope", 5, "Was your work used by real customers in production, or was it internal or a prototype?"),
  q("scope", 6, "What is the largest or highest-stakes account, budget, or deliverable you handled yourself?"),
  q("scope", 7, "On a project you led or helped build, which parts did you do yourself and which did others do?"),
  q("scope", 8, "Did anything you made get reused by teammates, other departments, or later projects?"),
  q("craft", 1, "Which three to five tools, systems, or methods do you use almost every day?"),
  q("craft", 2, "Pick a skill on your resume: what real example would you give if an interviewer asked how you used it?"),
  q("craft", 3, "Which skills on your resume are from older jobs or school, and which have you used in the last year?"),
  q("craft", 4, "How do you use AI tools in your work today, and where do you stop trusting them?"),
  q("craft", 5, "Have you worked under any certifications, licenses, clearances, or regulated environments?"),
  q("craft", 6, "When you troubleshoot a problem in your field, what are the first two or three things you check?"),
  q("craft", 7, "What have you been teaching yourself or practicing lately?"),
  q("path", 1, "Looking at your career from your first role to today, what is the thread that connects your moves?"),
  q("path", 2, "Is there a gap between roles worth explaining (school, contract work, family, a job search)?"),
  q("path", 3, "Were any of your earlier roles part-time, an internship, or contract work?"),
  q("path", 4, "Did a degree, course, or major project shape how you work today? How?"),
  q("path", 5, "Has your title, end date, or main focus changed since you last updated your resume?"),
];
export type StarterQuestion = (typeof STARTER_QUESTIONS)[number];

/**
 * How full the candidate's sources are, 0 to 1: stories (6 is full), career files (5 is full), the four career story
 * fields, Outside work, their voice profile, and their interview voice, weighted the same.
 */
export function starterCoverage(inputs: AgyInputs, storyFieldsFilled: number): number {
  const count = (key: string) => inputs.sources.find((source) => source.key === key)?.count ?? 0;
  const parts = [
    Math.min(count("storyBank") / 6, 1),
    Math.min(count("careerContext") / 5, 1),
    Math.min(storyFieldsFilled / 4, 1),
    Math.min(count("outsideWork"), 1),
    Math.min(count("voiceProfile"), 1),
    Math.min(count("interviewVoice"), 1),
  ];
  return parts.reduce((sum, part) => sum + part, 0) / parts.length;
}

/** How many to ask now: 10 for an empty workspace, fewer as coverage fills, none when it's full. */
export function starterCount(coverage: number): number {
  return Math.max(0, Math.min(STARTER_BATCH, Math.round(STARTER_BATCH * (1 - coverage))));
}

/**
 * The next batch, never a question already asked: the mix's share of each category (stories drop to one once the
 * story bank is full), then any category with questions left, until the count is reached.
 */
export function pickStarterQuestions(asked: Set<string>, count: number, storiesFull: boolean): StarterQuestion[] {
  const left = STARTER_QUESTIONS.filter((question) => !asked.has(question.id));
  const out: StarterQuestion[] = [];
  const share = { ...STARTER_MIX, stories: storiesFull ? 1 : STARTER_MIX.stories };
  for (const category of STARTER_CATEGORIES) out.push(...left.filter((question) => question.category === category).slice(0, share[category]));
  for (const question of left) if (!out.includes(question)) out.push(question);
  return out.slice(0, count);
}
