// What Settings can't save, each said beside its field in one sentence (#785). Nothing typed is changed: the person fixes it.
import { theirWords } from "../shared/whose";
import type { IdentityValues } from "./ProfileFields";

/** An emptied box is empty, not a number. */
export type Words = number | "";
export type LetterLength = { letterMin: Words; letterMax: Words };
/** The limits of coverLetterLengthSchema in schemas.ts, in words. */
export const LETTER_LIMITS = { min: [80, 800], max: [100, 900] } as const;

export function letterLengthProblem({ letterMin, letterMax }: LetterLength): string | null {
  const whole = (value: Words, [low, high]: readonly [number, number]) => value !== "" && Number.isInteger(value) && value >= low && value <= high;
  if (!whole(letterMin, LETTER_LIMITS.min)) return `Shortest is a whole number from ${LETTER_LIMITS.min[0]} to ${LETTER_LIMITS.min[1]}.`;
  if (!whole(letterMax, LETTER_LIMITS.max)) return `Longest is a whole number from ${LETTER_LIMITS.max[0]} to ${LETTER_LIMITS.max[1]}.`;
  return Number(letterMax) < Number(letterMin) + 20 ? "Longest must be at least 20 words more than Shortest." : null;
}

/** Only what the person changed: a detail saved earlier never stops another setting from being saved. */
export function identityProblems(values: IdentityValues, saved: IdentityValues): Partial<Record<keyof IdentityValues, string>> {
  const changed = (key: keyof IdentityValues) => values[key].trim() !== saved[key].trim();
  const found: Partial<Record<keyof IdentityValues, string>> = {};
  if (changed("fullName") && !values.fullName.trim()) found.fullName = theirWords("Your resume needs a name, so this can't be empty.");
  if (changed("artifactPrefix") && !values.artifactPrefix.trim()) found.artifactPrefix = "File names start with this, so it can't be empty.";
  if (changed("email") && values.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) found.email = "This isn't an email address.";
  if (changed("phone") && values.phone.trim() && (values.phone.match(/\p{Nd}/gu) ?? []).length < 5) found.phone = "This isn't a phone number.";
  return found;
}
