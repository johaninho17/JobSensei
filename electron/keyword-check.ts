// Checks the posting's keywords Agy lists in its bundle (#574, ledger R15). Agy names them and judges what each evidence
// row means, whatever the field. The app keeps no list of tools or skills and reads no meaning: it only looks for the
// words themselves in the posting, in the rows Agy cites and in the base resume.
import type { EvidenceSnapshot, PostingKeyword } from "../src/shared/schemas";
import { BASE_ROW_PREFIX } from "./candidate-evidence";

/** At most this many keywords in the missing-keywords warning: a hint, not a list to work through. */
const MAX_MISSING = 5;

const escaped = (value: string) => value.trim().replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(/[\s-]+/g, "[\\s-]+");
/** An abbreviation's plural as the abbreviation: "SKUs" is SKU. "POS" keeps its capital S, so it is never PO. */
export const singularNames = (text: string) => text.replace(/\b([A-Z][A-Z0-9]+)e?s\b/g, "$1");
/** Curly quotes and apostrophes as straight ones: a posting has one kind and Agy may write the other. */
const plainQuotes = (text: string) => text.replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"');
/** Finds a term as whole words, plural or not. A name of three letters or fewer keeps its case: "Go" is not "go". */
const finder = (written: string, term = singularNames(written)) => new RegExp(`(?<![A-Za-z0-9])${escaped(term.length > 4 ? term.replace(/(?<=[^su])s$/i, "") : term)}(?:s|es)?(?![A-Za-z0-9+#])`, term.trim().length > 3 ? "i" : "");
export const namesTerm = (text: string, term: string): boolean => finder(plainQuotes(term)).test(plainQuotes(text));

type Row = { claim: string; project?: string; evidenceId?: string };
/** What a row says was done. Its scope note only limits that (#428). */
const saidBy = (row: Row) => `${row.project ?? ""}. ${row.claim}`;

/** Both without the words they share at the start and the end: "RF scanner" and "radio frequency scanner" leave "RF" and "radio frequency". */
function apart(one: string, other: string): [string, string] {
  const [left, right] = [one.trim().split(/\s+/), other.trim().split(/\s+/)];
  const same = (a?: string, b?: string) => a !== undefined && b !== undefined && namesTerm(a, b) && namesTerm(b, a);
  while (same(left[0], right[0])) { left.shift(); right.shift(); }
  while (same(left.at(-1), right.at(-1))) { left.pop(); right.pop(); }
  return [left.join(" "), right.join(" ")];
}

/** Whether one is the other's first letters: "AP" and "accounts payable". Any other second name is only Agy's word. */
export function abbreviates(term: string, inEvidence: string): boolean {
  const [one, other] = apart(term, inEvidence);
  const letters = (value: string) => value.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
  const [short, long] = letters(one).length < letters(other).length ? [one, other] : [other, one];
  const words = long.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const initials = (list: string[]) => list.map((word) => word[0]!.toLowerCase()).join("");
  const wanted = letters(short.replace(/(?<=[A-Z])s$/, ""));
  return wanted.length > 1 && [words, words.filter((word) => !/^(?:and|of|the|for|to|in)$/i.test(word))].some((list) => initials(list) === wanted);
}

/** Keywords that count for these rows under the posting's abbreviation, because a row spells it out. */
export const spelledOutIn = (rows: Row[], keywords: PostingKeyword[]): string[] => keywords
  .filter(({ term, status, inEvidence }) => status !== "adjacent" && status !== "not_backed" && inEvidence && abbreviates(term, inEvidence) && rows.some((row) => namesTerm(saidBy(row), inEvidence)))
  .map(({ term }) => term);

