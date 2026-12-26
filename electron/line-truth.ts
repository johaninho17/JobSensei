import { withCurrentRole } from "./candidate-evidence";
import { baseText, namesTerm } from "./keyword-check";
import { claimExplanation, hasMetric, metricsIn, missingSkills, namedTerms, normalizeResumeText, splitSentences, stripMarkdown, termTokens, wronglyListedKeyword, type ClaimFailure, type TruthKind } from "./application-artifacts";
import { namesTool, toolsIn } from "../src/shared/tool-names";
import type { EvidenceSnapshot, PostingKeyword } from "../src/shared/schemas";

/**
 * Whether a line on a resume or letter is true, as far as anything the person has can tell (#515). It reads every record,
 * the base resume and the base letter, never the posting, and never asks how well Agy cited: that is paperwork, checked in
 * application-artifacts.ts and told to Agy alone. One finding per line, the most serious first.
 */
export type TruthLine = {
  text: string;
  kind: "bullet" | "skills" | "sentence";
  /** The employer a resume bullet stands under: only that employer's records can show it. */
  employer?: string | null;
  evidenceIds: string[];
  /** The person wrote or changed it in the app: only its tools and numbers are asked about. */
  byHand?: boolean;
};

export interface TruthSources {
  snapshot: EvidenceSnapshot;
  baseLetter?: string[];
  keywords?: PostingKeyword[];
}

type Row = EvidenceSnapshot["evidenceRows"][number];
type Item = { id: string; claim: string; scope: string; employer: string | null; current: boolean; early: boolean; words: Set<string>; terms: Set<string> };
type Known = { items: Item[]; weight: (word: string) => number; employers: Array<{ name: string; startYear: number | null }>; own: Set<string>; posting: string; /** Words the posting or a record writes small: no names. */ ordinary: Set<string>; titleWords: Set<string>; usable: string[] };

const employerKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "").replace(/inc$/, "");
const FILLER = new Set(("about across after again along alongside also and another any are around been before being between both but can could day directly each every first for from full had has have help helped helping high how into its just like made make making more most multiple new now onto other our out over own part real recent recently same several since some such than that the their them then there these they this those through throughout time towards under using various very was way well were what when where which while who will with within without work worked working would year years you your role team teams").split(" "));

