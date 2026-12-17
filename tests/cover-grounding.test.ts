import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { validateCoverLetterAuditJson, validateResumeAuditJson, type ClaimFailure } from "../electron/application-artifacts";
import { careerArcClaims } from "../electron/application-finalize";
import { recency, withCurrentRole } from "../electron/candidate-evidence";
import type { EvidenceSnapshot } from "../src/shared/schemas";

// Issue #515: letters about the job a candidate still holds tripped the grounding checks on every model, because
// career files date a held role "2021-2026" rather than "2021-Present", and because the checks rejected true wording.

const YEAR = 2026;
const roles = [
  { name: "Northstar Labs", dateRange: "Mar 2021 - Present" },
  { name: "Bluefield Systems", dateRange: "Jun 2015 - Feb 2021" },
];
const dated = (employer: string | null, year: string) => ({ employer, ...recency(year, YEAR) });

describe("work still held counts as current (ledger T9)", () => {
  it("one date rule: Present, ongoing, current, or now mark a row ongoing", () => {
    for (const value of ["2021 - Present", "2022-ongoing", "2023 - current", "2024 to now"]) expect(recency(value, YEAR)).toMatchObject({ isOngoing: true, recencyBand: "current" });
    expect(recency("2021-2026", YEAR)).toMatchObject({ isOngoing: false, recencyBand: "recent" });
    expect(recency("2019", YEAR).recencyBand).toBe("foundation");
  });

  it("a range ending this year at the role the base resume dates Present is current work", () => {
    expect(withCurrentRole(dated("Northstar Labs", "2021-2026"), roles, YEAR)).toMatchObject({ isOngoing: true, recencyBand: "current" });
  });

  it("a finished project at the current employer stays earlier work", () => {
    expect(withCurrentRole(dated("Northstar Labs", "2023"), roles, YEAR)).toMatchObject({ isOngoing: false, recencyBand: "foundation" });
  });

  it("work at any other employer, or with no employer, is unchanged", () => {
    expect(withCurrentRole(dated("Bluefield Systems", "2018-2026"), roles, YEAR)).toMatchObject({ isOngoing: false, recencyBand: "recent" });
    expect(withCurrentRole(dated(null, "2024-2026"), roles, YEAR)).toMatchObject({ isOngoing: false });
  });

  it("a candidate between jobs (no role dated Present) keeps every row as dated", () => {
    const between = [{ name: "Northstar Labs", dateRange: "2021 - 2026" }];
    expect(withCurrentRole(dated("Northstar Labs", "2021-2026"), between, YEAR)).toMatchObject({ isOngoing: false, recencyBand: "recent" });
  });
});

describe("the career arc ends on current work", () => {
  const claim = (id: string, timeline: string) => ({ evidenceIds: [id], timeline });

  it("an oldest-first letter whose current job comes fourth still ends its arc there", () => {
    const arc = careerArcClaims([claim("a", "prior"), claim("b", "prior"), claim("c", "prior"), claim("d", "current")]);
    expect(arc.map((item) => item.evidenceIds[0])).toEqual(["a", "b", "d"]);
  });

  it("stages never share evidence", () => {
    const arc = careerArcClaims([{ evidenceIds: ["a"], timeline: "prior" }, { evidenceIds: ["a", "b"], timeline: "prior" }, { evidenceIds: ["c"], timeline: "prior" }]);
    expect(arc.map((item) => item.evidenceIds)).toEqual([["a"], ["c"]]);
  });

  it("with no current sentence, the arc is the first three distinct ones", () => {
    expect(careerArcClaims([claim("a", "prior"), claim("b", "prior"), claim("c", "prior"), claim("d", "prior")])).toHaveLength(3);
  });
});

function row(evidenceId: string, claim: string, extra: Record<string, unknown> = {}) {
  return {
    evidenceId, year: "2021-Present", startYear: 2021, endYear: YEAR, isOngoing: true, recencyBand: "current",
    project: "Partner Gateway", employer: "Northstar Labs", claim, scope: "Hands-on scope.",
    sourcePath: "context/structured/work.md", sourceFamily: null, sourceLocator: "Work", confidence: "high",
    classification: "verified", eligibility: "eligible", ...extra,
  };
}

function snapshot(): EvidenceSnapshot {
  return {
    schemaVersion: 1, snapshotId: "snapshot-1", jobId: "sample-role", generatedAt: "2026-07-29T00:00:00.000Z",
    manifestGeneratedAt: "2026-07-29T00:00:00.000Z", manifestHash: "manifest-1", baseResumePath: "resumes/base.md",
    secondaryResumePaths: [], selectedStructuredPaths: ["context/structured/work.md"], selectedBroadPaths: [], selectedJobFiles: [],
    policyPaths: [], sourceFiles: [], denylistRules: [],
    canonicalResume: { baselineId: "baseline-1", originalSkillsLines: [], employers: [{ name: "Northstar Labs", originalBulletCount: 1, originalBullets: ["Supported partner integrations."] }] },
    evidenceRows: [
      row("job:sample-role:original-jd", "# Integrations Engineer - Acme\n\nKeep partner integrations healthy.", { employer: null, sourcePath: "jobs/sample-role/original_jd.md" }),
      row("context:work:uptime", "Diagnosed partner authentication and schema failures, sustaining 99.99% partner uptime."),
      row("context:work:adapters", "Built integration adapters for 25+ partner APIs, processing over 45M monthly transactions."),
    ],
  } as unknown as EvidenceSnapshot;
}

