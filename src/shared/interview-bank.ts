// The interview bank (#357): one place for what every interview so far says, for prep that isn't tied to a job (a
// third-party recruiter screen, a role not applied to yet). Built by the app from files the candidate already has, never
// by Agy: role memory (questions by round), mock and debrief reviews (questions, scores, what worked, what was left out,
// top fixes), the interview voice file (phrases, delivery fixes), and the story bank. Saved to profile/interview_bank.json.
import { z } from "zod";
import { questionSimilarity } from "./mock-review";

export const INTERVIEW_BANK_PATH = "profile/interview_bank.json";
export const BANK_ROUNDS = ["recruiter", "hiring-manager", "practical", "final", "other"] as const;
export type BankRound = (typeof BANK_ROUNDS)[number];
export const BANK_ROUND_LABEL: Record<BankRound, string> = { recruiter: "Recruiter screen", "hiring-manager": "Hiring manager", practical: "Practical", final: "Final round", other: "Other" };

/** The standard mock round each bank round is practiced in (#359); "other" questions practice as a recruiter screen. */
export const BANK_ROUND_STAGE: Record<BankRound, string> = { recruiter: "01-recruiter-screen", "hiring-manager": "02-hiring-manager", practical: "03-practical-evaluation", final: "04-final-panel", other: "01-recruiter-screen" };

/** Questions this alike (shared words over all words) are the same question asked twice. */
const SAME_QUESTION = 0.5;
const SAME_POINT = 0.55;
const KEEP_LIMIT = 10;
const START_LIMIT = 10;
const WORK_LIMIT = 6;

const point = z.object({ text: z.string(), times: z.number().int().min(0), lastSeen: z.string().nullable(), status: z.enum(["improved", "same", "worse"]).nullable().default(null) });
export const interviewBankSchema = z.object({
  schemaVersion: z.literal(1),
  updatedAt: z.string(),
  questions: z.array(z.object({
    question: z.string(),
    round: z.enum(BANK_ROUNDS),
    /** How many interviews asked it: role memory's "(5 of 8)" counts plus each reviewed interview or mock. */
    times: z.number().int().min(1),
    lastAsked: z.string().nullable(),
    /** The latest reviewed answer's score (1–5), or null when no review scored it. */
    lastScore: z.number().nullable(),
    bestStory: z.string().nullable(),
    roles: z.array(z.string()),
    sources: z.array(z.enum(["memory", "mock", "interview"])),
  })),
  keepSaying: z.array(point),
  startMentioning: z.array(point),
  workOn: z.array(point),
  stories: z.array(z.object({ id: z.string(), title: z.string(), questions: z.array(z.string()) })),
});
export type InterviewBank = z.infer<typeof interviewBankSchema>;
export type BankQuestion = InterviewBank["questions"][number];
export type TalkingPoint = InterviewBank["workOn"][number];

type ReviewAnswer = { question: string; scores: { structure: number; specifics: number; relevance: number }; worked: string; improve: string; didntSay: string[]; missedKeywords: string[]; bestStory: string | null };
export type BankReview = {
  source: "mock" | "interview";
  reviewedAt: string;
  /** The round as named where the review came from: a mock's round label, or a debrief's file name. */
  roundHint: string;
  role: string | null;
  answers: ReviewAnswer[];
  topFixes: string[];
  progress: Array<{ item: string; status: "improved" | "same" | "worse" }>;
};
export type BankInput = {
  memories: Array<{ family: string; markdown: string }>;
  reviews: BankReview[];
  voice: { phrases: string[]; deliveryFixes: string[] };
  stories: Array<{ id: string; title: string }>;
};

/** A round from how a heading, label, or file name says it ("Recruiter screen", "HM round", "northstar-hiring-manager.md"). */
export function bankRound(text: string): BankRound {
  const value = text.toLowerCase().replace(/[-_]+/g, " ");
  if (/\bfinal|executive|exec\b|culture|founder|onsite loop/.test(value)) return "final";
  if (/hiring manager|\bhm\b|manager round|team lead/.test(value)) return "hiring-manager";
  if (/practical|technical|case|challenge|take home|panel|system design|coding|demo|presentation/.test(value)) return "practical";
  if (/recruit|screen|intro|phone|talent/.test(value)) return "recruiter";
  return "other";
}

const average = (scores: ReviewAnswer["scores"]) => Math.round(((scores.structure + scores.specifics + scores.relevance) / 3) * 10) / 10;
const clean = (value: string) => value.replace(/\s+/g, " ").replace(/^[-*•]\s*/, "").trim();

/** A prompt without a question mark still asks for an answer ("Tell me about yourself", "Walk me through…"). */
const PROMPT = /^(?:tell me|walk me|walk through|talk (?:me )?through|describe|explain|give (?:me )?an example|pick one|share)\b/i;

/**
 * Role memory's question lines: "- Why this company? (4 of 8). Lesson: research first." → the question and its count.
 * Notes about how interviews go ("Interviewers often…") are not questions and stay out; so do logistics lines.
 */
