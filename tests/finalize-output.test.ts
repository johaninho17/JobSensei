import { describe, expect, it } from "vitest";
import { finalizeOutput } from "../electron/application-finalize";
import type { ApplicationValidationReport, ValidationIssue } from "../src/shared/schemas";

const issue = (code: string, severity: "error" | "warning"): ValidationIssue => ({
  code, artifact: "cover_letter", field: null, message: `${code} message`, expected: null, actual: null,
  repairHint: `Fix the draft and run finalize once more: ${code}`, severity, explanation: null,
});

const report = (issues: ValidationIssue[]): ApplicationValidationReport => ({
  status: "failed", jobId: "northstar-labs-support-engineer", runId: "run-1", snapshotId: "snap-1", manifestHash: "m",
  fitScore: 3.9, fitConfidence: "medium", gateStatus: "accepted", coverLetterSkipped: null, settingsScore: null, ats: null,
  keywordClasses: Array.from({ length: 200 }, (_, index) => ({ term: `term ${index}`, classification: "supported" as const, evidenceIds: ["context:work:a"] })),
  stretch: null, framingLines: [], putBack: [], keywordNotes: [], issues,
});

describe("finalize output (#475)", () => {
  it("prints the blocking errors before any warning or long field", () => {
    const text = finalizeOutput(report([issue("COVER_GROUNDING_INVALID", "warning"), issue("RESUME_BULLET_COUNT", "error")]), 120);
    const parsed = JSON.parse(text);
    expect(Object.keys(parsed).slice(0, 3)).toEqual(["status", "mustFix", "warnings"]);
    expect(parsed.mustFix.map((entry: { code: string }) => entry.code)).toEqual(["RESUME_BULLET_COUNT"]);
    expect(text.indexOf("RESUME_BULLET_COUNT")).toBeLessThan(text.indexOf("COVER_GROUNDING_INVALID"));
    expect(text.indexOf("RESUME_BULLET_COUNT")).toBeLessThan(text.indexOf("keywordClasses"));
    expect(text.indexOf("RESUME_BULLET_COUNT")).toBeLessThan(400);
    expect(parsed.report.issues[0].severity).toBe("error");
    expect(parsed.durationSeconds).toBe(120);
  });

  it("says what the app put back, and nothing when it put nothing back (#574)", () => {
    expect(JSON.parse(finalizeOutput({ ...report([]), putBack: ["The base bullet is back."] }, 60)).putBack).toEqual(["The base bullet is back."]);
    expect(JSON.parse(finalizeOutput(report([]), 60))).not.toHaveProperty("putBack");
  });

  it("has an empty mustFix on a passed run", () => {
    const parsed = JSON.parse(finalizeOutput({ ...report([issue("ATS_PDF_STALE", "warning")]), status: "passed" }, null));
    expect(parsed.mustFix).toEqual([]);
    expect(parsed.warnings).toEqual([{ code: "ATS_PDF_STALE", message: "ATS_PDF_STALE message" }]);
  });
});
