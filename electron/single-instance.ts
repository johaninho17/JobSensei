/**
 * Resume bullets state regular work, not one instance (#446). A rewritten bullet that points at a single client,
 * partner, patient, or person ("mapped a partner's requirement", "ran discovery with a biotech research client",
 * "joined calls with the CRO") reads as a one-off; the skill asks for the work the candidate does regularly, and this
 * check finds the lines that still name one instance. Bullets kept from the base resume are the candidate's own and are
 * never checked. Cover letters and interview prep are not checked: there a specific story is the point.
 */

/** Who or what a bullet would be about, in the singular, across fields. */
const ONE_OF = "client|customer|partner|prospect|reseller|vendor|supplier|distributor|account|company|firm|organi[sz]ation|nonprofit|agency|brand|retailer|manufacturer|startup|bank|hospital|clinic|patient|student|school|university|buyer|tenant|donor|investor";
/** Words that follow those nouns in a general phrase ("a customer support team", "an enterprise client base"). */
const COMPOUND = "base|bases|success|support|service|services|experience|experiences|needs|data|journey|journeys|facing|relationships|portfolio|portfolios|segment|segments|team|teams|operations|onboarding|engagement|feedback|requirements|program|programs|network|networks|ecosystem|channel|channels|portal|portals|care|outcomes|satisfaction|retention|education|management|accounts|organizations|organisations";
/** A short run of describing words between the article and the noun, never a preposition or a verb joiner. */
const MODIFIERS = "(?:(?!(?:of|for|with|and|or|to|in|on|at|from|by|across|into)\\b)[A-Za-z][\\w&.-]*\\s+){0,4}?";
const ONE_INSTANCE = new RegExp(`\\b(?:a|an|one|single)\\s+${MODIFIERS}(${ONE_OF})(?:('s|’s)|(?![-\\w])(?!\\s+(?:${COMPOUND})\\b))`, "i");
const ONE_PERSON = /\b(?:the|our|my)\s+(CEO|CTO|CRO|CFO|COO|CMO|CIO|CISO|CPO|founder|co-founder|president|owner|chief [a-z]+ officer)(?:'s|’s)?\b/i;

export type SingleInstance = { bullet: string; found: string };

/** What in a bullet points at one instance, or null. */
export function singleInstanceIn(bullet: string): string | null {
  const person = ONE_PERSON.exec(bullet);
  if (person) return person[0];
  const one = ONE_INSTANCE.exec(bullet);
  return one ? one[0] : null;
}

const normalized = (line: string) => line.replace(/^\s*[-*•]\s+/, "").replace(/\s+/g, " ").trim().toLowerCase();

/** The resume's experience bullets that are not the base resume's own and still point at one instance. */
export function singleInstanceBullets(resumeMarkdown: string, baselineBullets: string[]): SingleInstance[] {
  const baseline = new Set(baselineBullets.map(normalized));
  return resumeMarkdown.split("\n")
    .filter((line) => /^\s*[-*•]\s+\S/.test(line) && !baseline.has(normalized(line)))
    .map((line) => line.replace(/^\s*[-*•]\s+/, "").trim())
    .flatMap((bullet) => { const found = singleInstanceIn(bullet); return found ? [{ bullet, found }] : []; });
}
