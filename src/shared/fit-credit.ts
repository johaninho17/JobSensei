/** Fit-score credit per classification. Single owner: fit-scoring uses it, the app displays it. */
/**
 * How much partial matches count, as a choice (#422). Balanced is the default: the same kind of work in another setting
 * counts nearly in full, and a real foundation counts well over half, so a role rated adjacent throughout lands near the
 * gate instead of far under it. Strict is the calibration used until 2026-12-10.
 */
export const FIT_STRICTNESS = ["generous", "balanced", "strict", "custom"] as const;
export type FitStrictness = typeof FIT_STRICTNESS[number];
export const FIT_STRICTNESS_CREDIT: Record<Exclude<FitStrictness, "custom">, { strong: number; adjacent: number; unclear: number }> = {
  generous: { strong: 0.9, adjacent: 0.75, unclear: 0.35 },
  balanced: { strong: 0.85, adjacent: 0.65, unclear: 0.25 },
  strict: { strong: 0.7, adjacent: 0.45, unclear: 0.1 },
};
export const FIT_STRICTNESS_LABELS: Record<FitStrictness, string> = { generous: "Generous", balanced: "Balanced", strict: "Strict", custom: "Custom" };
export const DEFAULT_FIT_STRICTNESS: FitStrictness = "balanced";

export const FIT_CLASSIFICATION_CREDIT = {
  direct: 1,
  strong_transferable: FIT_STRICTNESS_CREDIT.balanced.strong,
  adjacent_transferable: FIT_STRICTNESS_CREDIT.balanced.adjacent,
  unclear: FIT_STRICTNESS_CREDIT.balanced.unclear,
  gap: 0,
} as const;

/** The credit a strictness gives; Custom keeps the numbers the user typed. */
export function strictnessCredit(strictness: FitStrictness, custom: { strong: number; adjacent: number; unclear: number }): { strong: number; adjacent: number; unclear: number } {
  return strictness === "custom" ? custom : FIT_STRICTNESS_CREDIT[strictness];
}

/** The fit score at or above which a job counts as worth applying to (shown as the "mid" band and up). */
export const FIT_GATE = 3.2;
