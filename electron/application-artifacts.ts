import { denylistHits } from "../src/shared/denylist";
import { FILE_PREFIX } from "../src/shared/file-prefix";
import { basename } from "node:path";
import { experienceBulletLines } from "./resume-heading";
import { SKILLS_LABEL } from "./skills-line";
import { resumeSections } from "./resume-sections";
import { baseText, namesTerm, rewordedSkill, singularNames, spelledOutIn, usableRows } from "./keyword-check";
import {
  coverLetterAuditJsonSchema,
  resumeAuditJsonSchema,
  type CoverLetterAuditJson,
  type EvidenceSnapshot,
  type PostingKeyword,
  type ResumeFootprint,
  type ResumeAuditJson,
  type ValidationIssueExplanation,
} from "../src/shared/schemas";

export type ApplicationArtifactType = "resume" | "cover-letter" | "submission-checklist";

export interface ArtifactValidation {
  artifactType: ApplicationArtifactType;
  wordCount: number;
  paragraphCount: number | null;
  bulletCount: number | null;
  currentEmployerBulletCount: number | null;
  experienceBulletChanges: number | null;
  skillChanges: number | null;
}

export interface ArtifactValidationOptions {
  baselineMarkdown?: string | null;
  jobMatchMarkdown?: string | null;
  requireResumeRelevance?: boolean;
  baseResumePath?: string | null;
  selectedStructuredPaths?: string[];
  selectedBroadPaths?: string[];
  changePlanMarkdown?: string | null;
  resumeFootprint?: ResumeFootprint | null;
  /** The base resume has a summary section, so the draft keeps one. */
  baseHasSummary?: boolean;
  /** False when the candidate has no education to list (#610), so the draft has no Education section either. */
  baseHasEducation?: boolean;
  /** The candidate's hard word limit for the letter (coverLetterBrief.hardWordMax). */
  letterHardWordMax?: number | null;
}

export class ClaimValidationError extends Error {
  constructor(
    message: string,
    public readonly explanation: NonNullable<ValidationIssueExplanation>,
  ) {
    super(message);
    this.name = "ClaimValidationError";
  }
}

export interface MachineAuditValidationOptions {
  publicMarkdown: string;
  publicArtifactName: string;
  snapshot: EvidenceSnapshot;
  currentManifestHash?: string;
  requireAuditSchemaVersion?: 2;
  applicationRunId?: string;
  leanEvidenceMap?: boolean;
  /** When set, line-level claim failures are collected here instead of stopping at the first one. */
  claimFailures?: ClaimFailure[];
  /** The posting's keywords Agy listed, checked (#574). */
  keywords?: PostingKeyword[];
  /** The candidate's base cover letter (#383, #395): its sentences, copied unchanged, are their own approved wording. */
  baseLetter?: string[];
}

export type TruthKind = "tool" | "number" | "title" | "lead" | "wording";
export interface ClaimFailure {
  message: string;
  explanation: NonNullable<ValidationIssueExplanation>;
  /** What a truth warning is about; `shownToPerson` (src/shared/check-wording.ts) decides by it who sees the warning. */
  kind?: TruthKind;
}

type ClaimLine = { publicText: string; claimType: string; evidenceIds: string[] };

/** Runs one line's checks; with a collector, records the failure with its cited rows and moves on. */
function checkLine(options: MachineAuditValidationOptions, line: ClaimLine, check: () => void): void {
  if (!options.claimFailures) return check();
  try {
    check();
  } catch (error) {
    options.claimFailures.push({
      message: error instanceof Error ? error.message : String(error),
      explanation: error instanceof ClaimValidationError ? error.explanation : claimExplanation(line.publicText, line.claimType, line.evidenceIds, options.snapshot),
    });
  }
}

const INTERNAL_SECTION = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:provenance|tailoring audit|timeline audit|excluded(?:[_\s-]+or[_\s-]+uncertain)? claims?|source hashes?|evidence ids?|generated\s*-\s*awaiting review)\b/i;
const SUMMARY_SECTION = /(?:^|\n)\s*#{1,6}\s+(?:professional\s+)?summary\b/i;
const RESUME_NAME = new RegExp(`^${FILE_PREFIX}_[A-Za-z0-9][A-Za-z0-9_-]*_Resume\\.md$`, "u");
const COVER_NAME = "cover_letter.md";
const CHECKLIST_NAME = "submission_checklist.md";

// Defaults only: each candidate's letter length comes from their settings through coverLetterBrief
// (buildCoverLetterBrief owns letter shape); the checks read the brief's hardWordMax when there is one.
export const MAX_COVER_LETTER_WORDS = 330;
export const MIN_COVER_LETTER_PARAGRAPHS = 3;
export const MAX_COVER_LETTER_PARAGRAPHS = 5;
export const MAX_COVER_LETTER_SENTENCES_PER_PARAGRAPH = 3;

export function requiredExperienceBulletChanges(jobMatchMarkdown: string | null | undefined): number {
  return supportedRequirementCount(jobMatchMarkdown) >= 3 ? 3 : 2;
}

export function classifyApplicationArtifact(path: string): ApplicationArtifactType {
  const name = basename(path);
  if (RESUME_NAME.test(name)) return "resume";
  if (name === COVER_NAME) return "cover-letter";
  if (name === CHECKLIST_NAME) return "submission-checklist";
  throw new Error("Only the public resume, cover letter, and submission checklist can be exported.");
}

export function validateApplicationArtifact(markdown: string, artifactType: ApplicationArtifactType, options: ArtifactValidationOptions = {}): ArtifactValidation {
  if (INTERNAL_SECTION.test(markdown)) throw new Error("Submission files cannot contain provenance, audits, evidence metadata, warnings, or generation status.");
  const wordCount = countWords(markdown);

  if (artifactType === "resume") {
    if (!options.baseHasSummary && SUMMARY_SECTION.test(markdown)) throw new Error("The resume cannot add a summary section because the canonical resume has none.");
    validateResumeStructure(markdown, options.baselineMarkdown, options.baseHasEducation);
    // How many bullets is right depends on the base resume (ledger R3): RESUME_BULLET_PLAN_MISMATCH judges that (#591).
    const { bulletCount, currentEmployerBulletCount } = resumeArtifactStats(markdown);
    const experienceBulletChanges = options.baselineMarkdown ? countExperienceBulletChanges(options.baselineMarkdown, markdown) : null;
    const skillChanges = options.baselineMarkdown ? countSkillChanges(options.baselineMarkdown, markdown) : null;
    if (options.requireResumeRelevance && options.baselineMarkdown && hasSupportedJobEvidence(options.jobMatchMarkdown)) {
      if (!options.changePlanMarkdown) throw new Error("The private resume_change_plan.md must exist before resume validation.");
      const requiredChanges = requiredExperienceBulletChanges(options.jobMatchMarkdown);
      if ((experienceBulletChanges ?? 0) < requiredChanges) throw new Error(`The tailored resume did not make at least ${requiredChanges} substantive experience-bullet changes for this supported job match.`);
      if ((skillChanges ?? 0) < 1) throw new Error("The tailored resume did not update the skills section to surface supported job keywords.");
    }
    return { artifactType, wordCount, paragraphCount: null, bulletCount, currentEmployerBulletCount, experienceBulletChanges, skillChanges };
  }

  if (artifactType === "cover-letter") {
    const hardMax = options.letterHardWordMax ?? MAX_COVER_LETTER_WORDS;
    if (wordCount > hardMax) throw new Error(`The cover letter has ${wordCount} words; the hard limit is ${hardMax}.`);
    const paragraphs = coverLetterBodyParagraphs(markdown);
    return { artifactType, wordCount, paragraphCount: paragraphs.length, bulletCount: null, currentEmployerBulletCount: null, experienceBulletChanges: null, skillChanges: null };
  }

  return { artifactType, wordCount, paragraphCount: null, bulletCount: null, currentEmployerBulletCount: null, experienceBulletChanges: null, skillChanges: null };
}

