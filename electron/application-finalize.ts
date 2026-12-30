import { markDraftStopped } from "./run-status";
import type { ModelPick } from "../src/shared/agy-models";
import { recordUsage } from "./agy-usage";
import { readFile, stat } from "node:fs/promises";
import { recruiterDefaultsFor } from "./recruiter-defaults";
import { postingRecordFor } from "./posting-record";
import { basename, join, resolve } from "node:path";
import {
  applicationContextSchema,
  agyBundleSchema,
  stampBundle,
  type AgyBundle,
  applicationDraftSchema,
  applicationEvidenceSchema,
  applicationRunSchema,
  applicationValidationReportSchema,
  evidenceSnapshotSchema,
  type ApplicationValidationReport,
  type ApplicationBundle,
  type ApplicationDraft,
  type ApplicationEvidence,
  type EvidenceSnapshot,
  type ApplicationRun,
  type ValidationIssue, type CheckedApplicationBundle, type ExpandedApplicationBundle, type ApplicationContext } from "../src/shared/schemas";
import {
  canonicalCoverLetterDrifts,
  canonicalResumeDrifts,
  composeCanonicalCoverLetter,
  composeCanonicalResume,
  summaryIsEditable,
  nthRole,
  roleOccurrence,
} from "./canonical-resume";
import { pruneUnsupportedSkills } from "./application-artifacts";
import { checkKeywords, missingKeywords, usableRows } from "./keyword-check";
import { mendSkills, restoreSkillOrder } from "./resume-guards";
import { withBaseLanguages } from "./spoken-languages";
import { changedSnapshotSources } from "./evidence-snapshot";
import { mergeEvaluationAudit } from "./evaluation-audit";
import { evaluationMarkdownFromAgy } from "../src/shared/evaluation";
import { fitSettingsOf, gateStatusFor, nameUnrated, normalizeEvaluationScore, scoreEvaluation } from "./fit-scoring";
import { citedEvidenceIds, validateJobApplication } from "./application-validation";
import { writeJsonAtomic, writeTextAtomic, readTextFile } from "./persistence";
import { assertInsideWorkspace } from "./workspace";
import { companyArgument, recordJobCompany } from "./job-company";
import { readCandidateAreas, readCandidateProfile } from "./candidate-profile";
import { theirWords } from "../src/shared/whose";

/**
 * How a failed finalize tells Agy what to do next (#109). A "Fix" error is something Agy can correct in its own draft
 * (the bundle, or the company name), so the pipeline skill allows one more finalize; anything else stops the run.
 * Step 6 of the application pipeline skill owns the retry rule; these two prefixes are the only signal it reads.
 */
export const FIX_DRAFT = "Fix the draft and run finalize once more:";
export const STOP_RUN = "Stop: begin a fresh run.";
const BUNDLE = ".sensei/application_bundle.json";

/** The message a finalize failure prints: labeled Fix or Stop. */
export function finalizeFailureMessage(message: string): string {
  return message.startsWith(FIX_DRAFT) || message.startsWith(STOP_RUN) ? message : `${STOP_RUN} ${message}`;
}

class ApplicationInputError extends Error {
  constructor(
    readonly artifact: string,
    readonly cause: unknown,
  ) {
    super(`Invalid application input: ${artifact}`);
  }
}

async function readJson<T>(path: string, artifact: string, schema: { parse(value: unknown): T }): Promise<T> {
  try {
    return schema.parse(JSON.parse(await readTextFile(path)));
  } catch (error: unknown) {
    throw new ApplicationInputError(artifact, error);
  }
}

async function readOptionalBundle(path: string): Promise<AgyBundle | null> {
  try {
    return agyBundleSchema.parse(JSON.parse(await readFile(path, "utf8")));
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    throw new ApplicationInputError(BUNDLE, error);
  }
}

function publicResumeName(prefix: string, company: string | null | undefined): string {
  const token = (company ?? "Company").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "Company";
  return `${prefix}_${token}_Resume.md`;
}

const employerKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "").replace(/inc$/, "");

/** A role's base-resume bullets, with the evidence IDs the context gave them. */
function baselineBullets(canonical: NonNullable<EvidenceSnapshot["canonicalResume"]>, context: ApplicationContext | null, name: string, occurrence = 0): Array<{ text: string; evidenceIds: string[] }> {
  // Several roles at one employer are told apart by occurrence (roleOccurrence in canonical-resume.ts).
  const template = nthRole(context?.schemaVersion === 2 ? context.resumeTemplate.employers : [], name, occurrence, employerKey);
  const bullets = template?.baselineBullets?.length
    ? template.baselineBullets
    : (nthRole(canonical.employers, name, occurrence, employerKey)?.originalBullets ?? []).map((text) => ({ text, evidenceIds: [] as string[] }));
  return bullets.map((bullet) => ({ text: bullet.text, evidenceIds: [...bullet.evidenceIds] }));
}

