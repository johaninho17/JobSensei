import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { JOURNEY_FRAMING_LINE, compactStyleRules, profileInstructionLines } from "../electron/evidence-snapshot";
import { composeCanonicalResume, loadCanonicalResumeBaseline, summaryIsEditable } from "../electron/canonical-resume";
import { jobDescriptionEchoes } from "../electron/application-validation";
import { DEFAULT_PDF_TEXT_SIZE, pdfExportRequestSchema } from "../src/shared/schemas";
import type { CandidateProfile } from "../src/shared/schemas";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

function profile(overrides: { career?: Partial<CandidateProfile["career"]>; truth?: Partial<CandidateProfile["truth"]>; includeSummary?: boolean; antiSlop?: "aggressive" | "standard"; focus?: "career-story" | "technical" } = {}): CandidateProfile {
  return {
    schemaVersion: 1,
    identity: { fullName: "Alex Morgan", artifactPrefix: "Alex_Morgan", email: "alex@example.com", phone: null, location: null, links: [] },
    sources: { baseResumePath: "resumes/Alex_Morgan_Resume.md", secondaryResumePaths: [], linkedinProfilePath: null, structuredContextRoots: [], broadContextRoots: [], denylistPath: null, applicationVoicePath: null },
    career: { employers: [], education: [], transitionSummary: "", preferredRoleFamilies: [], ...overrides.career },
    preferences: {
      resume: { includeSummary: overrides.includeSummary ?? false, totalExperienceBullets: { min: 10, max: 14 }, currentEmployerBullets: { min: 6, max: 8 } },
      coverLetter: {
        storyGuidance: [], voiceGuidance: [], focus: overrides.focus ?? "career-story",
        narrativePillars: { turningPoints: "Moved from analytics into customer-facing work.", workingStyle: "Stays calm and writes things down when systems break.", personalValues: "Honest timelines." },
      },
      voice: { tonePreset: "direct_outcomes", customGuidance: "Keep it plain.", antiSlopStrictness: overrides.antiSlop ?? "aggressive", interactiveQuestions: "on_gaps", narrativeDepth: "journey_first" },
    },
    truth: { factualAuthority: "evidence", boundaries: [], ...overrides.truth },
    updatedAt: new Date().toISOString(),
  } as CandidateProfile;
}

describe("Settings reach Agy", () => {
  it("sends the story and career direction as style rules, and none of the removed voice knobs (#567)", () => {
    const rules = compactStyleRules("", profile({ career: { transitionSummary: "Analyst moving into solutions work." } }));
    expect(rules).toEqual(expect.arrayContaining([
      "My career direction: Analyst moving into solutions work.",
      "My career story: Moved from analytics into customer-facing work.",
      "How I work: Stays calm and writes things down when systems break.",
      "What I value: Honest timelines.",
    ]));
    // The fixture still carries a tone preset and custom guidance, as an older profile would: neither reaches Agy.
    expect(rules.some((rule) => rule.startsWith("Tone & Positioning Style:"))).toBe(false);
    expect(rules.some((rule) => rule.startsWith("Custom Tone Guidance:"))).toBe(false);
  });

  it("frames letters by the candidate's journey unless the letter style is Technical", () => {
    expect(compactStyleRules("", profile())).toContain(JOURNEY_FRAMING_LINE);
    expect(compactStyleRules("", profile({ focus: "technical" }))).not.toContain(JOURNEY_FRAMING_LINE);
  });

  it("sends truth boundaries and confidential names, and always the strict filler ban", () => {
    const strict = profileInstructionLines(profile({ truth: { boundaries: ["Never claim people management."], confidentialNames: ["Northwind"] } }));
    expect(strict.join("\n")).toContain("Never claim people management.");
    expect(strict.join("\n")).toContain("Northwind");
    expect(strict.join("\n")).toContain("Avoid AI filler");
    // An older profile saved with the "standard" filter still gets the strict one.
    expect(profileInstructionLines(profile({ antiSlop: "standard" })).join("\n")).toContain("Avoid AI filler");
  });
});

describe("cover-letter JD echo detection", () => {
  it("flags six or more words copied from the posting, ignoring company and role names", () => {
    const jd = "You will partner with enterprise customers to design scalable data pipelines across cloud platforms.";
    expect(jobDescriptionEchoes("Dear Hiring Manager,\nI want to design scalable data pipelines across cloud platforms for customers.", jd)).toHaveLength(1);
    expect(jobDescriptionEchoes("Dear Hiring Manager,\nI built reporting for a retail client and fixed their broken imports.", jd)).toEqual([]);
  });
});

