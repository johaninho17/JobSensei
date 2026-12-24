import type { ApplicationEvidence, ApplicationValidationReport } from "../src/shared/schemas";
import { resumeArtifactStats, validateApplicationArtifact } from "./application-artifacts";
import { featuresFor } from "../src/shared/edition";
import { currentEdition } from "./edition";

const AUDIT_START = "<!-- jobsensei-application-audit:start -->";
const AUDIT_END = "<!-- jobsensei-application-audit:end -->";

type EvaluationAuditInput = {
  resumeName: string;
  resumeMarkdown: string;
  /** Null when this run wrote no letter (src/shared/cover-letter-policy.ts). */
  coverMarkdown: string | null;
  evidence: ApplicationEvidence;
  report: ApplicationValidationReport;
};

function issueLines(issues: ApplicationValidationReport["issues"]): string[] {
  if (!issues.length) return ["- No review findings."];
  const matched = issues.filter((candidate) => candidate.code === "RESUME_KEYWORD_REWORDED");
  return issues.flatMap((candidate) => {
    // The same reason for every matched skill: said once, then one line each (#574).
    if (matched.includes(candidate)) return candidate === matched[0] ? [`- **Warning:** ${candidate.message}`, ...matched.map((match) => `  - ${match.explanation?.sentence}`)] : [];
    const lines = [`- **${candidate.severity === "error" ? "Needs review" : "Warning"}:** ${candidate.message}`];
    if (!candidate.explanation) return lines;
    lines.push(`  - **Sentence:** ${candidate.explanation.sentence ?? "Unavailable"}`);
    lines.push(`  - **Source:** ${candidate.explanation.sources.length
      ? candidate.explanation.sources.map((source) => `\`${source.evidenceId}\` · \`${source.sourcePath}\``).join("; ")
      : "Unavailable"}`);
    return lines;
  });
}

function reviewLabel(report: ApplicationValidationReport): string {
  if (report.issues.some((candidate) => candidate.severity === "error")) return "Needs human review";
  if (report.issues.length) return "Generated with review warnings";
  return "Passed";
}

export function mergeEvaluationAudit(evaluationMarkdown: string, input: EvaluationAuditInput): string {
  const withoutExisting = evaluationMarkdown
    .replace(new RegExp(`${AUDIT_START}[\\s\\S]*?${AUDIT_END}`, "g"), "")
    .trimEnd();
  const resumeStats = resumeArtifactStats(input.resumeMarkdown);
  let coverWords: number | null = null;
  let coverParagraphs: number | null = null;
  try {
    if (!input.coverMarkdown) throw new Error("no letter");
    const coverStats = validateApplicationArtifact(input.coverMarkdown, "cover-letter");
    coverWords = coverStats.wordCount;
    coverParagraphs = coverStats.paragraphCount;
  } catch {
    // The validation report below retains the detailed content finding.
  }
  const resumeIssues = input.report.issues.filter((candidate) =>
    candidate.artifact === input.resumeName || candidate.code.startsWith("RESUME_"));
  const coverIssues = input.report.issues.filter((candidate) =>
    candidate.artifact === "cover_letter.md" || candidate.code.startsWith("COVER_"));
  const generalIssues = input.report.issues.filter((candidate) =>
    !resumeIssues.includes(candidate) && !coverIssues.includes(candidate));
  const resumeEvidenceIds = new Set(input.evidence.resume.claimMappings.flatMap((mapping) => mapping.evidenceIds));
  const coverEvidenceIds = new Set((input.evidence.coverLetter?.claimMappings ?? []).flatMap((mapping) => mapping.evidenceIds));
  const excluded = input.evidence.excludedClaims.length
    ? input.evidence.excludedClaims.map((claim) => `- ${claim}`)
    : ["- None recorded."];

  const audit = [
    AUDIT_START,
    "## Resume Audit",
    `- **Artifact:** \`${input.resumeName}\``,
    `- **Review status:** ${resumeIssues.length ? "Review findings recorded" : "Passed"}`,
    `- **Experience bullets:** ${resumeStats.bulletCount}`,
    `- **Current-employer bullets:** ${resumeStats.currentEmployerBulletCount}`,
    `- **Experience words:** ${resumeStats.experienceWordCount}`,
    `- **Average bullet length:** ${resumeStats.averageExperienceBulletWords?.toFixed(1) ?? "Unavailable"} words`,
    `- **Mapped public claims:** ${input.evidence.resume.claimMappings.length}`,
    `- **Evidence references:** ${resumeEvidenceIds.size}`,
    "",
    "### Resume Findings",
    ...issueLines(resumeIssues),
    "",
    ...(input.report.keywordNotes.length ? ["### The Posting's Keywords", ...input.report.keywordNotes.map((line) => `- ${line}`), ""] : []),
    ...(input.report.putBack.length ? ["### Put Back by the App", ...input.report.putBack.map((line) => `- ${line}`), ""] : []),
    ...(input.evidence.coverLetter ? [
      "## Cover Letter Audit",
      "- **Artifact:** `cover_letter.md`",
      `- **Review status:** ${coverIssues.length ? "Review findings recorded" : "Passed"}`,
      `- **Word count:** ${coverWords ?? "Unavailable"}`,
      `- **Body paragraphs:** ${coverParagraphs ?? "Unavailable"}`,
      `- **Mapped public claims:** ${input.evidence.coverLetter!.claimMappings.length}`,
      `- **Evidence references:** ${coverEvidenceIds.size}`,
      `- **Career-arc stages:** ${input.evidence.coverLetter!.careerArc.length}`,
      "",
      "### Career Arc",
      ...input.evidence.coverLetter!.careerArc.map((stage) => `- **${stage.timeline}:** ${stage.stage}`),
      "",
      "### Cover Letter Findings",
      ...issueLines(coverIssues),
      "",
    ] : !featuresFor(currentEdition()).coverLetters ? [] : [
      "## Cover Letter Audit",
      `- **Not written:** ${input.report.coverLetterSkipped ?? "No cover letter for this run."}`,
      "",
    ]),
    "## Overall Application Review",
    `- **Status:** ${reviewLabel(input.report)}`,
    `- **Run:** \`${input.report.runId ?? "Unavailable"}\``,
    `- **Snapshot:** \`${input.report.snapshotId ?? "Unavailable"}\``,
    "",
    "### General Findings",
    ...issueLines(generalIssues),
    "",
    "### Excluded Claims",
    ...excluded,
    AUDIT_END,
  ].join("\n");

  return `${withoutExisting}\n\n${audit}\n`;
}
