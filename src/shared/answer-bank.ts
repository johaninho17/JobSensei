// The answer bank (#162): written application answers the candidate used (copied or edited), saved with their question
// in `profile/answer_bank.json`. A matching question on a later job starts from the saved answer: a factual one is used
// as it is; any other goes to Agy as a starting point to rewrite for the new job (U173). Owner of the save and match rules.
import type { QuestionKind } from "./schemas";
import { bulletSimilarity } from "./resume-changes";

export const ANSWER_BANK_FILE = "profile/answer_bank.json";
/** A question this close to a saved one (content words shared over the larger set) reuses its answer. */
export const MATCH_AT = 0.7;
/** A rewritten why-us answer this close to the saved one was pasted, not rewritten. */
export const TOO_CLOSE_AT = 0.8;
const MAX_ANSWERS = 300;

export type SavedAnswer = {
  id: string;
  question: string;
  answer: string;
  kind: QuestionKind;
  /** The company the answer was written for; null when the job named none. */
  company: string | null;
  jobId: string;
  evidenceIds: string[];
  storyIds: string[];
  savedAt: string;
};
export type AnswerBank = { schemaVersion: 1; answers: SavedAnswer[] };

export const emptyAnswerBank = (): AnswerBank => ({ schemaVersion: 1, answers: [] });

/** The answers file's sections ("### question" then the answer), keyed by the lowercased question. */
export function answerSections(markdown: string): Map<string, string> {
  const sections = new Map<string, string>();
  const parts = markdown.replace(/\r\n?/g, "\n").split(/^###\s+/m).slice(1);
  for (const part of parts) {
    const [label, ...body] = part.split("\n");
    sections.set(label!.trim().toLowerCase(), body.join("\n").trim());
  }
  return sections;
}

/** A section body that holds no answer (a placeholder, a skip, or write-yourself notes). */
export function isPlaceholder(body: string): boolean {
  return !body.trim() || body === "_No answer yet._" || body.startsWith("_Skipped") || body.startsWith("**Write this one yourself.**");
}

const FILLER = new Set(["a", "an", "the", "to", "of", "in", "on", "at", "for", "and", "or", "is", "are", "was", "be", "do", "did", "does", "you", "your", "yours", "we", "our", "us", "me", "my", "i", "it", "this", "that", "with", "as", "by", "please", "describe", "tell", "share", "briefly", "explain", "give", "provide", "example", "can", "could", "would", "about", "what", "how", "have", "has", "had", "company", "max", "words", "word", "characters", "sentences", "maximum", "limit"]);

/** The question with the company's name, length hints, punctuation, and case taken out. */
export function questionKey(label: string, company: string | null = null): string {
  let text = label.toLowerCase().replace(/[[(][^\])]*\b(?:words?|characters?|sentences?)\b[^\])]*[\])]/g, " ");
  if (company?.trim()) text = text.split(company.trim().toLowerCase()).join(" company ");
  return text.replace(/[^a-z0-9+#]+/g, " ").trim().replace(/\s+/g, " ");
}

function contentWords(key: string): Set<string> {
  return new Set(key.split(" ").filter((word) => word && !FILLER.has(word)));
}

/** The words that carry a text's meaning (no filler, no company name), lowercased. */
export function contentWordsOf(text: string, company: string | null = null): Set<string> {
  return contentWords(questionKey(text, company));
}

/** A question too short to match on its words ("What was the problem?") matches only itself. */
const MIN_MATCH_WORDS = 2;

const OPTION_LABEL = /^(?:option|choice|part|section|prompt)\s+(?:[a-z]|\d+)\s*(?:[-\u2013\u2014:.)]|$)/i;

/**
 * False for a form's option label ("Option A \u2014 First 30 Days") and for a sub-prompt that only makes sense under the
 * question above it ("What was the problem?", "What outcome did it produce?"). Such entries are never saved or reused (#568).
 */
export function standsAlone(question: string): boolean {
  const text = question.trim();
  if (!text || OPTION_LABEL.test(text)) return false;
  if (/^(?:what|how|why|when|who|which|where)\b.*\b(?:was|were|did)\b/i.test(text) && contentWordsOf(text).size < MIN_MATCH_WORDS) return false;
  if (/^(?:what|how)\b(?:(?!\band\b)[^.?!,])*\bdid it\b/i.test(text)) return false;
  // "that system" with no system named before it.
  const back = /\bthat (system|project|problem|situation|decision|experience|work|role|result|outcome)\b/i.exec(text);
  return !back || text.slice(0, back.index).toLowerCase().includes(back[1]!.toLowerCase());
}

/** 1 for the same question; otherwise content words shared over the larger set. */
export function questionSimilarity(a: string, b: string, companyA: string | null = null, companyB: string | null = null): number {
  const left = questionKey(a, companyA);
  const right = questionKey(b, companyB);
  if (left && left === right) return 1;
  const wordsA = contentWords(left);
  const wordsB = contentWords(right);
  if (wordsA.size < MIN_MATCH_WORDS || wordsB.size < MIN_MATCH_WORDS) return 0;
  let shared = 0;
  for (const word of wordsA) if (wordsB.has(word)) shared += 1;
  return shared / Math.max(wordsA.size, wordsB.size);
}

/** The saved answer whose question is closest to this one, when it is close enough. */
export function findSaved(bank: AnswerBank, label: string, company: string | null): { saved: SavedAnswer; score: number } | null {
  let best: { saved: SavedAnswer; score: number } | null = null;
  for (const saved of bank.answers) {
    const score = questionSimilarity(label, saved.question, company, saved.company);
    if (score >= MATCH_AT && (!best || score > best.score)) best = { saved, score };
  }
  return best;
}

const WHY_US = /\bwhy\b.*\b(?:us|here|company|role|position|team|join|work|apply|applying|interested)\b|\b(?:excites?|draws?|attracts?|interests?|appeals?|motivates?)\b.*\babout\b|\bmission\b|\bour (?:values|product|customers)\b/;

/** A saved answer that is a plain fact (tech stack, work setup): kind "other", no story, not why-us. Only these are pasted (U173). */
export function isFactual(label: string, company: string | null, saved: SavedAnswer): boolean {
  return saved.kind === "other" && !saved.storyIds.length && !isWhyUs(label, company, saved);
}

/** A why-us question: answered for each company, so a saved answer is rewritten by Agy, never pasted. */
export function isWhyUs(label: string, company: string | null, saved?: SavedAnswer): boolean {
  if (saved?.kind === "motivation") return true;
  return WHY_US.test(questionKey(label, company));
}

/** The bank with this answer saved: it replaces a saved answer to the same question, newest first. */
export function keepAnswer(bank: AnswerBank, entry: SavedAnswer): AnswerBank {
  const key = questionKey(entry.question, entry.company);
  const same = bank.answers.find((saved) => questionKey(saved.question, saved.company) === key);
  if (same && same.answer.trim() === entry.answer.trim()) return bank;
  const others = bank.answers.filter((saved) => saved !== same);
  return { ...bank, answers: [{ ...entry, id: same?.id ?? entry.id }, ...others].slice(0, MAX_ANSWERS) };
}

/** A rewritten answer that repeats the saved one nearly word for word. */
export function tooClose(rewritten: string, earlier: string): boolean {
  return bulletSimilarity(rewritten, earlier) >= TOO_CLOSE_AT;
}