/**
 * Fills in baseline references ({ baseline: N }) and employers the model left out, so the
 * model never has to retype unchanged base-resume bullets. Output order follows the base resume.
 */
export function expandBundleBaselines(
  bundle: CheckedApplicationBundle,
  canonical: NonNullable<EvidenceSnapshot["canonicalResume"]>,
  context: ApplicationContext | null,
): ExpandedApplicationBundle {
  const key = employerKey;
  const baselineOf = (name: string, occurrence = 0) => baselineBullets(canonical, context, name, occurrence);
  const expand = (name: string, bullets: ApplicationBundle["resume"]["employers"][number]["bullets"], occurrence = 0) => bullets.map((bullet) => {
    if (!("baseline" in bullet)) return bullet;
    const reference = baselineOf(name, occurrence)[bullet.baseline - 1];
    if (!reference) {
      throw new ApplicationInputError(BUNDLE, new Error(`${name} has no base-resume bullet ${bullet.baseline}.`));
    }
    return reference;
  });
  const drafted = bundle.resume.employers;
  const warnings: string[] = [];
  const rowEmployer = new Map((context?.schemaVersion === 2 ? context.evidenceRows ?? [] : []).map((row) => [row.evidenceId, row.employer ?? ""]));
  const employers = canonical.employers.map((employer, index) => {
    const occurrence = roleOccurrence(canonical.employers, index, key);
    const match = nthRole(drafted, employer.name, occurrence, key);
    if (!match) return { name: employer.name, bullets: baselineOf(employer.name, occurrence) };
    const bullets = expand(employer.name, match.bullets, occurrence);
    // Earlier roles stay exactly as in the base resume unless every changed bullet cites that employer's evidence.
    if (index > 0) {
      const original = new Set(baselineOf(employer.name, occurrence).map((bullet) => key(bullet.text)));
      const unbacked = bullets.filter((bullet) => !original.has(key(bullet.text))
        && !bullet.evidenceIds.some((id) => key(rowEmployer.get(id) ?? "") === key(employer.name)));
      if (unbacked.length) {
        warnings.push(`Kept ${employer.name} as in the base resume: ${unbacked.length} changed bullet(s) cited no ${employer.name} evidence.`);
        return { name: employer.name, bullets: baselineOf(employer.name, occurrence) };
      }
    }
    return { name: match.name, bullets };
  });
  // Employers that don't match the base resume pass through so validation can report them.
  for (const extra of drafted.filter((candidate) => !canonical.employers.some((employer) => key(employer.name) === key(candidate.name)))) {
    employers.push({ name: extra.name, bullets: expand(extra.name, extra.bullets) });
  }
  return { ...bundle, warnings: [...bundle.warnings, ...warnings], resume: { ...(bundle.resume.summary ? { summary: bundle.resume.summary } : {}), skillsLines: bundle.resume.skillsLines, employers } };
}

/** Removes skills nothing names, or Agy ruled out (see `pruneUnsupportedSkills`) and records what went. */
export function pruneBundleSkills(bundle: ExpandedApplicationBundle, snapshot: EvidenceSnapshot): ExpandedApplicationBundle {
  const removed: string[] = [];
  const skillsLines = bundle.resume.skillsLines.flatMap((line) => {
    const pruned = pruneUnsupportedSkills(line.text, line.evidenceIds, snapshot, bundle.keywords);
    removed.push(...pruned.removed);
    return pruned.text ? [{ ...line, text: pruned.text }] : [];
  });
  if (!removed.length) return bundle;
  return { ...bundle, warnings: [...bundle.warnings, `${theirWords("Removed skills your evidence and base resume don't name, or Agy marked as not backed:")} ${removed.join(", ")}.`], resume: { ...bundle.resume, skillsLines } };
}

/** Puts the base resume's spoken languages in place of the draft's and names what that leaves out (`withBaseLanguages` owns the rule, #738). */
export function keepBaseLanguages(bundle: ExpandedApplicationBundle, snapshot: EvidenceSnapshot): ExpandedApplicationBundle {
  if (!snapshot.canonicalResume) return bundle;
  const drafted = bundle.resume.skillsLines;
  const { lines, leftOut } = withBaseLanguages(snapshot.canonicalResume, drafted.map((line) => line.text));
  const skillsLines = lines.map(({ text, from }) => {
    if (from !== null) return { ...drafted[from]!, text };
    // The base resume's own line cites its own row, so the evidence map points to what the resume says.
    const row = `base:skills:${snapshot.canonicalResume!.originalSkillsLines.indexOf(text) + 1}`;
    return { text, evidenceIds: usableRows(snapshot).some(({ evidenceId }) => evidenceId === row) ? [row] : [] };
  });
  const warnings = leftOut.length ? [`${theirWords("Left out of the skills, because your base resume doesn't say it:")} ${leftOut.join(", ")}.`] : [];
  return { ...bundle, warnings: [...bundle.warnings, ...warnings], resume: { ...bundle.resume, skillsLines } };
}