export function validateResumeAuditJson(input: unknown, options: MachineAuditValidationOptions): ResumeAuditJson {
  const audit = resumeAuditJsonSchema.parse(input);
  if (options.requireAuditSchemaVersion && audit.schemaVersion !== options.requireAuditSchemaVersion) {
    throw new Error(`The resume audit must use schemaVersion ${options.requireAuditSchemaVersion} for a pinned application run.`);
  }
  validateMachineAudit(audit, options);
  const publicBullets = experienceBulletLines(options.publicMarkdown).all.map(normalizeResumeText);
  const publicSkills = skillSectionLines(options.publicMarkdown).map(normalizeResumeText);
  for (const mapping of audit.claimMappings) {
    // Uncited lines (non-factual) get their own message in validateClaimMapping.
    if (mapping.claimType === "candidate" || mapping.claimType === "baseline" || mapping.claimType === "non-factual") continue;
    checkLine(options, mapping, () => {
      throw new Error("Every resume claim mapping must be classified as candidate evidence or as unchanged base-resume text.");
    });
  }
  const mappedClaims = new Set(audit.claimMappings.map((mapping) => normalizeResumeText(mapping.publicText)));
  for (const claim of [...publicBullets, ...publicSkills]) {
    checkLine(options, { publicText: claim, claimType: "unmapped", evidenceIds: [] }, () => {
      if (!mappedClaims.has(claim)) throw new Error(`Every public experience bullet and skills line must have an exact JSON evidence mapping: ${claim}`);
    });
  }
  validateResumeEmployerAttribution(audit, options);
  if (!options.leanEvidenceMap) {
    const substantiveChanges = audit.sideBySideChanges.filter((change) => lexicalSimilarity(change.originalText, change.tailoredText) <= 0.9);
    if (substantiveChanges.filter((change) => !/^skills?$/i.test(change.employer)).length < 2) {
      throw new Error("The JSON audit must contain at least two substantive side-by-side experience changes.");
    }
    if (!substantiveChanges.some((change) => /^skills?$/i.test(change.employer))) {
      throw new Error("The JSON audit must contain a substantive skills-section change.");
    }
    for (const change of audit.sideBySideChanges) {
      if (!normalizeResumeText(options.publicMarkdown).includes(normalizeResumeText(change.tailoredText))) {
        throw new Error("Every side-by-side tailored bullet must appear in the public resume.");
      }
      if (change.originalText && lexicalSimilarity(change.originalText, change.tailoredText) > 0.9) {
        throw new Error("A side-by-side change is only a synonym, punctuation, or keyword-level rewrite.");
      }
    }
  }
  for (const suggestion of audit.suggestedAdditionalBullets) {
    if (normalizeResumeText(options.publicMarkdown).includes(normalizeResumeText(suggestion.text))) {
      throw new Error("Suggested additional bullets must remain outside the public resume.");
    }
  }
  for (const opportunity of audit.metricOpportunities) {
    validateMappedEvidence(opportunity.evidenceIds, [], options.snapshot, "candidate", opportunity.proposedOutcome);
    if (normalizeResumeText(options.publicMarkdown).includes(normalizeResumeText(opportunity.proposedOutcome))) {
      throw new Error("Private metric opportunities must remain outside the public resume.");
    }
  }
  if (audit.schemaVersion === 2) {
    for (const change of audit.sideBySideChanges) {
      const scores = change.priorityScores!;
      const expected = scores.jdRelevance * 0.4
        + scores.evidenceStrength * 0.25
        + scores.recency * 0.2
        + scores.roleRepresentation * 0.15;
      if (Math.abs(scores.weightedTotal - expected) > 0.02) {
        throw new Error("Resume priority scores must use the 40/25/20/15 weighting contract.");
      }
    }
  }
  validateCurrentEmployerRecency(audit, options);
  return audit;
}

export function validateCoverLetterAuditJson(input: unknown, options: MachineAuditValidationOptions): CoverLetterAuditJson {
  const audit = coverLetterAuditJsonSchema.parse(input);
  if (options.requireAuditSchemaVersion && audit.schemaVersion !== options.requireAuditSchemaVersion) {
    throw new Error(`The cover-letter audit must use schemaVersion ${options.requireAuditSchemaVersion} for a pinned application run.`);
  }
  validateMachineAudit(audit, options);
  const mappedClaims = new Set(audit.claimMappings.map((mapping) => normalizeResumeText(mapping.publicText)));
  for (const sentence of coverLetterBodyParagraphs(options.publicMarkdown).flatMap(splitSentences).map(normalizeResumeText)) {
    checkLine(options, { publicText: sentence, claimType: "unmapped", evidenceIds: [] }, () => {
      if (!mappedClaims.has(sentence)) throw new Error(`Every cover-letter body sentence must be classified in the JSON audit: ${sentence}`);
    });
  }
  const timelines = new Set(audit.careerArc.map((stage) => stage.timeline));
  // Kept base-letter sentences tell the candidate's earlier path in their own words, with no evidence ID (#400).
  if (options.baseLetter?.length && audit.claimMappings.some((mapping) => mapping.claimType === "baseline")) timelines.add("prior");
  if (!timelines.has("prior") || (!timelines.has("transition") && !timelines.has("current"))) {
    throw new Error("The cover-letter JSON audit must connect prior work to a documented transition or current stage.");
  }
  const arcEvidence = new Set(audit.careerArc.flatMap((stage) => stage.evidenceIds));
  if (arcEvidence.size < 2) throw new Error("The cover-letter career arc must use at least two distinct evidence rows.");
  const usedArcEvidence = new Set<string>();
  const usedArcClaims = new Set<string>();
  for (const stage of audit.careerArc) {
    if (stage.evidenceIds.some((id) => usedArcEvidence.has(id))) throw new Error("Each cover-letter career stage must use distinct evidence.");
    stage.evidenceIds.forEach((id) => usedArcEvidence.add(id));
    validateMappedEvidence(stage.evidenceIds, [], options.snapshot, "candidate");
    const matchingClaim = audit.claimMappings.find((mapping) => (mapping.claimType === "candidate" || mapping.claimType === "framed") && mapping.timeline === stage.timeline && stage.evidenceIds.some((id) => mapping.evidenceIds.includes(id)));
    if (!matchingClaim) throw new Error("Every career-arc stage must map to a public candidate sentence with the same timeline.");
    const normalizedClaim = normalizeResumeText(matchingClaim.publicText);
    if (usedArcClaims.has(normalizedClaim)) throw new Error("Each cover-letter career stage must map to a distinct public sentence.");
    usedArcClaims.add(normalizedClaim);
    validateArcStageSupport(stage.stage, matchingClaim.publicText, stage.evidenceIds, options.snapshot);
    validateTimelineSupport(stage.timeline, stage.evidenceIds, options.snapshot, matchingClaim.publicText);
  }
  return audit;
}