const header = { schemaVersion: 1, validationStatus: "passed" as const, evidenceSnapshotId: "snapshot-1", manifestHash: "manifest-1", baseResumePath: "resumes/base.md" };
const mapping = (publicText: string, evidenceIds: string[], claimType: string) => ({
  publicText, claimType, evidenceIds, sourcePaths: evidenceIds.length ? ["context/structured/work.md"] : [], timeline: evidenceIds.length ? "current" : null, ownership: "supported",
});

function letterFailures(sentences: Array<[string, string[], string]>): string[] {
  const claimFailures: ClaimFailure[] = [];
  const audit = {
    ...header, artifactType: "cover-letter" as const, publicArtifact: "cover_letter.md",
    claimMappings: sentences.map(([text, ids, type]) => mapping(text, ids, type)),
    careerArc: [{ stage: "Adapters", timeline: "prior", evidenceIds: ["context:work:adapters"] }, { stage: "Uptime", timeline: "current", evidenceIds: ["context:work:uptime"] }],
  };
  const markdown = `Dear team,\n\n${sentences.map(([text]) => text).join(" ")}\n\nSincerely,\nAlex Morgan`;
  try {
    validateCoverLetterAuditJson(audit, { publicMarkdown: markdown, publicArtifactName: "cover_letter.md", snapshot: snapshot(), leanEvidenceMap: true, claimFailures });
  } catch (error) { if (error instanceof ZodError) throw error; /* document-level rules (the arc) are not under test here */ }
  return claimFailures.map((failure) => failure.message);
}

describe("a story sentence in the team's voice identifies the candidate", () => {
  it("accepts \"us\", \"we\", \"our\", and the candidate's own employer", () => {
    for (const text of [
      "That habit has helped us sustain 99.99% partner uptime.",
      "Together we sustained 99.99% partner uptime.",
      "Our partner uptime held at 99.99% through that work.",
      "Northstar Labs sustained 99.99% partner uptime through that work.",
    ]) expect(letterFailures([[text, ["context:work:uptime"], "framed"]]).filter((message) => /identify the candidate/.test(message))).toEqual([]);
  });

  it("still rejects a story sentence about no one", () => {
    expect(letterFailures([["Partner uptime held at 99.99% through that work.", ["context:work:uptime"], "framed"]]).some((message) => /identify the candidate/.test(message))).toBe(true);
  });
});

describe("a sentence with no evidence must be personal and state no fact", () => {
  const nonFactualFailure = (text: string) => letterFailures([[text, [], "non-factual"]]).some((message) => /non-factual/.test(message));

  it("accepts first-person motivation however it opens", () => {
    expect(nonFactualFailure("Going forward, I want to deepen that path on a team where reliability matters.")).toBe(false);
    expect(nonFactualFailure("Seeing how often outages hurt customers made me want to own reliability.")).toBe(false);
    expect(nonFactualFailure("Each move pulled me closer to operational engineering.")).toBe(false);
    expect(nonFactualFailure("Thank you for your time and consideration.")).toBe(false);
  });

  it("rejects a sentence about no one, or one that states a number", () => {
    expect(nonFactualFailure("Partner connectivity matters directly to customers.")).toBe(true);
    expect(nonFactualFailure("I cut release time by 40% across the team.")).toBe(true);
  });
});

describe("a plus after a number is wording", () => {
  function resumeTermFailures(bullet: string): string[] {
    const claimFailures: ClaimFailure[] = [];
    const markdown = `## Professional Experience\n**Northstar Labs** — Engineer\n* ${bullet}`;
    const audit = { ...header, artifactType: "resume" as const, publicArtifact: "Alex_Morgan_Sample_Resume.md", claimMappings: [mapping(bullet, ["context:work:adapters"], "candidate")], sideBySideChanges: [], suggestedAdditionalBullets: [], metricOpportunities: [] };
    try {
      validateResumeAuditJson(audit, { publicMarkdown: markdown, publicArtifactName: "Alex_Morgan_Sample_Resume.md", snapshot: snapshot(), leanEvidenceMap: true, claimFailures });
    } catch (error) { if (error instanceof ZodError) throw error; /* document-level rules are not under test here */ }
    return claimFailures.map((failure) => failure.message).filter((message) => /Names terms/.test(message));
  }

  it("\"45M+\" is supported by a row that says \"over 45M\"", () => {
    expect(resumeTermFailures("Built adapters for 25+ partner APIs, processing 45M+ monthly transactions.")).toEqual([]);
  });

  it("a different figure is still caught", () => {
    expect(resumeTermFailures("Built adapters for 25+ partner APIs, processing 60M+ monthly transactions.")).not.toEqual([]);
  });
});