/** Mends dropped base skills, studied skills and copied duties (`mendSkills` owns the rule, #612). */
export function mendBundleSkills(bundle: ExpandedApplicationBundle, snapshot: EvidenceSnapshot): ExpandedApplicationBundle {
  const bullets = bundle.resume.employers.flatMap((employer) => employer.bullets.map((bullet) => bullet.text));
  const { lines, notes } = mendSkills(bundle.resume.skillsLines, bullets, snapshot, bundle.keywords);
  return notes.length ? { ...bundle, warnings: [...bundle.warnings, ...notes], resume: { ...bundle.resume, skillsLines: lines } } : bundle;
}

/** Puts back skills that only changed order (electron/resume-guards.ts owns the rule, #574). */
export function putBackSkillOrder(bundle: ExpandedApplicationBundle, snapshot: EvidenceSnapshot): ExpandedApplicationBundle {
  if (!snapshot.canonicalResume) return bundle;
  const { lines, putBack } = restoreSkillOrder(bundle.resume.skillsLines, snapshot.canonicalResume.originalSkillsLines);
  return putBack.length ? { ...bundle, warnings: [...bundle.warnings, ...putBack], resume: { ...bundle.resume, skillsLines: lines } } : bundle;
}

/**
 * Backed keywords a resume leaves out while its skills lines are the base resume's, word for word (#834). A draft that
 * changed its skills made its own choice and is not asked again.
 */
export function leftOutKeywords(bundle: Pick<ExpandedApplicationBundle, "keywords" | "resume">, snapshot: EvidenceSnapshot, resumeMarkdown: string): string[] {
  const plain = (lines: string[]) => lines.map((line) => line.replace(/[*_\s]+/g, " ").trim()).join("\n");
  if (!snapshot.canonicalResume || plain(bundle.resume.skillsLines.map((line) => line.text)) !== plain(snapshot.canonicalResume.originalSkillsLines)) return [];
  return missingKeywords(resumeMarkdown, bundle.keywords ?? []);
}

/** Asked once per run; the draft that comes back is kept whatever it does with them. */
export const keywordsAskedMessage = (keywords: string[]): string => `${FIX_DRAFT} the resume is still the base resume, and your own \`keywords\` list marks these as backed while the resume doesn't say them: ${keywords.join(", ")}. Put each one that is a skill, tool or kind of work into the skills line it fits, in the posting's words, with the evidence ID that shows it; a base skill the posting doesn't name may make room when a bullet still says it. Leave out a general word that is no skill, and leave the bullets, the ratings and the letter as they are. This doesn't use up the one correction.`;

/** The bundle's evaluation as the scorer's table: from `evaluation` (#306), or a pre-#306 bundle's markdown. */
function bundleEvaluationMarkdown(bundle: Pick<ApplicationBundle, "evaluation" | "evaluationMarkdown">): string {
  if (bundle.evaluation) return evaluationMarkdownFromAgy(bundle.evaluation);
  if (bundle.evaluationMarkdown) return bundle.evaluationMarkdown;
  throw new Error(`${FIX_DRAFT} the bundle has no \`evaluation\`. Add it as the pipeline skill's Evaluation section describes.`);
}