function validateTimelineSupport(timeline: "current" | "prior" | "transition", evidenceIds: string[], snapshot: EvidenceSnapshot, publicText: string): void {
  if (timeline === "current") validateCurrentEvidence(evidenceIds, snapshot, publicText);
}

function usesContinuingTense(value: string): boolean {
  return /\bcurrently\b|\brecently,?\s+I\s+have\b|\bI\s+(?:specialize|focus|partner|lead|manage|investigate|design|build|maintain|support|translate|work)\b/i.test(stripMarkdown(value));
}

function validateCurrentEvidence(evidenceIds: string[], snapshot: EvidenceSnapshot, publicText: string): void {
  const rows = evidenceIds.map((id) => snapshot.evidenceRows.find((row) => row.evidenceId === id)).filter((row): row is EvidenceSnapshot["evidenceRows"][number] => Boolean(row));
  if (!rows.some((row) => row.isOngoing && row.recencyBand === "current")) {
    throw new ClaimValidationError("A current responsibility requires explicitly ongoing evidence; a completed current-year activity is only recent.", claimExplanation(publicText, "candidate", evidenceIds, snapshot));
  }
}

function validateMachineAudit(
  audit: ResumeAuditJson | CoverLetterAuditJson,
  options: MachineAuditValidationOptions,
): void {
  if (audit.validationStatus !== "passed") throw new Error("The JSON audit must pass before an artifact is marked ready.");
  if (options.applicationRunId && audit.applicationRunId !== options.applicationRunId) throw new Error("The JSON audit references a different application run.");
  if (audit.publicArtifact !== options.publicArtifactName) throw new Error("The JSON audit identifies a different public artifact.");
  if (audit.evidenceSnapshotId !== options.snapshot.snapshotId) throw new Error("The JSON audit references a stale evidence snapshot.");
  if (audit.manifestHash !== options.snapshot.manifestHash) throw new Error("The JSON audit manifest hash does not match its evidence snapshot.");
  if (options.currentManifestHash && audit.manifestHash !== options.currentManifestHash) throw new Error("The active context manifest changed after evidence collection.");
  if (audit.baseResumePath !== options.snapshot.baseResumePath) throw new Error("The JSON audit does not identify the configured canonical base resume.");
  checkLine(options, { publicText: options.publicArtifactName, claimType: "denylist", evidenceIds: [] }, () => enforceDenylist(options.publicMarkdown, options.snapshot));
  for (const mapping of audit.claimMappings) {
    checkLine(options, mapping, () => validateClaimMapping(mapping, audit.artifactType, options));
  }
}

function validateClaimMapping(mapping: ResumeAuditJson["claimMappings"][number], artifactType: string, options: MachineAuditValidationOptions): void {
  if (!normalizeResumeText(options.publicMarkdown).includes(normalizeResumeText(mapping.publicText))) {
    throw new Error("A JSON claim mapping does not match text in the public artifact.");
  }
  if (mapping.claimType === "baseline") {
    validateBaselineClaim(mapping, artifactType, options.snapshot, options.baseLetter);
    return;
  }
  const isSkillsLine = /^languages\s*:/i.test(stripMarkdown(mapping.publicText).replace(/\s+:/, ":"))
    || skillSectionLines(options.publicMarkdown).some((line) => normalizeResumeText(line) === normalizeResumeText(mapping.publicText));
  if (artifactType === "resume" && isSkillsLine) {
    if (mapping.evidenceIds.length) validateMappedEvidence(mapping.evidenceIds, mapping.sourcePaths, options.snapshot, "candidate", mapping.publicText);
    validateSkillTerms(mapping.publicText, mapping.evidenceIds, options.snapshot, options.keywords);
    return;
  }
  if (mapping.claimType === "non-factual") {
    if (artifactType === "resume") throw new Error("This line differs from the base resume but cites no evidence row.");
    if (mapping.evidenceIds.length || mapping.sourcePaths.length) throw new Error("Non-factual text cannot cite career evidence.");
    if (!personalSentence(mapping.publicText)) {
      throw new Error("Only a clearly personal application, motivation, or closing sentence may be classified as non-factual: it speaks in the first person (or thanks the reader) and states no number.");
    }
    return;
  }
  // Letters written before the framed type existed recorded their story sentences as candidate claims.
  const claimType = mapping.claimType === "framed" || (artifactType === "cover-letter" && mapping.claimType === "candidate") ? "framed" : mapping.claimType;
  const evidenceType = claimType === "employer" ? "employer" : "candidate";
  if (mapping.evidenceIds.length === 0 || mapping.sourcePaths.length === 0) throw new Error("Every factual claim needs evidence IDs and source paths.");
  validateMappedEvidence(mapping.evidenceIds, mapping.sourcePaths, options.snapshot, evidenceType, mapping.publicText);
  if (artifactType === "cover-letter") {
    if (claimType === "employer" && candidateSignal(mapping.publicText, options.snapshot)) {
      throw new ClaimValidationError("A sentence about the candidate cannot be classified as an employer claim.", claimExplanation(mapping.publicText, claimType, mapping.evidenceIds, options.snapshot));
    }
    if (claimType === "framed" && !candidateSignal(mapping.publicText, options.snapshot, { teamVoice: true })) {
      throw new Error("A candidate claim must identify the candidate or a documented career stage.");
    }
  }
  if (claimType === "employer") {
    validateSemanticSupport(mapping.publicText, mapping.evidenceIds, options.snapshot);
    return;
  }
  if (artifactType === "resume") validateWorkTools(mapping.publicText, options.snapshot, options.keywords);
  validateNumbersAndTerms(mapping.publicText, mapping.evidenceIds, options.snapshot, claimType, options.keywords);
  validateOwnership(mapping.publicText, mapping.evidenceIds, options.snapshot);
  if (mapping.timeline === "current") validateCurrentEvidence(mapping.evidenceIds, options.snapshot, mapping.publicText);
  if (artifactType === "cover-letter" && usesContinuingTense(mapping.publicText)) validateCurrentEvidence(mapping.evidenceIds, options.snapshot, mapping.publicText);
}

