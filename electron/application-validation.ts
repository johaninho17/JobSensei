import { readFile, readdir, stat } from "node:fs/promises";
import { missingKeywords, rewordedMatches } from "./keyword-check";
import { singleInstanceBullets } from "./single-instance";
import { STORY_LED_STYLES } from "../src/shared/letter-styles";
import { FILE_PREFIX } from "../src/shared/file-prefix";
import { postingRecordFor } from "./posting-record";
import { basename, join, resolve } from "node:path";
import {
  type StretchScore,
  applicationContextSchema,
  applicationEvidenceSchema,
  applicationRunSchema,
  applicationStatusSchema,
  applicationValidationReportSchema,
  contextManifestSchema,
  evidenceSnapshotSchema,
  type ApplicationEvidence,
  type ApplicationContext,
  type ApplicationRun,
  type ApplicationStatus,
  type ApplicationValidationReport,
  type CanonicalResumeBaseline,
  type CandidateProfile,
  type EvidenceSnapshot,
  type ValidationIssue,
  FRAMING_CHOICES_FILE,
  framingChoicesSchema,
  type FramingLine,
} from "../src/shared/schemas";
import {
  MIN_COVER_LETTER_PARAGRAPHS,
  MAX_COVER_LETTER_PARAGRAPHS,
  currentEmployerRecencyStats,
  coverLetterBodyParagraphs,
  MAX_COVER_LETTER_SENTENCES_PER_PARAGRAPH,
  resumeArtifactStats,
  validateApplicationArtifact,
  validateCoverLetterAuditJson,
  validateResumeAuditJson,
  type ClaimFailure,
  employerBullets,
  skillSectionLines,
  splitSentences,
  ClaimValidationError,
} from "./application-artifacts";
import { currentManifestHash } from "./context-manifest-hash";
import { changedSnapshotSources } from "./evidence-snapshot";
import { writeJsonAtomic, readTextFile } from "./persistence";
import { assertInsideWorkspace } from "./workspace";
import { evaluationView, fitSettingsOf, normalizeEvidenceClassifications, scoreEvaluation } from "./fit-scoring";
import { agyEvaluationSchema } from "../src/shared/evaluation";
import { FRAMING_LABELS, FRAMING_MAX_LEVEL, type FramingStop } from "../src/shared/agy-behavior";
import type { RatedLine } from "./stretch-score";
import { baseBulletInPlace, type CanonicalDrift } from "./canonical-resume";
import { fingerprint, partKey, protectedDrifts, readDocumentState, type DocumentState } from "./document-state";
import { plainLine } from "../src/shared/job-lines";
import { findingSentence, lineText, type NoteDocument } from "../src/shared/line-notes";
import { readCandidateProfile } from "./candidate-profile";
import { readContactChanges } from "./resume-additions";
import { contactHeader, oldContactDetails, type ContactChanges } from "./contact-details";
import { readBaseCoverLetter } from "./base-cover-letter";
import { truthFailures, type TruthLine } from "./line-truth";
import { readJobTracker } from "./tracker";
import { effectiveStatus } from "../src/shared/tracker";
import { lineKey, scoreStretch } from "./stretch-score";

export interface LoadedApplication {
  /** The candidate's base letter as the run saw it, or as it is now for drafts that kept none. */
  baseLetter: string[];
  jobPath: string;
  statePath: string;
  run: ApplicationRun | null;
  snapshot: EvidenceSnapshot | null;
  evidence: ApplicationEvidence | null;
  evidenceUnreadable: boolean;
  manifestHash: string | null;
  /** Files the snapshot read that changed or are gone since (U135; electron/evidence-snapshot.ts owns the rule). */
  changedSources: string[];
  evaluationMarkdown: string | null;
  resumeName: string | null;
  resumeMarkdown: string | null;
  coverMarkdown: string | null;
  /** Keys (lineKey) of lines the user chose to keep despite the framing setting (#97). */
  keptLines: Set<string>;
  /** The documents as the person last saved them here, and the changed parts they kept (#718). */
  documentState: DocumentState;
  applicationContext: ApplicationContext | null;
  candidateProfile: CandidateProfile | null;
  jobDescriptionText: string | null;
  /** The contact details the user changed since the base resume was written (#705). */
  contactChanges: ContactChanges;
  /** Applied or later, or put away: what was sent can't be changed any more. */
  sent: boolean;
}

type AtsCheck = {
  status: "passed" | "warning" | "not_exported" | "unavailable";
  pdfPath: string | null;
  extractedCharacters: number;
  missingFields: string[];
};

function keywordEvidenceIds(value: string): string[] {
  return [...new Set((value.match(/[a-z][a-z0-9-]*(?::[a-z0-9][a-z0-9-]*){2,}/gi) ?? [])
    .map((candidate) => candidate.replace(/^evidence:/i, "")))];
}

function keywordClasses(loaded: LoadedApplication): ApplicationValidationReport["keywordClasses"] {
  if (!loaded.evaluationMarkdown) return [];
  const bounded = loaded.snapshot
    ? normalizeEvidenceClassifications(loaded.evaluationMarkdown, loaded.snapshot)
    : { markdown: loaded.evaluationMarkdown, adjustments: [] };
  const scoring = scoreEvaluation(bounded.markdown, fitSettingsOf(loaded.snapshot));
  if (!scoring) return [];
  return [
    ...scoring.requirements.map((row) => ({
      term: row.requirement,
      classification: row.classification === "direct"
        ? "supported" as const
        : row.classification === "strong_transferable" || row.classification === "adjacent_transferable"
          ? "transferable" as const
          : "unsupported" as const,
      evidenceIds: keywordEvidenceIds(row.evidence),
    })),
    ...(scoring.mustHaves ?? []).map((row) => ({
      term: `${row.requirement} (must-have)`,
      classification: row.status === "met" ? "supported" as const : "unsupported" as const,
      evidenceIds: keywordEvidenceIds(row.evidence),
    })),
  ];
}

function normalizeAtsText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9@.+#]+/g, " ").replace(/\s+/g, " ").trim();
}

async function inspectExportedResumePdf(loaded: LoadedApplication, issues: ValidationIssue[]): Promise<AtsCheck> {
  const pdfDirectory = join(loaded.jobPath, "pdfs");
  let pdfName: string | null = null;
  try {
    const names = await readdir(pdfDirectory);
    const prefix = loaded.candidateProfile?.identity.artifactPrefix;
    pdfName = (prefix ? names.find((name) => name.toLowerCase() === `${prefix}_Resume.pdf`.toLowerCase()) : null)
      ?? names.find((name) => /resume/i.test(name) && name.toLowerCase().endsWith(".pdf"))
      ?? null;
  } catch {
    return { status: "not_exported", pdfPath: null, extractedCharacters: 0, missingFields: [] };
  }
  if (!pdfName) return { status: "not_exported", pdfPath: null, extractedCharacters: 0, missingFields: [] };
  const absolutePath = join(pdfDirectory, pdfName);
  const relativePath = `jobs/${basename(loaded.jobPath)}/pdfs/${pdfName}`;
  const [pdfStats, resumeStats] = await Promise.all([
    stat(absolutePath).catch(() => null),
    loaded.resumeName ? stat(join(loaded.jobPath, loaded.resumeName)).catch(() => null) : null,
  ]);
  const stale = Boolean(pdfStats && resumeStats && pdfStats.mtimeMs < resumeStats.mtimeMs);
  if (stale) {
    issues.push(issue(
      "ATS_PDF_STALE",
      relativePath,
      "modifiedAt",
      "The exported resume PDF predates the current Markdown draft.",
      "Review the regenerated Markdown, then export a new PDF manually.",
      "warning",
    ));
  }
  try {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const bytes = await readFile(absolutePath);
    const loadingTask = pdfjs.getDocument({ data: Uint8Array.from(bytes) });
    const document = await loadingTask.promise;
    let extracted = "";
    try {
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber);
        const text = await page.getTextContent();
        extracted += `${text.items.map((item) => "str" in item ? item.str : "").join(" ")}\n`;
      }
    } finally {
      await loadingTask.destroy();
    }
    const normalized = normalizeAtsText(extracted);
    const baseline = loaded.snapshot?.canonicalResume;
    const profile = loaded.candidateProfile;
    const expected = [
      ...(profile?.identity.fullName ? [{ label: profile.identity.fullName, value: normalizeAtsText(profile.identity.fullName) }] : []),
      ...(profile?.identity.email && normalizeAtsText(loaded.resumeMarkdown ?? "").includes(normalizeAtsText(profile.identity.email)) ? [{ label: "email", value: normalizeAtsText(profile.identity.email) }] : []),
      { label: "Professional Experience", value: "professional experience" },
      { label: "Education", value: "education" },
      ...(baseline?.employers ?? []).map((employer) => ({ label: `employer: ${employer.name}`, value: normalizeAtsText(employer.name) })),
    ];
    const missingFields = expected.filter((field) => !normalized.includes(field.value)).map((field) => field.label);
    if (missingFields.length) {
      issues.push(issue(
        "ATS_PDF_FIELDS_MISSING",
        relativePath,
        "extractedText",
        `The exported resume PDF is readable but is missing expected ATS fields: ${missingFields.join(", ")}.`,
        "Review the PDF layout and export again only after confirming the Markdown remains correct. This is a diagnostic warning, not an automatic rewrite gate.",
        "warning",
      ));
    }
    return {
      status: stale || missingFields.length ? "warning" : "passed",
      pdfPath: relativePath,
      extractedCharacters: extracted.trim().length,
      missingFields,
    };
  } catch (error) {
    issues.push(issue(
      "ATS_PDF_UNAVAILABLE",
      relativePath,
      "extractedText",
      `The exported resume PDF could not be extracted for ATS inspection: ${error instanceof Error ? error.message : String(error)}.`,
      "Keep the Markdown draft reviewable and inspect the PDF manually; do not enter an automatic repair loop.",
      "warning",
    ));
    return { status: "unavailable", pdfPath: relativePath, extractedCharacters: 0, missingFields: [] };
  }
}