function materializeBundle(
  bundle: ExpandedApplicationBundle,
  snapshot: EvidenceSnapshot,
  artifactPrefix: string,
  company: string | null | undefined,
  summaryEditable = false,
  baseLetter: string[] = [],
  shown: { putBack: string[]; keywordNotes: string[] } = { putBack: [], keywordNotes: [] },
): { draft: ApplicationDraft; evidence: ApplicationEvidence; evaluationMarkdown: string } {
  // A tailored summary is used only when the base resume has one and the user turned summary tailoring on.
  const summary = summaryEditable ? bundle.resume.summary : undefined;
  const summaryWarnings = bundle.resume.summary && !summaryEditable
    ? ["The bundle included a resume summary, but summary tailoring is off or the base resume has no summary; it was left out."]
    : [];
  const rows = new Map(snapshot.evidenceRows.map((row) => [row.evidenceId, row]));
  const sourcePaths = (ids: string[]) => [...new Set(ids.map((id) => rows.get(id)?.sourcePath).filter((path): path is string => Boolean(path)))];
  const timeline = (ids: string[], employerSpecific = false): "current" | "prior" | "transition" | "employer-specific" | null => {
    if (employerSpecific) return "employer-specific";
    const bands = new Set(ids.map((id) => rows.get(id)?.recencyBand));
    if (bands.has("current") && (bands.has("recent") || bands.has("foundation"))) return "transition";
    if (bands.has("current")) return "current";
    return ids.length ? "prior" : null;
  };
  const normalizeText = (val: string) => val.replace(/[*_`#|\\-]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const claim = (item: { text: string; evidenceIds: string[] }, employerSpecific = false, employerName?: string) => {
    const ids = item.evidenceIds;
    if (ids.length === 0 && employerName && snapshot.canonicalResume) {
      // Unchanged base-resume bullets are the candidate's own approved wording.
      // Record them as baseline text; never borrow an unrelated evidence ID.
      // Every role at that employer counts (someone promoted there holds several roles under one name).
      const baselineRoles = snapshot.canonicalResume.employers.filter((e) => normalizeText(e.name) === normalizeText(employerName));
      if (baselineRoles.some((role) => role.originalBullets.some((b) => normalizeText(b) === normalizeText(item.text)))) {
        return {
          publicText: item.text,
          claimType: "baseline" as const,
          evidenceIds: [] as string[],
          sourcePaths: [snapshot.baseResumePath],
          timeline: null as ReturnType<typeof timeline>,
          ownership: "baseline",
        };
      }
    }
    return {
      publicText: item.text,
      claimType: ids.length ? "candidate" as const : "non-factual" as const,
      evidenceIds: ids,
      sourcePaths: sourcePaths(ids),
      timeline: timeline(ids, employerSpecific),
      ownership: ids.length ? "supported" : "",
    };
  };
  // A run whose snapshot says no letter (src/shared/cover-letter-policy.ts) ignores any letter in the bundle.
  const letter = snapshot.coverLetterPlan?.write === false ? null : bundle.coverLetter ?? null;
  if (snapshot.coverLetterPlan?.write !== false && !letter) {
    throw new ApplicationInputError(BUNDLE, new Error("coverLetter is missing; this run writes a cover letter (follow coverLetterBrief)."));
  }
  const coverItems = letter ? letter.bodyParagraphs.flatMap((paragraph) => paragraph.sentences) : [];
  // Letter sentences retell real work in the candidate voice: framed, never a new fact (ledger T4).
  // Sentences copied from the candidate's base letter (#383) are their own approved wording, like base-resume bullets.
  const baseSentences = new Set(baseLetter.flatMap((paragraph) => paragraph.split(/(?<=[.!?])\s+/)).map(normalizeText));
  const coverClaims = coverItems.map((item) => {
    if (!item.evidenceIds.length && baseSentences.has(normalizeText(item.text))) {
      return { publicText: item.text, claimType: "baseline" as const, evidenceIds: [] as string[], sourcePaths: [] as string[], timeline: null as ReturnType<typeof timeline>, ownership: "baseline" };
    }
    const mapping = claim(item);
    return mapping.claimType === "candidate" ? { ...mapping, claimType: "framed" as const } : mapping;
  });
  const arcClaims = coverClaims.filter((mapping) => mapping.claimType === "framed" && mapping.evidenceIds.length);
  const careerArc = careerArcClaims(arcClaims)
    .map((mapping) => ({
      stage: rows.get(mapping.evidenceIds[0])?.claim ?? mapping.publicText,
      timeline: mapping.timeline === "current" || mapping.timeline === "transition" ? mapping.timeline : "prior" as const,
      evidenceIds: mapping.evidenceIds,
    }));
  // The arc is drawn from the letter Agy wrote, so a letter too thin for one is a draft to fix, not a stopped run (#417).
  if (letter && careerArc.length < 2) {
    throw new Error(`${FIX_DRAFT} the cover letter's factual sentences cite ${careerArc.length ? "only one set of evidence" : "no evidence"}, so the app can't draw its career arc. Give at least two letter sentences evidence IDs from different routed rows that share none (one for earlier work, one for current work), and keep every other sentence as it is.`);
  }
  const resumeName = publicResumeName(artifactPrefix, company);
  return {
    evaluationMarkdown: bundleEvaluationMarkdown(bundle),
    draft: applicationDraftSchema.parse({
      schemaVersion: 1,
      applicationRunId: bundle.applicationRunId,
      evidenceSnapshotId: bundle.evidenceSnapshotId,
      canonicalBaselineId: bundle.canonicalBaselineId,
      resume: {
        ...(summary ? { summary: summary.text } : {}),
        skillsLines: bundle.resume.skillsLines.map((item) => item.text),
        employers: bundle.resume.employers.map((employer) => ({
          name: employer.name,
          bullets: employer.bullets.map((item) => item.text),
        })),
      },
      coverLetter: letter ? {
        date: letter.date,
        recipientLines: letter.recipientLines,
        salutation: letter.salutation,
        bodyParagraphs: letter.bodyParagraphs.map((paragraph) => paragraph.sentences.map((item) => item.text).join(" ")),
        closing: letter.closing,
      } : null,
    }),
    evidence: applicationEvidenceSchema.parse({
      schemaVersion: 1,
      applicationRunId: bundle.applicationRunId,
      evidenceSnapshotId: bundle.evidenceSnapshotId,
      manifestHash: snapshot.manifestHash,
      baseResumePath: snapshot.baseResumePath,
      resume: {
        publicArtifact: resumeName,
        claimMappings: [
          ...(summary ? [claim(summary)] : []),
          ...bundle.resume.skillsLines.map((item) => claim(item)),
          ...bundle.resume.employers.flatMap((employer) => employer.bullets.map((item) => claim(item, true, employer.name))),
        ],
      },
      coverLetter: letter ? {
        publicArtifact: "cover_letter.md",
        claimMappings: coverClaims,
        careerArc,
      } : null,
      excludedClaims: bundle.excludedClaims,
      warnings: [...bundle.warnings, ...summaryWarnings],
      keywords: bundle.keywords ?? [],
      ...shown,
    }),
  };
}

/** `mayRetry`: whether this run still has a check left for a corrected draft. */
function inputValidationIssues(error: ApplicationInputError, mayRetry: boolean): ValidationIssue[] {
  const fix = mayRetry ? FIX_DRAFT : `${STOP_RUN} This run has no check left. The draft still has to`;
  const cause = error.cause as { issues?: Array<{ path?: Array<string | number>; message?: string }>; code?: string; message?: string };
  if (Array.isArray(cause?.issues) && cause.issues.length) {
    return cause.issues.slice(0, 5).map((issue) => ({
      code: "INPUT_SCHEMA_INVALID",
      artifact: error.artifact,
      field: issue.path?.length ? issue.path.join(".") : null,
      message: issue.message || "The generated JSON does not match the application contract.",
      expected: "The exact Hidden Evidence or Hidden Draft Contract from jobsensei-application-pipeline.",
      actual: null,
      repairHint: error.artifact === BUNDLE
        ? `${fix} make ${issue.path?.length ? issue.path.join(".") : "the bundle"} match the Hidden Draft Contract (${issue.message || "wrong shape"}).`
        : `${STOP_RUN} ${error.artifact} is not the app's own output; do not edit it.`,
      severity: "error",
      explanation: null,
    }));
  }
  const missing = cause?.code === "ENOENT";
  return [{
    code: missing ? "INPUT_MISSING" : "INPUT_JSON_INVALID",
    artifact: error.artifact,
    field: null,
    message: missing ? "A required hidden application input is missing." : (cause?.message || "The generated application input is not valid JSON."),
    expected: "A present, parseable file matching the exact JobSensei contract.",
    actual: null,
    repairHint: error.artifact === BUNDLE
      ? `${fix} ${missing ? "write" : "rewrite"} ${BUNDLE} as one complete JSON file${!missing && cause?.message ? ` (${cause.message})` : ""}.`
      : `${STOP_RUN} ${missing ? `${error.artifact} is missing` : `${error.artifact} can't be read`}.`,
    severity: "error",
    explanation: null,
  }];
}