describe("resume summary support", () => {
  const resume = (withSummary: boolean) => [
    "**Alex Morgan**",
    "alex@example.com | Portland, OR",
    ...(withSummary ? ["", "## Summary", "Analyst who turns messy data into decisions."] : []),
    "", "## Skills", "**Analytics:** SQL, Python",
    "", "## Professional Experience",
    "**Northstar Labs** | Data Analyst | 2022–Present", "- Built weekly revenue dashboards.", "- Cleaned CRM data.",
    "", "## Education", "B.S. Statistics",
  ].join("\n");

  async function baseline(withSummary: boolean) {
    const workspace = await mkdtemp(join(tmpdir(), "sensei-summary-"));
    temps.push(workspace);
    await mkdir(join(workspace, "resumes"), { recursive: true });
    await writeFile(join(workspace, "resumes", "base.md"), resume(withSummary));
    return loadCanonicalResumeBaseline(workspace, "resumes/base.md");
  }
  const draft = { summary: "Analyst who explains data to customers.", skillsLines: ["**Analytics:** SQL, Python"], employers: [{ name: "Northstar Labs", bullets: ["Built weekly revenue dashboards.", "Cleaned CRM data."] }] };

  it("keeps the summary out of the protected header", async () => {
    const parsed = await baseline(true);
    expect(parsed.summaryHeadingLine).toBe("## Summary");
    expect(parsed.originalSummaryLines).toEqual(["Analyst who turns messy data into decisions."]);
    expect(parsed.headerLines.join(" ")).not.toContain("messy data");
  });

  it("uses the tailored summary only when the toggle is on", async () => {
    const parsed = await baseline(true);
    expect(summaryIsEditable(parsed, profile({ includeSummary: true }))).toBe(true);
    expect(composeCanonicalResume(parsed, draft, { includeSummary: true })).toContain("Analyst who explains data to customers.");
    const off = composeCanonicalResume(parsed, draft, { includeSummary: false });
    expect(off).toContain("Analyst who turns messy data into decisions.");
    expect(off).not.toContain("explains data to customers");
  });

  it("ignores a drafted summary when the base resume has none", async () => {
    const parsed = await baseline(false);
    expect(parsed.summaryHeadingLine).toBeUndefined();
    expect(summaryIsEditable(parsed, profile({ includeSummary: true }))).toBe(false);
    const composed = composeCanonicalResume(parsed, draft, { includeSummary: true });
    expect(composed).not.toContain("Summary");
    expect(composed).not.toContain("explains data to customers");
  });
});

describe("PDF export default (ledger R10)", () => {
  it("defaults to 5% larger everywhere", () => {
    expect(DEFAULT_PDF_TEXT_SIZE).toBe("large");
    expect(pdfExportRequestSchema.parse({ relativePath: "jobs/a/resume.md" }).textSize).toBe("large");
  });
});

describe("the recruiter's instructions reach Agy (Recruiter Edition plan Q3, 2026-11-11)", () => {
  it("sends the recruiter's and the candidate's instructions, the candidate's winning, under the evidence rules", () => {
    const withOwn = { ...profile(), preferences: { ...profile().preferences, agyInstructions: ["Lead with their B2B SaaS work."] } } as CandidateProfile;
    const lines = profileInstructionLines(withOwn, true, ["Use US spelling.", "Keep each bullet to one line."]);
    const every = lines.find((line) => line.startsWith("The recruiter's instructions for every candidate"));
    const own = lines.find((line) => line.startsWith("The recruiter's instructions for this candidate"));
    expect(every).toContain("Use US spelling. | Keep each bullet to one line.");
    expect(every).toContain("never against the evidence rules");
    expect(own).toContain("Lead with their B2B SaaS work.");
    expect(own).toContain("win over the instructions for every candidate");
    expect(lines.indexOf(every!)).toBeLessThan(lines.indexOf(own!));
    expect(profileInstructionLines(profile()).some((line) => line.includes("recruiter's instructions"))).toBe(false);
  });

  it("keeps instruction lists small and leaves the journey framing out of the Recruiter Edition", async () => {
    const { agyInstructionsSchema, instructionLines } = await import("../src/shared/schemas");
    expect(instructionLines("- Use US spelling.\n\n• Keep bullets short.\n")).toEqual(["Use US spelling.", "Keep bullets short."]);
    expect(agyInstructionsSchema.safeParse(Array.from({ length: 13 }, (_, i) => `Line ${i}`)).success).toBe(false);
    expect(agyInstructionsSchema.safeParse(["x".repeat(301)]).success).toBe(false);
    const solo = compactStyleRules("", profile());
    expect(solo).toContain(JOURNEY_FRAMING_LINE);
    const previous = process.env.JOBSENSEI_EDITION;
    process.env.JOBSENSEI_EDITION = "recruiter";
    try {
      const recruiter = compactStyleRules("", profile());
      expect(recruiter.some((rule) => /^Tone & Positioning Style|^Narrative Framing|^Custom Tone Guidance/.test(rule))).toBe(false);
    } finally {
      if (previous === undefined) delete process.env.JOBSENSEI_EDITION; else process.env.JOBSENSEI_EDITION = previous;
    }
    // currentEdition() also sets the edition-wide draft rule; put it back for the tests after this one.
    (await import("../electron/edition")).currentEdition();
  });
});