export async function validateJobApplication(workspacePath: string, jobId: string, persistRunState = false): Promise<ApplicationValidationReport> {
  const loaded = await loadApplication(workspacePath, jobId);
  // A run whose check already passed is checked again without being charged (#377): finalizing it twice must not
  // replace its passing report with "budget exhausted". Only runs that did not pass stop at the budget.
  if (persistRunState && loaded.run?.lastValidationStatus === "passed" && loaded.run.validationAttempts >= loaded.run.maxValidationAttempts) {
    return validateJobApplication(workspacePath, jobId, false);
  }
  if (persistRunState && loaded.run && loaded.run.validationAttempts >= loaded.run.maxValidationAttempts) {
    return applicationValidationReportSchema.parse({
      status: "failed",
      jobId,
      runId: loaded.run.runId,
      snapshotId: loaded.run.snapshotId,
      manifestHash: loaded.manifestHash,
      issues: [issue(
        "VALIDATION_BUDGET_EXHAUSTED",
        ".sensei/application_run.json",
        "validationAttempts",
        "This run already used its single automatic validation attempt.",
        "Stop and return the drafts for review. Use the app button or `/jobsensei-verify` for a later user-requested check.",
        "error",
      )],
    });
  }

  const found: ValidationIssue[] = [];
  validateRunIntegrity(loaded, found);
  validateVisibleArtifacts(loaded, found);
  const paperwork: ValidationIssue[] = [];
  const stretch = validateEvidenceMap(loaded, found, paperwork);
  const issues = found.filter((finding) => stillOpen(loaded, finding));
  const framingStop = loaded.snapshot?.settingsScore?.behavior.framing ?? "framed";
  // Lines edited or reverted since drafting are no longer in the documents, so they aren't flagged.
  const currentLines = (stretch?.lines ?? []).filter((line) => inDocument(line.artifact === "resume" ? loaded.resumeMarkdown : loaded.coverMarkdown, line.text));
  const framingLines = loaded.snapshot ? flaggedFramingLines(loaded, currentLines, framingStop) : [];
  if (stretch && loaded.snapshot) issues.push(...framingIssues(currentLines.filter((line) => !loaded.keptLines.has(lineKey(line.text))), framingStop));
  const ats = await inspectExportedResumePdf(loaded, issues);

  const hasErrors = issues.some((candidate) => candidate.severity === "error");
  const report = applicationValidationReportSchema.parse({
    status: hasErrors ? (loaded.snapshot ? "failed" : "not_ready") : "passed",
    jobId,
    runId: loaded.run?.runId ?? null,
    snapshotId: loaded.snapshot?.snapshotId ?? null,
    manifestHash: loaded.manifestHash,
    ats,
    stretch,
    framingLines,
    putBack: loaded.evidence?.putBack ?? [],
    keywordNotes: loaded.evidence?.keywordNotes ?? [],
    keywordClasses: keywordClasses(loaded),
    coverLetterSkipped: loaded.snapshot?.coverLetterPlan?.write === false ? loaded.snapshot.coverLetterPlan.reason : null,
    settingsScore: loaded.snapshot?.settingsScore ?? null,
    issues,
    paperwork,
  });

  if (persistRunState && loaded.run) {
    const stale = issues.some((candidate) => candidate.severity === "error" && /MISMATCH|STALE/.test(candidate.code));
    await writeJsonAtomic(join(loaded.statePath, "application_run.json"), {
      ...loaded.run,
      state: report.status === "passed" ? "validated" : stale ? "stale" : "drafted",
      updatedAt: new Date().toISOString(),
      validatedAt: report.status === "passed" ? new Date().toISOString() : null,
      validationAttempts: loaded.run.validationAttempts + 1,
      lastValidationStatus: report.status,
    });
    await writeJsonAtomic(join(loaded.statePath, "validation_report.json"), report);
  }
  return report;
}

export async function getJobApplicationStatus(workspacePath: string, jobId: string): Promise<ApplicationStatus> {
  const loaded = await loadApplication(workspacePath, jobId);
  const validation = await validateJobApplication(workspacePath, jobId, false);
  const stats = loaded.resumeMarkdown
    ? resumeArtifactStats(loaded.resumeMarkdown)
    : { wordCount: null, experienceWordCount: null, averageExperienceBulletWords: null, bulletCount: null, currentEmployerBulletCount: null };
  let recentCurrentEmployerBulletCount: number | null = null;
  if (loaded.resumeMarkdown && loaded.snapshot && loaded.evidence) {
    recentCurrentEmployerBulletCount = currentEmployerRecencyStats(
      loaded.resumeMarkdown,
      resumeAuditFromEvidence(loaded.evidence),
      loaded.snapshot,
    ).recent;
  }
  const manifestCurrent = Boolean(loaded.snapshot && !loaded.changedSources.length);
  const snapshotConsistent = Boolean(loaded.run && loaded.snapshot
    && loaded.run.snapshotId === loaded.snapshot.snapshotId
    && loaded.run.manifestHash === loaded.snapshot.manifestHash);
  const hasErrors = validation.issues.some((candidate) => candidate.severity === "error");
  const state: ApplicationStatus["state"] = validation.status === "passed"
    ? "validated"
    : !loaded.snapshot && !loaded.run
      ? "not_started"
      : !manifestCurrent || !snapshotConsistent
        ? "stale"
        : loaded.resumeMarkdown || loaded.coverMarkdown
          ? hasErrors ? "invalid" : "drafted"
          : "snapshot_ready";
  const templateIssues = validation.issues.filter((candidate) => /^(?:HEADER|CONTACT|SECTION_STRUCTURE|EMPLOYMENT_|EDUCATION_|CANONICAL_)/.test(candidate.code));
  const templateIntegrity: ApplicationStatus["templateIntegrity"] = !loaded.snapshot?.canonicalResume
    ? "unavailable"
    : !loaded.resumeMarkdown
      ? "not_checked"
      : templateIssues.some((candidate) => candidate.severity === "error")
        ? "failed"
        : "passed";
  return applicationStatusSchema.parse({
    jobId,
    state,
    run: loaded.run,
    footprint: loaded.snapshot?.baseResumeFootprint ?? null,
    canonicalBaselineId: loaded.snapshot?.canonicalResume?.baselineId ?? null,
    templateIntegrity,
    snapshotConsistent,
    manifestCurrent,
    changedSources: loaded.changedSources,
    publicResumePath: loaded.resumeName ? `jobs/${jobId}/${loaded.resumeName}` : null,
    resumeBulletCount: stats.bulletCount,
    currentEmployerBulletCount: stats.currentEmployerBulletCount,
    recentCurrentEmployerBulletCount,
    validation,
    evaluation: loaded.evaluationMarkdown ? evaluationView(loaded.evaluationMarkdown, fitSettingsOf(loaded.snapshot), await agyEvaluationNotes(workspacePath, jobId)) : null,
  });
}