async function readableRun(path: string): Promise<ApplicationRun | null> {
  try {
    return applicationRunSchema.parse(JSON.parse(await readFile(path, "utf8")));
  } catch {
    return null;
  }
}

async function finalizeApplicationUnchecked(workspacePath: string, jobId: string, persistRunState = true, options: { company?: string | null } = {}): Promise<ApplicationValidationReport> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(jobId)) throw new Error("The canonical job ID is invalid.");
  const workspace = resolve(workspacePath);
  const jobPath = assertInsideWorkspace(workspace, join(workspace, "jobs", jobId));
  const statePath = assertInsideWorkspace(jobPath, join(jobPath, ".sensei"));
  const [run, snapshot, applicationContext, agyBundle] = await Promise.all([
    readJson(join(statePath, "application_run.json"), ".sensei/application_run.json", applicationRunSchema),
    readJson(join(statePath, "evidence_snapshot.json"), ".sensei/evidence_snapshot.json", evidenceSnapshotSchema),
    readFile(join(statePath, "application_context.json"), "utf8")
      .then((value) => applicationContextSchema.parse(JSON.parse(value)))
      .catch(() => null),
    readOptionalBundle(join(statePath, "application_bundle.json")),
  ]);
  // The app's own IDs go on the bundle (#375); Agy never copies hashes.
  const stamped = agyBundle ? stampBundle(agyBundle, run, snapshot.canonicalResume?.baselineId ?? null) : null;
  // The posting's keywords as Agy lists them, checked against the posting and the rows (#574).
  const checked = checkKeywords(stamped?.keywords ?? [], snapshot);
  const bundle = stamped ? { ...stamped, keywords: checked.keywords, warnings: [...stamped.warnings, ...checked.notes, ...checked.forUser] } : null;
  const candidateProfile = await readCandidateProfile(workspace);
  if (!snapshot.canonicalResume) {
    throw new Error(snapshot.canonicalResumeWarnings.join(" ") || "The current snapshot has no canonical resume baseline.");
  }
  if (snapshot.applicationRouting) {
    if (!applicationContext) throw new Error("The job-scoped application context is missing. Begin a fresh snapshot run.");
    if (applicationContext.snapshotId !== snapshot.snapshotId
      || applicationContext.manifestHash !== snapshot.manifestHash
      || applicationContext.baseResumePath !== snapshot.baseResumePath) {
      throw new Error("The job-scoped application context does not match the pinned snapshot.");
    }
  }
  const jobCompany = options.company
    ? await recordJobCompany(workspace, jobId, options.company)
    : applicationContext?.schemaVersion === 2 ? applicationContext.job.company : null;
  if (bundle && !jobCompany) {
    throw new Error(`${FIX_DRAFT} the job has no company name, so the resume can't be named. Run: sensei application:finalize ${jobId} --company "<employer name from the JD, or Unnamed client when it names none>"`);
  }
  const filled = bundle ? expandBundleBaselines(bundle, snapshot.canonicalResume, applicationContext) : null;
  // Languages first: one the base resume lists elsewhere is not an unproven skill.
  const pruned = filled ? pruneBundleSkills(keepBaseLanguages(filled, snapshot), snapshot) : null;
  const mended = pruned ? mendBundleSkills(pruned, snapshot) : null;
  const expandedBundle = mended ? putBackSkillOrder(mended, snapshot) : null;
  // Every guard adds its own line after Agy's warnings.
  const added = (after: { warnings: string[] } | null, before: { warnings: string[] } | null) => after?.warnings.slice(before!.warnings.length) ?? [];
  const shown = { putBack: [...added(filled, bundle), ...added(expandedBundle, mended)], keywordNotes: [...checked.forUser, ...added(mended, filled)] };
  const summaryEditable = summaryIsEditable(snapshot.canonicalResume, candidateProfile, (await recruiterDefaultsFor(workspace))?.tailorSummary ?? false);
  const generated = expandedBundle
    ? materializeBundle(expandedBundle, snapshot, candidateProfile?.identity.artifactPrefix ?? "Candidate", jobCompany, summaryEditable, applicationContext?.coverLetterBrief?.baseLetter, shown)
    : null;
  const [draft, evidence] = generated
    ? [generated.draft, generated.evidence]
    : await Promise.all([
      readJson(join(statePath, "application_draft.json"), ".sensei/application_draft.json", applicationDraftSchema),
      readJson(join(statePath, "application_evidence.json"), ".sensei/application_evidence.json", applicationEvidenceSchema),
    ]);
  if (run.runId !== draft.applicationRunId || run.snapshotId !== draft.evidenceSnapshotId) {
    throw new Error("The application draft does not belong to the pinned application run.");
  }
  if (draft.canonicalBaselineId !== snapshot.canonicalResume.baselineId
    || run.canonicalBaselineId !== snapshot.canonicalResume.baselineId) {
    throw new Error("The application draft does not identify the pinned canonical resume baseline.");
  }
  // Stale only when a file the draft read changed (U135): the selection being rewritten (an app restart, Agy starting)
  // is not a change to the evidence, and a career record counts only when a row the draft cites changed (#575).
  const changedSources = await changedSnapshotSources(workspace, snapshot, await citedEvidenceIds(statePath, evidence));
  if (changedSources.length) {
    throw new Error(`${STOP_RUN} ${changedSources.slice(0, 3).join(", ")}${changedSources.length > 3 ? ` and ${changedSources.length - 3} more` : ""} changed after this draft started, so it may use old text. Use Draft application on this job in the app for a new run.`);
  }
  if (evidence.applicationRunId !== run.runId
    || evidence.evidenceSnapshotId !== snapshot.snapshotId
    || evidence.manifestHash !== snapshot.manifestHash
    || evidence.baseResumePath !== snapshot.baseResumePath) {
    throw new Error("The application evidence map does not match the pinned run.");
  }

  const resumeMarkdown = composeCanonicalResume(snapshot.canonicalResume, draft.resume, { includeSummary: summaryEditable });
  const coverMarkdown = draft.coverLetter ? composeCanonicalCoverLetter(snapshot.canonicalResume, draft.coverLetter, { fullName: candidateProfile?.identity.fullName }) : null;
  const resumeName = evidence.resume.publicArtifact;
  const escapedPrefix = (candidateProfile?.identity.artifactPrefix ?? "Candidate").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!new RegExp(`^${escapedPrefix}_[A-Za-z0-9][A-Za-z0-9_-]*_Resume\\.md$`).test(resumeName)) {
    throw new Error("The evidence map does not identify a canonical public resume filename.");
  }
  // Before anything is written: a resume that came back as the base one, while the check accepted keywords it could say.
  const askFor = expandedBundle && persistRunState && !run.keywordsAsked ? leftOutKeywords(expandedBundle, snapshot, resumeMarkdown) : [];
  if (askFor.length) {
    await writeJsonAtomic(join(statePath, "application_run.json"), { ...run, keywordsAsked: true, updatedAt: new Date().toISOString() });
    throw new Error(keywordsAskedMessage(askFor));
  }
  const resumePath = assertInsideWorkspace(jobPath, join(jobPath, resumeName));
  const coverPath = assertInsideWorkspace(jobPath, join(jobPath, "cover_letter.md"));
  const resumeDrifts = canonicalResumeDrifts(resumeMarkdown, snapshot.canonicalResume);
  const coverDrifts = coverMarkdown ? canonicalCoverLetterDrifts(coverMarkdown, snapshot.canonicalResume) : [];
  if (resumeDrifts.length || coverDrifts.length) {
    throw new Error(`${FIX_DRAFT} canonical composition failed (${[...resumeDrifts, ...coverDrifts].map((drift) => drift.code).join(", ")}). Keep the base resume's headings, roles, dates, and order; change only bullet and skills wording in the bundle.`);
  }
  const evaluationPath = assertInsideWorkspace(jobPath, join(jobPath, "evaluation.md"));
  const evaluationMarkdown = generated?.evaluationMarkdown
    ?? await readFile(evaluationPath, "utf8").catch(() => "# Application Evaluation");
  const jobDescription = await readFile(join(jobPath, "original_jd.md"), "utf8")
    .catch(() => readFile(join(jobPath, "original_jd.txt"), "utf8"))
    .catch(() => "");
  const posting = postingRecordFor(jobDescription);
  const logistics = { areas: await readCandidateAreas(workspace, candidateProfile), workAuthorization: candidateProfile?.preferences.interview.workAuthorization || null, postingLocation: posting.location };
  const normalizedEvaluation = nameUnrated(normalizeEvaluationScore(evaluationMarkdown, snapshot, posting.requiredItems.filter((item) => !posting.unratedItems.includes(item)), posting.requirements, logistics), posting.unratedItems);
  // The rating gate decides whether application documents exist. Grounding and
  // content checks annotate the persisted drafts for review; they do not suppress them.
  await Promise.all([
    writeTextAtomic(resumePath, resumeMarkdown),
    ...(coverMarkdown ? [writeTextAtomic(coverPath, coverMarkdown)] : []),
    writeTextAtomic(evaluationPath, normalizedEvaluation),
    ...(bundle ? [
      writeJsonAtomic(join(statePath, "application_draft.json"), draft),
      writeJsonAtomic(join(statePath, "application_evidence.json"), evidence),
    ] : []),
  ]);
  const report = await validateJobApplication(workspace, jobId, persistRunState);
  const fit = scoreEvaluation(normalizedEvaluation, fitSettingsOf(snapshot));
  const finalReport = applicationValidationReportSchema.parse({
    ...report,
    fitScore: fit?.score ?? null,
    fitConfidence: fit?.confidence ?? null,
    gateStatus: fit ? gateStatusFor(fit, fitSettingsOf(snapshot).gate) : null,
    coverLetterSkipped: draft.coverLetter ? null : snapshot.coverLetterPlan?.reason ?? null,
  });
  if (persistRunState) await writeJsonAtomic(join(statePath, "validation_report.json"), finalReport);
  await writeTextAtomic(evaluationPath, mergeEvaluationAudit(normalizedEvaluation, {
    resumeName,
    resumeMarkdown,
    coverMarkdown,
    evidence,
    report: finalReport,
  }));
  return finalReport;
}