/** Runs of whole sentences in a claim, the claim itself included. Unsure where one ends, it stays joined to the next. */
function sentenceRuns(claim: string): string[] {
  const sentences = claim.trim().split(/(?<=[.!?]["')\]]*)\s+(?![a-z])/);
  return sentences.flatMap((_, from) => sentences.slice(from).map((_, count) => sentences.slice(from, from + count + 1).join(" ")));
}

/**
 * The first cited row where a `reworded` keyword's words are one or more whole sentences of the claim, so a quote can't
 * be cut before a "not". That they mean the keyword is Agy's reading alone: the user sees the row (rewordedMatches).
 */
function rewordedRow<R extends Row>({ status, evidenceIds, inEvidence }: PostingKeyword, rows: R[]): R | undefined {
  const plain = (text: string) => plainQuotes(text).toLowerCase().replace(/\s+/g, " ").trim().replace(/\.$/, "");
  const words = plain(inEvidence ?? "");
  if (status !== "reworded" || !words) return undefined;
  return rows.find((row) => row.evidenceId !== undefined && evidenceIds.includes(row.evidenceId) && sentenceRuns(plainQuotes(row.claim)).some((run) => plain(run) === words));
}

// Words that only open a duty, in any field. One that also starts a skill's name (lead, support, test, work, help) stays out.
const DUTY_VERB = "(?:achieve|assist|collaborate|communicate|complete|conduct|coordinate|create|deliver|develop|ensure|establish|evaluate|facilitate|handle|identify|implement|improve|maintain|manage|oversee|own|participate|perform|prepare|provide|receive|resolve|respond|serve|unload)";
const DUTY = new RegExp(`^(?:${DUTY_VERB}|[a-z]+ (?:and|or) ${DUTY_VERB}) +\\S`, "i");
/** Whether a term is a duty copied from the posting ("Ship and receive freight"), not a skill (#612). */
export const copiedDuty = (term: string, posting: string): boolean => DUTY.test(term.trim()) && namesTerm(posting, term);

/** Whether two spellings are one term: "Month-end close" and "month end close". */
export const sameTerm = (one: string, other: string) => namesTerm(one, other) && namesTerm(other, one);

/** Whether a skill is itself a `reworded` keyword a row shows. It carries no other skill and no work bullet. */
export const rewordedSkill = (skill: string, rows: Row[], keywords: PostingKeyword[]): boolean =>
  keywords.some((keyword) => sameTerm(skill, keyword.term) && rewordedRow(keyword, rows));

/** Eligible career rows routed to this job: the ones Agy could read. */
export const usableRows = (snapshot: EvidenceSnapshot) => {
  const routed = snapshot.applicationRouting?.selectedEvidenceIds;
  return snapshot.evidenceRows.filter((row) => row.eligibility === "eligible" && !row.evidenceId.startsWith("job:") && (!routed || routed.includes(row.evidenceId)));
};
export const postingText = (snapshot: EvidenceSnapshot) => snapshot.evidenceRows.find((row) => row.evidenceId === `job:${snapshot.jobId}:original-jd`)?.claim ?? "";
export const baseText = (snapshot: EvidenceSnapshot) => [
  ...snapshot.canonicalResume?.originalSkillsLines ?? [],
  ...snapshot.canonicalResume?.employers.flatMap((employer) => employer.originalBullets) ?? [],
].join("\n");

/** Whether the base resume or a cited row names the keyword, or a cited row spells it out. */
const named = (keyword: PostingKeyword, cited: Row[], base: string) =>
  namesTerm(base, keyword.term) || cited.some((row) => namesTerm(saidBy(row), keyword.term)) || spelledOutIn(cited, [keyword]).length > 0;

/**
 * Keywords on the resume that count only because Agy matched them to other words, with the whole row each rests on.
 * A base-resume row's scope note is the app's own, so the user never sees it.
 */
export function rewordedMatches(keywords: PostingKeyword[], snapshot: EvidenceSnapshot, resumeMarkdown: string): Array<{ term: string; claim: string; scope: string }> {
  const rows = usableRows(snapshot);
  const ruledOut = (term: string) => keywords.some((other) => (other.status === "not_backed" || other.status === "adjacent") && sameTerm(other.term, term));
  return keywords.flatMap((keyword) => {
    const row = rewordedRow(keyword, rows);
    return row && namesTerm(resumeMarkdown, keyword.term) && !ruledOut(keyword.term) ? [{ term: keyword.term, claim: row.claim, scope: row.evidenceId.startsWith(BASE_ROW_PREFIX) ? "" : row.scope }] : [];
  });
}

/**
 * Agy's list without the entries the app can't read (null, see the bundle schema), the posting doesn't say, or whose
 * words aren't where Agy says they are. A dropped keyword proves nothing and rules nothing out. `forUser` goes on the
 * Checks page and in the evaluation; `notes` stay in the hidden evidence file.
 */
export function checkKeywords(listed: Array<PostingKeyword | null>, snapshot: EvidenceSnapshot): { keywords: PostingKeyword[]; notes: string[]; forUser: string[] } {
  const posting = postingText(snapshot);
  const rows = usableRows(snapshot);
  const base = baseText(snapshot);
  const notes: string[] = [];
  const uncounted: string[] = [];
  const keywords = listed.filter((keyword) => keyword !== null).flatMap((keyword) => {
    if (!namesTerm(posting, keyword.term)) {
      notes.push(`Keyword "${keyword.term}" left out: the posting doesn't say it.`);
      return [];
    }
    if (keyword.status === "not_backed" || keyword.status === "adjacent") return [keyword];
    const cited = rows.filter((row) => keyword.evidenceIds.includes(row.evidenceId));
    // Words that name the keyword need no matching, whatever Agy called it.
    if (named(keyword, cited, base)) return [keyword.status === "reworded" ? { ...keyword, status: "backed" as const } : keyword];
    if (rewordedRow(keyword, cited)) return [keyword];
    uncounted.push(keyword.term);
    return [];
  });
  const bad = listed.length - listed.filter(Boolean).length;
  const forUser = !listed.length ? ["Agy gave no list of the posting's keywords, so the app couldn't check the resume against one."]
    : bad ? [`Agy's keyword list had ${bad} ${bad === 1 ? "entry" : "entries"} the app couldn't read, so a skill you have may be missing.`] : [];
  // Only words were compared, so the line says what the app saw and never that the skill is missing.
  const left = uncounted.filter((term) => !keywords.some((keyword) => sameTerm(keyword.term, term)));
  if (left.length) forUser.push(`Asked for in the posting, but not counted as yours: ${left.join(", ")}. The evidence Agy pointed to doesn't use those words. If one is true, add it to your career files in the posting's words.`);
  return { keywords, notes, forUser };
}

/**
 * Backed keywords the resume leaves out, spelled out or not, in Agy's order. What was only studied is
 * never asked for (#464), nor what Agy matched to other words: the suggestion says the evidence shows it.
 */
export const missingKeywords = (resumeMarkdown: string, keywords: PostingKeyword[]): string[] => keywords
  .filter(({ status, term, inEvidence }) => status === "backed" && !copiedDuty(term, term) && !namesTerm(resumeMarkdown, term) && !(inEvidence && abbreviates(term, inEvidence) && namesTerm(resumeMarkdown, inEvidence)))
  .map((keyword) => keyword.term).slice(0, MAX_MISSING);
