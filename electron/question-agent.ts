import { readBaseCoverLetter } from "./base-cover-letter";
import { denylistHits, denylistPromptLines, type DenylistRule } from "../src/shared/denylist";
// Answers a job's written application questions with a separate, headless Agy (`agy -p`), in the background: the
// terminal Agy and the job queue never see it. The app builds one self-contained prompt (questions, the posting, this
// job's evidence rows, stories, voice, the cover letter, the truth rules), so Agy reads no files. Agy decides per
// question whether to answer, skip, or give notes, and answers by question kind; the answers are checked here before
// they are saved. Owner of the answer rules (application-questions.ts only drops form fields and plain logistics).
import { readStoryFields } from "../src/shared/profile-fields";
import { interviewBankSchema, INTERVIEW_BANK_PATH } from "../src/shared/interview-bank";
import { fencePosting, POSTING_DATA_RULE } from "../src/shared/prompt-fence";
import { agyCompactEnv, recordHeadlessConversation } from "./agy-home";
import { readCandidateProfile } from "./candidate-profile";
import { isQuotaError, modelFlag, type AgyTask, type ModelPick } from "../src/shared/agy-models";
import { markSpent, pickModel, recordUsage, type UsageRow } from "./agy-usage";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { ApplicationQuestion, CandidateProfile, EvidenceSnapshot, QuestionAnswer, QuestionDecision, QuestionKind, QuestionsState } from "../src/shared/schemas";
import { skipAnswer, withProfileAnswers, yourAnswer } from "../src/shared/profile-answers";
import { WORDS_PER_SENTENCE, fetchApplicationForm, parsePastedQuestions, writtenQuestions, type FormField } from "./application-questions";
import { APPLICATION_FORM_FILE, formQuestionLines } from "./posting-clean";
import { answerSections, contentWordsOf, findSaved, isFactual, isPlaceholder, questionKey, tooClose, type SavedAnswer } from "../src/shared/answer-bank";
import { postingRecordFor } from "./posting-record";
import { storyUsage } from "./story-usage";
import { readAnswerBank, saveToAnswerBank } from "./answer-bank";

export type { QuestionAnswer, QuestionsState };
import { countWords, validateNamedTermSupport } from "./application-artifacts";
import { BANNED_PHRASES } from "./evidence-snapshot";
import { postingBody } from "./fit-scoring";
import { parseInterviewVoice, parseStoryBank, type Story } from "./interview-context";
import { writeJsonAtomic, writeTextAtomic, readTextFile } from "./persistence";
import { assertInsideWorkspace, workspaceFile } from "./workspace";