function validateMappedEvidence(evidenceIds: string[], sourcePaths: string[], snapshot: EvidenceSnapshot, claimType: "candidate" | "employer", publicText = ""): void {
  const rows = evidenceIds.map((id) => {
    const row = snapshot.evidenceRows.find((candidate) => candidate.evidenceId === id);
    if (!row) throw new Error(`The audit references evidence outside the active snapshot: ${id}.`);
    return row;
  });
  const jobDescriptionPath = snapshot.sourceFiles.find((source) => source.path === `jobs/${snapshot.jobId}/original_jd.md` || source.path === `jobs/${snapshot.jobId}/original_jd.txt`)?.path ?? `jobs/${snapshot.jobId}/original_jd.md`;
  const selected = new Set([
    ...snapshot.selectedStructuredPaths,
    ...snapshot.selectedBroadPaths,
    ...snapshot.selectedJobFiles,
    jobDescriptionPath,
    // The candidate's own resumes and LinkedIn: base-resume rows (ledger T8) and, in the Recruiter Edition, line rows.
    ...snapshot.sourceFiles.filter((source) => source.sourceRole === "base-resume" || source.sourceRole === "secondary-resume" || source.sourceRole === "linkedin").map((source) => source.path),
    ...(snapshot.baseResumePath ? [snapshot.baseResumePath] : []),
  ]);
  for (const row of rows) {
    if (!selected.has(row.sourcePath)) throw new Error(`The audit references an unselected evidence path: ${row.sourcePath}.`);
    if (row.eligibility === "blocked") throw new Error(`The audit references blocked evidence: ${row.evidenceId}.`);
    const isJobDescription = row.evidenceId === `job:${snapshot.jobId}:original-jd`;
    if (claimType === "candidate" && isJobDescription) throw new Error("A job description cannot support candidate experience.");
    if (claimType === "employer" && !isJobDescription) throw new Error("Employer-specific claims must cite the supplied job description.");
    if (claimType === "candidate" && snapshot.applicationRouting && !snapshot.applicationRouting.selectedEvidenceIds.includes(row.evidenceId)) {
      throw new Error(`The claim references evidence outside the job-scoped application context: ${row.evidenceId}.`);
    }
  }
  for (const path of sourcePaths) {
    if (!rows.some((row) => row.sourcePath === path)) throw new Error(`The claim source path is not backed by its evidence IDs: ${path}.`);
  }
  const needsCorroboration = rows.some((row) => row.eligibility === "corroboration-required");
  if (needsCorroboration) {
    const eligibleFamilies = new Set(rows.filter((row) => row.eligibility === "eligible").map((row) => row.sourceFamily ?? row.sourcePath));
    const corroborationFamilies = new Set(rows.map((row) => row.sourceFamily ?? row.sourcePath));
    if (eligibleFamilies.size === 0 || corroborationFamilies.size < 2) {
      const claim = publicText ? ` for \`${stripMarkdown(publicText)}\`` : "";
      throw new Error(`Corroboration-required evidence${claim} needs one eligible row and at least two distinct source families; received IDs: ${evidenceIds.join(", ") || "none"}.`);
    }
  }
  if (claimType === "candidate") {
    const currentEmployer = snapshot.canonicalResume?.employers[0]?.name;
    const linkedinOnlyCurrentEmployer = Boolean(currentEmployer) && rows.length > 0 && rows.every((row) =>
      row.sourceFamily === "linkedin-profile" && normalizedEmployer(row.employer ?? "") === normalizedEmployer(currentEmployer!));
    if (linkedinOnlyCurrentEmployer) {
      throw new ClaimValidationError(
        "A current-employer claim cannot rely only on LinkedIn when selected structured project evidence is available.",
        claimExplanation(publicText, claimType, evidenceIds, snapshot),
      );
    }
  }
}

function validateResumeEmployerAttribution(audit: ResumeAuditJson, options: MachineAuditValidationOptions): void {
  if (!options.snapshot.applicationRouting) return;
  const employers = options.snapshot.canonicalResume?.employers.map((employer) => employer.name) ?? [];
  for (const employer of employers) {
    const bullets = new Set(employerBullets(options.publicMarkdown, employer).map(normalizeResumeText));
    for (const mapping of audit.claimMappings.filter((candidate) => bullets.has(normalizeResumeText(candidate.publicText)))) {
      checkLine(options, mapping, () => {
        if (mapping.claimType === "baseline") {
          const original = options.snapshot.canonicalResume?.employers.find((candidate) => normalizedEmployer(candidate.name) === normalizedEmployer(employer));
          if (!original?.originalBullets.some((bullet) => normalizeResumeText(bullet) === normalizeResumeText(mapping.publicText))) {
            throw new Error(`An unchanged base-resume bullet under ${employer} must come from that employer's base-resume bullets.`);
          }
          return;
        }
        const evidenceEmployers = new Set(mapping.evidenceIds.flatMap((id) => {
          const evidenceEmployer = options.snapshot.evidenceRows.find((row) => row.evidenceId === id)?.employer;
          return evidenceEmployer ? [evidenceEmployer] : [];
        }));
        const conflicting = [...evidenceEmployers].filter((evidenceEmployer) => normalizedEmployer(evidenceEmployer) !== normalizedEmployer(employer));
        if (conflicting.length) {
          throw new ClaimValidationError(
            `A ${employer} bullet cites evidence assigned to ${conflicting.join(", ")}.`,
            claimExplanation(mapping.publicText, "candidate", mapping.evidenceIds, options.snapshot),
          );
        }
        if (evidenceEmployers.size === 0) {
          throw new ClaimValidationError(
            `A ${employer} bullet needs evidence assigned to that employer rather than career-wide or unscoped evidence.`,
            claimExplanation(mapping.publicText, "candidate", mapping.evidenceIds, options.snapshot),
          );
        }
      });
    }
  }
}

/**
 * Unchanged base-resume text is the candidate's own approved claim. It carries no
 * context evidence ID (none may be invented for it); it must match the base resume
 * exactly and may only appear in the resume.
 */
function validateBaselineClaim(mapping: { publicText: string; evidenceIds: string[]; sourcePaths: string[] }, artifactType: string, snapshot: EvidenceSnapshot, baseLetter: string[] = []): void {
  if (artifactType === "cover-letter") {
    // A sentence copied unchanged from the candidate's base cover letter (#395).
    if (mapping.evidenceIds.length) throw new Error("Unchanged base-letter text must not cite context evidence IDs.");
    const letterSentences = baseLetter.flatMap(splitSentences).map(normalizeResumeText);
    if (!letterSentences.includes(normalizeResumeText(mapping.publicText))) throw new Error("A sentence marked as unchanged base-letter text does not match the base cover letter.");
    return;
  }
  if (artifactType !== "resume") throw new Error("Unchanged base-resume text can only appear in the resume.");
  if (mapping.evidenceIds.length) throw new Error("Unchanged base-resume text must not cite context evidence IDs.");
  const baselineLines = [
    ...(snapshot.canonicalResume?.employers.flatMap((employer) => employer.originalBullets) ?? []),
    ...(snapshot.canonicalResume?.originalSkillsLines ?? []),
  ].map(normalizeResumeText);
  if (!baselineLines.includes(normalizeResumeText(mapping.publicText))) {
    throw new Error("A claim marked as unchanged base-resume text does not match the base resume.");
  }
  if (mapping.sourcePaths.some((path) => path !== snapshot.baseResumePath)) {
    throw new Error("Unchanged base-resume text may only cite the configured base resume.");
  }
}

function normalizedEmployer(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "").replace(/inc$/, "");
}

function validateCurrentEmployerRecency(audit: ResumeAuditJson, options: MachineAuditValidationOptions): void {
  const { total: currentBulletCount, recent: recentCount } = currentEmployerRecencyStats(options.publicMarkdown, audit, options.snapshot);
  if (currentBulletCount === 0) return;
  const requiredRecent = Math.ceil(currentBulletCount * 2 / 3);
  if (recentCount < requiredRecent) {
    throw new Error(`The current-employer section has ${recentCount} current/recent evidence-backed bullets; ${requiredRecent} are required for ${currentBulletCount} bullets.`);
  }
}

// Descriptor words that carry no fact on their own ("Technical Documentation", "Data Pipelines").
const GENERIC_TERM_WORDS = new Set([
  "and", "of", "the", "for", "with", "to", "in", "on", "&", "advanced", "analysis", "application", "architecture", "best", "client",
  "collaboration", "communication", "cross-functional", "customer", "delivery", "design", "development", "documentation", "engineering",
  "framework", "implementation", "integration", "management", "modern", "operation", "planning", "platform", "practice", "process",
  "solution", "stakeholder", "strategy", "support", "system", "team", "technical", "technology", "tool", "workflow",
  // Activity words: the fact is the thing worked on ("SQL Queries", "Bug Verification"), not the activity.
  "automation", "configuration", "container", "containerization", "debugging", "deployment", "diagnostic", "escalation", "investigation", "modeling",
  "monitoring", "multi", "optimization", "query", "reporting", "reproduction", "resolution", "review", "scripting", "testing",
  "troubleshooting", "verification",
]);

