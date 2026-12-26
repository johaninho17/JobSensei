import type { CandidateProfile, ContactKind, InterviewLogistics } from "./schemas";
import { EMPTY_INTERVIEW_LOGISTICS } from "./schemas";
import { theirWords } from "./whose";

/**
 * Profile fields edited in two places (Settings and the Setup page): one reading and one way of saving, so the two
 * screens can't drift apart. Story pillars have one owner, `preferences.coverLetter.narrativePillars` (W13); the old
 * `career.narrativePillars` is only read as a fallback when the owner's field is empty.
 */
export type StoryFields = { transitionSummary: string; turningPoints: string; workingStyle: string; personalValues: string; interests: string };

export function readStoryFields(profile: CandidateProfile | null): StoryFields {
  const owner = profile?.preferences.coverLetter?.narrativePillars;
  const old = profile?.career?.narrativePillars;
  return {
    transitionSummary: profile?.career?.transitionSummary ?? "",
    turningPoints: owner?.turningPoints || old?.turningPoints || "",
    workingStyle: owner?.workingStyle || old?.workingStyle || "",
    personalValues: owner?.personalValues || old?.personalValues || "",
    interests: owner?.interests || "",
  };
}

/** What saving the story writes: the summary to the career details, the pillars to their owner. Trimmed. */
export function storyUpdate(fields: StoryFields): { transitionSummary: string; narrativePillars: Omit<StoryFields, "transitionSummary"> } {
  return {
    transitionSummary: fields.transitionSummary.trim(),
    narrativePillars: { turningPoints: fields.turningPoints.trim(), workingStyle: fields.workingStyle.trim(), personalValues: fields.personalValues.trim(), interests: fields.interests.trim() },
  };
}

/**
 * Said on saving (#705), for each changed detail that new resumes don't get: one that can't be found for certain on the
 * base resume (it may show another, or none), or one that was cleared.
 */
export function keptOnResumeNote(kinds: ContactKind[] | undefined, values: Partial<Record<ContactKind, string | null>>): string {
  return theirWords((kinds ?? []).map((kind) => values[kind]?.trim()
    ? `The ${kind} couldn't be matched on your base resume, so new resumes follow that file. Put the new ${kind} there.`
    : `New resumes use the ${kind} in your resume file, if it has one.`).join(" "));
}

/** Names typed one per line or separated by commas: trimmed, blanks dropped, each name once. */
export function parseNames(text: string): string[] {
  return [...new Set(text.split(/[\n,]/).map((name) => name.trim()).filter(Boolean))];
}

export function readLogistics(profile: CandidateProfile | null): InterviewLogistics {
  return { ...EMPTY_INTERVIEW_LOGISTICS, ...(profile?.preferences.interview ?? {}) };
}

/** The logistics as prep, Setup and What Agy sees know them: a location saved with the user's details counts (#705). */
export function knownLogistics(profile: CandidateProfile | null): InterviewLogistics {
  const logistics = readLogistics(profile);
  return { ...logistics, location: logistics.location.trim() || profile?.identity.location?.trim() || "" };
}

/** Logistics are used word for word (I11), so only surrounding spaces are removed; blanks stay blank. */
export function logisticsUpdate(values: InterviewLogistics): InterviewLogistics {
  return Object.fromEntries(Object.entries({ ...EMPTY_INTERVIEW_LOGISTICS, ...values }).map(([key, value]) => [key, String(value ?? "").trim()])) as InterviewLogistics;
}