export async function finalizeApplication(workspacePath: string, jobId: string, persistRunState = true, options: { company?: string | null } = {}): Promise<ApplicationValidationReport> {
  try {
    return await finalizeApplicationUnchecked(workspacePath, jobId, persistRunState, options);
  } catch (error: unknown) {
    if (!(error instanceof ApplicationInputError)) throw error;
    const workspace = resolve(workspacePath);
    const statePath = assertInsideWorkspace(workspace, join(workspace, "jobs", jobId, ".sensei"));
    const runPath = join(statePath, "application_run.json");
    const run = await readableRun(runPath);
    // A first refused draft keeps the run's check for the corrected one; a second refusal uses it up (#602).
    const mayRetry = error.artifact === BUNDLE && (!run || (run.draftRefusals === 0 && run.validationAttempts < run.maxValidationAttempts));
    const report: ApplicationValidationReport = {
      status: "not_ready",
      jobId,
      runId: run?.runId ?? null,
      snapshotId: run?.snapshotId ?? null,
      manifestHash: run?.manifestHash ?? null,
      stretch: null,
      putBack: [],
      keywordNotes: [],
      fitScore: null,
      fitConfidence: null,
      gateStatus: null,
      coverLetterSkipped: null,
      settingsScore: null,
      ats: null,
      keywordClasses: [],
      paperwork: [],
      issues: inputValidationIssues(error, mayRetry),
    };
    if (persistRunState) {
      if (run) {
        await writeJsonAtomic(runPath, {
          ...run,
          updatedAt: new Date().toISOString(),
          validationAttempts: mayRetry ? run.validationAttempts : run.maxValidationAttempts,
          draftRefusals: run.draftRefusals + 1,
          lastValidationStatus: "not_ready",
        });
      }
      // Only into a job that exists (#391): writing here would otherwise create a phantom jobs/<id>/ folder.
      if (await stat(join(workspace, "jobs", jobId)).then((info) => info.isDirectory(), () => false)) {
        await writeJsonAtomic(join(statePath, "validation_report.json"), report);
      }
    }
    return report;
  }
}

