/**
 * Skills come from all of the candidate's evidence (#454). The skills lines start from the base resume and grow with
 * what the candidate has shown anywhere: structured context, projects, confirmed interview stories. For each job the app
 * finds the skills the posting names (its tools and the items of its skill lists, "APIs, webhooks, authentication")
 * that an eligible evidence row supports and the base resume's skills don't already list. Those rows are routed to the
 * job, and the draft adds each one that fits a base category (a suggestion, never forced: #464). Works for any field: "wound care" in a
 * nursing posting is matched the same way as "webhooks".
 */
import type { PostingRecord } from "../src/shared/posting";

export type SkillToAdd = { skill: string; evidenceIds: string[] };

type Row = { evidenceId: string; claim: string; scope?: string; project?: string; recencyBand?: string; eligibility?: string };

const tokens = (value: string): string[] => value.toLowerCase().replace(/[^a-z0-9+#.\s-]/g, " ").split(/[\s-]+/)
  .map((token) => token.replace(/^\.+|\.+$/g, ""))
  .filter(Boolean)
  .map((token) => token.length > 3 && /[^su]s$/.test(token) ? token.slice(0, -1) : token.replace(/(?:ss|sh|ch|x)es$/, (end) => end.slice(0, -2)));

/** Words that are never a skill on their own. */
const NOT_A_SKILL = new Set(
  ("a an the and or of for with to in on at by from into plus etc including include such as like e.g eg ie i.e "
  + "experience experienced knowledge familiarity understanding proficiency proficient ability strong deep solid hands-on "
  + "working work preferred required bonus nice ideally similar related relevant other equivalent tools tool technologies "
  + "technology systems system platform platforms skills skill year years degree team teams customer customers client clients "
  + "stakeholder stakeholders communication written verbal excellent good great best practices practice environment environments "
  + "business product products company role you we our your their it its this that these those both all any some new modern "
  + "daily weekly regularly fast quickly well high level end partners partner vendors users colleagues engineers leadership "
  + "executives people patients students families staff members "
  // Section and quality words a posting lists that name no skill (#464).
  + "type types qualification qualifications location market performance compliance security testable observable scalable "
  + "activation adoption value effort quality reliability plan act").split(/\s+/).flatMap(tokens),
);

/** Words that start or fill a clause, so an item holding one is prose, not a skill ("improve the platform"). */
const PROSE = /\b(?:a|an|the|their|our|your|its|this|that|with|without|on|in|to|for|from|into|of|is|are|be|will|can|you|we|they|build|improve|help|make|work|own|drive|lead|manage|support|write|use|using|based)\b/i;

/** Activity and role words that a posting lists but that name no skill by themselves. */
const VAGUE = new Set(("engineering solutions engineer education demos demo scripts script dashboard dashboards automation troubleshooting "
  + "enablement deployment deployments tooling feature features fixes upgrades review outcomes execution consistency scope loop services "
  + "service internal startup early stage full-stack fullstack hardware software data databases frugal internationally "
  + "outcomes timelines labs prototype prototypes sales integrate integration testing workshops training templates retention planning "
  + "policies intake contracting success criteria evidence collection mindset resource gaps signals content usage rollouts structures "
  + "frameworks methodology playbooks model context protocol products bar lens loop writers voice based build").split(/\s+/).flatMap(tokens));

/**
 * The posting's skill phrases: its named tools, plus the items of real skill lists in its requirements, responsibilities,
 * and preferred lines (three or more short items in a row, "APIs, webhooks, authentication and data pipelines").
 */
export function postingSkillPhrases(record: Pick<PostingRecord, "tools" | "requiredItems" | "responsibilities" | "preferred">): string[] {
  const phrases: string[] = record.tools.map((tool) => tool.name).filter((name) => !tokens(name).every((token) => VAGUE.has(token)));
  for (const text of [...record.requiredItems, ...record.responsibilities, ...record.preferred]) {
    for (const clause of text.replace(/\([^)]*\)/g, " ").split(/[.;:!?]|\s[–—-]\s/)) {
      // "and"/"or" split items only as words between spaces, so "Plan-and-Execute" stays one name (#464).
      const items = clause.split(/,|\s(?:and|or|plus)\s|\//i)
        .map((raw) => raw.replace(/^.*?\b(?:skilled|experience[ds]?|proficien(?:t|cy)|knowledge|familiar(?:ity)?|expertise|comfortable|fluen(?:t|cy)|background)(?:\s+working)?\s+(?:in|with|of|using)\s+/i, "")
          .replace(/^\s*(?:e\.?g\.?|such as|including|like|etc)\s+/i, "").replace(/["“”']/g, " ").replace(/\s+/g, " ").trim())
        .filter(Boolean);
      // A list: at least three items, most of them one to three words.
      const short = items.filter((item) => item.split(" ").length <= 3);
      if (items.length < 3 || short.length < Math.ceil(items.length * 0.6)) continue;
      for (const item of short) {
        // Cut-off items ("Market…") and broken compounds ("Plan-") are never a skill.
        if (item.length > 32 || !/[a-z]/i.test(item) || PROSE.test(item) || /…|\.\.\.|^-|-$/.test(item)) continue;
        const words = tokens(item);
        if (words.every((token) => NOT_A_SKILL.has(token) || VAGUE.has(token))) continue;
        if (words.length === 1 && VAGUE.has(words[0]!)) continue;
        phrases.push(item);
      }
    }
  }
  const seen = new Set<string>();
  return phrases.filter((phrase) => { const key = tokens(phrase).join(" "); if (!key || seen.has(key)) return false; seen.add(key); return true; });
}

const meaningful = (phrase: string) => tokens(phrase).filter((token) => !NOT_A_SKILL.has(token));

/** Whether a text names the phrase: its words, in order and side by side. */
function names(text: string[], phrase: string): boolean {
  const words = tokens(phrase);
  if (!meaningful(phrase).length) return false;
  return text.some((_, index) => words.every((word, offset) => text[index + offset] === word));
}

/** "webhooks" → "Webhooks"; names that already carry capitals ("OAuth", "SQL") stay as written. */
const displayed = (phrase: string) => /[A-Z]/.test(phrase) ? phrase : phrase.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

const RECENCY_ORDER: Record<string, number> = { current: 0, recent: 1, foundation: 2 };

/**
 * The posting's skills that eligible evidence supports and the base resume's skills lines don't list, each with up to
 * two supporting rows (most recent first). Base-resume and posting rows never count: the base skills are already kept.
 */
export function skillsToAdd(
  record: Pick<PostingRecord, "tools" | "requiredItems" | "responsibilities" | "preferred">,
  rows: Row[],
  baseSkillsLines: string[],
  limit = 6,
): SkillToAdd[] {
  const base = tokens(baseSkillsLines.join(" , ").replace(/\*\*[^*]+:\*\*/g, " , "));
  const evidence = rows
    .filter((row) => (row.eligibility ?? "eligible") === "eligible" && !/^(?:base|job):/.test(row.evidenceId))
    .map((row) => ({ row, words: tokens(`${row.claim} ${row.scope ?? ""} ${row.project ?? ""}`) }))
    .sort((a, b) => (RECENCY_ORDER[a.row.recencyBand ?? ""] ?? 3) - (RECENCY_ORDER[b.row.recencyBand ?? ""] ?? 3) || a.row.evidenceId.localeCompare(b.row.evidenceId));
  const found: SkillToAdd[] = [];
  for (const phrase of postingSkillPhrases(record)) {
    if (found.length >= limit) break;
    if (names(base, phrase)) continue;
    const capitalized = /^[A-Z][a-z]+$/.test(phrase) ? new RegExp(`\\b${phrase}s?\\b`) : null;
    // A one-word name needs current or recent work behind it: coursework alone ("Apache Spark" in a class) never adds
    // a word the posting may use for its own product ("Spark") (#464).
    const oneWord = tokens(phrase).length === 1;
    const supporting = evidence
      .filter(({ row, words }) => names(words, phrase) && (!capitalized || capitalized.test(`${row.claim} ${row.scope ?? ""} ${row.project ?? ""}`)))
      .filter(({ row }) => !oneWord || row.recencyBand === "current" || row.recencyBand === "recent")
      .slice(0, 2).map(({ row }) => row.evidenceId);
    if (supporting.length) found.push({ skill: displayed(phrase), evidenceIds: supporting });
  }
  return found;
}

/** The skills the draft was asked to add that its skills lines still leave out. */
export function missingSkills(skillsLines: string[], asked: SkillToAdd[]): string[] {
  const listed = tokens(skillsLines.join(" , "));
  return asked.filter(({ skill }) => !names(listed, skill)).map(({ skill }) => skill);
}
