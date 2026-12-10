// Whether a cover letter is written, and why not. The one owner: the snapshot leaves the letter brief out when it
// says no, and the finalizer, validator, and job page follow. The regular app writes letters unless the user turns
// them off; an edition without the `coverLetters` feature (the Recruiter Edition, #444) never writes one.

export type CoverLetterPlan = {
  write: boolean;
  /** Why no letter is written (null when one is). */
  reason: string | null;
  /** Turned off on purpose: no letter, and nothing to warn about. */
  off: boolean;
};

export function coverLetterPlanFor(profile: {
  identity: { fullName: string };
  preferences: { coverLetter: { enabled?: boolean | null } };
} | null, facts: { lettersInEdition: boolean }): CoverLetterPlan {
  if (!facts.lettersInEdition) return { write: false, reason: "This edition writes resumes only.", off: true };
  if (profile?.preferences.coverLetter.enabled === false) return { write: false, reason: `Cover letters are turned off for ${profile.identity.fullName || "this candidate"}.`, off: true };
  return { write: true, reason: null, off: false };
}