/** Completes `.sensei/run_timing.json` and returns the run's duration in seconds, if known. */
export async function recordRunDuration(workspacePath: string, jobId: string, now = new Date()): Promise<number | null> {
  const path = join(resolve(workspacePath), "jobs", jobId, ".sensei", "run_timing.json");
  const timing = await readFile(path, "utf8").then((value) => JSON.parse(value) as { startedAt?: string; finalizedAt?: string; model?: string | null; modelSource?: ModelPick["source"] }).catch(() => null);
  if (!timing?.startedAt) return null;
  const durationSeconds = Math.max(0, Math.round((now.getTime() - new Date(timing.startedAt).getTime()) / 1000));
  await writeJsonAtomic(path, { ...timing, finalizedAt: now.toISOString(), durationSeconds });
  // One usage row per draft (#110); a second finalize of the same run (the one allowed retry) isn't counted again.
  if (!timing.finalizedAt) {
    await recordUsage(resolve(workspacePath), { at: now.toISOString(), task: "application", model: timing.model ?? null, source: timing.modelSource ?? "agy-default", status: "ok", seconds: durationSeconds, inputTokens: null, outputTokens: null, thinkingTokens: null, totalTokens: null }).catch(() => undefined);
  }
  return durationSeconds;
}

/**
 * What `sensei application:finalize` prints (#475). Agy may see a long report cut in the middle, so the
 * errors it must fix come first, then the warnings, then the scores it reports; the full report follows.
 */