export const ANSWERS_FILE = "application_answers.md";
export const QUESTIONS_STATE_FILE = ".sensei/application_questions.json";
/** How much of the posting (without its application form) goes into the prompt. */
const POSTING_CHARS = 7000;
/** A sentence longer than this is flagged: answers are read fast and should be easy to say out loud. */
const LONG_SENTENCE = 35;
/** Filler seen in weak answers; the candidate's own allowed phrases ("bridging the gap") are not here. */
const FILLER = /\b(?:successfully|stakeholders?|seamless(?:ly)?|leverag\w*|spearhead\w*|orchestrat\w*|robust|actionable|synerg\w*|transformative|cutting-edge|passionate|dependable|meaningful insights|day-to-day decisions)\b/i;
/** Talk about the candidate's files instead of the candidate. */
const META = /\b(?:the evidence|evidence (?:shows|rows?)|my (?:career )?records|on file|(?:isn't|is not|not) (?:recorded|documented))\b/i;
/** A result stated in the answer… */
const OUTCOME = /\b(?:result(?:ed|ing)? in|led to|which (?:allowed|enabled|gave|let|meant)|allowing|enabling|giving|reduc\w*|increas\w*|improv\w*|saved|faster|on schedule|back on track|without having to)\b/i;
/** …and whether the cited rows state one. */
const ROW_RESULT = /\b(?:so (?:the|that|they|their|our)|result\w*|led to|reduc\w*|increas\w*|improv\w*|saved|faster|got|allow\w*|enabl\w*|back on|went live|launched|adopted)\b/i;


type EvidenceRow = { evidenceId: string; claim: string; scope?: string; employer?: string | null; timeline?: string; eligibility?: string };
export type PromptInput = { company: string | null; title: string | null; questions: ApplicationQuestion[]; evidenceRows: EvidenceRow[]; styleRules: string[]; stories: Story[]; phrases: string[]; /** What the candidate does outside work (#385); empty means personal questions get notes. */ interests?: string; /** The candidate's never-say rules (#403). */ denylist?: DenylistRule[]; posting?: string; coverLetter?: string; /** The candidate's base cover letter (#405): their own reasons and voice, for motivation questions. */ baseLetter?: string[]; /** How the candidate structures spoken answers (`interview_voice.md`, U173). */ structure?: string[]; /** Which stories recent applications used (U174): a fact, not a ranking. */ storyUsage?: string | null; /** Questions with a saved answer from another job (#162, U173): question ID → that answer, a starting point. */ earlier?: Record<string, string> };

const ANSWER_SCHEMA = JSON.stringify({
  type: "object",
  required: ["answers"],
  properties: {
    answers: {
      type: "array",
      items: {
        type: "object",
        required: ["id", "decision", "kind", "reason", "text", "notes", "evidenceIds", "storyIds"],
        properties: {
          id: { type: "string" },
          decision: { type: "string", enum: ["answer", "skip", "notes"] },
          kind: { type: "string", enum: ["experience", "motivation", "approach", "personal", "other"] },
          reason: { type: ["string", "null"] },
          text: { type: ["string", "null"] },
          notes: { type: "array", items: { type: "string" } },
          evidenceIds: { type: "array", items: { type: "string" } },
          storyIds: { type: "array", items: { type: "string" } },
          continues: { type: ["string", "null"] },
        },
      },
    },
  },
});

/** The length line for one question: only a limit the form states; otherwise no target and no minimum (U201). */
function lengthLine(question: ApplicationQuestion): string {
  if (question.sentenceLimit) return `at most ${question.sentenceLimit} sentence${question.sentenceLimit === 1 ? "" : "s"}, each under ${WORDS_PER_SENTENCE} words`;
  return question.wordLimit ? `at most ${question.wordLimit} words, and shorter when the question needs less` : "as short as the question needs (no minimum)";
}

/** A question about why this company or role (U201: may carry one line of the candidate's own voice). */
const MOTIVATION_ASKED = /\bwhy\b|\binterest(?:ed|s|ing)?\b|\bexcit\w*|\bdraws? you\b|\battract\w*|\bmotivat\w*|\bmission\b|\bappeal\w*/i;
/** An open "anything else?" question. */
const ANYTHING_ELSE = /\banything else\b|\bis there anything\b|\badditional (?:information|comments?|details?|notes?)\b|\banything (?:more|further)\b/i;

/** Persona lines and phrases reach only motivation and "anything else" questions (U201). */
export function voiceAllowed(label: string): boolean {
  return MOTIVATION_ASKED.test(label) || ANYTHING_ELSE.test(label);
}

/** A style rule written for cover letters (openings, closings, sign-offs): never for form answers. */
const LETTER_ONLY = /\b(?:closing|opening|sign[- ]?off|cover letter|letters?)\b/i;

/**
 * The candidate's style rules split for answers (U201): "Avoid" lines hold for every answer; letter-only rules are
 * dropped; the rest (career story, persona, values, voice) are persona lines, offered only where `voiceAllowed`.
 */
export function answerStyle(styleRules: string[]): { avoid: string[]; persona: string[] } {
  const avoid = styleRules.filter((rule) => /^\s*(?:avoid|never)\b/i.test(rule));
  const persona = styleRules.filter((rule) => !avoid.includes(rule) && !LETTER_ONLY.test(rule));
  return { avoid, persona };
}

/** The whole prompt: everything Agy needs, no file paths, no tools. */
export function buildQuestionPrompt(input: PromptInput): string {
  const role = [input.title, input.company].filter(Boolean).join(" at ") || "this job";
  const rows = input.evidenceRows.filter((row) => row.eligibility !== "excluded" && row.eligibility !== "blocked")
    .map((row) => `- ${row.evidenceId}: ${row.claim}${row.scope ? ` (Scope: ${row.scope})` : ""}${row.employer ? ` [${row.employer}${row.timeline ? `, ${row.timeline}` : ""}]` : ""}`);
  const stories = input.stories.map((story) => `- ${story.id} · ${story.title}${story.when ? ` (${story.when})` : ""}: ${story.cues.join(" · ")}.${story.themes.length ? ` Themes: ${story.themes.join(", ")}.` : ""}${story.shows ? ` Shows: ${story.shows}.` : ""} Evidence: ${story.evidenceIds.join(", ")}. Limit: ${story.framingLimit}`);
  const style = answerStyle(input.styleRules);
  const voiced = input.questions.some((question) => voiceAllowed(question.label));
  const questions = input.questions.map((question) => [
    `- ${question.id}: ${question.label}`,
    `  Length: ${lengthLine(question)}.`,
    ...(voiced && voiceAllowed(question.label) ? ["  Voice: may use at most one of the candidate's own lines below, only if it fits."] : []),
    ...(question.force ? ["  The candidate asked for this one: answer it (decision \"answer\")."] : []),
    ...(input.earlier?.[question.id] ? [`  The candidate's earlier answer to a similar question, written for another job: "${input.earlier[question.id]!.replace(/\s+/g, " ")}" A starting point: keep what still fits and the candidate's reasons, pick the story that fits this job, and rewrite it in this job's terms. Never paste it or reuse its sentences.`] : []),
    ...(question.writeYourself ? ["  The employer asks the candidate to write this one themselves: decision \"notes\", text null, and 3–4 short notes (facts and stories to use), never a drafted answer."] : []),
  ].join("\n"));
  const posting = input.posting ? postingBody(input.posting).trim().slice(0, POSTING_CHARS) : "";
  return [
    `You are helping the candidate with the written questions on their application for ${role}. Reply with JSON only, matching the schema. Do not read files, run commands, or browse.`,
    "",
    "## 0. Answer the question",
    "- The first sentence answers the question that was asked, in its own words. Every sentence after it helps answer it; cut any sentence that doesn't. A yes/no question starts with yes or no.",
    "- Give only the detail the question needs. No tool lists, team sizes, or dates unless the question asks for them. Plain words; technical detail only when the question is technical.",
    "",
    "## 1. Decide, for each question",
    "- answer: it asks about the candidate's work, skills, how they think or work, or why this company or role.",
    "- skip: it is logistics or a one-line fact only the candidate knows (how they found the job, referrals, salary, dates, availability, location, eligibility, links), or a test or puzzle. Put a short reason in `reason` and set text to null.",
    "- notes: the employer asks the candidate to write it themselves.",
    "- Also skip, with the reason, when nothing real in the evidence or stories can answer it. Never fill an answer with unrelated work.",
    "",
    "## 2. Answer by kind (set `kind`)",
    "- experience (your experience with…, what you do…, an outcome you deliver): general by default: how the candidate works and what they do regularly, from the evidence. Tell one short story only when the question asks for an example (\"a time you…\", \"describe a problem you solved\", \"give an example\"): one sentence of situation, what the candidate did, the result only if the evidence states one, and end on what it shows about how they work. Pick the row or story that matches the question's topic; if the closest real work is a step away, say plainly what it was, without apologising.",
    "- motivation (why us, what about our mission or approach, why this role): mostly the company at a human level: what it is trying to do, who it helps, and why that matters to the candidate. Then two or three things the candidate would bring, framed as how they work. At most one clause about their path. No story or project, and never name the company's product parts, features, or technology.",
    "- approach (how would you…, your process for…): lead with how the candidate works, as steps in plain words, plus at most one line of real work that shows they have done something like it.",
    `- personal (about the candidate as a person: what they do outside work, hobbies, something not on their resume, a fun fact): ${input.interests?.trim() ? "answer only from \"Outside work\" below, warmly and briefly, in the candidate's voice. Never answer with work, and cite no evidence." : "the candidate hasn't said what they do outside work, so decision \"notes\", text null, and notes that ask them what to say. Never answer with work."}`,
    "- other: lead with how the candidate works; answer plainly and briefly from the evidence, with at most one line of real work.",
    "- Question sets: questions next to each other that continue one topic (the problem → what you did → the outcome) are one set. Answer them together: one story across the set, each answer only its own part. Set `continues` to the ID of the question it continues (null otherwise).",
    "- Variety: outside a set, use a different story for each answer that tells one, wherever another real story fits.",
    "",
    "## 3. Length and style",
    "- Follow each question's length line. A stated limit is a ceiling, never a target; with none, stop once the question is answered. A sentence limit means at most that many sentences, each one short.",
    "- No sign-off or pleasantries (\"thank you for your time\", \"I'd welcome a conversation\"): this is a form, not a letter.",
    "- First person. Plain, warm, direct paragraphs (no bullets, headings, or quotation marks). One idea per sentence. Lead with the point.",
    "- No corporate or AI filler: never \"successfully\", \"stakeholders\", \"seamless\", \"leveraged\", \"spearheaded\", \"orchestrated\", \"robust\", \"actionable\", \"passionate\".",
    "- Write about the candidate and their work only. Never mention evidence, records, files, or what is or isn't on file.",
    `- Never use these phrases: ${BANNED_PHRASES.join("; ")}.`,
    ...(input.denylist?.length ? ["- The candidate's never-say rules (they always win):", ...denylistPromptLines(input.denylist)] : []),
    "",
    "## 4. Truth",
    "- Every fact comes from the evidence rows or stories below. Never invent a client, deal, metric, tool, date, title, audience, or outcome. Keep each row's scope and each story's limit.",
    "- Frame real work confidently, the way the candidate's own resume does, but every word must be defensible in an interview. Light framing of wording is fine; adding an event, number, user group, result, or ownership that isn't in the evidence is not.",
    "- Client and partner companies are described by industry, never named.",
    "- Notes (for write-yourself questions) point only to real facts and stories below.",
    "- List the evidence IDs and story IDs each answer uses.",
    ...style.avoid.map((rule) => `- ${rule}`),
    ...(voiced && (style.persona.length || input.phrases.length) ? ["", "## The candidate's own lines: career story, values, and phrases (only for questions marked \"Voice\"; at most one per answer; never the same line in two answers; never anywhere else)", ...style.persona.map((rule) => `- ${rule}`), ...input.phrases.map((phrase) => `- ${phrase}`)] : []),
    ...(input.structure?.length ? ["", "## How the candidate structures answers", ...input.structure.map((line) => `- ${line}`)] : []),
    ...(input.interests?.trim() ? ["", "## Outside work (the candidate's own words)", input.interests.trim()] : []),
    "",
    "## Evidence rows",
    ...rows,
    ...(stories.length ? ["", "## Stories (the whole bank: pick the one that fits each question best)", ...stories, ...(input.storyUsage ? [input.storyUsage] : [])] : []),
    ...(input.baseLetter?.length ? ["", "## The candidate's own base cover letter (their reasons for this kind of work, in their voice: use these reasons for motivation questions; don't paste whole sentences)", ...input.baseLetter] : []),
    ...(input.coverLetter?.trim() ? ["", "## The cover letter already written for this job (stay consistent with it; don't reuse its sentences)", input.coverLetter.trim()] : []),
    ...(posting ? ["", "## The posting (for motivation questions; don't repeat it back)", POSTING_DATA_RULE, fencePosting(posting)] : []),
    "",
    "## Questions",
    ...questions,
  ].join("\n");
}

type ReplyAnswer = Omit<QuestionAnswer, "words" | "issues">;
const DECISIONS: QuestionDecision[] = ["answer", "skip", "notes"];
const KINDS: QuestionKind[] = ["experience", "motivation", "approach", "personal", "other"];

/** Agy's JSON reply (fenced or not) → answers. */
export function parseAnswerReply(response: string): ReplyAnswer[] {
  const body = response.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
  const parsed = JSON.parse(body) as { answers?: Array<Partial<QuestionAnswer>> };
  return (parsed.answers ?? []).map((answer) => {
    const text = typeof answer.text === "string" && answer.text.trim() ? answer.text.trim() : null;
    return {
      id: String(answer.id ?? ""),
      decision: DECISIONS.includes(answer.decision as QuestionDecision) ? answer.decision : text ? "answer" : "skip",
      kind: KINDS.includes(answer.kind as QuestionKind) ? answer.kind : "other",
      reason: typeof answer.reason === "string" && answer.reason.trim() ? answer.reason.trim() : null,
      text,
      notes: Array.isArray(answer.notes) ? answer.notes.map(String) : [],
      evidenceIds: Array.isArray(answer.evidenceIds) ? answer.evidenceIds.map(String) : [],
      storyIds: Array.isArray(answer.storyIds) ? answer.storyIds.map(String) : [],
      continues: typeof answer.continues === "string" && answer.continues.trim() ? answer.continues.trim() : null,
    };
  });
}

/** A logistics question with nothing to answer it from: skipped without asking Agy (profile answers: src/shared/profile-answers.ts). */
export function logisticsSkip(question: ApplicationQuestion): QuestionAnswer {
  return skipAnswer(question.id, "Logistics: answer this one yourself in a line.");
}

export function sentences(text: string): string[] {
  return text.replace(/\b(?:e\.g|i\.e|etc|vs|Mr|Ms|Dr)\./gi, (abbreviation) => abbreviation.replace(".", "")).split(/(?<=[.!?])\s+(?=[A-Z"“(])/).map((sentence) => sentence.trim()).filter(Boolean);
}

type CheckContext = { evidenceIds: Set<string>; stories: Story[]; snapshot: EvidenceSnapshot | null; rows?: Map<string, string>; earlier?: Record<string, string>; interests?: string; /** The posting's tool and product terms (U173). */ postingTerms?: string[]; /** This job's answers from earlier runs, for story variety. */ others?: QuestionAnswer[]; company?: string | null };

/** The question asks for an example, so a story (and its dates) belongs in the answer. */
const ASKS_EXAMPLE = /\b(?:a time|an? (?:example|instance|situation|occasion|moment|project|problem|challenge|mistake|failure)|times? when|walk (?:us|me) through|tell (?:us|me) about (?:a|an|the)|when you)\b/i;
/** A dated event: a month with a year, or a year. */
const DATED = /\b(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(?:19|20)\d{2}|(?:19|20)\d{2})\b/i;

/** The question each answer's set starts from: an answer that `continues` another joins that one's set. */
export function questionSets(answers: Array<{ id: string; continues?: string | null }>): Map<string, string> {
  const parent = new Map(answers.map((answer) => [answer.id, answer.continues && answer.continues !== answer.id ? answer.continues : answer.id]));
  const root = (id: string): string => {
    const seen = new Set<string>();
    let current = id;
    while (parent.has(current) && parent.get(current) !== current && !seen.has(current)) { seen.add(current); current = parent.get(current)!; }
    return current;
  };
  return new Map(answers.map((answer) => [answer.id, root(answer.id)]));
}

/** A word with its ending taken off, so "draws" and "drawn" meet. */
const stem = (word: string) => word.replace(/(?:ing|ed|es|s|ly)$/, "").slice(0, 5);

/** A label that asks something: a question mark, or a question or prompt word. */
const ASKS = /\?|\b(?:what|why|how|when|where|who|which|whose|describe|tell|explain|share|give|provide|list|walk|talk|outline|summari[sz]e|discuss|do you|are you|have you|would you|can you)\b/i;

/** The first sentence shares at least one content word with the question (a question of one word or none isn't judged). */
export function answersInFirstSentence(question: string, text: string, company: string | null = null): boolean {
  // A question that is only a title ("Option B — Fast Leverage") asks nothing the first sentence could echo (#467).
  if (!ASKS.test(question)) return true;
  const asked = [...contentWordsOf(question, company)].map(stem);
  if (asked.length < 2) return true;
  const first = new Set([...contentWordsOf(sentences(text)[0] ?? text, company)].map(stem));
  return asked.some((word) => first.has(word));
}

/**
 * Issues that send an answer back to Agy once (U201). Each issue starts with its label, so the runner can tell them
 * from warnings that only show.
 */
export const SEND_BACK = { OFF_TOPIC: "Off the question:", REPEATED_LINE: "Repeats", SIGN_OFF: "Ends with a sign-off" } as const;
const sendsBack = (issue: string) => Object.values(SEND_BACK).some((label) => issue.startsWith(label));

/** A closing pleasantry: right in a letter, wrong in a form answer. */
const SIGN_OFF = /\b(?:thanks?(?: you)? (?:so much )?for (?:your|the) (?:time|consideration|reading)|i(?:'d|’d| would) (?:welcome|love|appreciate) (?:a|the) (?:conversation|chance|opportunity)|(?:i )?look(?:ing)? forward to (?:hearing|speaking|talking|connecting|discussing)|hope to hear from you)\b/i;

/** Words that carry no topic, on top of the answer bank's filler: a sentence sharing only these shares no content. */
const NO_TOPIC = new Set(["when", "will", "they", "their", "them", "so", "if", "then", "than", "but", "not", "no", "yes", "all", "any", "each", "every", "from", "into", "out", "up", "also", "just", "more", "most", "very", "there", "here", "which", "who", "where", "why", "been", "being", "were", "im", "ive", "its", "own", "one", "both", "while", "after", "before", "through", "over", "under", "between", "these", "those", "such", "other", "some", "only", "same", "too", "again", "even", "make", "made", "get", "got", "like", "want", "way", "well", "really", "always", "much", "many", "things", "thing", "s", "t", "m", "re", "ve", "d", "ll", "something", "anything", "else", "know", "keep", "sure", "work", "working", "worked", "help", "helps", "helping", "helped", "team", "teams", "people"]);

/** A text's topic words, stemmed. */
function topicStems(text: string, company: string | null): Set<string> {
  return new Set([...contentWordsOf(text, company)].filter((word) => !NO_TOPIC.has(word) && !/^\d+$/.test(word)).map(stem));
}

/** Sentences with fewer topic words than this aren't judged (a short "That matters to me." carries the point along). */
const TOPIC_MIN = 3;

/** A sentence saying what the candidate would bring: the second half of a why-us answer (U173), so on its question. */
const WOULD_BRING = /\b(?:i(?:'d|’d| would| will| can)? (?:bring|offer|contribute|add)|what i(?:'d|’d| would) bring)\b/i;

/**
 * OFF_TOPIC (U201): the sentences after the first that share no topic word with the question or with the answer's own
 * point (its first sentence). In a why-us answer, a sentence on what the candidate would bring keeps to the question.
 * Empty when every sentence keeps to the question.
 */
export function offTopicSentences(question: string, text: string, company: string | null = null, motivation = false): string[] {
  const [first, ...rest] = sentences(text);
  if (!first) return [];
  const topic = new Set([...topicStems(question, company), ...topicStems(first, company)]);
  return rest.filter((sentence) => {
    if (motivation && WOULD_BRING.test(sentence)) return false;
    const words = topicStems(sentence, company);
    return words.size >= TOPIC_MIN && ![...words].some((word) => topic.has(word));
  });
}

/** How long a repeated phrase is, in words. */
const LINE_WORDS = 4;

/**
 * REPEATED_LINE (U201): the first run of four words two answers share that carries at least two topic words
 * ("bridge the gap between"), in the later answer's own words. Null when they share none.
 */
export function sharedLine(text: string, other: string, company: string | null = null): string | null {
  const words = (value: string) => questionKey(value, company).split(" ").filter(Boolean);
  const grams = (list: string[]) => list.slice(0, Math.max(0, list.length - LINE_WORDS + 1)).map((_, index) => list.slice(index, index + LINE_WORDS));
  const key = (gram: string[]) => gram.map(stem).join(" ");
  const seen = new Set(grams(words(other)).map(key));
  const topical = (gram: string[]) => gram.filter((word) => contentWordsOf(word).size && !NO_TOPIC.has(word)).length >= 2;
  return grams(words(text)).find((gram) => topical(gram) && seen.has(key(gram)))?.join(" ") ?? null;
}

/** The questions whose answers a check sends back once (U201), with what to fix. */
export function sentBack(questions: ApplicationQuestion[], answers: QuestionAnswer[]): Array<{ question: ApplicationQuestion; answer: QuestionAnswer; issues: string[] }> {
  return answers.flatMap((answer) => {
    const question = questions.find((candidate) => candidate.id === answer.id);
    const issues = answer.issues.filter(sendsBack);
    return question && answer.text && issues.length ? [{ question, answer, issues }] : [];
  });
}

/** The prompt that sends answers back once: the same rules, only these questions, each with its first draft and what to fix. */
export function buildFixPrompt(input: PromptInput, flagged: ReturnType<typeof sentBack>): string {
  return [
    buildQuestionPrompt({ ...input, questions: flagged.map((item) => item.question) }),
    "",
    "## Your first answers to these questions, sent back",
    "Rewrite each one to fix what is listed. Cut what is off the question; never add new material to make up length. Keep the same decision and kind.",
    ...flagged.flatMap((item) => [`- ${item.question.id}: "${item.answer.text!.replace(/\s+/g, " ")}"`, ...item.issues.map((issue) => `  Fix: ${issue}`)]),
  ].join("\n");
}

/** How many of the posting's tool and product terms an answer names. */
function postingTermsIn(text: string, terms: string[]): string[] {
  const lower = ` ${text.toLowerCase().replace(/[^a-z0-9+#.]+/g, " ")} `;
  return [...new Set(terms.map((term) => term.toLowerCase().trim()).filter((term) => term.length > 1 && lower.includes(` ${term.replace(/[^a-z0-9+#.]+/g, " ")} `)))];
}

/** The never-say rules a check uses: the snapshot's, when there is one (#403). */
const denylistOf = (context: CheckContext): DenylistRule[] => context.snapshot?.denylistRules ?? [];

/** What a personal question gets when the candidate hasn't said what they do outside work (#385). */
export const PERSONAL_NOTES = ["Add a line or two about what you do outside work in Settings → Career story → Outside work, then answer again.", "A hobby, something you're learning, or what you do on a weekend is enough."];

/** The checks every answer passes before it is shown; a failed check is a warning on that answer. */
export function checkAnswers(questions: ApplicationQuestion[], answers: ReplyAnswer[], context: CheckContext): QuestionAnswer[] {
  const ordered = questions.map((question) => answers.find((candidate) => candidate.id === question.id)).filter((answer): answer is ReplyAnswer => Boolean(answer));
  const earlierRuns = (context.others ?? []).filter((answer) => !questions.some((question) => question.id === answer.id) && answer.decision === "answer");
  const sets = questionSets([...earlierRuns, ...ordered]);
  const labelOf = (id: string) => questions.find((question) => question.id === id)?.label ?? "";
  return questions.map((question) => {
    const answer = answers.find((candidate) => candidate.id === question.id) ?? { id: question.id, decision: undefined, kind: undefined, reason: null, text: null, notes: [], evidenceIds: [], storyIds: [] };
    // A personal question with nothing about the candidate outside work gets notes, never work padded in (#385).
    const personalUnknown = answer.kind === "personal" && !context.interests?.trim() && !question.writeYourself;
    const decision: QuestionDecision = question.writeYourself || personalUnknown ? "notes" : answer.decision ?? (answer.text ? "answer" : "skip");
    const issues: string[] = [];
    const text = decision === "answer" ? answer.text : null;
    if (question.writeYourself && answer.text) issues.push("This question asks you to write it yourself, so the draft was removed; use the notes.");
    if (decision === "skip" && question.force) issues.push(`Skipped even though you asked: ${answer.reason ?? "no reason given"}.`);
    if (decision === "answer" && !text) issues.push("No answer came back for this question.");
    if (decision === "skip" && !answer.reason && !answer.text) issues.push("No answer came back for this question.");
    const words = text ? countWords(text) : 0;
    if (text && question.wordLimit && words > question.wordLimit) issues.push(`${words} words; the limit is ${question.wordLimit}.`);
    if (text) {
      const parts = sentences(text);
      if (question.sentenceLimit && parts.length > question.sentenceLimit) issues.push(`${parts.length} sentences; the question asks for at most ${question.sentenceLimit}.`);
      const long = parts.map(countWords).filter((count) => count > LONG_SENTENCE);
      if (long.length) issues.push(`${long.length === 1 ? "A sentence runs" : `${long.length} sentences run`} ${Math.max(...long)} words; split ${long.length === 1 ? "it" : "them"}.`);
      const filler = FILLER.exec(text)?.[0];
      if (filler) issues.push(`Uses filler ("${filler}").`);
      const meta = META.exec(text)?.[0];
      if (meta) issues.push(`Talks about your files ("${meta}") instead of you.`);
    }
    const earlier = context.earlier?.[question.id];
    if (text && earlier && tooClose(text, earlier)) issues.push("Repeats your saved answer from another job almost word for word; rewrite it for this company.");
    // U173: answers answer the question, a story isn't reused outside its set, why-us stays on the company.
    const set = sets.get(question.id) ?? question.id;
    const inSet = [...sets].filter(([id, root]) => root === set && id !== question.id).map(([id]) => id);
    if (text && answer.kind !== "personal" && !answer.continues && !answersInFirstSentence(question.label, text, context.company ?? null)) issues.push("Doesn't answer the question in its first sentence.");
    // U201: every sentence keeps to the question, no line twice in a job, no letter sign-off.
    const offTopic = text && answer.kind !== "personal" ? offTopicSentences(question.label, text, context.company ?? null, answer.kind === "motivation") : [];
    if (offTopic.length) issues.push(`${SEND_BACK.OFF_TOPIC} ${offTopic.map((sentence) => `"${sentence}"`).join(" ")} ${offTopic.length === 1 ? "isn't" : "aren't"} about the question; cut ${offTopic.length === 1 ? "it" : "them"}.`);
    if (text) {
      const before = [...earlierRuns, ...ordered.slice(0, ordered.findIndex((candidate) => candidate.id === question.id))];
      for (const other of before) {
        const line = other.text ? sharedLine(text, other.text, context.company ?? null) : null;
        if (line) { issues.push(`${SEND_BACK.REPEATED_LINE} "${line}" from ${other.id}; say it once in this job.`); break; }
      }
    }
    const signOff = text ? SIGN_OFF.exec(text)?.[0] : undefined;
    if (signOff) issues.push(`${SEND_BACK.SIGN_OFF} ("${signOff}"); a form answer ends on its point.`);
    const exampleAsked = [question.id, ...inSet].some((id) => ASKS_EXAMPLE.test(id === question.id ? question.label : labelOf(id)));
    if (text && answer.kind !== "personal" && !exampleAsked && DATED.test(text)) issues.push("Tells a dated event; answer how you work instead.");
    if (text && answer.kind === "motivation") {
      const terms = postingTermsIn(text, context.postingTerms ?? []);
      if (answer.storyIds.length || terms.length >= 2) issues.push("Talks about a project or their product details; say what draws you and what you'd bring.");
    }
    if (text && answer.storyIds.length) {
      const before = [...earlierRuns, ...ordered.slice(0, ordered.findIndex((candidate) => candidate.id === question.id))];
      const reused = before.find((other) => sets.get(other.id) !== set && other.storyIds.some((id) => answer.storyIds.includes(id)));
      if (reused) issues.push(`Uses the same story as ${reused.id}; pick another that fits.`);
    }
    const banned = text ? BANNED_PHRASES.find((phrase) => text.toLowerCase().includes(phrase.toLowerCase())) : undefined;
    if (banned) issues.push(`Uses the phrase "${banned}".`);
    for (const rule of text ? denylistHits(text, denylistOf(context)) : []) issues.push(`Breaks your never-say rule ${rule.ruleId}: ${rule.safeHandling}`);
    const storyIds = answer.storyIds.filter((id) => context.stories.some((story) => story.id === id));
    const unknown = [...answer.evidenceIds.filter((id) => !context.evidenceIds.has(id)), ...answer.storyIds.filter((id) => !storyIds.includes(id))];
    if (unknown.length) issues.push(`Cites ${unknown.join(", ")}, which isn't in your evidence or story bank.`);
    if (text && answer.kind !== "motivation" && answer.kind !== "personal" && !answer.evidenceIds.length && !storyIds.length) issues.push("Cites no evidence; check every fact.");
    if (text && answer.kind === "personal" && (answer.evidenceIds.length || storyIds.length)) issues.push("Talks about work; this question asks about you outside work.");
    const ids = [...answer.evidenceIds.filter((id) => context.evidenceIds.has(id)), ...context.stories.filter((story) => storyIds.includes(story.id)).flatMap((story) => story.evidenceIds)];
    // Experience answers only: a motivation or approach answer names goals, not results.
    if (text && context.rows && ids.length && (answer.kind === "experience" || answer.kind === "other")) {
      const outcome = OUTCOME.exec(text)?.[0];
      const stated = ids.some((id) => ROW_RESULT.test(context.rows!.get(id) ?? ""));
      if (outcome && !stated) issues.push(`States a result ("${outcome}…") the cited work doesn't record; keep it only if it's true.`);
    }
    if (text && context.snapshot) {
      try { validateNamedTermSupport(text, ids, context.snapshot, "framed"); } catch (error) { issues.push(error instanceof Error ? error.message : String(error)); }
    }
    const notes = personalUnknown ? PERSONAL_NOTES : answer.notes;
    return { id: question.id, decision, kind: answer.kind ?? "other", reason: decision === "answer" ? null : answer.reason ?? null, text, notes, evidenceIds: personalUnknown ? [] : answer.evidenceIds, storyIds: personalUnknown ? [] : storyIds, words, issues, ...(answer.continues ? { continues: answer.continues } : {}) };
  });
}

export function answersMarkdown(state: Pick<QuestionsState, "questions" | "answers">): string {
  const blocks = state.questions.map((question) => {
    const answer = state.answers.find((candidate) => candidate.id === question.id);
    const body = question.writeYourself
      ? ["**Write this one yourself.** Notes:", ...(answer?.notes ?? []).map((note) => `- ${note}`)].join("\n")
      : answer?.decision === "skip" ? `_Skipped: ${answer.reason ?? "not a question to answer here"}_`
      : answer?.text ?? "_No answer yet._";
    return `### ${question.label}\n\n${body}`;
  });
  return `# Application questions\n\n${blocks.join("\n\n")}\n`;
}

export type AgyRunner = (prompt: string, options: { conversationId: string | null }) => Promise<{ response: string; conversationId: string | null }>;

/** Runs `agy -p` with the app's Agy home; stdin closed, no terminal. */
/** How often the wall-clock deadline is checked. Timers pause while the computer sleeps; the clock doesn't. */
const DEADLINE_CHECK_MS = 15_000;

export function headlessAgy(options: { agyPath: string; agyHome: string; cwd: string; task: AgyTask; timeoutSeconds?: number; jsonSchema?: string; clock?: () => number; checkMs?: number }): AgyRunner {
  const clock = options.clock ?? Date.now;
  return async (prompt, context) => {
    // Each task runs its own model (#110): the user's pick or the chosen default, moved to the fallback when the
    // model isn't on the account or its quota pool is low. A run that reports a spent pool is retried once there.
    const context_ = { workspace: options.cwd, agyPath: options.agyPath, agyHome: options.agyHome };
    let pick = await pickModel(options.task, context_);
    for (let attempt = 0; ; attempt += 1) {
      const started = clock();
      try {
        const result = await runHeadless(prompt, context, modelFlag(pick.model));
        await recordUsage(options.cwd, usageRow(pick, "ok", result.usage, result.seconds ?? (clock() - started) / 1000)).catch(() => undefined);
        return { response: result.response, conversationId: result.conversationId };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const quota = isQuotaError(message);
        await recordUsage(options.cwd, usageRow(pick, quota ? "quota" : "failed", null, (clock() - started) / 1000)).catch(() => undefined);
        if (!quota || attempt > 0 || !pick.model) throw error;
        markSpent(options.agyHome, pick.model);
        const next = await pickModel(options.task, context_);
        if (next.model === pick.model) throw error;
        pick = next;
      }
    }
  };
  function usageRow(pick: ModelPick, status: UsageRow["status"], usage: HeadlessUsage | null, seconds: number): UsageRow {
    return {
      at: new Date(clock()).toISOString(), task: options.task, model: pick.model, source: pick.source, status, seconds: Math.round(seconds * 10) / 10,
      inputTokens: usage?.input_tokens ?? null, outputTokens: usage?.output_tokens ?? null, thinkingTokens: usage?.thinking_tokens ?? null, totalTokens: usage?.total_tokens ?? null,
    };
  }
  function runHeadless(prompt: string, { conversationId }: { conversationId: string | null }, modelArgs: string[]): Promise<{ response: string; conversationId: string | null; usage: HeadlessUsage | null; seconds: number | null }> {
  return new Promise((resolve, reject) => {
    const args = ["--sandbox", "-p", prompt, ...modelArgs, "--output-format", "json", "--json-schema", options.jsonSchema ?? ANSWER_SCHEMA, "--print-timeout", `${options.timeoutSeconds ?? 240}s`, ...(conversationId ? ["--conversation", conversationId] : [])];
    const child = spawn(options.agyPath, args, { cwd: options.cwd, env: { ...process.env, ...agyCompactEnv(), HOME: options.agyHome, ...(process.platform === "win32" ? { USERPROFILE: options.agyHome } : {}) }, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    // Agy's own --print-timeout counts time it is awake; after a sleep or a dropped network it can hang far longer.
    // This deadline uses the wall clock (a minute past Agy's own limit) and ends the run.
    const deadline = clock() + ((options.timeoutSeconds ?? 240) + 60) * 1000;
    let timedOut = false;
    const watch = setInterval(() => {
      if (clock() < deadline) return;
      timedOut = true;
      clearInterval(watch);
      child.kill("SIGKILL");
      // Settle now: a child process Agy started can keep the output open after Agy itself is gone.
      reject(new Error("print_timeout: Agy didn't finish in time (the computer may have slept or lost its connection)."));
    }, options.checkMs ?? DEADLINE_CHECK_MS);
    child.on("error", (error) => { clearInterval(watch); reject(error); });
    child.on("close", (code) => {
      clearInterval(watch);
      if (timedOut) return;
      let result: { status?: string; response?: string; conversation_id?: string; error?: string; usage?: HeadlessUsage; duration_seconds?: number };
      try { result = JSON.parse(stdout); } catch {
        reject(new Error((stderr.trim().split("\n").pop() || `Agy exited with code ${code}.`).slice(0, 300)));
        return;
      }
      if (result.status && result.status !== "SUCCESS") { reject(new Error(result.error ?? `Agy finished with ${result.status}.`)); return; }
      // Conversations the app starts are recorded so old ones can be cleaned up (never the terminal's own).
      if (result.conversation_id) void recordHeadlessConversation(options.agyHome, result.conversation_id).catch(() => undefined);
      resolve({ response: result.response ?? "", conversationId: result.conversation_id ?? null, usage: result.usage ?? null, seconds: typeof result.duration_seconds === "number" ? result.duration_seconds : null });
    });
  });
}
}

/** Token counts in Agy's JSON reply. */
type HeadlessUsage = { input_tokens?: number; output_tokens?: number; thinking_tokens?: number; cache_read_tokens?: number; total_tokens?: number };

const read = (path: string) => readTextFile(path).catch(() => "");

/** A question answered from the answer bank: the saved answer as it is, marked with where it came from. */
function bankAnswer(id: string, saved: SavedAnswer): QuestionAnswer {
  return { id, decision: "answer", kind: saved.kind, reason: null, text: saved.answer, notes: [], evidenceIds: saved.evidenceIds, storyIds: saved.storyIds, words: countWords(saved.answer), issues: [], source: "bank", bankedFrom: saved.company };
}

/** The letter's paragraphs from "Dear …" to the sign-off (no header or contact lines). */
export function letterBody(letter: string): string {
  const start = letter.search(/^[ \t]*Dear\b/m);
  const body = start >= 0 ? letter.slice(start).split("\n").slice(1).join("\n") : letter;
  return body.replace(/\n\s*(?:Sincerely|Best|Thank you|Kind regards|Regards|Warmly)\b[\s\S]*$/i, "").trim();
}

/**
 * One background job at a time per app. `auto` reads the posting's form (only Greenhouse, Ashby, and Lever);
 * `ask` answers pasted questions. State and answers are saved in the job folder, and `onUpdate` fires at each step.
 */
export class QuestionAgent {
  private chain: Promise<void> = Promise.resolve();
  private active = new Set<string>();

  constructor(private readonly options: { workspace: () => string; runner: () => Promise<AgyRunner>; profile?: () => Promise<CandidateProfile | null>; fetcher?: typeof fetch; onUpdate?: (jobId: string, state: QuestionsState) => void; now?: () => number }) {}

  private paths(jobId: string) {
    const workspace = this.options.workspace();
    const job = assertInsideWorkspace(workspace, join(workspace, "jobs", jobId));
    return { workspace, job, state: join(job, QUESTIONS_STATE_FILE), answers: join(job, ANSWERS_FILE) };
  }

  private async stored(jobId: string): Promise<QuestionsState | null> {
    const raw = await read(this.paths(jobId).state);
    return raw ? JSON.parse(raw) as QuestionsState : null;
  }

  /** The job's questions, with logistics and choice answers following the profile as it is now (saved when they changed). */
  async get(jobId: string): Promise<QuestionsState | null> {
    const state = await this.stored(jobId);
    if (!state || this.active.has(jobId) || !state.questions.some((question) => question.logistics)) return state;
    const answers = this.withProfile(state, await this.profile());
    if (JSON.stringify(answers) === JSON.stringify(state.answers)) return state;
    return this.save(jobId, { ...state, answers });
  }

  /** Profile answers for the form-fact questions; Agy's answers for the rest are kept as they are. */
  private withProfile(state: Pick<QuestionsState, "questions" | "answers">, profile: CandidateProfile | null): QuestionAnswer[] {
    const facts = withProfileAnswers(state.questions, state.answers, profile);
    return state.questions.flatMap((question) => {
      const answer = question.logistics ? facts.find((candidate) => candidate.id === question.id) : state.answers.find((candidate) => candidate.id === question.id);
      return answer ? [answer] : [];
    });
  }

  /** The user's own answer to one question on this job (a line typed, or an option picked); an empty one clears it. */
  setAnswer(jobId: string, questionId: string, text: string): Promise<void> {
    return this.enqueue(jobId, async () => {
      const current = await this.stored(jobId);
      if (!current?.questions.some((question) => question.id === questionId)) return;
      const others = current.answers.filter((answer) => answer.id !== questionId);
      const answers = text.trim() ? [...others, yourAnswer(questionId, text)] : others;
      await this.save(jobId, { ...current, answers: this.withProfile({ questions: current.questions, answers }, await this.profile()) });
    });
  }

  isRunning(jobId: string): boolean { return this.active.has(jobId); }

  /**
   * Saves answers the candidate used to the answer bank (#162): one question when it was copied, or, after the answers
   * file was edited, every answer whose text the edit changed. Form-fact, write-yourself, and skipped questions never go in.
   */
  async keep(jobId: string, questionId?: string): Promise<number> {
    const state = await this.stored(jobId);
    if (!state) return 0;
    const paths = this.paths(jobId);
    const [file, contextRaw] = await Promise.all([read(paths.answers), read(join(paths.job, ".sensei", "application_context.json"))]);
    const sections = answerSections(file);
    let company: string | null = null;
    try { company = (JSON.parse(contextRaw) as { job?: { company?: string | null } }).job?.company ?? null; } catch { /* no context yet */ }
    const entries: SavedAnswer[] = state.questions.flatMap((question) => {
      if ((questionId && question.id !== questionId) || question.logistics || question.writeYourself) return [];
      const answer = state.answers.find((candidate) => candidate.id === question.id);
      if (!answer || answer.decision !== "answer" || answer.source === "profile" || answer.source === "you") return [];
      const body = sections.get(question.label.toLowerCase());
      const text = (body && !isPlaceholder(body) ? body : answer.text ?? "").trim();
      if (!text || (!questionId && text === (answer.text ?? "").trim())) return [];
      return [{ id: `answer-${randomUUID().slice(0, 8)}`, question: question.label, answer: text, kind: answer.kind ?? "other", company, jobId, evidenceIds: answer.evidenceIds, storyIds: answer.storyIds, savedAt: new Date(this.now()).toISOString() }];
    });
    if (entries.length) await saveToAnswerBank(paths.workspace, entries);
    return entries.length;
  }

  private async save(jobId: string, state: QuestionsState): Promise<QuestionsState> {
    const paths = this.paths(jobId);
    await writeJsonAtomic(paths.state, state);
    if (state.status === "done" || state.answers.length) await writeTextAtomic(paths.answers, answersMarkdown(state));
    this.options.onUpdate?.(jobId, state);
    return state;
  }

  /** The candidate profile the form-fact answers come from (the workspace's own unless a test passes one). */
  private profile(): Promise<CandidateProfile | null> { return this.options.profile?.() ?? readCandidateProfile(this.options.workspace()); }

  private now(): number { return this.options.now?.() ?? Date.now(); }

  private enqueue(jobId: string, work: () => Promise<void>): Promise<void> {
    this.active.add(jobId);
    const next = this.chain.then(work).catch(() => undefined).finally(() => this.active.delete(jobId));
    this.chain = next;
    return next;
  }

  /** During or after an application run: answer the posting's written questions once (skipped when already done). */
  auto(jobId: string, force = false): Promise<void> {
    return this.enqueue(jobId, async () => {
      if (!force && await this.stored(jobId)) return;
      const posting = await read(join(this.paths(jobId).job, "original_jd.md"));
      const sourceUrl = /\*\*Source(?: URL)?:?\*\*:?\s*(https?:\/\/\S+)/i.exec(posting)?.[1] ?? null;
      const base: QuestionsState = { source: "posting", sourceUrl, status: "reading", questions: [], answers: [], message: null, startedAt: new Date(this.now()).toISOString(), finishedAt: null, durationSeconds: null, conversationId: null };
      // The form split off a pasted or fetched posting: its question lines, used when the board can't be read.
      const savedForm = await read(join(this.paths(jobId).job, APPLICATION_FORM_FILE));
      const formFields: FormField[] = formQuestionLines(savedForm).map((label) => ({ label, type: "long", required: true, description: "" }));
      if (!sourceUrl && !formFields.length) { await this.save(jobId, { ...base, status: "none", message: "No posting link to read questions from. Paste them below." }); return; }
      await this.save(jobId, base);
      let questions: ApplicationQuestion[];
      try {
        const fields = (sourceUrl ? await fetchApplicationForm(sourceUrl, this.options.fetcher) : null) || (formFields.length ? formFields : null);
        if (!fields) { await this.save(jobId, { ...base, status: "none", message: "This job board doesn't show its application questions. Paste them below." }); return; }
        if (!fields.length && !formFields.length) { await this.save(jobId, { ...base, status: "none", message: "Couldn't find the application form (the posting may be closed). Paste the questions below." }); return; }
        questions = writtenQuestions(fields.length ? fields : formFields);
      } catch (error) {
        await this.save(jobId, { ...base, status: "none", message: `Couldn't read the application form (${error instanceof Error ? error.message : String(error)}). Paste the questions below.` });
        return;
      }
      if (!questions.length) { await this.save(jobId, { ...base, status: "none", message: "No written questions on this form." }); return; }
      await this.answer(jobId, { ...base, questions, answers: withProfileAnswers(questions, [], await this.profile()) });
    });
  }

  /** Pasted questions: added to the job's questions (a repeated question is answered again), then answered. */
  ask(jobId: string, text: string): Promise<void> {
    const pasted = parsePastedQuestions(text);
    if (!pasted.length) return Promise.reject(new Error("Paste at least one question."));
    return this.enqueue(jobId, async () => {
      const current = await this.stored(jobId);
      const kept = (current?.questions ?? []).filter((question) => !pasted.some((candidate) => candidate.label.toLowerCase() === question.label.toLowerCase()));
      const questions = [...kept, ...pasted].map((question, index) => ({ ...question, id: `q:${index + 1}` }));
      // Keep earlier answers for questions that weren't pasted again, under their new IDs.
      const isPasted = (label: string) => pasted.some((candidate) => candidate.label.toLowerCase() === label.toLowerCase());
      const earlier = (label: string) => {
        const old = current?.questions.find((question) => question.label.toLowerCase() === label.toLowerCase());
        return old ? current!.answers.find((answer) => answer.id === old.id) : undefined;
      };
      const carried = questions.flatMap((question) => {
        const answer = isPasted(question.label) ? undefined : earlier(question.label);
        return answer ? [{ ...answer, id: question.id }] : [];
      });
      const answers = this.withProfile({ questions, answers: carried }, await this.profile());
      await this.answer(jobId, {
        source: current?.source === "posting" ? "posting" : "pasted", sourceUrl: current?.sourceUrl ?? null, status: "answering", questions, answers, message: null,
        startedAt: new Date(this.now()).toISOString(), finishedAt: null, durationSeconds: null, conversationId: current?.conversationId ?? null,
      }, new Set(pasted.filter((question) => !question.logistics).map((question) => question.label.toLowerCase())));
    });
  }

  /** "Answer anyway" on a skipped question: Agy must answer it. */
  answerAnyway(jobId: string, questionId: string): Promise<void> {
    return this.enqueue(jobId, async () => {
      const current = await this.stored(jobId);
      const target = current?.questions.find((question) => question.id === questionId);
      if (target?.options?.length) return;
      if (!current || !target) return;
      const questions = current.questions.map((question) => question.id === questionId ? { ...question, force: true } : question);
      await this.answer(jobId, { ...current, questions, answers: current.answers.filter((answer) => answer.id !== questionId) }, new Set([target.label.toLowerCase()]));
    });
  }

  /** Answers the questions not yet answered (or `only` these labels) and saves the result. */
  private async answer(jobId: string, state: QuestionsState, only?: Set<string>): Promise<void> {
    const started = this.now();
    let pending = state.questions.filter((question) => only ? only.has(question.label.toLowerCase()) : !state.answers.some((answer) => answer.id === question.id));
    if (!pending.length) {
      await this.save(jobId, { ...state, status: "done", message: state.questions.length ? "Only form questions, answered from your profile; nothing for Agy to answer." : null, finishedAt: new Date(this.now()).toISOString(), durationSeconds: 0 });
      return;
    }
    await this.save(jobId, { ...state, status: "answering", message: null });
    const paths = this.paths(jobId);
    try {
      const [contextRaw, snapshotRaw, storyBank, voice, posting, letter] = await Promise.all([
        read(join(paths.job, ".sensei", "application_context.json")),
        read(join(paths.job, ".sensei", "evidence_snapshot.json")),
        read(workspaceFile(paths.workspace, "profile/story_bank.md")),
        read(workspaceFile(paths.workspace, "profile/interview_voice.md")),
        read(join(paths.job, "original_jd.md")),
        read(join(paths.job, "cover_letter.md")),
      ]);
      if (!contextRaw) throw new Error("This job has no application context yet; run the application first.");
      const context = JSON.parse(contextRaw) as { job?: { company?: string | null; title?: string | null }; evidenceRows?: EvidenceRow[]; styleRules?: string[] };
      // The answer bank (#162, U173): a factual question answered before is answered from it; any other goes to Agy with
      // the saved answer as a starting point, never pasted.
      const company = context.job?.company ?? null;
      const bank = await readAnswerBank(paths.workspace);
      const fromBank: QuestionAnswer[] = [];
      const earlier: Record<string, string> = {};
      for (const question of pending) {
        if (question.force || question.writeYourself || question.logistics) continue;
        const match = findSaved(bank, question.label, company);
        if (!match) continue;
        if (isFactual(question.label, company, match.saved)) fromBank.push(bankAnswer(question.id, match.saved));
        else earlier[question.id] = match.saved.answer;
      }
      pending = pending.filter((question) => !fromBank.some((answer) => answer.id === question.id));
      const others = state.answers.filter((answer) => !fromBank.some((banked) => banked.id === answer.id));
      if (!pending.length) {
        await this.save(jobId, { ...state, status: "done", answers: [...others, ...fromBank], message: "Answered from your saved answers.", finishedAt: new Date(this.now()).toISOString(), durationSeconds: 0 });
        return;
      }
      const snapshot = snapshotRaw ? JSON.parse(snapshotRaw) as EvidenceSnapshot : null;
      const stories = parseStoryBank(storyBank);
      const evidenceRows = context.evidenceRows ?? [];
      const profile = await this.profile();
      const interests = readStoryFields(profile).interests;
      const voiceProfile = parseInterviewVoice(voice);
      const baseLetter = (await readBaseCoverLetter(paths.workspace, profile).catch(() => null))?.paragraphs ?? [];
      const input: PromptInput = { interests, company: context.job?.company ?? null, title: context.job?.title ?? null, questions: pending, evidenceRows, styleRules: context.styleRules ?? [], denylist: snapshot?.denylistRules ?? [], stories, phrases: [...voiceProfile.phrases, ...await bankPhrases(paths.workspace)], structure: voiceProfile.structure, storyUsage: await storyUsage(paths.workspace), posting, coverLetter: letterBody(letter), baseLetter, earlier };
      const runner = await this.options.runner();
      const reply = await runner(buildQuestionPrompt(input), { conversationId: state.conversationId });
      const evidenceIds = new Set([...evidenceRows.map((row) => row.evidenceId), ...(snapshot?.evidenceRows ?? []).map((row) => row.evidenceId)]);
      const rows = new Map([...(snapshot?.evidenceRows ?? []), ...evidenceRows].map((row) => [row.evidenceId, `${row.claim} ${row.scope ?? ""}`] as const));
      const checkContext: CheckContext = { evidenceIds, stories, snapshot, rows, earlier, interests, company, others, postingTerms: posting.trim() ? postingRecordFor(posting).tools.map((tool) => tool.name) : [] };
      const replies = parseAnswerReply(reply.response);
      let checked = checkAnswers(pending, replies, checkContext);
      let conversationId = reply.conversationId ?? state.conversationId;
      // U201: an answer off the question, repeating a line, or signing off goes back to Agy once; what comes back is kept.
      const flagged = sentBack(pending, checked);
      if (flagged.length) {
        try {
          const fix = await runner(buildFixPrompt(input, flagged), { conversationId });
          conversationId = fix.conversationId ?? conversationId;
          const fixed = new Map(parseAnswerReply(fix.response).filter((answer) => flagged.some((item) => item.question.id === answer.id) && answer.text).map((answer) => [answer.id, answer]));
          checked = checkAnswers(pending, replies.map((answer) => fixed.get(answer.id) ?? answer), checkContext);
        } catch { /* the first answers stand, with their warnings */ }
      }
      const answers = [...others.filter((answer) => !pending.some((question) => question.id === answer.id)), ...fromBank, ...checked];
      await this.save(jobId, { ...state, status: "done", answers, conversationId, finishedAt: new Date(this.now()).toISOString(), durationSeconds: Math.round((this.now() - started) / 1000) });
    } catch (error) {
      await this.save(jobId, { ...state, status: "failed", message: error instanceof Error ? error.message : String(error), finishedAt: new Date(this.now()).toISOString(), durationSeconds: Math.round((this.now() - started) / 1000) });
    }
  }
}

/** What the candidate's interview bank says to keep saying (#383): their strongest spoken lines, for answers too. */
async function bankPhrases(workspace: string): Promise<string[]> {
  const raw = await read(workspaceFile(workspace, INTERVIEW_BANK_PATH));
  try {
    return interviewBankSchema.safeParse(raw ? JSON.parse(raw) : null).data?.keepSaying.map((point) => point.text) ?? [];
  } catch {
    return [];
  }
}