export function memoryQuestions(markdown: string): Array<{ question: string; round: BankRound; times: number }> {
  const out: Array<{ question: string; round: BankRound; times: number }> = [];
  let round: BankRound = "other";
  for (const line of markdown.replaceAll("\r\n", "\n").split("\n")) {
    const heading = /^#{2,3}\s+(.+)$/.exec(line);
    if (heading) { round = bankRound(heading[1]!); continue; }
    if (!/^\s*[-*]\s+/.test(line)) continue;
    const text = clean(line);
    if (/^(?:logistics|lesson|tip|recruiter tip)\b/i.test(text) || !(text.includes("?") || PROMPT.test(text))) continue;
    const count = /\((\d+)\s+of\s+\d+\)/.exec(text);
    let question = text
      .replace(/\.?\s+(?:Lesson|Tip|Recruiter tip)\s*:.*$/i, "")
      // Where it was heard: "(5 of 8)", "(2 companies)", "(Northstar, Brightline)", "(Nov 4)".
      .replace(/\s*\((?:\d+\s+of\s+\d+|\d+\s+compan(?:y|ies)|[A-Z][^()]*)\)\.?/g, "")
      .trim();
    // A note after the last question ("… next? Brightline paired it with why us.") is not part of it.
    const last = question.lastIndexOf("?");
    if (last > 0 && !PROMPT.test(question)) question = question.slice(0, last + 1);
    if (question.length >= 8) out.push({ question, round, times: count ? Number(count[1]) : 1 });
  }
  return out;
}

/** Adds a text to a counted list, merging it into an alike entry (keeping the longer wording). */
function addPoint(list: TalkingPoint[], text: string, when: string | null, alike = SAME_POINT): void {
  const value = clean(text);
  if (value.length < 3) return;
  const match = list.find((entry) => entry.text.toLowerCase() === value.toLowerCase() || questionSimilarity(entry.text, value) >= alike);
  if (!match) { list.push({ text: value, times: 1, lastSeen: when, status: null }); return; }
  match.times += 1;
  if (when && (!match.lastSeen || when > match.lastSeen)) match.lastSeen = when;
}

const byCount = (a: TalkingPoint, b: TalkingPoint) => b.times - a.times || (b.lastSeen ?? "").localeCompare(a.lastSeen ?? "") || a.text.localeCompare(b.text);

export function buildInterviewBank(input: BankInput, now = new Date()): InterviewBank {
  const questions: BankQuestion[] = [];
  const addQuestion = (question: string, fields: { round: BankRound; times: number; when: string | null; score: number | null; story: string | null; role: string | null; source: BankQuestion["sources"][number] }) => {
    const text = clean(question);
    if (text.length < 8) return;
    const match = questions.find((entry) => questionSimilarity(entry.question, text) >= SAME_QUESTION);
    if (!match) {
      questions.push({ question: text, round: fields.round, times: fields.times, lastAsked: fields.when, lastScore: fields.score, bestStory: fields.story, roles: fields.role ? [fields.role] : [], sources: [fields.source] });
      return;
    }
    match.times += fields.times;
    if (match.round === "other") match.round = fields.round;
    if (fields.role && !match.roles.includes(fields.role)) match.roles.push(fields.role);
    if (!match.sources.includes(fields.source)) match.sources.push(fields.source);
    if (fields.when && (!match.lastAsked || fields.when >= match.lastAsked)) {
      match.lastAsked = fields.when;
      if (fields.score !== null) match.lastScore = fields.score;
      if (fields.story) match.bestStory = fields.story;
    }
    if (!match.bestStory && fields.story) match.bestStory = fields.story;
  };

  for (const memory of input.memories) for (const item of memoryQuestions(memory.markdown)) addQuestion(item.question, { round: item.round, times: item.times, when: null, score: null, story: null, role: memory.family, source: "memory" });

  const keepSaying: TalkingPoint[] = [];
  const startMentioning: TalkingPoint[] = [];
  const workOn: TalkingPoint[] = [];
  for (const phrase of input.voice.phrases) addPoint(keepSaying, phrase.replace(/^["“]|["”]$/g, "").replace(/["“”]\s*\(.*\)$/, ""), null);
  for (const fix of input.voice.deliveryFixes) addPoint(workOn, fix, null);

  const reviews = [...input.reviews].sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt));
  for (const review of reviews) {
    const round = bankRound(review.roundHint);
    for (const answer of review.answers) {
      const score = average(answer.scores);
      addQuestion(answer.question, { round, times: 1, when: review.reviewedAt, score, story: answer.bestStory, role: review.role, source: review.source });
      if (score >= 4 && answer.worked) addPoint(keepSaying, answer.worked, review.reviewedAt);
      for (const item of [...answer.didntSay, ...answer.missedKeywords]) addPoint(startMentioning, item, review.reviewedAt);
    }
    for (const fix of review.topFixes) addPoint(workOn, fix, review.reviewedAt);
    // A mock's progress check says whether a fix it tracked got better; the latest one wins.
    for (const item of review.progress) {
      const match = workOn.find((entry) => questionSimilarity(entry.text, item.item) >= 0.4);
      if (match) match.status = item.status;
    }
  }

  questions.sort((a, b) => BANK_ROUNDS.indexOf(a.round) - BANK_ROUNDS.indexOf(b.round) || b.times - a.times || (b.lastAsked ?? "").localeCompare(a.lastAsked ?? "") || a.question.localeCompare(b.question));
  return {
    schemaVersion: 1,
    updatedAt: now.toISOString(),
    questions,
    keepSaying: keepSaying.sort(byCount).slice(0, KEEP_LIMIT),
    // Said once is a slip; the list starts with what keeps coming up.
    startMentioning: startMentioning.sort(byCount).slice(0, START_LIMIT),
    workOn: workOn.sort(byCount).slice(0, WORK_LIMIT),
    stories: input.stories.map((story) => ({ id: story.id, title: story.title, questions: questions.filter((question) => question.bestStory === story.id).map((question) => question.question) })),
  };
}

/** Whether two banks say the same (the time it was built aside), so an unchanged bank is not rewritten. */
export function sameBank(a: InterviewBank | null, b: InterviewBank): boolean {
  return Boolean(a) && JSON.stringify({ ...a, updatedAt: "" }) === JSON.stringify({ ...b, updatedAt: "" });
}