function validateRunIntegrity(loaded: LoadedApplication, issues: ValidationIssue[]): void {
  if (!loaded.run) issues.push(issue("RUN_MISSING", ".sensei/application_run.json", "runId", "The pinned run is missing.", "Run the snapshot command once before drafting.", "error"));
  if (!loaded.snapshot) issues.push(issue("SNAPSHOT_MISSING", ".sensei/evidence_snapshot.json", "snapshotId", "The evidence snapshot is missing.", "Run the snapshot command once before drafting.", "error"));
  if (loaded.run && loaded.snapshot) {
    if (loaded.run.snapshotId !== loaded.snapshot.snapshotId) {
      issues.push(issue("RUN_SNAPSHOT_MISMATCH", ".sensei/application_run.json", "snapshotId", "The run and snapshot do not match.", "Stop and begin a later fresh run; do not patch existing drafts.", "error"));
    }
    if (loaded.run.manifestHash !== loaded.snapshot.manifestHash || loaded.run.baseResumePath !== loaded.snapshot.baseResumePath) {
      issues.push(issue("RUN_INPUT_MISMATCH", ".sensei/application_run.json", "manifestHash", "The run inputs do not match the snapshot.", "Stop and begin a later fresh run.", "error"));
    }
    if (loaded.snapshot.canonicalResume === undefined) {
      issues.push(issue(
        "CANONICAL_BASELINE_LEGACY",
        ".sensei/evidence_snapshot.json",
        "canonicalResume",
        "This legacy application snapshot predates protected canonical resume baselines.",
        "Keep the existing artifacts readable. Start a fresh run before regenerating them.",
        "warning",
      ));
    } else if (loaded.snapshot.canonicalResume === null) {
      issues.push(issue(
        "CANONICAL_BASELINE_MISSING",
        ".sensei/evidence_snapshot.json",
        "canonicalResume",
        loaded.snapshot.canonicalResumeWarnings.join(" ") || "The snapshot has no protected canonical resume baseline.",
        "Select a readable Markdown or DOCX base resume, then begin a fresh application run.",
        "error",
      ));
    } else if (loaded.run.canonicalBaselineId !== loaded.snapshot.canonicalResume.baselineId) {
      issues.push({
        ...issue(
          "CANONICAL_BASELINE_STALE",
          ".sensei/application_run.json",
          "canonicalBaselineId",
          "The pinned run does not identify the current canonical resume baseline.",
          "Stop and begin a fresh run; never patch protected resume fields manually.",
          "error",
        ),
        expected: loaded.snapshot.canonicalResume.baselineId,
        actual: loaded.run.canonicalBaselineId,
      });
    }
  }
  if (loaded.snapshot && loaded.changedSources.length) {
    issues.push(issue("MANIFEST_STALE", loaded.changedSources[0]!, "sha256", `${loaded.changedSources.join(", ")} changed after this draft started.`, "Ask Agy to draft this job again for a new run; leave these drafts pending review.", "error"));
  }
}

/**
 * Body paragraphs that open as a narrated scene ("When a partner was unsure…", "At Northstar, I ran…",
 * "In another implementation…"): the story-led letter keeps at most one of these.
 */
export function scenarioParagraphs(paragraphs: string[]): number[] {
  const scene = /^(?:When|While|After|During|Once|Recently|Last (?:year|month|quarter)|In (?:another|one|a recent|my last|a past)\b[^,]*,|At [A-Z][\w&.'’-]*(?:\s+[A-Z][\w&.'’-]*){0,3},\s*(?:I|we)\s+(?:ran|led|worked|helped|guided|built|was|had|joined|took|stepped|handled))/;
  return paragraphs.map((paragraph, index) => scene.test(paragraph.trim()) ? index : -1).filter((index) => index >= 0);
}

function sentenceCount(paragraph: string): number {
  return paragraph.split(/(?<=[.!?])\s+/).filter((sentence) => sentence.trim().split(/\s+/).length >= 3).length;
}