export function termTokens(value: string): string[] {
  return normalizeResumeText(singularNames(value)).split(/[^a-z0-9+#.-]+/)
    .map((token) => token.replace(/^[.-]+|[.-]+$/g, ""))
    .filter(Boolean)
    .map((token) => /(?:ss|sh|ch|x)es$/.test(token) ? token.slice(0, -2) : token.length > 3 && /[^su]s$/.test(token) && !/(?:ysis|asis|esis|osis|axis)$/.test(token) ? token.slice(0, -1) : token)
    .map((token) => token === "restful" ? "rest" : token);
}

/** What a line may name: its cited rows, the base resume (ledger T5), the candidate's employers, and the target company. */
function groundingVocabulary(evidenceIds: string[], snapshot: EvidenceSnapshot, keywords: PostingKeyword[] = []): { text: string; tokens: Set<string> } {
  const rows = evidenceIds.flatMap((id) => snapshot.evidenceRows.filter((row) => row.evidenceId === id && row.evidenceId !== `job:${snapshot.jobId}:original-jd`));
  const jd = snapshot.evidenceRows.find((row) => row.evidenceId === `job:${snapshot.jobId}:original-jd`)?.claim ?? "";
  const company = /\*\*Company:\*\*\s*([^\n]+)/i.exec(jd)?.[1] ?? /^#\s+.+?\s+-\s+([^\n]+)/m.exec(jd)?.[1] ?? "";
  const text = [
    ...rows.map((row) => `${row.claim} ${row.scope} ${row.project} ${row.employer ?? ""}`),
    ...spelledOutIn(rows, keywords),
    ...(snapshot.canonicalResume?.originalSkillsLines ?? []),
    ...(snapshot.canonicalResume?.employers.flatMap((employer) => [employer.name, ...employer.originalBullets]) ?? []),
    company,
  ].join(" \n ");
  const expanded = text.replace(/[-/]/g, " ");
  // A short name inside a product's name is shown by it: GitHub shows Git, PostgreSQL shows SQL.
  const inNames = termTokens((text.match(/\w*[a-z][A-Z]\w*/g) ?? []).join(" ").replace(/([a-z])(?=[A-Z])/g, "$1 ")).filter((token) => token.length <= 3);
  return { text: ` ${normalizeResumeText(text)} `, tokens: new Set([...termTokens(text), ...termTokens(expanded), ...inNames]) };
}

function termSupported(term: string, vocabulary: { text: string; tokens: Set<string> }): boolean {
  // "45M+" and "over 45M" say the same thing: a plus after a number is wording, not a different figure.
  if (/\d[A-Za-z]*\+$/.test(term)) return termSupported(term.slice(0, -1), vocabulary);
  const normalized = normalizeResumeText(term);
  // A short term is matched as a word below: "AP" is not in "apply".
  if (normalized.length > 3 && vocabulary.text.includes(normalized)) return true;
  const words = termTokens(term.replace(/[-/]/g, " ")).filter((token) => !GENERIC_TERM_WORDS.has(token));
  return words.every((word) => vocabulary.tokens.has(word));
}

/**
 * Each skill as its spellings: "Google Agent Development Kit (ADK)" is supported by either form. Only one word in
 * brackets is a spelling: a longer name can be an employer's, which every row carries ("CCRN (Cedar Valley Hospital)").
 */
function skillTerms(line: string): string[][] {
  const body = stripMarkdown(line).replace(/^[^:]{1,60}:\s*/, "")
    // The mark on a skill that was only studied (electron/resume-guards.ts) is no skill of its own.
    .replace(/\s*\(studied\)|,\s*studied(?=\))/gi, "")
    .replace(/([^,;|(]+?)\s*\(([A-Z][A-Za-z0-9.+#-]*)\)/g, "$1 \u0000 $2")
    .replace(/\(([^)]*)\)/g, ", $1");
  return body
    .split(/\s*[,;|]\s*/)
    .map((term) => term.split("\u0000").map((form) => form.replace(/^(?:and|&)\s+/i, "").replace(/[.\s]+$/, "").trim()).filter((form) => form.length > 1))
    .filter((forms) => forms.length > 0);
}

/**
 * Tool-shaped words (acronyms, CamelCase, letters with digits) anywhere, plus plain capitalized
 * words the job description uses: borrowing the posting's names is the invention risk, while
 * ordinary title case ("Customer Success") is not.
 */
export function namedTerms(publicText: string, jobDescription: string): string[] {
  const posting = ` ${normalizeResumeText(jobDescription).replace(/[^a-z0-9+#.]+/g, " ")} `;
  const terms = new Set<string>();
  for (const sentence of stripMarkdown(publicText).split(/(?<=[.!?:;—])\s+/)) {
    sentence.split(/\s+/).slice(1).forEach((raw) => {
      for (const part of raw.split(/[-/]/)) {
        const word = part.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9+#]+$/g, "");
        if (word.length < 2 || /^I'/.test(word)) continue;
        const toolShaped = /^(?=[A-Z0-9]*[A-Z])[A-Z0-9]{2,}s?$/.test(word) || /[a-z][A-Z]/.test(word) || (/\d/.test(word) && /[A-Za-z]/.test(word));
        const postingName = /^[A-Z][a-z]/.test(word) && posting.includes(` ${word.toLowerCase()} `);
        if (toolShaped || postingName) terms.add(word);
      }
    });
  }
  return [...terms];
}

/**
 * Whether a skills line may name a skill, given as its spellings (ledger R15): an eligible row routed to this job, a
 * cited row or the base resume names it, a row spells out the abbreviation Agy listed, or it is a `reworded` keyword (rewordedSkill). What it means is Agy's call:
 * a keyword Agy marks not backed stays out, and so does an adjacent one the evidence never names.
 */
function skillSupport(evidenceIds: string[], snapshot: EvidenceSnapshot, keywords: PostingKeyword[]): (forms: string[]) => boolean {
  const rows = usableRows(snapshot);
  const base = baseText(snapshot);
  const vocabulary = groundingVocabulary([...new Set([...evidenceIds, ...rows.map((row) => row.evidenceId)])], snapshot, keywords);
  const ruledOut = (form: string) => keywords.some(({ term, status }) => {
    if ((status !== "not_backed" && status !== "adjacent") || !namesTerm(form, term) || namesTerm(base, term)) return false;
    const same = namesTerm(term, form);
    // A longer skill that holds the keyword stays when a row names it in full.
    return (status === "not_backed" && same) || ((status === "not_backed" || same) && !rows.some((row) => namesTerm(row.claim, form)));
  });
  // Either spelling carries a skill, unless one is ruled out: "Docker (Kubernetes)" can't bring Kubernetes in.
  return (forms) => !forms.some(ruledOut) && forms.some((form) => termSupported(form, vocabulary) || rewordedSkill(form, rows, keywords));
}

/**
 * Drops each skills term no evidence supports (the same check as `validateSkillTerms`), keeping the
 * label and the order. Returns the line ("" when nothing supported is left) and what was removed.
 */
export function pruneUnsupportedSkills(line: string, evidenceIds: string[], snapshot: EvidenceSnapshot, keywords: PostingKeyword[] = []): { text: string; removed: string[] } {
  const supports = skillSupport(evidenceIds, snapshot, keywords);
  const label = SKILLS_LABEL.exec(line)?.[0] ?? "";
  const body = line.slice(label.length).trim();
  const period = body.endsWith(".");
  const segments = body.replace(/\.$/, "").split(/,\s*(?![^()]*\))/).map((segment) => segment.trim()).filter(Boolean);
  const removed: string[] = [];
  const kept = segments.filter((segment) => {
    const supported = skillTerms(`x: ${segment}`).every(supports);
    if (!supported) removed.push(segment);
    return supported;
  });
  if (!removed.length) return { text: line, removed };
  return { text: kept.length ? `${label}${kept.join(", ")}${period ? "." : ""}` : "", removed };
}

/** The skills of a line that nothing the person has shows. */
export function missingSkills(publicText: string, evidenceIds: string[], snapshot: EvidenceSnapshot, keywords: PostingKeyword[] = []): string[] {
  const supports = skillSupport(evidenceIds, snapshot, keywords);
  return skillTerms(publicText).filter((forms) => !supports(forms)).map((forms) => forms.join(" / "));
}

/**
 * A skills line sums up the whole career, so each term may come from any eligible row or the base
 * resume, not only from the rows the line happens to cite (skillSupport owns what counts).
 */
function validateSkillTerms(publicText: string, evidenceIds: string[], snapshot: EvidenceSnapshot, keywords: PostingKeyword[] = []): void {
  const missing = missingSkills(publicText, evidenceIds, snapshot, keywords);
  if (missing.length) {
    throw new ClaimValidationError(`Skills not found in any eligible evidence row or the base resume: ${missing.join(", ")}.`, claimExplanation(publicText, "skills", evidenceIds, snapshot));
  }
}

/** A work bullet may not name a keyword Agy itself lists as only studied, only close, shown in other words, or not backed (#574). */
export function wronglyListedKeyword(publicText: string, snapshot: EvidenceSnapshot, keywords: PostingKeyword[] = []): string | null {
  const base = baseText(snapshot);
  const wrong = keywords.find((keyword) => keyword.status !== "backed" && namesTerm(publicText, keyword.term) && !namesTerm(base, keyword.term));
  if (!wrong) return null;
  const why = { studied: "only studied", adjacent: "only close to the evidence", reworded: "shown only in other words", not_backed: "not backed by the evidence" }[wrong.status as "studied" | "adjacent" | "reworded" | "not_backed"];
  return `Names terms Agy itself marked as ${why}: ${wrong.term}.`;
}

export function validateWorkTools(publicText: string, snapshot: EvidenceSnapshot, keywords: PostingKeyword[] = []): void {
  const wrong = wronglyListedKeyword(publicText, snapshot, keywords);
  if (wrong) throw new ClaimValidationError(wrong, claimExplanation(publicText, "candidate", [], snapshot));
}

/**
 * Framed wording may reword its rows (ledger T4) but may not name a tool, product, or
 * organization they lack. Metrics and ownership have their own checks.
 */
/** Throws when a line names terms its cited rows don't mention (also used for application answers). */
export function validateNamedTermSupport(publicText: string, evidenceIds: string[], snapshot: EvidenceSnapshot, claimType: string, keywords: PostingKeyword[] = []): void {
  const vocabulary = groundingVocabulary(evidenceIds, snapshot, keywords);
  const jobDescription = snapshot.evidenceRows.find((row) => row.evidenceId === `job:${snapshot.jobId}:original-jd`)?.claim ?? "";
  const missing = namedTerms(publicText, jobDescription).filter((term) => !termSupported(term, vocabulary));
  if (missing.length) {
    throw new ClaimValidationError(`Names terms the cited rows don't mention: ${missing.join(", ")}.`, claimExplanation(publicText, claimType, evidenceIds, snapshot));
  }
  const stemmed = (value: string) => new Set([...meaningfulTokens(value)].flatMap((token) => termTokens(token)));
  const lineTokens = stemmed(publicText);
  const rowTokens = stemmed(evidenceIds.map((id) => snapshot.evidenceRows.find((row) => row.evidenceId === id)?.claim ?? "").join(" "));
  const shared = [...lineTokens].filter((token) => rowTokens.has(token)).length;
  const required = claimType === "framed" ? 1 : Math.min(2, lineTokens.size);
  if (shared < required) {
    throw new ClaimValidationError("The cited rows share no wording with this line; cite the row it describes.", claimExplanation(publicText, claimType, evidenceIds, snapshot));
  }
}

function validateSemanticSupport(publicText: string, evidenceIds: string[], snapshot: EvidenceSnapshot): void {
  const evidenceText = evidenceIds.map((id) => {
    const row = snapshot.evidenceRows.find((candidate) => candidate.evidenceId === id);
    return `${row?.claim ?? ""} ${row?.scope ?? ""}`;
  }).join(" ");
  const publicTokens = meaningfulTokens(publicText);
  const evidenceTokens = meaningfulTokens(evidenceText);
  const overlap = [...publicTokens].filter((token) => evidenceTokens.has(token));
  const requiredOverlap = publicTokens.size < 4 ? Math.max(1, Math.ceil(publicTokens.size * 0.5)) : Math.max(2, Math.ceil(publicTokens.size * 0.35));
  if (overlap.length < requiredOverlap) {
    throw new ClaimValidationError("The cited evidence does not substantively overlap the public claim.", claimExplanation(publicText, "candidate", evidenceIds, snapshot));
  }
}

export function claimExplanation(publicText: string, claimType: string, evidenceIds: string[], snapshot: EvidenceSnapshot): NonNullable<ValidationIssueExplanation> {
  return {
    sentence: publicText || null,
    claimType,
    evidenceIds,
    sources: evidenceIds.flatMap((evidenceId) => {
      const row = snapshot.evidenceRows.find((candidate) => candidate.evidenceId === evidenceId);
      return row ? [{ evidenceId, sourcePath: row.sourcePath, claim: row.claim }] : [];
    }),
  };
}

function validateArcStageSupport(stage: string, publicText: string, evidenceIds: string[], snapshot: EvidenceSnapshot): void {
  const evidenceText = evidenceIds.map((id) => snapshot.evidenceRows.find((row) => row.evidenceId === id)?.claim ?? "").join(" ");
  const normalizedStage = normalizeResumeText(stage);
  const normalizedSupport = normalizeResumeText(evidenceText);
  if (normalizedStage && normalizedSupport.includes(normalizedStage)) return;
  const stageTokens = meaningfulTokens(stage);
  const supportTokens = meaningfulTokens(evidenceText);
  const overlap = [...stageTokens].filter((token) => supportTokens.has(token));
  if (stageTokens.size > 0 && overlap.length < Math.max(1, Math.ceil(stageTokens.size * 0.5))) {
    throw new Error(`The cover-letter career-stage label \`${stage}\` is not supported by its public sentence or evidence.`);
  }
}

/**
 * Whether a sentence is about the candidate: it says I, my, or me, or names one of the candidate's projects. With
 * teamVoice (story sentences only), "we", "us", "our", and the candidate's own employers count too: "helped us sustain
 * 99.99% uptime" is the candidate's team. The employer-claim check keeps the narrow test, so a sentence about the
 * target company that says "our" is not mistaken for one about the candidate.
 */
function candidateSignal(publicText: string, snapshot: EvidenceSnapshot, { teamVoice = false } = {}): boolean {
  const plainText = stripMarkdown(publicText);
  if (/\b(?:I|my|me)\b/i.test(plainText)) return true;
  if (teamVoice && /\b(?:we|us|our)\b/i.test(plainText)) return true;
  const lower = publicText.toLowerCase();
  const candidateRows = snapshot.evidenceRows.filter((row) => row.evidenceId !== `job:${snapshot.jobId}:original-jd`);
  if (teamVoice && candidateRows.some((row) => (row.employer?.length ?? 0) >= 3 && lower.includes(row.employer!.toLowerCase()))) return true;
  return candidateRows.some((row) => row.project.length >= 3 && lower.includes(row.project.toLowerCase()));
}

/** A sentence with no evidence: first person or thanks, and no number (a number is a fact and needs a row). */
function personalSentence(publicText: string): boolean {
  const plainText = stripMarkdown(publicText);
  return /\b(?:I|I'm|I've|I'd|my|me|myself)\b|^(?:Thank|Looking forward)\b/i.test(plainText) && !/\d/.test(plainText);
}

function meaningfulTokens(value: string): Set<string> {
  const stop = new Set(["about", "after", "again", "also", "been", "being", "could", "from", "have", "into", "more", "that", "their", "these", "this", "through", "using", "with", "would", "work", "worked"]);
  return new Set(normalizeResumeText(value).split(/[^a-z0-9+#.]+/).filter((token) => token.length >= 4 && !stop.has(token)));
}

/** The numbers a line states. A plain year (19xx or 20xx, no unit) is a date, not a metric (#431): "Since January 2026" claims none. */
const METRIC = /\b\d+(?:[.,]\d+)*(?:%|x|k|m|b|\+)?\b/gi;
export function metricsIn(publicText: string): Array<{ value: string; shown: string }> {
  return [...publicText.matchAll(METRIC)]
    .filter((match) => !(/^(?:19|20)\d{2}$/.test(match[0]) && !/^[%xkmb+]/i.test(publicText.slice(match.index! + match[0].length))))
    .map((match) => ({ value: match[0], shown: match[0] + (/^[%+]/.exec(publicText.slice(match.index! + match[0].length))?.[0] ?? "") }));
}
/** The number itself, not part of a longer one: "45%" doesn't show "5%". */
export const hasMetric = (text: string, metric: string) => new RegExp(`(?<![\\d.])${metric.replaceAll(",", "").replace(/[.+]/g, "\\$&")}(?!\\d)`, "i").test(text.replace(/(?<=\d),(?=\d{3})/g, ""));

/**
 * The base resume's own line that shows a number of this one: it holds the number and tells about the same work (two
 * words in common), so "45%" from another job proves nothing. The base resume is evidence too (ledger T8).
 */
export function baseLineShowing(publicText: string, metric: string, snapshot: Pick<EvidenceSnapshot, "canonicalResume">): string | null {
  const words = meaningfulTokens(publicText);
  return (snapshot.canonicalResume?.employers.flatMap((employer) => employer.originalBullets) ?? [])
    .find((line) => hasMetric(line, metric) && [...meaningfulTokens(line)].filter((word) => words.has(word)).length >= 2) ?? null;
}

function missingMetrics(publicText: string, evidenceIds: string[], snapshot: EvidenceSnapshot): Array<{ value: string; shown: string }> {
  const evidenceText = evidenceIds.map((id) => snapshot.evidenceRows.find((row) => row.evidenceId === id)?.claim ?? "").join(" ");
  return metricsIn(publicText).filter(({ value }) => !hasMetric(evidenceText, value) && !baseLineShowing(publicText, value, snapshot));
}

/** Names every number the line's evidence lacks, not only the first (U229). */
export function validateMappedMetrics(publicText: string, evidenceIds: string[], snapshot: EvidenceSnapshot): void {
  const missing = missingMetrics(publicText, evidenceIds, snapshot);
  if (missing.length) throw new Error(`${missing.length > 1 ? "The public metrics" : "The public metric"} ${missing.map(({ shown }) => `\`${shown}\``).join(", ")} ${missing.length > 1 ? "do" : "does"} not appear in its eligible evidence.`);
}

/** Terms and numbers together: a line that names an unknown tool and an unproven number says both. */
function validateNumbersAndTerms(publicText: string, evidenceIds: string[], snapshot: EvidenceSnapshot, claimType: string, keywords: PostingKeyword[] = []): void {
  const numbers = (() => { try { validateMappedMetrics(publicText, evidenceIds, snapshot); return null; } catch (error) { return error as Error; } })();
  try { validateNamedTermSupport(publicText, evidenceIds, snapshot, claimType, keywords); }
  catch (error) {
    if (numbers && error instanceof ClaimValidationError && /^Names terms/.test(error.message)) throw new ClaimValidationError(`${error.message} ${numbers.message}`, error.explanation);
    throw numbers ?? error;
  }
  if (numbers) throw numbers;
}

/**
 * Every number and named tool in a line that nothing the person has shows: no career file, not the base resume, not the
 * words in `known` (the line before and what they asked for). For lines that cite no evidence: reworded by the person or
 * by Agy on request (U229).
 */
export function unseenIn(publicText: string, known: string[], snapshot: EvidenceSnapshot, keywords: PostingKeyword[] = []): string[] {
  const posting = `job:${snapshot.jobId}:original-jd`;
  const rows = snapshot.evidenceRows.filter((row) => row.evidenceId !== posting);
  const said = known.join(" \n ");
  const seen = [...rows.map((row) => `${row.claim} ${row.scope}`), said, ...(snapshot.canonicalResume?.employers.flatMap((employer) => employer.originalBullets) ?? [])].join(" \n ");
  const vocabulary = groundingVocabulary(rows.map((row) => row.evidenceId), snapshot, keywords);
  const saidTokens = new Set(termTokens(said.replace(/[-/]/g, " ")));
  const jobDescription = snapshot.evidenceRows.find((row) => row.evidenceId === posting)?.claim ?? "";
  const numbers = metricsIn(publicText).filter(({ value }) => !hasMetric(seen, value)).map(({ shown }) => shown);
  const terms = namedTerms(publicText, jobDescription).filter((term) => !/^\d/.test(term) && !termSupported(term, vocabulary) && !termTokens(term.replace(/[-/]/g, " ")).every((token) => saidTokens.has(token)));
  return [...new Set([...numbers, ...terms])];
}

function validateOwnership(publicText: string, evidenceIds: string[], snapshot: EvidenceSnapshot): void {
  if (!/\b(?:led|owned|architected|spearheaded|directed|managed|built|designed|engineered|created|developed)\b/i.test(publicText)) return;
  const support = evidenceIds
    .map((id) => snapshot.evidenceRows.find((row) => row.evidenceId === id))
    .filter((row): row is NonNullable<typeof row> => Boolean(row))
    .map((row) => `${row.claim} ${row.scope}`)
    .join(" ");
  if (!/\b(?:led|owned|architected|spearheaded|directed|managed|built|designed|engineered|created|developed)\b/i.test(support)
    || /\b(?:do not (?:infer|imply).*(?:sole|ownership|lead)|confirm (?:authorship|ownership)|(?:contribution|participation|support) scope)\b/i.test(support)) {
    throw new Error("The public claim upgrades ownership beyond its selected evidence.");
  }
}

function enforceDenylist(publicMarkdown: string, snapshot: EvidenceSnapshot): void {
  const [rule] = denylistHits(publicMarkdown, snapshot.denylistRules);
  if (rule) throw new Error(`The public artifact violates ${rule.ruleId}: ${rule.safeHandling}`);
}

function lexicalSimilarity(left: string, right: string): number {
  const tokens = (value: string) => new Set(normalizeResumeText(value).split(/\s+/).filter((token) => token.length > 2));
  const a = tokens(left);
  const b = tokens(right);
  const union = new Set([...a, ...b]);
  if (union.size === 0) return 1;
  return [...a].filter((token) => b.has(token)).length / union.size;
}

/** One employer's bullets, read under Experience only: a school can also be an employer (#591). */
export function employerBullets(markdown: string, employer: string): string[] {
  const lines = resumeSections(markdown).sections.find((section) => section.key === "experience")?.lines ?? [];
  const name = new RegExp(`(?<![A-Za-z0-9])${employer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`, "i");
  const start = lines.findIndex((line) => !/^\s*[-*+]\s+/.test(line) && name.test(stripMarkdown(line).replace(/[|]/g, " ").trim()));
  if (start < 0) return [];
  const bullets: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\s*[-*+]\s+/.test(line)) {
      bullets.push(line.replace(/^\s*[-*+]\s+/, "").trim());
    } else if (bullets.length > 0 && line.trim()) {
      break;
    }
  }
  return bullets;
}

export function countWords(markdown: string): number {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_`|~-]/g, " ");
  return plain.match(/\b[\p{L}\p{N}][\p{L}\p{N}'’+./&-]*\b/gu)?.length ?? 0;
}

export function coverLetterBodyParagraphs(markdown: string): string[] {
  const blocks = markdown.replaceAll("\r\n", "\n").split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);
  const greetingIndex = blocks.findIndex((block) => /^(?:dear|hello)\b/i.test(stripMarkdown(block)));
  const closingIndex = blocks.findIndex((block, index) => index > greetingIndex && /^(?:sincerely|best|regards|thank you)[,\s]*$/i.test(stripMarkdown(block).split("\n")[0] ?? ""));
  const start = greetingIndex >= 0 ? greetingIndex + 1 : 0;
  const end = closingIndex >= 0 ? closingIndex : blocks.length;
  return blocks.slice(start, end).filter((block) => {
    const plain = stripMarkdown(block);
    return plain.length > 0 && !/^#{1,6}\s/.test(block) && !/^(?:candidate|target role|company|date)\s*:/i.test(plain);
  });
}

/**
 * The resume keeps the base resume's skills, experience, and education sections in the base's order, found by
 * meaning through `resumeSections` (so "Core Competencies" is the skills section). Without a base, experience and
 * education are required in any order; `canonicalResumeDrifts` compares the order with the base (#591).
 */
function validateResumeStructure(markdown: string, baselineMarkdown?: string | null, baseHasEducation = true): void {
  const known = (text: string): string[] => resumeSections(text).sections.map((section) => section.key).filter((key) => key === "skills" || key === "experience" || key === "education");
  const required = baselineMarkdown ? known(baselineMarkdown) : ["experience", ...(baseHasEducation ? ["education"] : [])];
  const present = known(markdown);
  let cursor = -1;
  for (const section of required) {
    const next = present.indexOf(section, baselineMarkdown ? cursor + 1 : 0);
    if (next < 0) throw new Error(`The resume must preserve the canonical \`${section}\` section or employer.`);
    cursor = next;
  }
}

function countExperienceBulletChanges(baseline: string, tailored: string): number {
  const before = experienceBulletLines(baseline).all;
  const after = experienceBulletLines(tailored).all;
  const length = Math.max(before.length, after.length);
  let changes = 0;
  for (let index = 0; index < length; index += 1) {
    if (normalizeResumeText(before[index] ?? "") !== normalizeResumeText(after[index] ?? "")) changes += 1;
  }
  return changes;
}

function countSkillChanges(baseline: string, tailored: string): number {
  const before = skillSectionLines(baseline);
  const after = skillSectionLines(tailored);
  const length = Math.max(before.length, after.length);
  let changes = 0;
  for (let index = 0; index < length; index += 1) {
    if (normalizeResumeText(before[index] ?? "") !== normalizeResumeText(after[index] ?? "")) changes += 1;
  }
  return changes;
}

export function skillSectionLines(markdown: string): string[] {
  return (resumeSections(markdown).sections.find((section) => section.key === "skills")?.lines ?? [])
    .filter((line) => line.trim())
    .filter((line) => !/^\s*\*\*[^*]+:\*\*\s*$/.test(line))
    .filter((line) => !/^languages\s*:/i.test(stripMarkdown(line)))
    .map((line) => line.trim());
}

export function normalizeResumeText(value: string): string {
  return value.replaceAll("\\-", "-").replace(/[*_`#|]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function hasSupportedJobEvidence(jobMatchMarkdown: string | null | undefined): boolean {
  return supportedRequirementCount(jobMatchMarkdown) >= 2;
}

function supportedRequirementCount(jobMatchMarkdown: string | null | undefined): number {
  if (!jobMatchMarkdown) return 0;
  return (jobMatchMarkdown.match(/\bsupported\b/gi)?.length ?? 0);
}

export function splitSentences(value: string): string[] {
  return stripMarkdown(value).split(/(?<=[.!?])(?:["')\]]*)\s+/).filter((sentence) => /[\p{L}\p{N}]/u.test(sentence));
}

export function stripMarkdown(value: string): string {
  return value
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/[#>*_`|~]/g, "")
    .trim();
}

export function resumeArtifactStats(markdown: string): { wordCount: number; experienceWordCount: number; averageExperienceBulletWords: number | null; bulletCount: number; currentEmployerBulletCount: number } {
  const { all: bullets, firstEmployer } = experienceBulletLines(markdown);
  const experienceWordCount = countWords(bullets.join(" "));
  return {
    wordCount: countWords(markdown),
    experienceWordCount,
    averageExperienceBulletWords: bullets.length ? experienceWordCount / bullets.length : null,
    bulletCount: bullets.length,
    currentEmployerBulletCount: firstEmployer.length,
  };
}

export function currentEmployerRecencyStats(markdown: string, audit: ResumeAuditJson, snapshot: EvidenceSnapshot): { total: number; recent: number } {
  const currentBullets = experienceBulletLines(markdown).firstEmployer;
  const mappingByText = new Map(audit.claimMappings.map((mapping) => [normalizeResumeText(mapping.publicText), mapping]));
  // An unchanged base-resume line under the current role is that role's own record (decision T8), so it counts.
  const currentRole = snapshot.evidenceRows.find((row) => row.evidenceId === "base:r1:b1")?.recencyBand;
  const baseIsRecent = currentRole === "current" || currentRole === "recent";
  const baseBullets = new Set((snapshot.canonicalResume?.employers[0]?.originalBullets ?? []).map(normalizeResumeText));
  const recent = currentBullets.filter((bullet) => {
    const mapping = mappingByText.get(normalizeResumeText(bullet));
    if (baseIsRecent && mapping?.claimType === "baseline" && baseBullets.has(normalizeResumeText(bullet))) return true;
    return mapping?.evidenceIds.some((id) => {
      const band = snapshot.evidenceRows.find((row) => row.evidenceId === id)?.recencyBand;
      return band === "current" || band === "recent";
    });
  }).length;
  return { total: currentBullets.length, recent };
}