/** Words by their stem, so "configuring", "configured" and "configuration" are one. */
function words(value: string): Set<string> {
  return new Set(termTokens(stripMarkdown(value).replace(/[-/]/g, " ")).filter((word) => word.length > 2 && !FILLER.has(word))
    .map((word) => /\d|[+#.]/.test(word) ? word : word.replace(/(?:ations?|itions?|ments?|ings?|ions?|ers?|ors?|ed|es|al|ly|e|y)$/, (end) => word.length - end.length >= 4 ? "" : end)));
}

const EARLY = /\b(?:began|started|start of) (?:his|her|their|my)?\s*career|\bstarted as an? (?:\w+[ /]){0,3}(?:developer|engineer|analyst|assistant|associate|nurse|teacher)/i;
/** A record that says the thing was tried and left: it shows no work done now. */
const TRIED = /\bexploration only\b|\b(?:chose|picked|went with)\b[^.]*\binstead\b|\bwas (?:dropped|abandoned)\b/i;

function known({ snapshot, baseLetter = [] }: TruthSources): Known {
  const posting = `job:${snapshot.jobId}:original-jd`;
  const roles = snapshot.canonicalResume?.employers ?? [];
  const year = new Date(snapshot.generatedAt).getFullYear() || new Date().getFullYear();
  const employers = roles.map((role) => ({ name: role.name, startYear: Number(/\b(?:19|20)\d{2}\b/.exec(role.dateRange ?? "")?.[0]) || null }));
  const nowSince = employers[0]?.startYear ?? null;
  const item = (id: string, claim: string, scope: string, employer: string | null, current: boolean, endYear: number | null, project = ""): Item => ({
    id, claim, scope, employer, current: current && !TRIED.test(`${claim} ${scope}`),
    early: EARLY.test(claim) || (endYear !== null && nowSince !== null && endYear < nowSince) || (employer !== null && employers.slice(1).some((role) => employerKey(role.name) === employerKey(employer))),
    words: words(`${claim} ${project}`), terms: new Set(termTokens(`${claim} ${scope} ${project} ${claim.replace(/[-/]/g, " ")}`)),
  });
  const rows = snapshot.evidenceRows.filter((row: Row) => row.evidenceId !== posting && !row.evidenceId.startsWith("job:") && row.eligibility !== "blocked")
    // Drafts saved before the date rule (ledger T11) dated work still held as past.
    .map((row) => withCurrentRole(/\bpresent\b|\bcurrent\b|\bongoing\b|\bnow\b/i.test(row.year ?? "") ? { ...row, isOngoing: true, endYear: year, recencyBand: "current" as const } : row, roles, year));
  const items = [
    ...rows.map((row) => item(row.evidenceId, row.claim, row.scope, row.employer ?? null, Boolean(row.isOngoing) || (row.endYear === year && /^(?!Was\b|Has\b)[A-Z][a-z]+s\b/.test(row.claim)), row.endYear ?? null, row.project)),
    ...roles.flatMap((role, index) => role.originalBullets.map((bullet, place) => item(`base:r${index + 1}:b${place + 1}`, stripMarkdown(bullet), "", role.name, /present|current|now/i.test(role.dateRange ?? ""), null))),
    ...(snapshot.canonicalResume?.originalSkillsLines ?? []).map((line, index) => item(`base:s${index + 1}`, stripMarkdown(line), "", null, false, null)),
    ...(snapshot.canonicalResume?.educationLines ?? []).map((line, index) => item(`base:e${index + 1}`, stripMarkdown(line), "", null, false, null)),
    ...baseLetter.flatMap(splitSentences).map((sentence, index) => item(`letter:${index + 1}`, sentence, "", null, /\bI (?!was|had|spent)\w+(?<!ed)\b/.test(sentence), null)),
  ];
  const counts = new Map<string, number>();
  for (const { words: found } of items) for (const word of found) counts.set(word, (counts.get(word) ?? 0) + 1);
  const jd = snapshot.evidenceRows.find((row) => row.evidenceId === posting)?.claim ?? "";
  const heading = `${/^#\s+(.+)$/m.exec(jd)?.[1] ?? ""} ${[...jd.matchAll(/\*\*(?:Company|Title|Role|Position|Team|Location):\*\*\s*([^\n]+)/gi)].map((match) => match[1]).join(" ")}`;
  return {
    usable: rows.map((row) => row.evidenceId),
    items, employers, posting: jd,
    ordinary: new Set(`${jd} ${items.map((item) => `${item.claim} ${item.scope}`).join(" ")}`.replace(/\S*(?:https?:|www\.|@|\.com)\S*/g, " ").match(/(?<![\w-])[a-z]{3,}\b/g) ?? []),
    weight: (word) => Math.log(1 + items.length / (counts.get(word) ?? 0.5)),
    own: new Set([
      ...roles.flatMap((role) => role.originalBullets), ...(snapshot.canonicalResume?.originalSkillsLines ?? []), ...baseLetter.flatMap(splitSentences),
    ].map((line) => normalizeResumeText(stripMarkdown(line)))),
    titleWords: new Set(termTokens(`${heading} ${snapshot.jobId}`.replace(/[-/]/g, " "))),
  };
}

/** How much of `wanted` a record says, rare words counting more. */
function overlap(wanted: Set<string>, item: Item, weight: Known["weight"]): number {
  let shared = 0, all = 0;
  for (const word of wanted) { const w = weight(word); all += w; if (item.words.has(word)) shared += w; }
  return all ? shared / all : 0;
}

/** The records that tell about the same work, best first: only those near the best one. */
function sameWork(phrase: string, items: Item[], weight: Known["weight"], least = 0.5): Item[] {
  const wanted = words(phrase);
  if (!wanted.size) return [];
  const rated = items.map((item) => ({ item, score: overlap(wanted, item, weight) })).filter(({ score }) => score >= least).sort((a, b) => b.score - a.score);
  return rated.filter(({ score }) => score >= rated[0]!.score * 0.85).map(({ item }) => item);
}

const WISH = /\b(?:I(?:'m| am) (?:applying|writing|excited|eager|drawn|interested|looking|seeking|ready|confident|steering)|I (?:thrive|(?:have )?(?:learned|realized|recognized|found|discovered) (?:that|how)|valued|care|want|would|hope|look forward|aim|plan|wish|believe|enjoy|value|appreciate|admire|love)|I'd|my goal|thank you|looking forward|I welcome)\b/i;
/** Where a sentence turns from the person's past to what it means for this job. */
const FIT = /\b(?:enables? me|positions? me|prepares? me|equips? me|would (?:help|let)|can (?:help|contribute|support|accelerate)|aligns?|align(?:s|ed)? with|match(?:es)?|informs my|shapes my|reflects|because of your|your)\b/i;
const MINE = /\bmy (?:own )?(?:current |recent |earlier |past |hands-on |technical |daily |day-to-day )*(?:work|experience|background|role|career|progression|time|track record|practice|projects?)\b|\bI(?:'ve| have|'m| am)?\s+(?!thrive|learned|realized|recognized|found|discovered|valued|care|want|would|hope|look|aim|plan|wish|believe|enjoy|value|appreciate|admire|love|applying|writing|excited|eager|drawn|interested|seeking|ready|confident|steering)\w+/i;

/** The part of a letter sentence that says something about the person's work; null for a wish, thanks, or the company. */
function claimPart(sentence: string, employers: Known["employers"]): string | null {
  const text = stripMarkdown(sentence);
  const fit = FIT.exec(text);
  if (fit && !WISH.test(text)) {
    const before = text.slice(0, fit.index);
    const mine = MINE.exec(text.slice(fit.index + fit[0].length));
    return [/\b(?:I|my|we|our)\b/i.test(before) ? before : "", mine ? text.slice(fit.index + fit[0].length + mine.index) : ""].join(" ").trim() || null;
  }
  if (!WISH.test(text)) return /\b(?:I|my|me|we|our|us)\b/i.test(text) || employers.some(({ name }) => text.toLowerCase().includes(name.toLowerCase().replace(/,? inc\.?$/, ""))) ? text : null;
  const wish = WISH.exec(text)!;
  const before = text.slice(0, wish.index), after = text.slice(wish.index + wish[0].length);
  const mine = MINE.exec(after);
  const parts = [/\b(?:With|As|After|Having)\b|\bI\b|\bmy\b/.test(before) ? before : "", mine ? after.slice(mine.index).split(FIT)[0]! : ""].join(" ").trim();
  return parts || null;
}

const LEAD = /(?<!-)\b(?:led|spearhead(?:ed|ing)?|directed|directing|architected|architecting|managed|managing(?! director))\b|(?:\b(?:I|to|and|who)\s+|^)(?:own|owned|lead|manage|direct|architect)\b(?! by| to the| my| their| our)|\b(?:owned|owning|leading)\b(?=\s+(?:the |all |end-to-end |technical |customer |client |product |project |discovery|delivery|implementation|onboarding))/gi;
const LEAD_SHOWN = /\bend[- ]to[- ]end\b|\b(?:led|lead|leads|leading|own|owns|owned|owning|ran|runs|running|spearhead\w*|directed|directs|architect(?:ed|s|ing)?|manag(?:e|es|ed|ing)|main (?:point of )?contact|(?:primary|sole|only) \w+|in charge|head(?:ed|s)?|the one who|headed)\b/i;
const JOINED = /\b(?:join(?:ed|s|ing)?|support(?:ed|s|ing)?|assist(?:ed|s|ing)?|alongside|participat\w+|contribut\w+|helped|took part|sat in)\b/i;
const LEAD_NOTE = /\bdo not (?:infer|imply|claim|present|upgrade)\b[^.;]*\b(?:sole|ownership|owner|lead|led|leadership)\b|\bconfirm (?:authorship|ownership)\b|\b(?:contribution|participation|support) scope\b|\bnot (?:run|led|done|owned) alone\b|\buse supported\b/i;
/** Leading people or a whole effort; "managed a database" is upkeep, warned about only when a record speaks against it. */
const UPKEEP = /^(?:manag|direct)/i;
/** "I own the problem": how the person works, no claim to a piece of work. */
const FIGURE = /^(?:the |a |any |every |my |each )?(?:problems?|issues?|outcomes?|results?|questions?|mistakes?|answers?)(?:\s+and\b.*)?$/i;
const EFFORT = /\b(?:teams?|people|staff|accounts?|projects?|programs?|engagements?|relationships?|deliver(?:y|ies)|implementations?|onboardings?|discovery|partners?|partnerships?|customers?|clients?|stakeholders?|budgets?|rollouts?|sales|vendors?)\b/i;

/** What a verb is about: the words after it, to the end of its part of the sentence. */
const objectOf = (text: string, from: number) => text.slice(from).split(/[,;:.—]|\s(?:while|alongside|to|by|so|that|which|where|as|when|through|for)\s/i)[0]!.trim();

function leadFinding(text: string, items: Item[], weight: Known["weight"]): string | null {
  for (const match of text.matchAll(LEAD)) {
    const verb = match[0].trim().split(/\s+/).pop()!;
    const object = objectOf(text, match.index! + match[0].length);
    if (!words(object).size || FIGURE.test(object) || (UPKEEP.test(verb) && !EFFORT.test(object))) continue;
    const records = sameWork(object, items, weight);
    if (!records.length) {
      // Told in other words: a looser match with a record that does take the lead is enough.
      if (UPKEEP.test(verb) || sameWork(object, items, weight, 0.25).some((item) => LEAD_SHOWN.test(item.claim) && !LEAD_NOTE.test(item.scope))) continue;
      return object;
    }
    const against = (item: Item) => (JOINED.test(item.claim) || LEAD_NOTE.test(item.scope) || /\balongside\b/i.test(item.scope)) && !LEAD_SHOWN.test(item.claim);
    if (records.some((item) => LEAD_SHOWN.test(item.claim) && !LEAD_NOTE.test(item.scope))) continue;
    if (records.some(against) || !UPKEEP.test(verb)) return object;
  }
  return null;
}

const MADE = /\b(?:built|building|build|developed|developing|engineered|created|creating|designed|designing|owned|led)\b/gi;
/** "Do not infer model ownership": the note names the very thing the line says the person made. */
const MADE_NOTE = /\bdo not (?:infer|imply|claim) ((?:[\w-]+ ){1,3})ownership\b/i;
/** Whether a record says the person made this: its making verb governs the same thing, not another in the sentence. */
function makes(claim: string, wanted: Set<string>, weight: Known["weight"]): boolean {
  return [...claim.matchAll(MADE)].some((match) => {
    const made = words(claim.slice(match.index! + match[0].length).split(/[,;:.]/)[0]!);
    const all = [...wanted].reduce((sum, word) => sum + weight(word), 0);
    return [...wanted].reduce((sum, word) => sum + (made.has(word) ? weight(word) : 0), 0) >= all * 0.5;
  });
}
/** Where what was made ends: the next thing done ("built services, integrating models"), or what it was made with or for. */
const NEXT_DEED = /[;:.—]|,\s*(?:and\s+)?(?:\w+ly\s+)?\w{2,}(?:ing|ed)\b|\s(?:and|then|while|by)\s+(?:\w+ly\s+)?\w{2,}(?:ing|ed)\b|\s(?:integrating|connecting|combining|incorporating|using|with|for|to|that|which)\s/i;
function madeFinding(text: string, items: Item[], weight: Known["weight"]): string | null {
  for (const match of text.matchAll(MADE)) {
    const clause = text.slice(match.index! + match[0].length).split(NEXT_DEED)[0]!;
    for (const part of clause.split(/,\s*(?:and\s+)?|\s+and\s+/)) {
      const wanted = words(part);
      const note = items.find((item) => {
        const named = MADE_NOTE.exec(item.scope)?.[1];
        const things = named && !/\bsole\b/i.test(named) ? [...words(named)].filter((word) => !/^(?:product|platform|lead)/.test(word)) : [];
        return things.length > 0 && things.every((word) => wanted.has(word)) && overlap(wanted, item, weight) >= 0.5;
      });
      if (!note) continue;
      if (!sameWork(part, items, weight).some((item) => item !== note && !MADE_NOTE.test(item.scope) && makes(item.claim, wanted, weight))) return part.trim();
    }
  }
  return null;
}

const DOING = /\b(?:I|we)\s+(?:currently |also |now |regularly |often )?(partner|lead|manage|investigate|design|build|maintain|support|translate|configure|develop|deploy|test|guide|onboard|troubleshoot|run|own|write|create|deliver|coordinate|engineer|ship|teach|train|treat|sell)\b/gi;
function nowFinding(text: string, items: Item[], weight: Known["weight"]): string | null {
  for (const match of text.matchAll(DOING)) {
    if (/\b(?:when|if|where|before|how|whenever)\b[^,]*$/i.test(text.slice(0, match.index!))) continue;
    const object = objectOf(text, match.index! + match[0].length);
    if (words(object).size < 2) continue;
    const records = sameWork(object, items, weight, 0.6);
    if (records.length && !records.some((item) => item.current) && !items.some((item) => item.current && overlap(words(object), item, weight) >= 0.4)) return object;
  }
  return null;
}

const CAREER_START = /\b(?:began|started|start|launched) my (?:professional )?career\b|\bearly in my career\b|\bmy career (?:began|started)\b/i;
/** Tools named in the sentence about the career's start that only later records show. */
function startFinding(text: string, sources: Known, tools: string[]): string[] {
  if (!CAREER_START.test(text)) return [];
  const start = text.split(/\b(?:before|then|until|and now|since then)\b/i)[0]!;
  const has = (item: Item, tool: string) => termTokens(tool).every((token) => item.terms.has(token));
  return tools.filter((tool) => start.includes(tool) && !sources.employers.some(({ name }) => namesTerm(name, tool)) && sources.items.some((item) => has(item, tool) && item.employer) && !sources.items.some((item) => item.early && has(item, tool)));
}

/** "As Senior Data Architect at Acme": a title no record or base-resume heading gives. */
function titleFinding(text: string, { snapshot }: TruthSources, items: Item[]): string | null {
  for (const role of snapshot.canonicalResume?.employers ?? []) {
    const name = role.name.replace(/,? inc\.?$/i, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const title = new RegExp(`\\b(?:[Aa]s|[Aa]s an?|[Aa]s the)\\s+((?:[A-Z][\\w/&-]*|&|and|of|AI)(?:\\s+(?:[A-Z][\\w/&-]*|&|and|of))*)\\s+(?:at|with|for)\\s+${name}\\b`).exec(text)?.[1];
    if (!title) continue;
    const said = normalizeResumeText(title);
    const shown = [role.title ?? "", ...role.protectedLines, ...(snapshot.canonicalResume?.headerLines ?? []), ...items.map((item) => item.claim)].some((line) => normalizeResumeText(stripMarkdown(line)).includes(said));
    if (!shown) return title;
  }
  return null;
}

/** "Having followed Acme's mission": a history with the company no record tells. */
const FOLLOWED = /\b(?:having (?:long )?(?:followed|admired|used)|I(?:'ve| have) (?:long |closely |always )*(?:followed|admired|been (?:a|an) (?:\w+ )?(?:user|fan|customer|follower)))\b/i;

/** Words that name an activity or an everyday thing, not a tool: "Issue Triage" is shown by work on issues. */
const ACTIVITY = new Set([...words("concept resolution bespoke escalation triage coordination tracking scoping gathering management analysis orchestration engineering design prototyping evaluation testing mapping definition querying scripting demo communication enablement workflow integration specification handling building review validation discovery environment service application tool system process technique basic practice elicitation verification investigation reproduction diagnosis qualification authoring maintenance adherence reporting monitoring planning curation walkthrough consulting onboarding session guidance support operation delivery documentation playbook runbook article root cause bug defect incident issue user story feedback requirement rapid modular client customer partner")]);
/**
 * A skill any record names, in any order and form, whether or not Agy may add it for this job (missingSkills owns that).
 * The name of an activity is shown when a record tells of part of it; a name of a tool, product or certificate only by itself.
 */
function skillShown(skill: string, facts: Known, base: string): boolean {
  return skill.split(" / ").some((form) => {
    if (namesTerm(base, form) || facts.items.some((item) => namesTerm(`${item.claim} ${item.scope}`, form))) return true;
    const seen = (word: string) => facts.items.some((item) => item.words.has(word));
    const parts = form.split(/[\s/&,()-]+/).filter(Boolean).map((part) => ({ part, stems: [...words(part)] })).filter(({ stems }) => stems.length);
    const isShown = ({ part, stems }: { part: string; stems: string[] }) => stems.every(seen) || facts.items.some((item) => spelledNearly(part, item.terms)) || seen(part.toLowerCase().replace(/\d+$/, ""));
    const isName = ({ part, stems }: { part: string; stems: string[] }) => !stems.every((stem) => ACTIVITY.has(stem)) && !COMMON.has(part.toLowerCase())
      && (/[A-Z].*[A-Z]|\d/.test(part) || !(facts.ordinary.has(part.toLowerCase()) || (parts.length > 1 && /(?:tion|ing|ment|ity|[ae]nce|al|ive|ized|ed)$/.test(part))));
    return parts.length > 0 && (parts.some(isShown) || parts.every(({ stems }) => stems.every((stem) => ACTIVITY.has(stem)))) && parts.every((part) => isShown(part) || !isName(part));
  });
}
/** "LookML" for "LookerML": a long tool name written a letter or two off. */
const spelledNearly = (name: string, terms: Set<string>) => {
  const said = name.toLowerCase();
  return said.length >= 6 && [...terms].some((term) => Math.abs(term.length - said.length) <= 2 && term.length >= 6 && term.slice(0, 4) === said.slice(0, 4) && term.slice(-2) === said.slice(-2));
};
/** "Retrieval Augmented Generation" where the records say RAG. */
const spellsOut = (text: string, term: string, seen: Set<string>) => [...text.matchAll(/\b[A-Z][a-z]+(?:[ -][A-Z][a-z]+){1,4}/g)].some(([run]) => {
  const letters = run.split(/[ -]/).map((word) => word[0]!.toLowerCase());
  return run.includes(term) && letters.some((_, from) => letters.slice(from).length > 1 && seen.has(letters.slice(from).join("")));
});

/** Everyday business words in capitals: no tool, no fact. */
const COMMON = new Set("ai it us usa uk eu nyc saas kpi roi qa b2b b2c smb ceo cto cro cfo coo vp hr faq poc pov mvp ok bs ms phd manager director engineering customer success sales product team".split(" "));
/** Work told as handed over: shipped or deployed, made for customers, or made as the daily job. */
const RELEASED = /\b(?:shipp(?:ed|ing)|deploy(?:ed|ing)|launch(?:ed|ing)|roll(?:ed|ing) out|productioni[sz](?:ed|ing))\b|\bI (?:\w+ly )?(?:ship|deploy|launch|build|deliver)\b|\b(?:built|building|developed|developing|delivered|delivering|engineered|implemented)\b(?=[^;:.]*\b(?:for|with)\s+(?:\w+[ -]){0,3}(?:customers?|clients?|users)\b)/i;
const SENT_OUT = /(?<!-|\b(?:newly|recently) )\b(?:shipp(?:ed|ing)|deploy(?:ed|ing)|launch(?:ed|ing))\b/i;
const WENT_OUT = /\b(?:shipp\w+|production|live|released|launched|deploy\w*|rolled out|roll-?out|went out|onboard\w*)\b/i;
const NOT_RELEASED = /\bnot (?:in |for )?production\b|\bdo not infer production\b|\b(?:exploration|learning) (?:only|work)\b|\bcoursework\b|\btesting (?:scope|contribution)\b/i;
const TRYING = /\b(?:tested|tried|explored|experimented|evaluated|practi[cs]ed|prototyped)\b/i;
const MADE_IT = /\b(?:built|developed|engineered|created|shipped|deployed|launched|delivered|implemented|released|rolled out)\b/i;
/** The named tools a line says were handed over when every record of work with them only shows trying them out. */
function triedFinding(text: string, tools: string[], items: Item[], weight: Known["weight"]): string[] {
  const sent = SENT_OUT.exec(text);
  if (sent) {
    const object = objectOf(text, sent.index + sent[0].length).replace(/^and (?:\w+ed|\w+ing)\s+/i, "").replace(/\s*\(.*$/, "").split(/\s+and\s+/)[0]!.replace(/-(?:based|driven|powered|native)\b/gi, "");
    // Words no record knows say nothing about which record is meant.
    const told = object.split(/\s+/).filter((word) => [...words(word)].some((stem) => items.some((item) => item.words.has(stem)))).join(" ");
    const records = words(told).size ? sameWork(told, items, weight, 0.3) : [];
    if (records.some(({ claim, scope }) => TRYING.test(claim) || NOT_RELEASED.test(scope)) && !records.some((item) => WENT_OUT.test(item.claim) && !NOT_RELEASED.test(item.scope))) return [object];
  }
  const match = RELEASED.exec(text);
  if (!match) return [];
  const clause = text.slice(match.index).split(/[;:]|\s(?:while|after|before)\s/i)[0]!;
  const work = items.filter((item) => !/^(?:base:[se]|letter:)/.test(item.id));
  return tools.filter((tool) => {
    if (!clause.includes(tool)) return false;
    const records = work.filter((item) => namesTerm(item.claim, tool));
    return records.length > 0 && records.every((item) => NOT_RELEASED.test(`${item.claim} ${item.scope}`) || (TRYING.test(item.claim) && !MADE_IT.test(item.claim)));
  });
}

const list = (names: string[]) => names.join(", ");

export function truthFailures(lines: TruthLine[], sources: TruthSources): ClaimFailure[] {
  const facts = known(sources);
  const { snapshot, keywords = [] } = sources;
  const base = baseText(snapshot);
  return lines.flatMap((line): ClaimFailure[] => {
    const plain = stripMarkdown(line.text);
    if (!plain || facts.own.has(normalizeResumeText(plain))) return [];
    const fail = (kind: TruthKind, message: string): ClaimFailure[] => [{ kind, message, explanation: claimExplanation(line.text, line.kind, line.evidenceIds, snapshot) }];
    if (line.kind === "skills") {
      const missing = missingSkills(line.text, facts.usable, snapshot, keywords).filter((skill) => !skillShown(skill, facts, base));
      return missing.length ? fail("tool", `Skills not found in any eligible evidence row or the base resume: ${list(missing)}.`) : [];
    }
    // What the person can look up comes first: a line gets one warning, and one for Agy must not stand in for it.
    const followed = line.kind === "sentence" && FOLLOWED.test(plain) ? fail("wording", "Claims a history with the company that no record shows.") : [];
    const said = line.kind === "bullet" ? plain : claimPart(plain, facts.employers);
    if (!said) return followed;
    const items = line.kind === "bullet" && line.employer ? facts.items.filter((item) => !item.employer || employerKey(item.employer) === employerKey(line.employer!)) : facts.items;
    const seen = new Set(items.flatMap((item) => [...item.terms]));
    const allText = ` ${items.map((item) => `${item.claim} ${item.scope}`).join(" ")} ${base} ${facts.employers.map(({ name }) => name).join(" ")} `;
    const tools = namedTerms(said.replace(/[’']s\b/g, ""), facts.posting).filter((term) => !/^\d/.test(term) && !termTokens(term).every((part) => COMMON.has(part)));
    // Tools written like ordinary words ("Snowflake") are known by the job page's list only (#733).
    const listedTools = toolsIn(said).filter((name) => namesTool(allText, name) === "no" && !tools.some((term) => term.includes(name) || name.includes(term)));
    const unknownTools = [...tools, ...listedTools].filter((term) => {
      const parts = termTokens(term.replace(/[-/]/g, " "));
      if (parts.every((part) => facts.titleWords.has(part))) return false;
      return !namesTerm(allText, term) && !parts.every((part) => seen.has(part)) && !spelledNearly(term, seen) && !spellsOut(said, term, seen);
    });
    const cited = line.evidenceIds.flatMap((id) => facts.items.filter((item) => item.id === id));
    const lineWords = words(said);
    const numbers = metricsIn(said).filter(({ value }) => !cited.some((item) => hasMetric(item.claim, value))
      && !items.some((item) => hasMetric(item.claim, value) && [...item.words].filter((word) => lineWords.has(word)).length >= 2)).map(({ shown }) => shown);
    const parts = [
      unknownTools.length ? `Names terms the cited rows don't mention: ${list(unknownTools)}.` : "",
      numbers.length ? `The public metric${numbers.length > 1 ? "s" : ""} ${numbers.map((number) => `\`${number}\``).join(", ")} ${numbers.length > 1 ? "do" : "does"} not appear in its eligible evidence.` : "",
    ].filter(Boolean);
    if (parts.length) return fail(unknownTools.length ? "tool" : "number", parts.join(" "));
    if (line.byHand) return followed;
    const listed = line.kind === "bullet" ? wronglyListedKeyword(line.text, snapshot, keywords) : null;
    // "Only close to the evidence" and "only in other words" compare wording; the other two name a skill to look up.
    const compared = listed !== null && /only close|other words/.test(listed);
    if (listed && !compared) return fail("tool", listed);
    const title = titleFinding(said, sources, items);
    if (title) return fail("title", `Gives a job title no record shows: ${title}.`);
    const led = leadFinding(said, items, facts.weight);
    if (led) return fail("lead", `The public claim upgrades ownership beyond its selected evidence: ${led}.`);
    if (listed) return fail("wording", listed);
    if (followed.length) return followed;
    const made = madeFinding(said, items, facts.weight);
    if (made) return fail("wording", `The public claim upgrades ownership beyond its selected evidence: ${made}.`);
    const tried = triedFinding(said, tools, items, facts.weight);
    if (tried.length) return fail("wording", `Says work was shipped that the records only show as tried: ${list(tried)}.`);
    const later = startFinding(said, facts, tools);
    if (later.length) return fail("wording", `Tells later work as the start of the career: ${list(later)}.`);
    const now = line.kind === "sentence" ? nowFinding(said, items, facts.weight) : null;
    if (now) return fail("wording", `A current responsibility requires explicitly ongoing evidence: ${now}.`);
    return [];
  });
}