export function finalizeOutput(report: ApplicationValidationReport, durationSeconds: number | null): string {
  const errors = report.issues.filter((issue) => issue.severity === "error");
  const warnings = report.issues.filter((issue) => issue.severity !== "error");
  // What the person isn't shown, and how well the lines are cited, is told to Agy here and nowhere else (#515).
  const summary = {
    status: report.status,
    mustFix: errors.map((issue) => ({ code: issue.code, field: issue.field, message: issue.message, repairHint: issue.repairHint })),
    // Every match has the same message, so its line says which skill.
    warnings: [...warnings, ...(report.paperwork ?? [])].map((issue) => ({ code: issue.code, message: issue.code === "RESUME_KEYWORD_REWORDED" ? `${issue.message} ${issue.explanation?.sentence ?? ""}` : issue.message })),
    ...(report.putBack.length ? { putBack: report.putBack } : {}),
    ...(report.keywordNotes.length ? { keywordNotes: report.keywordNotes } : {}),
    fitScore: report.fitScore,
    fitConfidence: report.fitConfidence,
    gateStatus: report.gateStatus,
    durationSeconds,
  };
  return `${JSON.stringify({ ...summary, report: { ...report, issues: [...errors, ...warnings] } }, null, 2)}\n`;
}

function defaultWorkspace(): string {
  const configured = process.env.SENSEI_WORKSPACE;
  if (configured) return resolve(configured);
  return basename(process.cwd()) === "data" ? process.cwd() : resolve(process.cwd(), "data");
}

if (require.main === module) {
  const jobId = process.argv[2];
  const reviewOnly = process.argv.includes("--review");
  if (!jobId) {
    process.stderr.write("Usage: npm run application:finalize -- <canonical-job-id> [--company \"<name>\"]\n");
    process.exitCode = 1;
  } else {
    finalizeApplication(defaultWorkspace(), jobId, !reviewOnly, { company: companyArgument(process.argv) })
      .then(async (report) => {
        const durationSeconds = await recordRunDuration(defaultWorkspace(), jobId).catch(() => null);
        process.stdout.write(finalizeOutput(report, durationSeconds));
        if (report.status !== "passed") process.exitCode = 1;
      })
      .catch(async (error: unknown) => {
        const message = finalizeFailureMessage(error instanceof Error ? error.message : String(error));
        // A run that may not be corrected is over: without this mark it counts as running and holds the queue.
        if (message.startsWith(STOP_RUN)) await markDraftStopped(defaultWorkspace(), jobId).catch(() => undefined);
        process.stderr.write(`${message}\n`);
        process.exitCode = 1;
      });
  }
}

/**
 * The letter's career arc: up to three story sentences with no evidence in common, in letter order. A letter told
 * oldest first reaches the current job late, so the last stage is the first sentence about current work when the
 * letter has one; otherwise the arc is its first three distinct sentences.
 */
export function careerArcClaims<Claim extends { evidenceIds: string[]; timeline: string | null }>(claims: Claim[]): Claim[] {
  const shares = (a: Claim, b: Claim) => a.evidenceIds.some((id) => b.evidenceIds.includes(id));
  const latest = claims.find((claim) => claim.timeline === "current" || claim.timeline === "transition");
  const picked: Claim[] = [];
  for (const claim of claims) {
    if (picked.length >= (latest ? 2 : 3)) break;
    if (claim === latest || (latest && shares(claim, latest)) || picked.some((other) => shares(claim, other))) continue;
    picked.push(claim);
  }
  return latest ? [...picked, latest] : picked;
}