const sentenceKey = (sentence: string) => sentence.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * What a tailored letter's opening adds to the base letter's (#468): its sentences that aren't the candidate's, how
 * many more than the one company line it may add (beyond the base sentences it replaced, e.g. to name the role), and
 * whether it added that company line at all (#476).
 */
export function openingAdditions(opening: string, baseLetter: string[] = []): { added: string[]; extra: number; companyLine: boolean } {
  const split = (text: string) => text.split(/(?<=[.!?])\s+/).map((sentence) => sentence.trim()).filter(Boolean);
  const base = new Set(baseLetter.flatMap(split).map(sentenceKey));
  const sentences = split(opening);
  const keys = new Set(sentences.map(sentenceKey));
  const added = sentences.filter((sentence) => !base.has(sentenceKey(sentence)));
  const replaced = split(baseLetter[0] ?? "").filter((sentence) => !keys.has(sentenceKey(sentence))).length;
  // A sentence changed only to name the role replaces a base sentence; the company line is the one added past those (#476).
  return { added, extra: Math.max(0, added.length - replaced - 1), companyLine: added.length > replaced };
}

// Words that name a field, not a product: "make AI part of daily work" says what the company does (#492).
const CATEGORY_WORDS = new Set(["ai", "genai", "ml", "llm", "llms", "data", "cloud", "saas"]);

/**
 * The posting's tool and product names in the sentences an opening added, the company and role names left out (#468).
 * Category words never count (#492); a name under three letters ("Go", "R") counts only when written as the posting
 * spells it, capitals included, so an ordinary "go" is not a product.
 */
export function openingProductTerms(added: string[], jobDescription: string, names: Array<string | null | undefined> = []): string[] {
  const text = names.reduce<string>((rest, name) => (name ? rest.split(name).join(" ") : rest), added.join(" "));
  const words = (value: string) => ` ${value.replace(/[^A-Za-z0-9+#.]+/g, " ").replace(/\.(?= )/g, "")} `;
  const exact = words(text);
  const lower = exact.toLowerCase();
  return [...new Set(postingRecordFor(jobDescription).tools.map((tool) => tool.name.trim())
    .filter((name) => !CATEGORY_WORDS.has(name.toLowerCase()))
    .filter((name) => name.length >= 3 ? lower.includes(words(name).toLowerCase()) : /[A-Z]/.test(name) && exact.includes(words(name)))
    .map((name) => name.toLowerCase()))];
}

/**
 * True when the paragraph is the candidate's own (#397): most of its sentences come word for word from the base
 * cover letter and it is no longer than the base letter's longest paragraph. Rewording one sentence of a kept
 * paragraph (U158) does not make it denser than the candidate wrote it.
 */
export function keptFromBaseLetter(paragraph: string, baseLetter: string[] = []): boolean {
  const split = (text: string) => text.split(/(?<=[.!?])\s+/).map(sentenceKey).filter(Boolean);
  const base = new Set(baseLetter.flatMap(split));
  const sentences = split(paragraph);
  if (!base.size || !sentences.length) return false;
  const kept = sentences.filter((sentence) => base.has(sentence)).length;
  return kept * 2 > sentences.length && sentences.length <= Math.max(...baseLetter.map((text) => split(text).length));
}

/**
 * Runs of 6+ consecutive words the letter shares with the job description, ignoring the
 * company and role names. These read as parroting the posting back to the employer.
 */
export function jobDescriptionEchoes(letter: string, jobDescription: string, ignore: Array<string | null | undefined> = []): string[] {
  const words = (text: string) => {
    let value = text.toLowerCase();
    for (const term of ignore) if (term) value = value.split(term.toLowerCase()).join(" ");
    return value.replace(/[^a-z0-9'\s]+/g, " ").split(/\s+/).filter(Boolean);
  };
  const jd = words(jobDescription);
  if (jd.length < 6) return [];
  const grams = new Set<string>();
  for (let i = 0; i + 6 <= jd.length; i += 1) grams.add(jd.slice(i, i + 6).join(" "));
  const body = words(letter.replace(/^[\s\S]*?\n(?:dear|to whom)[^\n]*\n/i, ""));
  const found: string[] = [];
  for (let i = 0; i + 6 <= body.length; i += 1) {
    const gram = body.slice(i, i + 6).join(" ");
    if (grams.has(gram) && !found.some((existing) => existing.includes(body.slice(i, i + 3).join(" ")))) found.push(gram);
  }
  return found;
}

const GENERIC_REQUIREMENT_WORDS = new Set(["experience", "demonstrated", "ability", "strong", "using", "within", "including", "support", "work", "working", "proven", "skills", "knowledge", "years", "excellent", "track", "record", "related", "field", "equivalent", "high", "quality", "with", "that", "this", "from", "their", "your", "will"]);

/**
 * Letter sentences that restate one of the posting's required items (written to tick a box rather
 * than tell the candidate's work): at least four distinctive words and 35% of the requirement's wording.
 */
export function restatedRequirements(letterBody: string, requiredItems: string[]): Array<{ sentence: string; requirement: string }> {
  const words = (text: string) => new Set(text.toLowerCase().replace(/[^a-z0-9\s-]+/g, " ").split(/[\s-]+/)
    .filter((word) => word.length >= 4 && !GENERIC_REQUIREMENT_WORDS.has(word)));
  const sentences = letterBody.split(/(?<=[.!?])\s+/).map((sentence) => sentence.trim()).filter(Boolean);
  const found: Array<{ sentence: string; requirement: string }> = [];
  for (const requirement of requiredItems) {
    const wanted = words(requirement);
    if (wanted.size < 4) continue;
    for (const sentence of sentences) {
      const shared = [...words(sentence)].filter((word) => wanted.has(word)).length;
      if (shared >= 4 && shared / wanted.size >= 0.35 && !found.some((item) => item.sentence === sentence)) found.push({ sentence, requirement });
    }
  }
  return found;
}

/**
 * Opening sentences of 15+ words with no first-person reference. These are the
 * "lecture the employer about their own business" sentences the brief forbids.
 */
export function openingSentencesNotAboutCandidate(paragraph: string): string[] {
  return paragraph.split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.split(/\s+/).length >= 15)
    .filter((sentence) => !/\b(?:I|my|me|I'm|I've|I'd|myself)\b/i.test(sentence));
}

/** Public files must never name confidential clients or partners (profile truth.confidentialNames). */
export function confidentialNameIssues(
  artifacts: Array<{ name: string; markdown: string | null | undefined }>,
  confidentialNames: string[],
): ValidationIssue[] {
  const found: ValidationIssue[] = [];
  for (const artifact of artifacts) {
    if (!artifact.markdown) continue;
    const text = artifact.markdown.toLowerCase();
    const named = confidentialNames.filter((name) => {
      const escaped = name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`).test(text);
    });
    if (named.length) {
      found.push(issue(
        "CONFIDENTIAL_NAME_PUBLIC",
        artifact.name,
        null,
        `The file names a confidential client or partner: ${named.join(", ")}.`,
        "Describe the client or partner by industry instead (e.g. 'a global professional-services firm') before sending.",
        "warning",
      ));
    }
  }
  return found;
}

/** A protected part in words: "the education", "the dates at Northstar Labs". */
function partName({ field, expected }: CanonicalDrift): string {
  if (field === "candidateName") return "the name";
  if (field === "contact" || field === "coverLetter.contact") return "the contact details";
  if (field === "education") return "the education";
  if (field === "sections") return "the sections or the list of jobs";
  if (/^employers\[/.test(field)) return `the employer ${expected}`;
  const dot = field.lastIndexOf(".");
  const what = { title: "the job title", dateRange: "the dates", location: "the location" }[field.slice(dot + 1)] ?? "the heading";
  return `${what} at ${field.slice(0, dot)}`;
}

/**
 * The base resume's own parts come through a draft unchanged. The person may change them: while the document is the one
 * they last saved here, that only waits for a look, and once kept it is done. Any other text has to be fixed (#718).
 */
function protectedPartIssues(loaded: LoadedApplication, document: NoteDocument, artifact: string, markdown: string): ValidationIssue[] {
  const own = loaded.documentState.saved[document] === fingerprint(markdown);
  const drifts = protectedDrifts(document, markdown, loaded.snapshot!.canonicalResume!, loaded.contactChanges);
  // A job added or taken out moves the ones below it; that is one change.
  const once = (own && drifts.some((drift) => drift.field === "sections") ? drifts.filter((drift) => !/^employers\[/.test(drift.field)) : drifts)
    .filter((drift) => !loaded.documentState.keptParts.includes(partKey(drift)));
  return once.map((drift) => ({
    ...(own
      ? issue(document === "resume" ? "RESUME_EDITED_BY_USER" : "COVER_LETTER_EDITED_BY_USER", artifact, drift.field, `The user changed ${partName(drift)} after the draft.`, "Keep the user's own edit.", "warning")
      : issue(drift.code, artifact, drift.field, `Protected ${document} content changed: ${partName(drift)}.`, "Regenerate through canonical composition; only skills and experience bullets may change.", "error")),
    expected: drift.expected,
    actual: drift.actual,
  }));
}

/** Findings about a line the person kept, or one that is no longer in the document, are done (U229). */
function stillOpen(loaded: LoadedApplication, finding: ValidationIssue): boolean {
  if (!/_GROUNDING_/.test(finding.code) || finding.severity === "error") return true;
  const sentence = findingSentence(finding);
  if (!sentence || !finding.explanation?.sentence) return true;
  return !loaded.keptLines.has(lineKey(sentence)) && inDocument(finding.code.startsWith("COVER") ? loaded.coverMarkdown : loaded.resumeMarkdown, sentence);
}

function oldContactIssues(loaded: LoadedApplication): ValidationIssue[] {
  if (loaded.sent) return [];
  return ([["resume", loaded.resumeName ?? "resume", loaded.resumeMarkdown], ["letter", "cover_letter.md", loaded.coverMarkdown]] as const).flatMap(([document, name, markdown]) => {
    const old = markdown ? oldContactDetails(contactHeader(markdown, document), loaded.contactChanges) : [];
    return old.length ? [issue("OLD_CONTACT_DETAILS", name, "contact", `The ${document} still shows the old ${old.join(" and ")}.`, "Change it in the document before you send it.", "warning")] : [];
  });
}

/** The same finding on its own, for the question before a PDF is made (src/renderer/pdf-question.ts). */
export async function oldContactFindings(workspacePath: string, jobId: string): Promise<ValidationIssue[]> {
  return oldContactIssues(await loadApplication(workspacePath, jobId));
}

function validateVisibleArtifacts(loaded: LoadedApplication, issues: ValidationIssue[]): void {
  issues.push(...oldContactIssues(loaded));
  issues.push(...confidentialNameIssues(
    [
      { name: loaded.resumeName ?? "resume", markdown: loaded.resumeMarkdown },
      { name: "cover_letter.md", markdown: loaded.coverMarkdown },
    ],
    loaded.candidateProfile?.truth.confidentialNames ?? [],
  ));
  if (!loaded.evaluationMarkdown) {
    issues.push(issue("EVALUATION_MISSING", "evaluation.md", null, "The application evaluation is missing.", "Create one concise evaluation containing score, matches, transferability, and gaps.", "error"));
  }
  if (loaded.evaluationMarkdown) {
    try {
      const bounded = loaded.snapshot
        ? normalizeEvidenceClassifications(loaded.evaluationMarkdown, loaded.snapshot)
        : { markdown: loaded.evaluationMarkdown, adjustments: [] };
      const scoring = scoreEvaluation(bounded.markdown, fitSettingsOf(loaded.snapshot));
      if (!scoring) {
        issues.push(issue("FIT_SCORING_UNVERIFIED", "evaluation.md", "Requirement Scoring", "The evaluation has no machine-checkable requirement scoring table.", "Future runs should include the required per-requirement classification table; keep this existing evaluation readable.", "warning"));
      } else {
        // The finalizer writes the score and confidence lines from this arithmetic and the app shows the
        // computed score, so a different number in an older file (e.g. after recalibration) is not flagged.
        for (const adjustment of bounded.adjustments.slice(0, 5)) {
          issues.push(issue(
            adjustment.evidenceChanged ? "FIT_EVIDENCE_REMAPPED" : "FIT_CLASSIFICATION_INFLATED",
            "evaluation.md",
            adjustment.requirement,
            adjustment.evidenceChanged
              ? adjustment.reason
              : `${adjustment.from.replaceAll("_", " ")} exceeds the evidence-backed maximum of ${adjustment.to.replaceAll("_", " ")}. ${adjustment.reason}`,
            adjustment.evidenceChanged
              ? "Use exact evidence IDs copied from the pinned application context in future runs. The deterministic routed replacement was used for this score."
              : "Use the calibrated classification shown in the evaluation and keep the Apply Recommendation separate from demonstrated fit.",
            "warning",
          ));
        }
      }
    } catch (error) {
      issues.push(issue("FIT_SCORING_INVALID", "evaluation.md", "Requirement Scoring", error instanceof Error ? error.message : String(error), "Correct the scoring table in the next explicit run; do not start an automatic repair loop.", "warning"));
    }
  }
  if (!loaded.resumeName || !loaded.resumeMarkdown) {
    issues.push(issue("RESUME_MISSING", "public resume", null, "The tailored resume is missing.", "Create the canonical company resume Markdown.", "error"));
  } else {
    collectError(issues, "RESUME_CONTENT_INVALID", loaded.resumeName, () => validateApplicationArtifact(loaded.resumeMarkdown!, "resume", { baseHasSummary: Boolean(loaded.snapshot?.canonicalResume?.summaryHeadingLine), baseHasEducation: !loaded.snapshot?.canonicalResume || Boolean(loaded.snapshot.canonicalResume.educationHeadingLine) }));
    if (loaded.snapshot?.canonicalResume) {
      issues.push(...protectedPartIssues(loaded, "resume", loaded.resumeName, loaded.resumeMarkdown));
    }
    // Keywords the evidence backs, not lines changed (#574, ledger R15): a suggestion, never forced, so it can't push
    // a draft to pile up keywords or invent one.
    const missing = loaded.snapshot ? missingKeywords(loaded.resumeMarkdown, loaded.evidence?.keywords ?? []) : [];
    if (missing.length) {
      issues.push(issue(
        "RESUME_KEYWORDS_MISSING",
        loaded.resumeName,
        "skillsAndExperience",
        `The posting asks for ${missing.join(", ")}. The candidate's evidence shows ${missing.length === 1 ? "it" : "them"}, but the resume doesn't say so.`,
        "Worth naming where it is true and fits, in a skills line or a bullet about that work. Leaving one out is fine; never add a skill the evidence doesn't show.",
        "warning",
      ));
    }
    // Only Agy says these words mean the skill, so the user sees each row and decides (#574). One message for all of
    // them: Checks and the evaluation say it once, then one line per skill.
    for (const { term, claim, scope } of loaded.snapshot ? rewordedMatches(loaded.evidence?.keywords ?? [], loaded.snapshot, loaded.resumeMarkdown) : []) {
      issues.push(issue(
        "RESUME_KEYWORD_REWORDED",
        loaded.resumeName,
        "skillsAndExperience",
        "Agy matched these skills to other words in your career files. If a line doesn't show the same thing, take that skill off the resume.",
        "Nothing to fix when the line shows the same work.",
        "warning",
        { sentence: `${term}: "${claim}"${scope ? ` Scope note: "${scope}"` : ""}`, claimType: "skills", evidenceIds: [], sources: [] },
      ));
    }
    // A rewritten bullet states regular work, not one client, partner, or person (#446; the skill owns the rule).
    const baselineBullets = (loaded.snapshot?.canonicalResume?.employers ?? []).flatMap((employer) => employer.originalBullets);
    for (const { bullet, found } of singleInstanceBullets(loaded.resumeMarkdown, baselineBullets).slice(0, 4)) {
      issues.push(issue(
        "RESUME_SINGLE_INSTANCE",
        loaded.resumeName,
        "experience",
        `The bullet "${bullet.length > 90 ? `${bullet.slice(0, 90)}…` : bullet}" is about one instance ("${found}").`,
        "Rewrite it as the work the candidate does regularly: make the client, partner, or person general (clients, partners, sales leadership), keep the method and result, and drop what identifies the one instance. Keep its evidenceIds.",
        "error",
      ));
    }
    const stats = resumeArtifactStats(loaded.resumeMarkdown);
    const footprint = loaded.snapshot?.baseResumeFootprint;
    const resumePlan = loaded.applicationContext?.resumePlan;
    // Ledger R3: never fewer bullets than the base resume; the plan's extra
    // bullet per role is optional, so only going over it is reported.
    const baseEmployers = loaded.snapshot?.canonicalResume?.employers ?? [];
    const baseTotal = baseEmployers.reduce((sum, employer) => sum + employer.originalBulletCount, 0);
    const plannedMax = resumePlan ? resumePlan.targetTotalBullets ?? resumePlan.employerTargets.reduce((sum, target) => sum + target.maxBullets, 0) : 0;
    if (resumePlan && (stats.bulletCount < baseTotal || stats.bulletCount > plannedMax)) {
      issues.push(issue(
        "RESUME_BULLET_PLAN_MISMATCH",
        loaded.resumeName,
        "bulletCount",
        stats.bulletCount < baseTotal
          ? `The resume has ${stats.bulletCount} experience bullets; the base resume has ${baseTotal}, so lines were dropped.`
          : `The resume has ${stats.bulletCount} experience bullets; this run planned at most ${plannedMax}.`,
        "In the next explicit run, keep every role's bullet count from the base resume, and add none beyond the plan.",
        // Fewer or more lines may be the user's own edit; no lines at all is a broken resume.
        stats.bulletCount === 0 ? "error" : "warning",
      ));
    }
    const currentEmployerTarget = resumePlan?.employerTargets[0];
    const currentBase = baseEmployers[0]?.originalBulletCount ?? 0;
    if (currentEmployerTarget && (stats.currentEmployerBulletCount < currentBase || stats.currentEmployerBulletCount > currentEmployerTarget.maxBullets)) {
      issues.push(issue(
        "RESUME_EMPLOYER_PLAN_MISMATCH",
        loaded.resumeName,
        "currentEmployerBulletCount",
        `The resume has ${stats.currentEmployerBulletCount} current-employer bullets; the base resume has ${currentBase} and this run allows up to ${currentEmployerTarget.maxBullets}.`,
        "In the next explicit run, keep the current role's bullets from the base resume, replacing weaker ones with stronger supported bullets.",
        "warning",
      ));
    }
    const minExpWordTolerance = Math.floor((footprint?.targetExperienceWordMin ?? 0) * 0.85);
    const maxExpWordTolerance = Math.ceil((footprint?.targetExperienceWordMax ?? Infinity) * 1.15);
    const minWordTolerance = Math.floor((footprint?.targetWordMin ?? 0) * 0.85);
    const maxWordTolerance = Math.ceil((footprint?.targetWordMax ?? Infinity) * 1.15);

    if (footprint?.targetExperienceWordMin && stats.experienceWordCount < minExpWordTolerance) {
      issues.push(issue("RESUME_EXPERIENCE_DENSITY_LOW", loaded.resumeName, "experienceWordCount", `The experience bullets contain ${stats.experienceWordCount} words; the preferred minimum is ${footprint.targetExperienceWordMin}.`, "Deepen supported bullets with method, scope, purpose, or documented impact in the next explicit run; never add filler or unsupported outcomes.", "warning"));
    } else if (footprint?.targetWordMin && stats.wordCount < minWordTolerance) {
      issues.push(issue("RESUME_DENSITY_LOW", loaded.resumeName, "wordCount", `The resume has ${stats.wordCount} words; the preferred minimum is ${footprint.targetWordMin}.`, "Review density if the exported page looks sparse; do not add unsupported content.", "warning"));
    }
    if (footprint?.targetExperienceWordMax && stats.experienceWordCount > maxExpWordTolerance) {
      issues.push(issue("RESUME_EXPERIENCE_DENSITY_HIGH", loaded.resumeName, "experienceWordCount", `The experience bullets contain ${stats.experienceWordCount} words; the preferred maximum is ${footprint.targetExperienceWordMax}.`, "Review readability and the PDF page count (the base resume's) without automatically deleting relevant truthful content.", "warning"));
    } else if (footprint?.targetWordMax && stats.wordCount > maxWordTolerance) {
      issues.push(issue("RESUME_DENSITY_HIGH", loaded.resumeName, "wordCount", `The resume has ${stats.wordCount} words; the preferred maximum is ${footprint.targetWordMax}.`, "Review density and the PDF page count (the base resume's) without deleting relevant truthful content automatically.", "warning"));
    }
  }
  if (loaded.snapshot?.coverLetterPlan?.write === false) {
    // No letter for this run: nothing to check, and nothing missing.
  } else if (!loaded.coverMarkdown) {
    issues.push(issue("COVER_LETTER_MISSING", "cover_letter.md", null, "The cover letter is missing.", "Create one concise employer-focused cover letter.", "error"));
  } else {
    let result: ReturnType<typeof validateApplicationArtifact> | null = null;
    try {
      result = validateApplicationArtifact(loaded.coverMarkdown, "cover-letter", { letterHardWordMax: loaded.applicationContext?.coverLetterBrief?.hardWordMax ?? null });
      if (loaded.snapshot?.canonicalResume) {
        issues.push(...protectedPartIssues(loaded, "letter", "cover_letter.md", loaded.coverMarkdown));
      }
    } catch (error) {
      issues.push(issue("COVER_LETTER_INVALID", "cover_letter.md", null, error instanceof Error ? error.message : String(error), "Leave the draft pending review; do not enter an automatic repair loop.", "error"));
    }
    if (!result) return;
    if (result.wordCount < 180) {
      issues.push(issue("COVER_LETTER_CONCISE", "cover_letter.md", "wordCount", `The cover letter has ${result.wordCount} words.`, "This is allowed; review whether the employer connection and career arc are sufficiently clear.", "warning"));
    }
    if ((result.paragraphCount ?? 0) < MIN_COVER_LETTER_PARAGRAPHS || (result.paragraphCount ?? 0) > MAX_COVER_LETTER_PARAGRAPHS) {
      issues.push(issue("COVER_LETTER_STRUCTURE", "cover_letter.md", "paragraphCount", `The cover letter has ${result.paragraphCount ?? 0} body paragraphs; 3-5 is preferred.`, "Review structure manually; do not pad the letter automatically.", "warning"));
    }
    const boilerplatePatterns = loaded.applicationContext?.coverLetterBrief?.prohibitedPatterns ?? [];
    const usedPattern = boilerplatePatterns.find((pattern) => loaded.coverMarkdown!.toLowerCase().includes(pattern.toLowerCase()));
    if (usedPattern) {
      issues.push(issue(
        "COVER_LETTER_BOILERPLATE",
        "cover_letter.md",
        "bodyParagraphs",
        `The cover letter reused a prohibited generic pattern: “${usedPattern}”.`,
        "Follow coverLetterBrief in the next explicit run: a plain first-person opening, concrete examples from the candidate's own work, and a short warm close.",
        "warning",
      ));
    }
    const tools = lettersTools(loaded.coverMarkdown, loaded.snapshot?.canonicalResume?.originalSkillsLines ?? []);
    // The Technical style may name up to two tools the evidence names (#423).
    if (tools.length >= (loaded.applicationContext?.coverLetterBrief?.focus === "technical" ? 3 : 2)) {
      issues.push(issue(
        "COVER_LETTER_TECHNICAL",
        "cover_letter.md",
        "bodyParagraphs",
        `The letter names tools from the resume's skills (${tools.slice(0, 4).join(", ")}).`,
        "The resume carries the tools. Tell who the candidate is: their path, why they moved, and how they work.",
        "warning",
      ));
    }
    const firstParagraph = coverLetterBodyParagraphs(loaded.coverMarkdown)[0] ?? "";
    const brief = loaded.applicationContext?.coverLetterBrief;
    const namesCandidate = /\b(?:I|my)\b/i.test(firstParagraph);
    const namesCompany = !brief?.company || firstParagraph.toLowerCase().includes(brief.company.toLowerCase());
    const namesRole = !brief?.role || firstParagraph.toLowerCase().includes(brief.role.toLowerCase());
    const bodyParagraphs = coverLetterBodyParagraphs(loaded.coverMarkdown);
    // The career story paragraph may run to 4 sentences; an examples-led letter keeps 3.
    const storyLed = STORY_LED_STYLES.has(brief?.focus ?? "career-story");
    const sentenceLimit = storyLed ? MAX_COVER_LETTER_SENTENCES_PER_PARAGRAPH + 1 : MAX_COVER_LETTER_SENTENCES_PER_PARAGRAPH;
    // The candidate's own paragraphs, kept from their base letter, are never asked to shrink (#397); nor is a tailored
    // paragraph no longer than the base letter's longest (#423).
    const baseLongest = Math.max(0, ...(brief?.baseLetter ?? []).map(sentenceCount));
    const denseIndex = bodyParagraphs.findIndex((paragraph) => sentenceCount(paragraph) > Math.max(sentenceLimit, baseLongest) && !keptFromBaseLetter(paragraph, brief?.baseLetter));
    if (denseIndex >= 0) {
      issues.push(issue(
        "COVER_LETTER_DENSE_PARAGRAPH",
        "cover_letter.md",
        `bodyParagraphs.${denseIndex}`,
        `Paragraph ${denseIndex + 1} has ${sentenceCount(bodyParagraphs[denseIndex]!)} sentences; at most ${sentenceLimit} reads well.`,
        storyLed ? "Keep each paragraph to one idea: the career story, then how you work now." : "Tell one or two examples properly instead of listing several.",
        "warning",
      ));
    }
    // With a base letter, the opening stays the candidate's and adds one line on why this company (#468).
    if (brief?.baseLetter?.length) {
      const { added, extra, companyLine } = openingAdditions(firstParagraph, brief.baseLetter);
      if (!companyLine) {
        issues.push(issue(
          "COVER_COMPANY_LINE_MISSING",
          "cover_letter.md",
          "bodyParagraphs.0",
          "The opening is your base letter's with no sentence on why this company.",
          "Add one sentence to the opening on what the company is trying to do and who it helps, in plain words.",
          "warning",
        ));
      }
      if (extra > 0) {
        issues.push(issue(
          "COVER_OPENING_REWRITTEN",
          "cover_letter.md",
          "bodyParagraphs.0",
          `The opening adds ${added.length} sentences to your base letter's; it keeps your opening and adds one line about this company.`,
          "Keep the base letter's opening sentences word for word, name the role, and add one sentence on why this company.",
          "warning",
        ));
      }
      const terms = openingProductTerms(added, loaded.jobDescriptionText ?? "", [brief.company, brief.role]);
      if (terms.length) {
        issues.push(issue(
          "COVER_COMPANY_LINE_PRODUCT",
          "cover_letter.md",
          "bodyParagraphs.0",
          `The opening names the posting's tools or products (${terms.join(", ")}).`,
          "Say what the company is trying to do and who it helps, in plain words; leave its products and tools out.",
          "warning",
        ));
      }
    }
    const scenes = storyLed ? scenarioParagraphs(bodyParagraphs) : [];
    if (scenes.length >= 2) {
      issues.push(issue(
        "COVER_LETTER_SCENARIO_HEAVY",
        "cover_letter.md",
        `bodyParagraphs.${scenes[0]}`,
        `${scenes.length} paragraphs tell a scene ("${bodyParagraphs[scenes[0]!]!.split(/\s+/).slice(0, 8).join(" ")}…") instead of the career story.`,
        "Tell where you started, why you moved, and how you work now; keep at most one concrete detail, woven in rather than told as a scene.",
        "warning",
      ));
    }
    const echoes = jobDescriptionEchoes(loaded.coverMarkdown, loaded.jobDescriptionText ?? "", [brief?.company, brief?.role]);
    if (echoes.length) {
      issues.push(issue(
        "COVER_LETTER_ECHOES_JD",
        "cover_letter.md",
        "bodyParagraphs",
        `The letter repeats job-description wording: “${echoes[0]}”.`,
        "Describe the candidate's own work in their own words; don't mirror the posting.",
        "warning",
      ));
    }
    const restated = restatedRequirements(loaded.coverMarkdown.replace(/^[\s\S]*?\n(?:dear|to whom)[^\n]*\n/i, ""), postingRecordFor(loaded.jobDescriptionText ?? "").requiredItems);
    if (restated.length) {
      issues.push(issue(
        "COVER_LETTER_RESTATES_REQUIREMENT",
        "cover_letter.md",
        "bodyParagraphs",
        `A letter sentence restates a requirement instead of telling your work: “${restated[0]!.sentence}”.`,
        "Replace it with a real example from your evidence, or cut it; the resume and interview cover the checklist.",
        "warning",
      ));
    }
    const employerSentences = openingSentencesNotAboutCandidate(firstParagraph);
    if (employerSentences.length) {
      issues.push(issue(
        "COVER_LETTER_OPENING_ABOUT_EMPLOYER",
        "cover_letter.md",
        "bodyParagraphs.0",
        `The opening explains the employer or the job instead of the candidate: “${employerSentences[0]}”`,
        "Keep the opening about the candidate: why they are applying and who they are. Do not explain the employer's business back to them.",
        "warning",
      ));
    }
    if (!namesCandidate || !namesCompany || !namesRole) {
      issues.push(issue(
        "COVER_LETTER_INTRO_IMPERSONAL",
        "cover_letter.md",
        "bodyParagraphs.0",
        "The opening does not clearly introduce the candidate, company, and role.",
        "Start with a plain first-person sentence grounded in the candidate profile, then connect the documented career progression to the work.",
        "warning",
      ));
    }
  }
}

/** Validates the claim map; returns the stretch score for the drafts it covers (null when it can't be read). */
/**
 * Lines that reach further than the candidate's framing setting allows (#36). Below the default, a line framed
 * stronger than the setting is a warning; at "beyond", unsupported lines are allowed but listed so each can be kept
 * or reverted. The grounding check's own warnings still apply at every setting.
 */
const inDocument = (markdown: string | null, text: string) => Boolean(markdown) && lineKey(markdown!).includes(lineKey(text));

/** The lines the framing setting flags: past the setting, or (at "beyond") past the evidence. */
export function linesPastFraming(lines: RatedLine[], stop: FramingStop): RatedLine[] {
  return stop === "beyond" ? lines.filter((line) => line.level === 3) : lines.filter((line) => line.level > FRAMING_MAX_LEVEL[stop]);
}

/** Flagged lines with what Revert would put back and whether the user kept them; kept lines raise no warning (#97). */
function flaggedFramingLines(loaded: LoadedApplication, lines: RatedLine[], stop: FramingStop): FramingLine[] {
  const baseline = loaded.snapshot?.canonicalResume ?? null;
  return linesPastFraming(lines, stop).map((line) => ({
    text: line.text,
    artifact: line.artifact,
    level: line.level,
    reason: line.reason,
    revertTo: line.artifact === "resume" && baseline && loaded.resumeMarkdown ? baseBulletInPlace(loaded.resumeMarkdown, baseline, line.text, lineKey) : null,
    kept: loaded.keptLines.has(lineKey(line.text)),
  }));
}

export function framingIssues(lines: RatedLine[], stop: FramingStop): ValidationIssue[] {
  const max = FRAMING_MAX_LEVEL[stop];
  if (stop === "beyond") {
    const beyond = lines.filter((line) => line.level === 3);
    return beyond.length ? [issue("LINES_BEYOND_EVIDENCE", beyond[0]!.artifact === "resume" ? "resume" : "cover_letter.md", null,
      `${beyond.length} line${beyond.length === 1 ? " goes" : "s go"} past the evidence, as your framing setting allows: ${beyond.slice(0, 3).map((line) => `"${line.text.slice(0, 90)}"`).join("; ")}.`,
      "Read each before you send: keep it only if you can explain it in an interview, or reword it closer to your evidence.", "warning")] : [];
  }
  return lines.filter((line) => line.level > max).slice(0, 10).map((line) => issue("LINE_PAST_FRAMING_SETTING", line.artifact === "resume" ? "resume" : "cover_letter.md", null,
    `"${line.text.slice(0, 120)}" reaches further than your framing setting (${FRAMING_LABELS[stop].toLowerCase()}): ${line.reason}`,
    "Reword it closer to the cited evidence, or change the setting in Agy → Behavior.", "warning"));
}

function validateEvidenceMap(loaded: LoadedApplication, issues: ValidationIssue[], paperwork: ValidationIssue[]): (StretchScore & { lines: RatedLine[] }) | null {
  if (loaded.evidenceUnreadable || !loaded.evidence) {
    issues.push(issue("EVIDENCE_MAP_INCOMPLETE", ".sensei/application_evidence.json", null, "The compact evidence map is missing or malformed.", "The drafts remain reviewable, but their claim grounding is not fully machine-verified.", "warning"));
    return null;
  }
  const letter = loaded.evidence.coverLetter && loaded.coverMarkdown ? loaded.evidence.coverLetter : null;
  if (!loaded.run || !loaded.snapshot || !loaded.resumeName || !loaded.resumeMarkdown || (!letter && loaded.snapshot.coverLetterPlan?.write !== false)) return null;
  for (const [field, expected, actual] of [
    ["applicationRunId", loaded.run.runId, loaded.evidence.applicationRunId],
    ["evidenceSnapshotId", loaded.snapshot.snapshotId, loaded.evidence.evidenceSnapshotId],
    ["manifestHash", loaded.snapshot.manifestHash, loaded.evidence.manifestHash],
    ["baseResumePath", loaded.snapshot.baseResumePath, loaded.evidence.baseResumePath],
  ] as const) {
    if (actual !== expected) issues.push(issue("EVIDENCE_MAP_MISMATCH", ".sensei/application_evidence.json", field, `The evidence map has the wrong ${field}.`, "Stop and leave the drafts pending review; do not patch identifiers.", "error"));
  }
  if (loaded.evidence.resume.publicArtifact !== loaded.resumeName) {
    issues.push(issue("EVIDENCE_MAP_MISMATCH", ".sensei/application_evidence.json", "resume.publicArtifact", "The evidence map identifies another resume.", "Stop and leave the drafts pending review.", "error"));
  }
  const { resumeLines, letterLines } = truthLines(loaded);
  const sources = { snapshot: loaded.snapshot, baseLetter: loaded.baseLetter, keywords: loaded.evidence.keywords };
  const resumeFailures = claimIssues(issues, "RESUME_GROUNDING_INVALID", truthFailures(resumeLines, sources));
  const coverFailures = claimIssues(issues, "COVER_GROUNDING_INVALID", truthFailures(letterLines, sources));
  const untrue = new Set([...resumeFailures, ...coverFailures].map((failure) => lineKey(failure.explanation.sentence ?? "")));
  collectClaimIssues(paperwork, issues, untrue, "RESUME_GROUNDING_INVALID", (claimFailures) => validateResumeAuditJson(
    resumeAuditFromEvidence(loaded.evidence!),
    {
      publicMarkdown: loaded.resumeMarkdown!,
      publicArtifactName: loaded.resumeName!,
      snapshot: loaded.snapshot!,
      applicationRunId: loaded.run!.runId,
      leanEvidenceMap: true,
      keywords: loaded.evidence!.keywords,
      claimFailures,
    },
  ));
  if (letter) collectClaimIssues(paperwork, issues, untrue, "COVER_GROUNDING_INVALID", (claimFailures) => validateCoverLetterAuditJson(
    coverAuditFromEvidence(loaded.evidence!, letter),
    {
      publicMarkdown: loaded.coverMarkdown!,
      publicArtifactName: "cover_letter.md",
      snapshot: loaded.snapshot!,
      applicationRunId: loaded.run!.runId,
      claimFailures,
      baseLetter: loaded.baseLetter,
    },
  ));
  const snapshot = loaded.snapshot;
  return scoreStretch({
    lines: [
      ...loaded.evidence.resume.claimMappings.map((mapping) => ({ text: mapping.publicText, claimType: mapping.claimType, evidenceIds: mapping.evidenceIds, artifact: "resume" as const })),
      ...(letter?.claimMappings ?? []).map((mapping) => ({ text: mapping.publicText, claimType: mapping.claimType, evidenceIds: mapping.evidenceIds, artifact: "cover-letter" as const })),
    ],
    baselineLines: [
      ...(snapshot.canonicalResume?.employers.flatMap((employer) => employer.originalBullets) ?? []),
      ...(snapshot.canonicalResume?.originalSkillsLines ?? []),
    ],
    rowText: new Map(snapshot.evidenceRows.map((row) => [row.evidenceId, `${row.claim} ${row.scope}`])),
    // Lines nothing the person has shows. How well Agy cited (corroboration, routing, labels) is paperwork, not inflation.
    unsupported: [...resumeFailures, ...coverFailures]
      .map((failure) => ({ text: failure.explanation.sentence ?? "", reason: failure.message }))
      .filter((line) => line.text),
  });
}

function resumeAuditFromEvidence(evidence: ApplicationEvidence) {
  return {
    schemaVersion: 1 as const,
    artifactType: "resume" as const,
    publicArtifact: evidence.resume.publicArtifact,
    validationStatus: "passed" as const,
    applicationRunId: evidence.applicationRunId,
    evidenceSnapshotId: evidence.evidenceSnapshotId,
    manifestHash: evidence.manifestHash,
    baseResumePath: evidence.baseResumePath,
    claimMappings: evidence.resume.claimMappings,
    sideBySideChanges: [],
    suggestedAdditionalBullets: [],
    metricOpportunities: [],
  };
}

function coverAuditFromEvidence(evidence: ApplicationEvidence, letter: NonNullable<ApplicationEvidence["coverLetter"]>) {
  return {
    schemaVersion: 1 as const,
    artifactType: "cover-letter" as const,
    publicArtifact: "cover_letter.md" as const,
    validationStatus: "passed" as const,
    applicationRunId: evidence.applicationRunId,
    evidenceSnapshotId: evidence.evidenceSnapshotId,
    manifestHash: evidence.manifestHash,
    baseResumePath: evidence.baseResumePath,
    claimMappings: letter.claimMappings,
    careerArc: letter.careerArc,
  };
}

/** The job's resume Markdown among its files: `<prefix>_<Company>_Resume.md`. */
export function resumeFileIn(files: string[], artifactPrefix: string | null | undefined): string | null {
  const escapedPrefix = artifactPrefix?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const resumePattern = escapedPrefix
    ? new RegExp(`^${escapedPrefix}_[A-Za-z0-9][A-Za-z0-9_-]*_Resume\\.md$`)
    : new RegExp(`^${FILE_PREFIX}_[A-Za-z0-9][A-Za-z0-9_-]*_Resume\\.md$`, "u");
  return files.find((name) => resumePattern.test(name)) ?? null;
}

/**
 * Every evidence ID the finished draft cites (U135, 2026-12-19): the claim audit (`application_evidence.json`) and
 * the bundle Agy handed over (resume bullets, skills, letter sentences, fit ratings). Null when the draft recorded
 * none, so the stale check falls back to whole files. A listed keyword's rows count only when the app kept it as held,
 * studied or close (#574).
 */
export async function citedEvidenceIds(statePath: string, evidence: unknown): Promise<Set<string> | null> {
  const ids = new Set<string>();
  const collect = (value: unknown, key = ""): void => {
    if (Array.isArray(value)) { for (const item of value) collect(item, key); return; }
    if (value && typeof value === "object") { for (const [name, item] of Object.entries(value)) if (name !== "keywords") collect(item, name); return; }
    if (typeof value === "string" && (key === "evidenceIds" || key === "evidenceId") && value.trim()) ids.add(value.trim());
  };
  collect(evidence);
  collect((evidence as Partial<ApplicationEvidence> | null)?.keywords?.filter((keyword) => keyword.status !== "not_backed"));
  collect(await readFile(join(statePath, "application_bundle.json"), "utf8").then((raw) => JSON.parse(raw) as unknown).catch(() => null));
  return ids.size ? ids : null;
}

export async function loadApplication(workspacePath: string, jobId: string): Promise<LoadedApplication> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(jobId)) throw new Error("The canonical job ID is invalid.");
  const workspace = resolve(workspacePath);
  const jobPath = assertInsideWorkspace(workspace, join(workspace, "jobs", jobId));
  if (!(await stat(jobPath).catch(() => null))?.isDirectory()) throw new Error(`The canonical job workspace does not exist: jobs/${jobId}.`);
  const statePath = assertInsideWorkspace(workspace, join(jobPath, ".sensei"));
  const files = await readdir(jobPath);
  const candidateProfile = await readCandidateProfile(workspace);
  const resumeName = resumeFileIn(files, candidateProfile?.identity.artifactPrefix);
  const manifest = await readOptionalJson(join(workspace, ".sensei", "active-context.json"), contextManifestSchema);
  const evidenceResult = await readJsonState(join(statePath, "application_evidence.json"), applicationEvidenceSchema);
  const applicationContext = await readOptionalJson(join(statePath, "application_context.json"), applicationContextSchema);
  const snapshot = await readStateWithLegacy(statePath, jobPath, "evidence_snapshot.json", evidenceSnapshotSchema);
  const tracker = await readJobTracker(jobPath).catch(() => null);
  const pdfs = await readdir(join(jobPath, "pdfs")).catch(() => [] as string[]);
  const loaded: LoadedApplication = {
    baseLetter: await baseLetterOf(workspace, statePath, applicationContext, candidateProfile),
    jobPath,
    statePath,
    run: await readStateWithLegacy(statePath, jobPath, "application_run.json", applicationRunSchema),
    snapshot,
    evidence: evidenceResult.value,
    evidenceUnreadable: evidenceResult.exists && !evidenceResult.value,
    manifestHash: manifest ? currentManifestHash(manifest, snapshot?.manifestHash) : null,
    changedSources: snapshot ? await changedSnapshotSources(workspace, snapshot, await citedEvidenceIds(statePath, evidenceResult.value)) : [],
    evaluationMarkdown: await readOptionalText(join(jobPath, "evaluation.md")),
    resumeName,
    resumeMarkdown: resumeName ? await readOptionalText(join(jobPath, resumeName)) : null,
    coverMarkdown: await readOptionalText(join(jobPath, "cover_letter.md")),
    keptLines: new Set((await readOptionalJson(join(statePath, FRAMING_CHOICES_FILE), framingChoicesSchema))?.kept.map(lineKey) ?? []),
    documentState: await readDocumentState(workspace, jobId),
    applicationContext,
    candidateProfile,
    jobDescriptionText: await readOptionalText(join(jobPath, "original_jd.md")) ?? await readOptionalText(join(jobPath, "original_jd.txt")),
    contactChanges: await readContactChanges(workspace),
    sent: Boolean(tracker?.archivedAt) || effectiveStatus({ tracker, hasApplicationMaterials: Boolean(resumeName), interviewRoundLabel: null, hasPdfs: pdfs.some((name) => /\.pdf$/i.test(name)) }) !== "saved",
  };
  // A run that writes no letter (src/shared/cover-letter-policy.ts) ignores any cover_letter.md left from an older run.
  if (loaded.snapshot?.coverLetterPlan?.write === false) loaded.coverMarkdown = null;
  return loaded;
}

async function baseLetterOf(workspace: string, statePath: string, context: ApplicationContext | null, profile: CandidateProfile | null): Promise<string[]> {
  if (context) { if (context.coverLetterBrief?.baseLetter?.length) return context.coverLetterBrief.baseLetter; }
  else {
    // A run file in an older form still holds the letter.
    const saved = await readOptionalJson(join(statePath, "application_context.json"), { parse: (value: unknown) => (value as { coverLetterBrief?: { baseLetter?: unknown } } | null)?.coverLetterBrief?.baseLetter });
    if (Array.isArray(saved) && saved.length && saved.every((part) => typeof part === "string")) return saved;
  }
  return (await readBaseCoverLetter(workspace, profile).catch(() => null))?.paragraphs ?? [];
}

async function readStateWithLegacy<T>(statePath: string, jobPath: string, name: string, schema: { parse(value: unknown): T }): Promise<T | null> {
  return await readOptionalJson(join(statePath, name), schema) ?? readOptionalJson(join(jobPath, name), schema);
}

async function readJsonState<T>(path: string, schema: { parse(value: unknown): T }): Promise<{ exists: boolean; value: T | null }> {
  const raw = await readFile(path, "utf8").catch(() => null);
  if (raw === null) return { exists: false, value: null };
  try {
    return { exists: true, value: schema.parse(JSON.parse(raw)) };
  } catch {
    return { exists: true, value: null };
  }
}

const MAX_CLAIM_ISSUES = 10;
/** Every line of the documents that is checked for truth, with the rows Agy cited for it, if any. */
function truthLines(loaded: LoadedApplication): { resumeLines: TruthLine[]; letterLines: TruthLine[] } {
  const cited = (mappings: Array<{ publicText: string; evidenceIds: string[] }> = []) => {
    const ids = new Map(mappings.map((mapping) => [lineKey(mapping.publicText), mapping.evidenceIds]));
    return (text: string) => ids.get(lineKey(text)) ?? [];
  };
  const resumeIds = cited(loaded.evidence?.resume.claimMappings), letterIds = cited(loaded.evidence?.coverLetter?.claimMappings);
  const resume = loaded.resumeMarkdown ?? "";
  const mapped = new Set([...(loaded.evidence?.resume.claimMappings ?? []), ...(loaded.evidence?.coverLetter?.claimMappings ?? [])].map((mapping) => lineKey(mapping.publicText)));
  const saved = { resume: loaded.documentState.saved.resume === fingerprint(resume), letter: loaded.documentState.saved.letter === fingerprint(loaded.coverMarkdown ?? "") };
  // The person's own words are asked about only for a tool or number nothing shows (U229).
  const byHand = (document: "resume" | "letter", text: string) => saved[document] && !mapped.has(lineKey(text));
  return {
    resumeLines: [
      ...(loaded.snapshot?.canonicalResume?.employers ?? []).flatMap(({ name }) => employerBullets(resume, name).map((text) => ({ text, kind: "bullet" as const, employer: name, evidenceIds: resumeIds(text), byHand: byHand("resume", text) }))),
      ...skillSectionLines(resume).map((text) => ({ text, kind: "skills" as const, evidenceIds: resumeIds(text), byHand: byHand("resume", text) })),
    ],
    letterLines: loaded.coverMarkdown ? coverLetterBodyParagraphs(loaded.coverMarkdown).flatMap(splitSentences).map((text) => ({ text, kind: "sentence" as const, evidenceIds: letterIds(text), byHand: byHand("letter", text) })) : [],
  };
}

/** How well Agy cited: for Agy and the diagnostics file, never shown to the person (#515). A line already found untrue is left out; the denylist is the person's own rule and stays a warning. */
function collectClaimIssues(paperwork: ValidationIssue[], issues: ValidationIssue[], untrue: Set<string>, code: string, run: (claimFailures: ClaimFailure[]) => unknown): void {
  const claimFailures: ClaimFailure[] = [];
  collectError(paperwork, code, ".sensei/application_evidence.json", () => run(claimFailures), "warning");
  for (const failure of claimFailures.filter(({ explanation }) => explanation.claimType === "denylist")) {
    issues.push(issue(code, ".sensei/application_evidence.json", null, failure.message, "Take out what the person asked to keep out of applications.", "warning"));
  }
  claimIssues(paperwork, code, claimFailures.filter((failure) => failure.explanation.claimType !== "denylist" && !untrue.has(lineKey(failure.explanation.sentence ?? ""))));
}

/** Names every failing line with the rows it cited. A stale manifest is MANIFEST_STALE's job, so it is not repeated here. */
function claimIssues(issues: ValidationIssue[], code: string, claimFailures: ClaimFailure[]): ClaimFailure[] {
  const hint = "Cite the evidence row that names or spells out the claim's terms, or reword the line to what the row says.";
  for (const failure of claimFailures.slice(0, MAX_CLAIM_ISSUES)) {
    issues.push(issue(code, ".sensei/application_evidence.json", null, failure.message, hint, "warning", failure.explanation));
  }
  if (claimFailures.length > MAX_CLAIM_ISSUES) {
    issues.push(issue(code, ".sensei/application_evidence.json", null, `${claimFailures.length - MAX_CLAIM_ISSUES} more lines have the same kind of grounding problem.`, hint, "warning"));
  }
  return claimFailures;
}

function collectError(
  issues: ValidationIssue[],
  code: string,
  artifact: string,
  operation: () => unknown,
  severity: "error" | "warning" = "error",
): void {
  try {
    operation();
  } catch (error) {
    issues.push(issue(
      code,
      artifact,
      null,
      error instanceof Error ? error.message : String(error),
      "Keep the generated documents available for human review; do not enter an automatic repair loop.",
      severity,
      error instanceof ClaimValidationError ? error.explanation : null,
    ));
  }
}

function issue(
  code: string,
  artifact: string,
  field: string | null,
  message: string,
  repairHint: string,
  severity: "error" | "warning",
  explanation: ValidationIssue["explanation"] = null,
): ValidationIssue {
  return { code, artifact, field, message, expected: null, actual: null, repairHint, severity, explanation };
}

/** Agy's three evaluation lines from the bundle (#306); null for older runs or an unreadable bundle. */
async function agyEvaluationNotes(workspacePath: string, jobId: string): Promise<{ topStrength: string | null; mainGap: string | null; recommendation: string | null } | null> {
  const raw = await readOptionalText(join(workspacePath, "jobs", jobId, ".sensei", "application_bundle.json"));
  if (!raw) return null;
  try {
    const parsed = agyEvaluationSchema.safeParse((JSON.parse(raw) as { evaluation?: unknown }).evaluation);
    return parsed.success ? parsed.data : null;
  } catch { return null; }
}

async function readOptionalText(path: string): Promise<string | null> {
  return readFile(path, "utf8").catch(() => null);
}

async function readOptionalJson<T>(path: string, schema: { parse(value: unknown): T }): Promise<T | null> {
  return readTextFile(path).then((value) => schema.parse(JSON.parse(value))).catch(() => null);
}

/**
 * Tools, languages, and platforms from the candidate's own skills lines that the letter names (#383). Read from the
 * base resume, so it works for any field: a nurse's "Epic" and an engineer's "Python" are both tools here.
 */
export function lettersTools(letter: string, skillsLines: string[]): string[] {
  const body = coverLetterBodyParagraphs(letter).join(" ");
  const items = skillsLines.flatMap((line) => line.replace(/[*_`]/g, "").split(":").slice(1).join(":").split(/[,;|•]/))
    .map((item) => item.replace(/\(.*?\)/g, "").trim())
    .filter((item) => item.length >= 2 && item.split(/\s+/).length <= 3);
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [...new Set(items.filter((item) => new RegExp(`(?<![\\w-])${escape(item)}(?![\\w-])`, /^[A-Z0-9]{2,}$/.test(item) ? "" : "i").test(body)))];
}
