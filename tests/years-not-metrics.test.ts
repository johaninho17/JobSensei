// #431: a year in a draft line is a date, not a metric, so it never needs to appear in the cited evidence.
import { describe, expect, it } from "vitest";
import { validateMappedMetrics } from "../electron/application-artifacts";
import type { EvidenceSnapshot } from "../src/shared/schemas";

const snapshot = { evidenceRows: [{ evidenceId: "context:work:onboarding", claim: "Onboarded about 40 mid-market accounts at Northstar Labs." }] } as unknown as EvidenceSnapshot;

describe("years in draft lines", () => {
  it("are not checked as metrics", () => {
    expect(() => validateMappedMetrics("Since January 2026 I have onboarded mid-market accounts.", ["context:work:onboarding"], snapshot)).not.toThrow();
    expect(() => validateMappedMetrics("From 1998 to 2004 I supported clinics.", ["context:work:onboarding"], snapshot)).not.toThrow();
  });

  it("still checks real numbers, including ones next to a year", () => {
    expect(() => validateMappedMetrics("In 2026 I onboarded 40 accounts.", ["context:work:onboarding"], snapshot)).not.toThrow();
    expect(() => validateMappedMetrics("In 2026 I onboarded 75 accounts.", ["context:work:onboarding"], snapshot)).toThrow(/public metric `75`/);
    expect(() => validateMappedMetrics("Cut response time by 2026%.", ["context:work:onboarding"], snapshot)).toThrow(/public metric `2026%`/);
  });
});
