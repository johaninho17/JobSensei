// Facts about the candidate that the profile holds and forms ask for (issue #161). Interviews and the facts sheet use
// them; on a form they are the person's own to fill in, so a question that asks for one is never listed or answered (#823).
import { knownLogistics } from "./profile-fields";
import type { CandidateProfile } from "./schemas";

export const PROFILE_FACT_KEYS = ["sponsorship", "workAuthorization", "compensation", "noticePeriod", "relocation", "workArrangement", "location", "heardAbout", "pronouns", "yearsExperience"] as const;
export type ProfileFactKey = (typeof PROFILE_FACT_KEYS)[number];

/** Facts that are also interview logistics: their one owner is `preferences.interview`. The rest live in `preferences.applicationFacts.answers`. */
export const LOGISTICS_FACT_KEYS = ["workAuthorization", "compensation", "noticePeriod", "workArrangement", "location"] as const satisfies readonly ProfileFactKey[];

type FactRule = { key: ProfileFactKey; pattern: RegExp };

/** Checked in order: the first rule whose pattern matches the question wins (sponsorship before authorization, relocation before location). */
const RULES: FactRule[] = [
  { key: "sponsorship", pattern: /\bsponsor\w*|\bvisa\b|\bh-?1b\b/i },
  { key: "workAuthorization", pattern: /\bauthori[sz]ed to work|\beligib\w* to work|\bwork authori[sz]ation|\blegally (?:able|allowed|permitted|entitled) to work|\bright to work/i },
  { key: "compensation", pattern: /\bsalary|\bcompensation|\bpay (?:range|expectations?)|\bdesired pay|\bexpected pay|\bote\b/i },
  { key: "noticePeriod", pattern: /\bstart date|\bnotice period|\bwhen (?:can|could) you start|\bearliest (?:start|available)|\bavailab\w* to start/i },
  { key: "relocation", pattern: /\brelocat\w*/i },
  { key: "workArrangement", pattern: /\bonsite\b|\bon-site\b|\bin-office\b|\bin office\b|\bhybrid\b|\bcommut\w*|\bdays (?:a|per) week in/i },
  { key: "location", pattern: /\bwhere (?:do you|are you|will you) (?:plan|live|located|based|work)|\bwhere are you (?:located|based)|\btime ?zone|\bcurrent(?:ly)? (?:located|location|based)|\bwhat (?:city|state|country) (?:do you|are you)|\bcountry (?:of residence|where you (?:currently )?(?:reside|live))|\bwhere you (?:currently )?(?:reside|live)|\bcurrently reside/i },
  { key: "heardAbout", pattern: /\bhear about|\bheard about|\bfind (?:this|the|our) (?:job|role|posting|position|opening)|\bfound (?:this|the|our) (?:job|role|posting|position)|\blearn(?:ed)? about (?:this|the|our) (?:job|role|position|opening)/i },
  { key: "pronouns", pattern: /\bpronouns?\b/i },
  { key: "yearsExperience", pattern: /\byears of [\w\s-]{0,30}experience|\bhow many years/i },
];


/** Questions about contract terms: never answered from a profile fact, whatever else they mention. */
const NOT_A_FACT = /\bnon-?compete|\bgarden leave|\brestrictive covenants?|\bnon-?solicit\w*|\bnon-?disclosure agreement/i;

/** The profile fact a question asks for, or null when it asks for something else. */
export function factFor(label: string): ProfileFactKey | null {
  // A contract question that mentions a start date is about the contract, not the notice period (#467).
  if (NOT_A_FACT.test(label)) return null;
  return RULES.find((rule) => rule.pattern.test(label))?.key ?? null;
}

/** The fact's saved value ("" when blank). Location falls back to the identity's location, as the facts sheet does. */
export function profileFact(profile: CandidateProfile | null, key: ProfileFactKey): string {
  if (!profile) return "";
  if (key === "location") return knownLogistics(profile).location;
  if ((LOGISTICS_FACT_KEYS as readonly string[]).includes(key)) return (profile.preferences.interview[key as (typeof LOGISTICS_FACT_KEYS)[number]] ?? "").trim();
  return (profile.preferences.applicationFacts.answers[key as keyof CandidateProfile["preferences"]["applicationFacts"]["answers"]] ?? "").trim();
}
