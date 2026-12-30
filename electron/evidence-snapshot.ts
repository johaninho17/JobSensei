import { runModelFromEnv } from "../src/shared/agy-models";
import { LETTER_STYLE_LABELS, letterStyleSetup } from "../src/shared/letter-styles";
import { agencyName, isUnnamedClient, UNNAMED_CLIENT } from "../src/shared/posting-company";
import { readTextFile, writeCompressedJsonAtomic, writeJsonAtomic, writeTextAtomic } from "./persistence";
import { PRACTICE_NOT_EVIDENCE_LINE, fromPracticeInterview, practiceCountsAsEvidence } from "../src/shared/practice-evidence";
import { recruiterDefaultsFor, recruiterInstructionsFor } from "./recruiter-defaults";
import { createHash } from "node:crypto";
import { postingRecordFor, writePostingRecord } from "./posting-record";
import { withIdentityOverrides } from "./job-overrides";
import { mkdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { extname } from "node:path";
import { documentText } from "./document-text";
import {
  applicationContextSchema,
  applicationEvidenceRouteSchema,
  applicationRunSchema,
  applicationRoutingSchema,
  contextManifestSchema,
  evidenceSnapshotSchema,
  type ApplicationContext,
  type ApplicationEvidenceRoute,
  type ApplicationRun,
  type CandidateProfile,
  type ContextManifest,
  type EvidenceSnapshot,
  type EvidenceSnapshotRow,
  COVER_LETTER_HARD_MARGIN,
  DEFAULT_COVER_LETTER_LENGTH,
} from "../src/shared/schemas";
import { profileBaseResume } from "./resume-footprint";
import { loadCanonicalResumeBaseline, summaryIsEditable } from "./canonical-resume";
import { FIT_GATE } from "./fit-scoring";
import { closestEvidence, saveCapabilityMap } from "./capability-map";
import { capabilitiesIn } from "../src/shared/capabilities";
import { contextManifestHash } from "./context-manifest-hash";
import { assertInsideWorkspace } from "./workspace";
import { companyArgument, recordJobCompany } from "./job-company";
import { parseJobDescriptionMetadata, resolveJobDescriptionPath } from "./job-description";
import { readCandidateProfile } from "./candidate-profile";
import { buildContextManifest, readActiveContextManifest } from "./context";
import { readBulletBank } from "./bullet-bank";
import { provenForRequirement, provenLinesFor } from "./proven-lines";
import { FETCHED_FORM_PATH, FETCHED_JD_PATH, readFetchedJobDescription } from "./jd-fetch";
import { samePosting } from "../src/shared/posting-identity";
import { EARLIER_POSTING_FILE } from "./job-identity";
import { APPLICATION_FORM_FILE } from "./posting-clean";
import { TOOL_ANSWERS_FILE, readToolAnswers, toolStatementRows } from "./tool-statements";
import { BASE_ROW_PREFIX, FILE_ROW_PREFIX, baseEarnsFitCredit, baseResumeRows, candidateFileRows, noFitCredit, recency, withCurrentRole } from "./candidate-evidence";
import { currentEdition } from "./edition";
import { featuresFor } from "../src/shared/edition";
import { effectiveBehavior, framingInstruction, settingScore } from "../src/shared/agy-behavior";
import { coverLetterPlanFor } from "../src/shared/cover-letter-policy";
import { buildAgyInputs } from "./agy-inputs";
import { readBaseCoverLetter } from "./base-cover-letter";
import { parseStoryBank } from "../src/shared/story-bank";
import { spokenPhrases } from "../src/shared/get-better";

const MANIFEST_PATH = ".sensei/active-context.json";
const DENYLIST_PATH = "context/denylist.md";
export const APPLICATION_VOICE_PROFILE_PATH = "context/application_voice_profile.md";

function normalizeResumeText(value: string): string {
  return value.replaceAll("\\-", "-").replace(/[*_`#|]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * The files a snapshot read whose content changed, or that are gone, since it was taken (U135, #295). This is the one
 * rule for "the draft's evidence is stale": finalize and the validator both use it. It compares each file's pinned
 * sha256, so rewriting the selection (starting Agy, opening a job, a README beside the records) never counts; a
 * career file, the posting, or a policy file edited mid-run does. Files added to the selection later don't make a
 * draft stale either: the draft only used what it pinned.
 *
 * With `cited`, the evidence IDs the draft actually used, a changed career record counts only when one of its cited
 * rows changed in any way (`rowFingerprints`), is gone, or can't be read: rows added to the file, or edits to rows the
 * draft never cited, leave the draft current (2026-12-19; finalize too since #575). Without `cited` (a draft that
 * recorded no IDs) every changed file counts, and so does a career file with no evidence table.
 */
export async function changedSnapshotSources(workspacePath: string, snapshot: Pick<EvidenceSnapshot, "sourceFiles"> & { evidenceRows?: EvidenceSnapshot["evidenceRows"] }, cited?: ReadonlySet<string> | null): Promise<string[]> {
  const workspace = resolve(workspacePath);
  const empty = sha256("");
  const changed: string[] = [];
  const byRows = Boolean(cited?.size && snapshot.evidenceRows?.length);
  for (const source of snapshot.sourceFiles) {
    const content = await readFile(assertInsideWorkspace(workspace, join(workspace, source.path))).catch(() => null);
    // The denylist and voice profile are read as empty when missing, so a still-missing one is unchanged.
    if ((content ? sha256(content) : empty) === source.sha256) continue;
    const rows = byRows && source.sourceRole === "structured" ? snapshot.evidenceRows!.filter((row) => row.sourcePath === source.path) : [];
    // A record whose table had no usable row yet (the first recording's facts arrive mid-draft) is judged by rows too.
    const hadTable = byRows && source.sourceRole === "structured" && /^\|\s*Evidence ID\s*\|/im.test(source.contextText ?? "");
    if ((!rows.length && !hadTable) || !content) { changed.push(source.path); continue; }
    const before = rowFingerprints(source.contextText ?? "", source.path);
    const now = rowFingerprints(content.toString("utf8"), source.path);
    const same = (id: string) => before.has(id) && before.get(id) === now.get(id);
    if (rows.some((row) => cited!.has(row.evidenceId) && !same(row.evidenceId))) changed.push(source.path);
  }
  return changed;
}

/**
 * Everything a record says about each of its rows, as one comparable text per evidence ID: every column of the row,
 * known to the app or not, what the app reads from it (with the file-wide confidence, role and locator it falls back
 * on), and whether the file belongs to no employer. Comparing whole rows means a column that starts to matter later
 * is already compared. The old and new text go through the same reader, so only a real edit differs.
 */
function rowFingerprints(markdown: string, sourcePath: string): Map<string, string> {
  const noEmployer = declaresNoEmployer(markdown);
  return new Map(readEvidenceTable(markdown, sourcePath, null).map(({ columns, row }) => [row.evidenceId, JSON.stringify([columns, row, noEmployer])]));
}

/** Context files that declare `- employer: none` (personal or academic projects) are never attributed to an employer. */
function declaresNoEmployer(markdown: string): boolean {
  return /^\s*[-*]\s*employer:\s*none\b/im.test(markdown);
}

function parseTable(lineBlock: string): string[][] {
  const lines = lineBlock.split("\n").filter((line) => /^\s*\|.*\|\s*$/.test(line));
  if (lines.length < 3) return [];
  const cells = (line: string) => line.trim().slice(1, -1).split("|").map((value) => value.trim().replaceAll("`", ""));
  const headers = cells(lines[0]).map((value) => value.toLowerCase());
  if (!headers.includes("evidence id")) return [];
  return lines.slice(2).map(cells).filter((row) => row.length === headers.length);
}

function tableBlocks(markdown: string): string[] {
  return markdown.match(/(?:^\s*\|.*\|\s*$\n?){3,}/gm) ?? [];
}

function metadataValue(markdown: string, key: string): string {
  return new RegExp(`^-\\s*${key}:\\s*(.+)$`, "im").exec(markdown)?.[1]?.trim().replaceAll("`", "") ?? "";
}

function classifyEvidence(confidence: string, publicUse: string, sourceRole: string): EvidenceSnapshotRow["classification"] {
  const combined = `${confidence} ${publicUse}`.toLowerCase();
  if (/contradict/.test(combined)) return "contradictory";
  if (/corroboration|required|medium-low|\blow\b/.test(combined)) return "corroboration-required";
  if (/inference/.test(combined)) return "supported-inference";
  if (/summary/.test(combined) || sourceRole.includes("summary")) return "summary-derived";
  return "verified";
}

function eligibilityFor(classification: EvidenceSnapshotRow["classification"], publicUse: string, candidateFilesEligible = false): EvidenceSnapshotRow["eligibility"] {
  if (classification === "contradictory") return "blocked";
  if (candidateFilesEligible) return "eligible";
  if (classification === "corroboration-required" || /corroborat|historical support|date reconciliation/i.test(publicUse)) return "corroboration-required";
  return /eligible|public|allowed/i.test(publicUse) ? "eligible" : "corroboration-required";
}

function normalizedName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "").replace(/inc$/, "");
}

function inferEmployer(
  row: Omit<EvidenceSnapshotRow, "employer">,
  canonicalEmployers: string[],
  candidateProfile?: CandidateProfile | null,
  currentEmployerStartYear: number | null = null,
): string | null {
  const project = normalizedName(row.project);
  const evidenceId = normalizedName(row.evidenceId);
  const direct = canonicalEmployers.find((employer) => {
    const normalized = normalizedName(employer);
    return project.includes(normalized) || normalized.includes(project) || evidenceId.includes(normalized);
  });
  if (direct) return direct;
  if (candidateProfile) {
    const matchedProfileEmployer = candidateProfile.career.employers.find((e) =>
      e.contextPaths?.some((cp) => row.sourcePath === cp || row.sourcePath.startsWith(cp))
    );
    if (matchedProfileEmployer) {
      const canonicalMatch = canonicalEmployers.find((ce) => normalizedName(ce) === normalizedName(matchedProfileEmployer.name));
      return canonicalMatch ?? matchedProfileEmployer.name;
    }
  }
  if (row.sourcePath.startsWith("context/structured/") && !row.evidenceId.startsWith("linkedin:")) {
    // Never pin work that ended before the current job started (school, earlier roles) to the current employer.
    if (currentEmployerStartYear !== null && row.endYear != null && row.endYear < currentEmployerStartYear) return null;
    return canonicalEmployers[0] ?? null;
  }
  return null;
}

function routingTokens(value: string): Set<string> {
  const stop = new Set([
    "about", "after", "also", "and", "are", "from", "have", "into", "more", "that", "the", "their",
    "this", "through", "using", "with", "work", "worked", "will", "your", "years", "experience",
  ]);
  return new Set(value.toLowerCase().split(/[^a-z0-9+#.]+/).filter((token) => token.length >= 3 && !stop.has(token)));
}

function routeMaximum(row: EvidenceSnapshotRow): ApplicationEvidenceRoute["maximumClassification"] {
  if (row.eligibility === "blocked") return "gap";
  if (row.eligibility === "corroboration-required") {
    return row.sourcePath.startsWith("context/structured/") ? "strong_transferable" : "unclear";
  }
  if (row.classification === "verified" || row.classification === "summary-derived") {
    if (row.sourceFamily === "linkedin-profile" && row.recencyBand === "current") return "strong_transferable";
    return "direct";
  }
  if (row.classification === "supported-inference") return "strong_transferable";
  return "adjacent_transferable";
}

function routeSourceAuthority(row: EvidenceSnapshotRow): ApplicationEvidenceRoute["sourceAuthority"] {
  if (row.sourceFamily !== "linkedin-profile") return "primary";
  return row.recencyBand === "current" ? "corroboration" : "history";
}

function routeTimeline(row: EvidenceSnapshotRow): ApplicationEvidenceRoute["timeline"] {
  if (row.recencyBand === "current") return "current";
  if (row.recencyBand === "recent") return "recent";
  if (row.recencyBand === "foundation") return "prior";
  return "unknown";
}

const CUSTOMER_ROLE_PATTERN = /\b(?:customer[- ]facing|customer success|client[- ]facing|forward deployed|solutions engineer|sales engineer|implementation|post[- ]sales|technical account|developer success|customer engineer|solutions architect|customer environments?)\b/i;
const CUSTOMER_EVIDENCE_PATTERN = /\b(?:customer|client|partner|onboard|discovery|demonstrat|enablement|technical guide|documentation|feedback|stakeholder|presentation|proof[- ]of[- ]value|proof[- ]of[- ]concept)\b/i;
const AI_ROLE_PATTERN = /\b(?:artificial intelligence|generative ai|genai|machine learning|ai\/ml|llms?|ai agents?|agentic|ai[- ]driven)\b/i;
const AI_EVIDENCE_PATTERN = /\b(?:artificial intelligence|machine learning|ai agents?|agent workflows?|named agents?|adk|llms?|rag|pytorch|tensorflow|vertex ai|model coordination)\b/i;
const SUPPORT_ROLE_PATTERN = /\b(?:technical support|support engineer|tier [23]|deliverability|it support|helpdesk|service desk|troubleshoot|diagnost|customer support engineer|application support|escalation|email deliverability)\b/i;
const SUPPORT_EVIDENCE_PATTERN = /\b(?:troubleshoot|postman|curl|api connectivity|authentication|diagnos|docker runtime|issue tracking|gitlab|ticket|deliverability|dns|smtp|logs?|opentelemetry|monitoring|synchronization errors?|verification routines?)\b/i;
const APP_DEV_ROLE_PATTERN = /\b(?:applications? dev|software developer|software engineer|fullstack|full-stack|frontend|front-end|backend|back-end|web developer|ui developer|application engineer)\b/i;
const APP_DEV_EVIDENCE_PATTERN = /\b(?:angular|typescript|javascript|frontend|ui|user interface|components?|node\.js|express|restful? api|microservices?|postgresql|cloudsql|schema|database|crud)\b/i;
const QA_ROLE_PATTERN = /\b(?:qa|quality assurance|test engineer|software engineer in test|sdet|verification|validation engineer|test automation|testing)\b/i;
const QA_EVIDENCE_PATTERN = /\b(?:test|testing|unit test|automated test|verification|validation|defect|bug|triage|ci\/cd|github actions|docker|postman|curl|reproduct|regression|build integrity)\b/i;

function customerFacingTarget(jobDescription: string): number {
  const matches = jobDescription.match(new RegExp(CUSTOMER_ROLE_PATTERN.source, "gi"))?.length ?? 0;
  return matches >= 3 ? 3 : matches > 0 ? 2 : 0;
}

function isCustomerFacingEvidence(row: EvidenceSnapshotRow): boolean {
  return CUSTOMER_EVIDENCE_PATTERN.test(`${row.project} ${row.claim} ${row.scope}`);
}

function isAiEvidence(row: EvidenceSnapshotRow): boolean {
  return AI_EVIDENCE_PATTERN.test(`${row.project} ${row.claim} ${row.scope}`);
}

function isSupportEvidence(row: EvidenceSnapshotRow): boolean {
  return SUPPORT_EVIDENCE_PATTERN.test(`${row.project} ${row.claim} ${row.scope}`);
}

function isAppDevEvidence(row: EvidenceSnapshotRow): boolean {
  return APP_DEV_EVIDENCE_PATTERN.test(`${row.project} ${row.claim} ${row.scope}`);
}

function isQaEvidence(row: EvidenceSnapshotRow): boolean {
  return QA_EVIDENCE_PATTERN.test(`${row.project} ${row.claim} ${row.scope}`);
}

export function buildApplicationRouting(
  rows: EvidenceSnapshotRow[],
  jobDescription: string,
  preferredEvidenceIds: string[] = [],
  canonicalEmployers: string[] = [],
): EvidenceSnapshot["applicationRouting"] {
  const jdTokens = routingTokens(jobDescription);
  const customerTarget = customerFacingTarget(jobDescription);
  const aiTarget = AI_ROLE_PATTERN.test(jobDescription) ? 4 : 0;
  const supportTarget = SUPPORT_ROLE_PATTERN.test(jobDescription) ? 4 : 0;
  const qaTarget = QA_ROLE_PATTERN.test(jobDescription) ? 4 : 0;
  const appDevTarget = APP_DEV_ROLE_PATTERN.test(jobDescription) ? 4 : 0;
  const scored = rows
    .filter((row) => !row.evidenceId.startsWith("job:") && row.eligibility !== "blocked")
    .map((row) => {
      const rowTokens = routingTokens(`${row.project} ${row.claim} ${row.scope}`);
      const overlap = [...rowTokens].filter((token) => jdTokens.has(token)).length;
      const overlapRatio = overlap / Math.max(1, Math.min(rowTokens.size, 14));
      const evidenceStrength = row.eligibility === "eligible" ? 22 : 6;
      const recency = row.recencyBand === "current" ? 14 : row.recencyBand === "recent" ? 10 : row.recencyBand === "foundation" ? 5 : 0;
      const employerRepresentation = row.employer ? 6 : 1;
      const customerPriority = customerTarget > 0 && isCustomerFacingEvidence(row) && (row.recencyBand === "current" || row.recencyBand === "recent") ? 16 : 0;
      const aiPriority = aiTarget > 0 && isAiEvidence(row) ? 18 : 0;
      const supportPriority = supportTarget > 0 && isSupportEvidence(row) ? 16 : 0;
      const qaPriority = qaTarget > 0 && isQaEvidence(row) ? 16 : 0;
      const appDevPriority = appDevTarget > 0 && isAppDevEvidence(row) ? 16 : 0;
      const relevanceScore = Math.min(100, Math.round(
        overlapRatio * 58
        + evidenceStrength
        + recency
        + employerRepresentation
        + customerPriority
        + aiPriority
        + supportPriority
        + qaPriority
        + appDevPriority,
      ));
      const priorities = [
        customerPriority ? "customer-facing priority" : null,
        aiPriority ? "AI capability priority" : null,
        supportPriority ? "technical support priority" : null,
        qaPriority ? "QA/testing priority" : null,
        appDevPriority ? "application development priority" : null,
      ].filter(Boolean).join("; ");
      const prefix = priorities ? `${priorities}; ` : "";
      return {
        row,
        route: applicationEvidenceRouteSchema.parse({
          evidenceId: row.evidenceId,
          relevanceScore,
          employer: row.employer ?? null,
          timeline: routeTimeline(row),
          maximumClassification: routeMaximum(row),
          sourceAuthority: routeSourceAuthority(row),
          reason: overlap > 0
            ? `${overlap} JD terms overlap; ${prefix}${row.eligibility}; ${row.recencyBand ?? "unknown"} evidence.`
            : `${prefix}role-representation fallback; ${row.eligibility}; ${row.recencyBand ?? "unknown"} evidence.`,
        }),
      };
    });
  // The base resume's own rows are always routed and never take a place from context evidence (ledger T8).
  const baseRoutes = scored.filter((candidate) => candidate.row.evidenceId.startsWith(BASE_ROW_PREFIX)).map((candidate) => candidate.route);
  scored.splice(0, scored.length, ...scored.filter((candidate) => !candidate.row.evidenceId.startsWith(BASE_ROW_PREFIX)));
  const targetSize = Math.min(scored.length, Math.max(36, Math.min(48, Math.ceil(scored.length * 0.35))));
  const selected = new Map<string, typeof scored[number]>();
  const add = (candidate: typeof scored[number]) => {
    if (selected.size >= targetSize || selected.has(candidate.row.evidenceId)) return;
    selected.set(candidate.row.evidenceId, candidate);
  };
  scored.sort((left, right) => right.route.relevanceScore - left.route.relevanceScore || left.row.evidenceId.localeCompare(right.row.evidenceId));

  // Preserve evidence used at screening, then balance strong project evidence
  // across sources before adding lower-authority corroboration.
  const preferred = new Set(preferredEvidenceIds);
  scored.filter((candidate) => preferred.has(candidate.row.evidenceId)).forEach(add);

  if (canonicalEmployers.length) {
    for (const emp of canonicalEmployers) {
      scored
        .filter((candidate) => candidate.row.employer && normalizedName(candidate.row.employer) === normalizedName(emp))
        .slice(0, 3)
        .forEach(add);
    }
  }

  if (customerTarget > 0) {
    scored
      .filter((candidate) => candidate.route.sourceAuthority === "primary")
      .filter((candidate) => candidate.row.recencyBand === "current" || candidate.row.recencyBand === "recent")
      .filter((candidate) => isCustomerFacingEvidence(candidate.row))
      .slice(0, Math.max(6, customerTarget * 2))
      .forEach(add);
  }

  if (aiTarget > 0) {
    scored
      .filter((candidate) => candidate.route.sourceAuthority === "primary")
      .filter((candidate) => isAiEvidence(candidate.row))
      .slice(0, Math.max(6, aiTarget * 2))
      .forEach(add);
  }

  if (qaTarget > 0) {
    scored
      .filter((candidate) => candidate.route.sourceAuthority === "primary")
      .filter((candidate) => isQaEvidence(candidate.row))
      .slice(0, 6)
      .forEach(add);
  }

  if (supportTarget > 0) {
    scored
      .filter((candidate) => candidate.route.sourceAuthority === "primary")
      .filter((candidate) => isSupportEvidence(candidate.row))
      .slice(0, 6)
      .forEach(add);
  }

  if (appDevTarget > 0) {
    scored
      .filter((candidate) => candidate.route.sourceAuthority === "primary")
      .filter((candidate) => isAppDevEvidence(candidate.row))
      .slice(0, 6)
      .forEach(add);
  }

  const primary = scored.filter((candidate) => candidate.route.sourceAuthority === "primary");
  const representedSources = new Set<string>();
  for (const candidate of primary) {
    const source = candidate.row.sourceFamily ?? candidate.row.sourcePath;
    if (representedSources.has(source)) continue;
    representedSources.add(source);
    add(candidate);
  }
  const primaryLimit = Math.max(selected.size, targetSize - 8);
  for (const candidate of primary) {
    if (selected.size >= primaryLimit) break;
    add(candidate);
  }
  scored.filter((candidate) => candidate.route.sourceAuthority === "corroboration").slice(0, 4).forEach(add);
  scored.filter((candidate) => candidate.route.sourceAuthority === "history").slice(0, 4).forEach(add);
  scored.forEach(add);
  const routes = [...[...selected.values()].map((candidate) => candidate.route), ...baseRoutes];
  return applicationRoutingSchema.parse({
    schemaVersion: 1,
    selectedEvidenceIds: routes.map((route) => route.evidenceId),
    routes,
    excludedEvidenceCount: Math.max(0, scored.length - selected.size),
  });
}

const ROWS_FOR_WORDS = 8;
const askedIn = (posting: ReturnType<typeof postingRecordFor>) => [...posting.requiredItems, ...posting.responsibilities, ...posting.preferred].join(" ");
const plainWords = (value: string) => new Set((value.toLowerCase().match(/[a-z0-9][a-z0-9+#.-]*[a-z0-9+#]/g) ?? []).filter((word) => word.length > 2).map((word) => word.replace(/s$/, "")));
/**
 * The few rows that add the most of the posting's words the job's rows don't show yet, rare words first (#574). It names
 * no keyword: it only decides which evidence Agy reads.
 */
export function rowsForPosting(posting: string, rows: Pick<EvidenceSnapshotRow, "evidenceId" | "claim">[], shown: string[]): string[] {
  const asked = plainWords(posting);
  const have = plainWords(shown.join(" "));
  const pool = rows.map((row) => ({ id: row.evidenceId, words: [...plainWords(row.claim)].filter((word) => asked.has(word)) }));
  const count = new Map<string, number>();
  for (const word of pool.flatMap((row) => row.words)) count.set(word, (count.get(word) ?? 0) + 1);
  const picked: string[] = [];
  while (picked.length < ROWS_FOR_WORDS) {
    const adds = (row: (typeof pool)[number]) => row.words.reduce((sum, word) => have.has(word) ? sum : sum + 1 / count.get(word)!, 0);
    const best = pool.reduce<{ row: (typeof pool)[number]; adds: number } | null>((top, row) => adds(row) > (top?.adds ?? 0) ? { row, adds: adds(row) } : top, null);
    if (!best) break;
    picked.push(best.row.id);
    best.row.words.forEach((word) => have.add(word));
  }
  return picked;
}

/** How Agy lists the posting's keywords and picks the skills (owner of this rule, decision R15). */
export const SKILLS_INSTRUCTION = "Skills (owner of this rule): first list the posting's keywords in the bundle's `keywords`, most wanted first: the tools, skills and kinds of work it asks for, and every licence and certification it names, held or not, in the posting's own words, whatever the field. Judge what the rows mean, scope notes included, and mark each one `backed` (a row names it, or spells it out, and says the candidate did, used or holds it; in other words is `reworded`), `reworded` (a row shows the candidate did this kind of work in other words, with the row's whole sentence copied exactly as `inEvidence`; for the skills line only; never a licence, certification, product or named method), `studied` (a course, self-study or a home lab, not work), `adjacent` (only close to what a row describes) or `not_backed` (nothing shows it, or a row says it was not used or was someone else's; also a licence or exam not passed yet, failed or expired). Cite the rows for the first four. `backed` and `studied` need a cited row or the base resume to name the keyword; when a row only spells out an abbreviation (accounts payable for AP), give its words as `inEvidence`. Then write the resume from that list: pick the skills this job needs from all of the candidate's evidence, in the posting's own words for every `backed`, `studied` or `reworded` keyword, and cite the rows that show them on the line. Never write an `adjacent` or `not_backed` one. A `studied` one may stand in the skills marked `(studied)`, never in a work bullet, and a duty copied from the posting is never a skill. When the evidence uses another name for the same thing, write both: `EHR (Epic)`. Keep the base categories (editableSkillCategories) and each line about as long as the base's: a base skill may make room only when the posting doesn't name it and a bullet still says it; the app puts any other back. Copy a line unchanged when no skill in it changes; a new order alone is put back. Never pile up keywords: every skill must be one the candidate can talk about in an interview, and leaving one out is fine. The resume keeps the base resume's page count.";

/**
 * The one bullet instruction Agy gets (owner of this rule, decisions R3 and R15): per role, when a bullet is rewritten
 * and how many may be, in plain words, from resumePlan.employerTargets. A candidate with nothing but a base resume gets
 * a close tailoring instead (ledger T8): beside "Rewriting is the exception", an exception for them was not followed.
 */
export function bulletPlanLine(plan: NonNullable<ApplicationContext["resumePlan"]>, baseResumeOnly = false): string {
  const [current, ...earlier] = plan.employerTargets;
  if (!current) return "Bullets: keep every base-resume bullet as written.";
  type Target = (typeof plan.employerTargets)[number];
  const baseOf = (target: Target) => target.baseBullets ?? target.maxBullets;
  const extraOf = (target: Target) => {
    const extra = Math.max(0, target.maxBullets - baseOf(target));
    // The added bullet has a purpose (#572): a required item the evidence shows but no bullet does was left as a bare skill.
    return extra ? `; add ${extra === 1 ? "1 new supported bullet" : `up to ${extra} new supported bullets`} (${target.maxBullets} at most) when a row about this role shows a required item of this job that none of its bullets shows (a skills line alone is not enough), otherwise add none` : "";
  };
  // The user's "Resume lines reworked" setting is the most for the whole resume (Agy → Behavior, #38, #574), never a target.
  const open = earlier.filter((target) => (target.rewriteUpTo ?? 0) > 0);
  const closed = earlier.filter((target) => !open.includes(target));
  const most = Math.max(current.rewriteUpTo ?? Math.min(4, baseOf(current)), ...open.map((target) => target.rewriteUpTo ?? 0));
  const names = (targets: Target[]) => targets.map((target) => target.employer).join(", ");
  // A job written as one line has nothing to point at, and a role listed without bullets is refused (#610).
  const bare = baseOf(current) === 0;
  if (most === 0) {
    if (bare) return `Bullets (owner of this rule): leave every role out of the bundle; the app keeps them exactly as in the base resume. Tailor the skills lines only.`;
    return [
      `Bullets (owner of this rule): keep every ${current.employer} bullet as written ({"baseline": N}); tailor the skills lines only.`,
      ...(earlier.length ? [`${names(earlier)}: leave out of the bundle; the app keeps them exactly as in the base resume.`] : []),
    ].join(" ");
  }
  const limit = `At most ${most}${open.length ? " across all roles" : ""}`;
  const rule = baseResumeOnly
    ? `Reword the bullets closest to this job in the posting's words, keeping every fact and adding none. ${limit}.`
    : `Rewriting is the exception. Rewrite a bullet (as text) only when it shows a requirement or keyword of this job that the base resume misses and the evidence shows. A rewrite keeps everything its base bullet says and adds only what rows about the same work show; never join separate work in one bullet. ${limit}; this is a limit, not a target, and no rewrites is a good result.`;
  return [
    `Bullets (owner of this rule): ${current.employer} has ${bare ? "no bullets on the base resume: leave it out of the bundle" : `${baseOf(current)} base bullets`}. ${rule} Keep the rest as {"baseline": N}${extraOf(current)}.`,
    "A role never ends with fewer bullets than its base.",
    ...open.map((target) => `${target.employer} (earlier role, ${baseOf(target)} base bullets): the candidate has evidence for it beyond the base resume, so the same rule applies when that evidence shows something this job asks for. Every changed bullet cites that role's own rows and stays in the past; list all its bullets, or leave the role out when nothing in it changes${extraOf(target)}.`),
    ...(closed.length ? [`${names(closed)}: leave out of the bundle; the app keeps them exactly as in the base resume.`] : []),
  ].join(" ");
}

/** Evidence for a role that adds to what the base resume says about it. */
const isOwnEvidence = (row: EvidenceSnapshotRow, employer: string) => row.eligibility === "eligible"
  && !row.evidenceId.startsWith(BASE_ROW_PREFIX) && Boolean(row.employer) && normalizedName(row.employer!) === normalizedName(employer);

export function buildResumePlan(
  rows: EvidenceSnapshotRow[],
  canonicalResume: NonNullable<EvidenceSnapshot["canonicalResume"]>,
  footprint: EvidenceSnapshot["baseResumeFootprint"],
  jobDescription: string,
  candidateProfile: CandidateProfile | null,
): NonNullable<ApplicationContext["resumePlan"]> {
  // Ledger R3: the base resume sets the length. Each role keeps its own number of bullets; a role may gain one bullet
  // when more routed evidence exists than it has bullets (at most two roles, most recent first), and PDF export keeps
  // the base's page count. Never fewer bullets than the base.
  const baselineTotal = canonicalResume.employers.reduce((sum, employer) => sum + employer.originalBulletCount, 0);
  const routedCounts = new Map<string, number>();
  for (const row of rows) {
    if (row.employer) routedCounts.set(row.employer, (routedCounts.get(row.employer) ?? 0) + 1);
  }
  const currentEmployer = canonicalResume.employers[0]?.name ?? null;
  const linesReworked = effectiveBehavior(candidateProfile?.preferences.agy).linesReworked;
  const targets = canonicalResume.employers.map((employer, index) => ({
    employer: employer.name,
    baseBullets: employer.originalBulletCount,
    maxBullets: employer.originalBulletCount,
    // At most 4 bullets by default (the user's setting, #38). An earlier role opens only when the candidate has
    // evidence for it beyond the base resume (#574); otherwise it keeps its lines.
    rewriteUpTo: index === 0 || rows.some((row) => isOwnEvidence(row, employer.name)) ? Math.min(linesReworked, employer.originalBulletCount) : 0,
  }));
  let added = 0;
  for (const target of targets) {
    if (added >= 2) break;
    if (target.maxBullets > 0 && (routedCounts.get(target.employer) ?? 0) > target.maxBullets) { target.maxBullets += 1; added += 1; }
  }
  void baselineTotal;
  const customerTarget = customerFacingTarget(jobDescription);
  const customerFacingEvidenceIds = rows
    .filter((row) => row.employer === currentEmployer)
    .filter((row) => row.recencyBand === "current" || row.recencyBand === "recent")
    .filter(isCustomerFacingEvidence)
    .slice(0, 10)
    .map((row) => row.evidenceId);
  return {
    customerFacingRole: customerTarget > 0,
    targetCurrentEmployerCustomerBullets: customerFacingEvidenceIds.length >= customerTarget ? customerTarget : Math.min(customerTarget, customerFacingEvidenceIds.length),
    customerFacingEvidenceIds,
    employerTargets: targets,
  };
}

/**
 * Generic phrases banned in every generated text (letters, interview prep). Single owner.
 * Candidate-specific allowances live in the private voice profile.
 */
export const BANNED_PHRASES: readonly string[] = [
  "I am excited to apply",
  "I thrive",
  "the intersection of",
  "at the intersection",
  "the exact intersection",
  "I would welcome the opportunity to discuss how my",
  "I am thrilled to apply",
  "I am interested in applying",
  "I am writing to express my strong interest",
  "aligns perfectly",
  "I am drawn to the mission",
  "I am passionate about your mission",
  "democratizing access",
  "Throughout my work, I have focused",
  "Throughout my work, I have concentrated",
  "Throughout my work as an engineer, I have focused",
  "Throughout my work as a Customer Engineer, I have focused",
  "I have focused on",
  "I have concentrated on",
  "making this position a natural continuation",
  "making this role a natural next step",
  "making this role a natural continuation",
  "a natural continuation",
  "a natural next step",
  "I look forward to bringing",
  "My background aligns",
  "That background allows me to",
  "Engineering teams need",
  "I am excited to bring this combination",
  "demands engineers who",
  "operational rigor",
  "high-ownership environment",
  "measurable results",
  "In today's fast-paced",
];

/** What the candidate already wrote or said, for the letter (#383): their base letter, story bank, and spoken phrases. */
export interface CoverLetterSources {
  baseLetter?: string[];
  stories?: { id: string; title: string; cues: string[]; evidenceIds: string[] }[];
  spokenPhrases?: string[];
  /** The evidence rows the app routed to the posting's requirements, closest first, so the letter's story is picked for this job (#429). */
  jobEvidenceIds?: string[];
  /** The story already picked for this job (letterStoryFor, #466); null when none fits. */
  story?: LetterStory | null;
}

type LetterStory = NonNullable<CoverLetterSources["stories"]>[number];
/**
 * The story that fits this job (#429): the one whose evidence the posting's requirements reach most, earlier (closer)
 * rows counting more; with no shared rows, the one whose words name the most of the posting's capabilities.
 */
export function storyForJob(stories: LetterStory[], jobEvidenceIds: string[], jobDescription: string): LetterStory | null {
  if (!stories.length) return null;
  const rank = new Map<string, number>();
  jobEvidenceIds.forEach((id, index) => rank.set(id, (rank.get(id) ?? 0) + 1 / (1 + index / 10)));
  const wanted = new Set(capabilitiesIn(jobDescription));
  const byRows = (story: LetterStory) => story.evidenceIds.reduce((sum, id) => sum + (rank.get(id) ?? 0), 0);
  const byWords = (story: LetterStory) => capabilitiesIn(`${story.title} ${story.cues.join(" ")}`).filter((id) => wanted.has(id)).length;
  return [...stories].sort((a, b) => byRows(b) - byRows(a) || byWords(b) - byWords(a))[0]!;
}

/**
 * The one story a base-letter draft tells (#429), picked once from the snapshot's rows (#466): the snapshot routes
 * its rows and the brief tells it, so the letter never cites evidence the run treats as outside the job.
 */
export async function letterStoryFor(workspace: string, profile: CandidateProfile | null, rows: EvidenceSnapshotRow[], jobDescription: string): Promise<LetterStory | null> {
  if (!(await readBaseCoverLetter(workspace, profile).catch(() => null))) return null;
  const usable = new Set(rows.filter((row) => row.eligibility !== "blocked").map((row) => row.evidenceId));
  const storyText = await readFile(assertInsideWorkspace(workspace, join(workspace, "profile/story_bank.md")), "utf8").catch(() => "");
  const stories = parseStoryBank(storyText)
    .map((story) => ({ id: story.id, title: story.title, cues: story.cues, evidenceIds: story.evidenceIds.filter((id) => usable.has(id)) }))
    .filter((story) => story.evidenceIds.length);
  const citable = rows.filter((row) => row.eligibility === "eligible" && !row.evidenceId.startsWith("job:") && !noFitCredit(row.evidenceId));
  const jobEvidenceIds = postingRecordFor(jobDescription).requirements.flatMap((requirement) => closestEvidence(requirement.text, citable));
  return storyForJob(stories, jobEvidenceIds, jobDescription);
}

export function buildCoverLetterBrief(
  jobDescription: string,
  canonicalJob?: { title?: string | null; company?: string | null } | null,
  profile?: CandidateProfile | null,
  sources: CoverLetterSources = {},
): ApplicationContext["coverLetterBrief"] {
  const metadata = parseJobDescriptionMetadata(jobDescription);
  const company = metadata.company ?? canonicalJob?.company ?? null;
  const headingTitle = jobDescription.split(/\r?\n/)
    .map((line) => line.match(/^#\s+(.+?)\s*$/)?.[1]?.trim())
    .find((title): title is string => Boolean(title) && !/original job description/i.test(title!)) ?? null;
  const role = metadata.title ?? canonicalJob?.title ?? headingTitle;
  // An agency posting whose employer the user doesn't know (#415): the letter names neither the agency nor a guess.
  const unnamed = isUnnamedClient(company);
  const agency = unnamed ? agencyName(jobDescription, null) : null;
  const companyLabel = unnamed ? "the company" : company ?? "the company";
  const roleLabel = role ?? "the role";
  const atCompany = unnamed ? "" : ` at ${companyLabel}`;
  const confidentialNames = profile?.truth.confidentialNames ?? [];
  // This brief is the single owner of cover-letter structure. Skills point here; do not
  // restate structure elsewhere. The JD is deliberately NOT summarized into the brief:
  // feeding JD responsibilities made letters lecture employers about their own business.
  // The candidate sets the length and what carries the letter (Settings → Cover letter); defaults 200–280, career story.
  const length = profile?.preferences?.coverLetter?.length ?? DEFAULT_COVER_LETTER_LENGTH;
  const focus = profile?.preferences?.coverLetter?.focus ?? "career-story";
  // The style's rules (the user's edit, or the default) are the letter's structure (#423).
  const setup = letterStyleSetup(focus, profile?.preferences?.coverLetter?.styleSetups);
  const opening = `${setup.opening} Here: ${roleLabel}${atCompany}.`;
  const structure = [opening, ...setup.body, setup.close];
  const baseLetterGiven = Boolean(sources.baseLetter?.length);
  // With a base letter, the app picks the one story for this job (#429) instead of handing over the whole bank:
  // eight unranked stories next to a letter that already fits left nothing to bring forward.
  const jobStory = baseLetterGiven ? (sources.story !== undefined ? sources.story : storyForJob(sources.stories ?? [], sources.jobEvidenceIds ?? [], jobDescription)) : null;
  const stories = baseLetterGiven ? [] : (sources.stories ?? []).slice(0, 8);
  // A phrase quoted or not ("…") is listed once.
  const phraseKey = (phrase: string) => phrase.replace(/["“”'‘’]/g, "").trim().toLowerCase();
  const spokenPhrases = (sources.spokenPhrases ?? []).filter((phrase, index, all) => all.findIndex((other) => phraseKey(other) === phraseKey(phrase)) === index).slice(0, 12);
  const baseLetter = sources.baseLetter?.length ? sources.baseLetter : null;
  // A base letter is the template (#383): it keeps its format and voice, and is tailored to each job (#423).
  // Why the candidate moved is theirs to say (#572): with none of their own words on file, the brief says so instead of
  // leaving a gap that gets filled with an invented motive.
  const hasOwnReasons = Boolean(baseLetter || stories.length || jobStory || profile?.career?.transitionSummary?.trim()
    || profile?.preferences?.coverLetter?.narrativePillars?.turningPoints?.trim() || profile?.career?.narrativePillars?.turningPoints?.trim());
  const letterStructure = baseLetter
    ? [
      `Start from baseLetter, the candidate's own letter (${baseLetter.length} body paragraphs): keep its paragraphs, their order, about their length, and its voice. Sentences you keep stay word for word, with no evidenceIds.`,
      `Keep the opening's sentences word for word except where one must change to name ${roleLabel}${atCompany}, then add one sentence on why ${unnamed ? "this company" : companyLabel} draws the candidate: what it is trying to do and who it helps, in plain words, tied to what the candidate cares about. That sentence names none of its products, tools, or technology, and tells no story.${jobStory ? " In the paragraph about the candidate's work, tell storyForThisJob (the app picked it for this job from the candidate's story bank) in one or two sentences, in place of that paragraph's general description of the work, citing its evidenceIds." : ""} Any sentence you change cites its evidenceIds.`,
      `What comes forward follows the ${LETTER_STYLE_LABELS[focus]} style: ${setup.body.join(" ")}`,
      "Never add a paragraph, a list of skills, or more about the company than that one sentence. Change nothing else.",
    ]
    : structure;
  return {
    targetWordMin: length.min,
    targetWordMax: length.max,
    hardWordMax: length.max + COVER_LETTER_HARD_MARGIN,
    company,
    role,
    focus,
    structure: letterStructure,
    ...(baseLetter ? { baseLetter } : {}),
    ...(stories.length ? { stories } : {}),
    ...(jobStory ? { storyForThisJob: jobStory } : {}),
    ...(spokenPhrases.length ? { spokenPhrases } : {}),
    introContract: [
      focus === "examples"
        ? "The letter is about the candidate: their career direction, their key moves, and how they operate. The job description only decides which real examples to pick."
        : focus === "technical"
          ? "The letter is about the candidate as a problem solver: how they work through technical problems and with the people around them. The job description only decides which real problem to tell."
          : focus === "looking-for"
            ? "The letter is about the candidate: what they want in their next role and why, and the experience that shows they already do this kind of work. The job description only decides which parts to bring forward."
            : "The letter is about the candidate as a person: their career story, their key moves, and how they work. The job description only decides which parts of that story to bring forward.",
      `Never explain ${companyLabel}'s business, market, industry, or the role's responsibilities back to the reader.`,
      "Write in the candidate's voice from styleRules: warm, plain-spoken, confident without hype.",
      ...(hasOwnReasons ? [] : ["Nothing on file says why the candidate changed jobs: state each move plainly and give no reason for it."]),
      ...(stories.length ? ["stories are the candidate's own interview stories (their story bank): tell the career story and how they work through these, citing each story's evidenceIds, before reaching for other evidence rows."] : []),
      ...(spokenPhrases.length ? ["spokenPhrases are words the candidate actually says in interviews; use one or two where they fit naturally, never all of them."] : []),
    ],
    requiredElements: [
      "First-person throughout; most sentences start from I/my or the candidate's work.",
      "Concrete details come from evidenceRows and the candidate's own story lines; framing may be confident but every claim must be defensible in an interview.",
      "Never name clients or partners; describe them by industry instead (e.g. 'a global professional-services firm', 'a biotech research company'). Naming the industry is fine.",
      focus === "technical"
        ? "Name at most two tools, and only where the evidence names them; list no matching requirements: the resume carries those."
        : "Name no tools, products, programming languages, or platforms, and list no matching requirements: the resume carries those. The letter tells who the candidate is.",
      "Use common spoken words; avoid AI filler (delve, leverage, tapestry, realm, pivotal, rule-of-three corporate lists).",
      ...(unnamed ? ["A recruiting agency posted this job and the employer is not named: never name the agency or guess the employer, and write no company name at all. Speak to the role and the kind of company the posting describes."] : []),
    ],
    prohibitedPatterns: [
      ...BANNED_PHRASES,
      ...(company && !unnamed ? [`As ${company}`, `${company}'s mission`, `${company}’s mission`] : []),
      ...(unnamed ? [UNNAMED_CLIENT, ...(agency ? [agency] : [])] : []),
      ...confidentialNames,
    ],
  };
}

/**
 * What the candidate already wrote or said, for the letter (#383): their base cover letter, their story bank (each
 * story keeps only evidence IDs the snapshot has, so the letter can cite them), and the phrases they use in interviews.
 */
async function coverLetterSources(workspace: string, profile: CandidateProfile | null, snapshot: EvidenceSnapshot): Promise<CoverLetterSources> {
  const read = (path: string) => readFile(assertInsideWorkspace(workspace, join(workspace, path)), "utf8").catch(() => "");
  const [base, storyText, getBetter] = await Promise.all([
    readBaseCoverLetter(workspace, profile), read("profile/story_bank.md"),
    // Started from older interview files here when missing, so drafts see it without a page being opened (#424).
    import("./get-better-read.js").then((module) => module.getBetter(workspace)).catch(() => null),
  ]);
  const known = new Set(snapshot.evidenceRows.map((row) => row.evidenceId));
  const stories = parseStoryBank(storyText)
    .map((story) => ({ id: story.id, title: story.title, cues: story.cues, evidenceIds: story.evidenceIds.filter((id) => known.has(id)) }))
    .filter((story) => story.evidenceIds.length);
  return {
    baseLetter: base?.paragraphs,
    stories,
    spokenPhrases: spokenPhrases(getBetter),
  };
}

/** The candidate's own story from Settings/onboarding (single owner: preferences.coverLetter.narrativePillars). */
export function narrativeStoryLines(profile?: CandidateProfile | null): string[] {
  if (!profile) return [];
  const pillars = profile.preferences.coverLetter.narrativePillars;
  const fallback = profile.career.narrativePillars;
  const pick = (key: "turningPoints" | "workingStyle" | "personalValues") => (pillars?.[key]?.trim() || fallback?.[key]?.trim() || "");
  return [
    ...(profile.career.transitionSummary?.trim() ? [`My career direction: ${profile.career.transitionSummary.trim()}`] : []),
    ...(pick("turningPoints") ? [`My career story: ${pick("turningPoints")}`] : []),
    ...(pick("workingStyle") ? [`How I work: ${pick("workingStyle")}`] : []),
    ...(pick("personalValues") ? [`What I value: ${pick("personalValues")}`] : []),
    ...(pillars?.interests?.trim() ? [`Outside work (a letter may touch it in one clause at most): ${pillars.interests.trim()}`] : []),
  ];
}

/** Profile-driven run instructions (truth boundaries, anti-slop strictness, confidential names). */
export function profileInstructionLines(profile?: CandidateProfile | null, writeLetter = true, recruiterInstructions: string[] = []): string[] {
  const forCandidate = profile?.preferences.agyInstructions ?? [];
  const boundaries = (profile?.truth.boundaries ?? []).map((line) => line.trim()).filter(Boolean);
  const confidentialNames = profile?.truth.confidentialNames ?? [];
  const letter = profile?.preferences?.coverLetter;
  return [
    ...(writeLetter && letter?.length ? [`Cover letters: ${letter.length.min}–${letter.length.max} words, ${LETTER_STYLE_LABELS[letter.focus ?? "career-story"]} style; coverLetterBrief has the full structure.`] : []),
    ...(boundaries.length ? [`The candidate's own truth boundaries (never cross them): ${boundaries.join(" ")}`] : []),
    ...(practiceCountsAsEvidence(profile) ? [] : [PRACTICE_NOT_EVIDENCE_LINE]),
    confidentialNames.length
      ? `Never name these clients or partners in the ${writeLetter ? "resume or cover letter" : "resume"}; describe them by industry instead (naming the industry is fine): ${confidentialNames.join(", ")}.`
      : `Never name clients or partners in the ${writeLetter ? "resume or cover letter" : "resume"}; describe them by industry instead (naming the industry is fine).`,
    // Always strict (#567): the "standard" filter setting was removed with the other voice knobs.
    "Avoid AI filler (delve, leverage, utilize, empower, enhance, showcase, facilitate, unlock, propel, pivotal, robust, tapestry, realm, synergy, beacon, intersection) unless styleRules list a phrase as the candidate's own.",
    // Recruiter Edition (plan Q3, owner of this rule): the recruiter's instructions, for every candidate and for this
    // one. The candidate's win over the recruiter's; neither may break the truth and evidence rules above.
    ...(recruiterInstructions.length ? [`The recruiter's instructions for every candidate (follow them unless this candidate's instructions say otherwise; never against the evidence rules): ${recruiterInstructions.join(" | ")}`] : []),
    ...(forCandidate.length ? [`The recruiter's instructions for this candidate (they win over the instructions for every candidate; never against the evidence rules): ${forCandidate.join(" | ")}`] : []),
  ];
}

/** Sent with every regular-edition style rule set unless the letter style is Technical (#567). */
export const JOURNEY_FRAMING_LINE = "Narrative Framing: Prioritize the candidate's journey and problem-solving ownership over technical tool inventories.";

export function compactStyleRules(markdown: string, profile?: CandidateProfile | null): string[] {
  const documentRules = markdown.split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-*+]\s+/, "").replace(/^#+\s+/, "").trim())
    .filter((line) => line.length >= 12 && line.length <= 240)
    .filter((line) => !/^source|^updated|^purpose|^application voice profile$/i.test(line))
    .slice(0, 14);

  // The voice knobs are gone (#567, ledger U206): the voice file carries tone, and the letter style carries structure.
  // One framing line stays for every regular-edition candidate, except with the Technical letter style, which asks
  // for the opposite. The Recruiter Edition never sent it (plan Q3).
  const framing = !featuresFor(currentEdition()).candidates && profile?.preferences.coverLetter?.focus !== "technical"
    ? [JOURNEY_FRAMING_LINE] : [];

  return [...new Set([
    ...narrativeStoryLines(profile),
    ...framing,
    ...(profile?.preferences.coverLetter.voiceGuidance ?? []),
    ...(profile?.preferences.coverLetter.storyGuidance ?? []),
    ...documentRules,
  ])].slice(0, 26);
}

// Secondary resumes and LinkedIn exports are read by the one document reader (U145).
const resumeReferenceText = documentText;

export function evidenceRows(markdown: string, sourcePath: string, sourceFamily: string | null, candidateFilesEligible = false): EvidenceSnapshotRow[] {
  return readEvidenceTable(markdown, sourcePath, sourceFamily, candidateFilesEligible).map(({ row }) => row);
}

/** Each evidence row as the app reads it, beside its own columns as written (sorted, blanks left out). */
function readEvidenceTable(markdown: string, sourcePath: string, sourceFamily: string | null, candidateFilesEligible = false): Array<{ columns: string[][]; row: EvidenceSnapshotRow }> {
  const sourceRole = metadataValue(markdown, "source_role");
  const defaultConfidence = metadataValue(markdown, "confidence");
  const rows = new Map<string, { columns: string[][]; row: EvidenceSnapshotRow }>();
  for (const block of tableBlocks(markdown)) {
    const lines = block.split("\n").filter((line) => /^\s*\|.*\|\s*$/.test(line));
    const headers = lines[0]?.trim().slice(1, -1).split("|").map((value) => value.trim().toLowerCase()) ?? [];
    for (const cells of parseTable(block)) {
      const value = (names: string[]) => {
        const index = headers.findIndex((header) => names.includes(header));
        return index >= 0 ? cells[index] ?? "" : "";
      };
      const evidenceId = value(["evidence id"]);
      if (!evidenceId) continue;
      const confidence = value(["confidence"]) || defaultConfidence || "unspecified";
      const publicUse = value(["public use"]) || "corroboration required";
      const classification = classifyEvidence(confidence, publicUse, sourceRole);
      const year = value(["year"]);
      const row: EvidenceSnapshotRow = {
        evidenceId,
        year,
        ...recency(year),
        project: value(["project", "project or employer"]),
        employer: null,
        claim: value(["explicit claim"]),
        scope: value(["scope note", "ownership and scope"]),
        sourcePath,
        sourceFamily,
        sourceLocator: value(["source locator"]) || metadataValue(markdown, "source_locator"),
        confidence,
        classification,
        eligibility: eligibilityFor(classification, publicUse, candidateFilesEligible),
      };
      const columns = headers.map((header, index) => [header, cells[index] ?? ""]).filter(([, cell]) => cell).sort(([a], [b]) => a.localeCompare(b));
      rows.set(evidenceId, { columns, row });
    }
  }
  return [...rows.values()].filter(({ row }) => row.claim);
}

function denylistRules(markdown: string): EvidenceSnapshot["denylistRules"] {
  for (const block of tableBlocks(markdown)) {
    const lines = block.split("\n").filter((line) => /^\s*\|.*\|\s*$/.test(line));
    const headers = lines[0]?.toLowerCase() ?? "";
    if (!headers.includes("rule id")) continue;
    return parseGenericTable(block).map((row) => ({
      ruleId: row[0] ?? "",
      blockedClaim: row[1] ?? "",
      safeHandling: row[2] ?? "",
    })).filter((row) => row.ruleId && row.blockedClaim);
  }
  return [];
}

function parseGenericTable(block: string): string[][] {
  const lines = block.split("\n").filter((line) => /^\s*\|.*\|\s*$/.test(line));
  return lines.slice(2).map((line) => line.trim().slice(1, -1).split("|").map((value) => value.trim().replaceAll("`", "")));
}

function sourceRole(path: string, manifest: ContextManifest): "structured" | "employer-context" | "broad" | "linkedin" | "base-resume" | "secondary-resume" | "policy" | "job-description" {
  if (manifest.policyPaths.includes(path) || path === DENYLIST_PATH || path === APPLICATION_VOICE_PROFILE_PATH) return "policy";
  if (path.startsWith("jobs/")) return "job-description";
  if (path === manifest.linkedinProfilePath) return "linkedin";
  if (path === manifest.baseResumePath) return "base-resume";
  if (manifest.secondaryResumePaths.includes(path)) return "secondary-resume";
  if (path.startsWith("context/structured/company/") || path.startsWith("context/broad/company/")) return "employer-context";
  if (path.startsWith("context/structured/")) return "structured";
  return "broad";
}

/**
 * Drops model-facing duplicates before writing: original bullets repeated next to
 * baselineBullets, source paths the model never uses (the finalizer derives them from
 * evidence IDs), and voice/story guidance already merged into styleRules. Smaller
 * context means less for the model to read on every run.
 */
function slimApplicationContext(context: ApplicationContext): ApplicationContext {
  if (context.schemaVersion !== 2) return context;
  const { storyGuidance: _story, voiceGuidance: _voice, ...candidate } = context.candidate;
  return {
    ...context,
    candidate,
    resumeTemplate: {
      ...context.resumeTemplate,
      employers: context.resumeTemplate.employers.map(({ originalBullets, ...employer }) =>
        employer.baselineBullets?.length ? employer : { ...employer, originalBullets }),
    },
    evidenceRows: context.evidenceRows.map(({ sourcePath: _path, sourceFamily: _family, ...row }) => row),
  };
}

export function serializeCompactApplicationContext(input: ApplicationContext): string {
  const context = slimApplicationContext(input);
  if (!context.evidenceRows.length) {
    return JSON.stringify(context, null, 2);
  }
  const marker = `__COMPACT_EVIDENCE_ROWS_${Date.now()}__`;
  const baseJson = JSON.stringify(
    {
      ...context,
      evidenceRows: marker as unknown,
    },
    null,
    2,
  );
  const formattedRows = "[\n" + context.evidenceRows
    .map((row) => `    ${JSON.stringify(row)}`)
    .join(",\n") + "\n  ]";
  return baseJson.replace(`"${marker}"`, formattedRows);
}

/**
 * Builds the job's evidence snapshot from the current career files. `stateDir` (inside the job folder) writes only the
 * snapshot there and nothing else: interview prep uses it for fresh evidence without touching the application's files.
 */
export async function createEvidenceSnapshot(workspacePath: string, jobId: string, options: { company?: string | null; stateDir?: string } = {}): Promise<EvidenceSnapshot> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(jobId)) throw new Error("The canonical job ID is invalid.");
  const workspace = resolve(workspacePath);
  let manifest = await readActiveContextManifest(workspace);
  const candidateProfile = await readCandidateProfile(workspace);
  const expectedBase = candidateProfile?.sources.baseResumePath ?? null;
  if (!manifest || !manifest.baseResumePath || (expectedBase && manifest.baseResumePath !== expectedBase)) {
    manifest = await buildContextManifest(workspace, { jobIds: [jobId] }, {
      baseResumePath: expectedBase,
      secondaryResumePaths: candidateProfile?.sources.secondaryResumePaths ?? [],
      linkedinProfilePath: candidateProfile?.sources.linkedinProfilePath ?? null,
    });
  }
  if (resolve(manifest.workspacePath) !== workspace) throw new Error("The active context manifest belongs to another workspace.");
  if (!manifest.baseResumePath) throw new Error("The active context manifest has no configured base resume.");

  const jobPath = assertInsideWorkspace(workspace, join(workspace, "jobs", jobId));
  if (!(await stat(jobPath).catch(() => null))?.isDirectory()) throw new Error(`The canonical job workspace does not exist: jobs/${jobId}.`);
  const statePath = assertInsideWorkspace(jobPath, join(jobPath, options.stateDir ?? ".sensei"));
  await mkdir(statePath, { recursive: true });

  const evidencePaths = manifest.sourceFiles
    .map((source) => source.path)
    .filter((path) => path !== "context/structured/README.md")
    .filter((path) => !path.startsWith("jobs/"));
  const jobDescriptionPath = await resolveJobDescriptionPath(workspace, jobId);
  const allPaths = [...new Set([...evidencePaths, jobDescriptionPath, ...manifest.policyPaths, DENYLIST_PATH, APPLICATION_VOICE_PROFILE_PATH])];
  const sourceFiles: EvidenceSnapshot["sourceFiles"] = [];
  const rows: EvidenceSnapshotRow[] = [];
  let denylistMarkdown = "";
  let jobDescriptionText = "";
  const baseResumeFootprint = await profileBaseResume(workspace, manifest.baseResumePath);
  const canonicalResult = await loadCanonicalResumeBaseline(workspace, manifest.baseResumePath)
    .then((canonicalResume) => ({ canonicalResume, warnings: canonicalResume.warnings }))
    .catch((error: unknown) => ({
      canonicalResume: null,
      warnings: [error instanceof Error ? error.message : String(error)],
    }));

  // Recruiter plan R4: one switch decides whether every checked candidate file is eligible evidence on its own.
  const candidateFilesEligible = featuresFor(currentEdition()).candidateFilesEligible;
  // Ledger T8: the base resume's own lines are evidence (both editions).
  rows.push(...baseResumeRows(canonicalResult.canonicalResume, manifest.baseResumePath));

  const fileContents = await Promise.all(
    allPaths.map(async (relativePath) => {
      const absolutePath = assertInsideWorkspace(workspace, join(workspace, relativePath));
      const content = await readFile(absolutePath).catch(() => {
        if (relativePath === DENYLIST_PATH || relativePath === APPLICATION_VOICE_PROFILE_PATH) {
          return Buffer.from("");
        }
        return null;
      });
      return { relativePath, content };
    })
  );

  const noEmployerPaths = new Set<string>();
  for (const { relativePath, content } of fileContents) {
    if (!content) continue;
    const role = sourceRole(relativePath, manifest);
    const text = /\.(?:md|txt|json)$/i.test(relativePath)
      ? content.toString("utf8")
      : role === "secondary-resume" || (candidateFilesEligible && role === "linkedin")
        ? await resumeReferenceText(relativePath, content)
        : undefined;
    const manifestSource = manifest.sourceFiles.find((source) => source.path === relativePath);
    sourceFiles.push({
      path: relativePath,
      sha256: sha256(content),
      sourceFamily: manifestSource?.sourceFamily ?? null,
      sourceRole: role,
      ...(text && (role === "structured" || role === "employer-context" || role === "broad" || role === "policy" || role === "secondary-resume") ? { contextText: text } : {}),
    });
    const tableRows = (role === "structured" && text ? evidenceRows(text, relativePath, manifestSource?.sourceFamily ?? null, candidateFilesEligible) : [])
      .filter((row) => practiceCountsAsEvidence(candidateProfile) || !fromPracticeInterview(row));
    rows.push(...tableRows);
    if (candidateFilesEligible && text && !tableRows.length && (role === "structured" || role === "broad" || role === "secondary-resume" || role === "linkedin")) {
      rows.push(...candidateFileRows(text, relativePath, manifestSource?.sourceFamily ?? null, canonicalResult.canonicalResume?.employers ?? []));
    }
    if (role === "structured" && text && declaresNoEmployer(text)) noEmployerPaths.add(relativePath);
    if (role === "job-description" && text) {
      jobDescriptionText = text;
      rows.push({
        evidenceId: `job:${jobId}:original-jd`,
        year: "",
        ...recency(""),
        project: jobId,
        employer: null,
        claim: text,
        scope: "Employer-provided job description; supports employer and role requirements only, never candidate experience.",
        sourcePath: relativePath,
        sourceFamily: null,
        sourceLocator: "Full supplied job description",
        confidence: "high",
        classification: "verified",
        eligibility: "eligible",
      });
    }
    if (relativePath === DENYLIST_PATH && text) denylistMarkdown = text;
  }

  // A tool the person said they used, until a record carries it (#733).
  if (featuresFor(currentEdition()).profileQuestions) rows.push(...toolStatementRows(await readToolAnswers(workspace), rows));

  const manifestHash = contextManifestHash(manifest);
  const canonicalEmployers = canonicalResult.canonicalResume?.employers.map((employer) => employer.name) ?? [];
  const currentEmployerStartYear = Number(/\b(?:19|20)\d{2}\b/.exec(canonicalResult.canonicalResume?.employers[0]?.dateRange ?? "")?.[0]) || null;
  const canonicalRoles = canonicalResult.canonicalResume?.employers ?? [];
  const normalizedRows = rows.map((row) => withCurrentRole({
    ...row,
    employer: row.evidenceId.startsWith(BASE_ROW_PREFIX) || row.evidenceId.startsWith(FILE_ROW_PREFIX) ? row.employer ?? null : row.evidenceId.startsWith("job:") || row.sourcePath === TOOL_ANSWERS_FILE || noEmployerPaths.has(row.sourcePath) ? null : inferEmployer(row, canonicalEmployers, candidateProfile, currentEmployerStartYear),
  }, canonicalRoles)).sort((a, b) => a.evidenceId.localeCompare(b.evidenceId));
  // The best eligible row for each of the posting's requirements is always routed, so the run can cite
  // the closest real evidence even for a gap.
  // Base-resume rows stand in for a requirement only where they earn fit credit (noFitCredit owns the rule).
  const citableRows = normalizedRows.filter((row) => row.eligibility === "eligible" && !row.evidenceId.startsWith("job:") && !noFitCredit(row.evidenceId));
  // The capability map (#352): saved when the rows change; each requirement's closest rows are always routed.
  await saveCapabilityMap(workspace, citableRows);
  const postingRecord = postingRecordFor(jobDescriptionText);
  const requirementRows = postingRecord.requirements.flatMap((requirement) => closestEvidence(requirement.text, citableRows));
  // Rows with the posting's words those and the base resume lack (#574), so Agy can back the keywords it finds.
  const shown = [...canonicalResult.canonicalResume?.originalSkillsLines ?? [], ...canonicalRoles.flatMap((role) => role.originalBullets), ...citableRows.filter((row) => requirementRows.includes(row.evidenceId)).map((row) => row.claim)];
  const wordRows = rowsForPosting(askedIn(postingRecord), citableRows, shown);
  // The letter's story is routed too (#466), so the letter can cite it.
  const storyRows = (await letterStoryFor(workspace, candidateProfile, normalizedRows, jobDescriptionText))?.evidenceIds ?? [];
  const mustHaveEvidenceIds = [...new Set([...requirementRows, ...wordRows, ...storyRows])];
  const applicationRouting = buildApplicationRouting(normalizedRows, jobDescriptionText, mustHaveEvidenceIds, canonicalEmployers);
  // Whether this run writes a cover letter (src/shared/cover-letter-policy.ts owns the rule; none in the Recruiter Edition).
  const coverLetterPlan = coverLetterPlanFor(candidateProfile, { lettersInEdition: featuresFor(currentEdition()).coverLetters });
  const snapshotCore = {
    schemaVersion: 1 as const,
    jobId,
    manifestHash,
    settingsScore: settingScore(effectiveBehavior(candidateProfile?.preferences.agy)),
    coverLetterPlan,
    baseResumePath: manifest.baseResumePath,
    baseResumeFootprint,
    canonicalResume: canonicalResult.canonicalResume,
    canonicalResumeWarnings: canonicalResult.warnings,
    secondaryResumePaths: manifest.secondaryResumePaths,
    selectedStructuredPaths: manifest.selectedStructuredPaths.filter((path) => path !== "context/structured/README.md"),
    selectedBroadPaths: manifest.selectedBroadPaths,
    selectedJobFiles: manifest.selectedJobFiles,
    policyPaths: [...new Set([...manifest.policyPaths, DENYLIST_PATH, APPLICATION_VOICE_PROFILE_PATH])],
    sourceFiles: sourceFiles.sort((a, b) => a.path.localeCompare(b.path)),
    evidenceRows: normalizedRows,
    applicationRouting,
    denylistRules: denylistRules(denylistMarkdown),
  };
  const snapshotId = sha256(JSON.stringify(snapshotCore));
  const candidateSnapshot = evidenceSnapshotSchema.parse({
    ...snapshotCore,
    snapshotId,
    generatedAt: new Date().toISOString(),
    manifestGeneratedAt: manifest.generatedAt,
  });

  const currentPath = assertInsideWorkspace(workspace, join(statePath, "evidence_snapshot.json"));
  const existingVersion = await readTextFile(currentPath)
    .then((value) => evidenceSnapshotSchema.parse(JSON.parse(value)))
    .catch(() => null);
  const snapshot = existingVersion?.snapshotId === snapshotId ? existingVersion : candidateSnapshot;
  // The full record of what the model saw for this job (~250 KB as text) is kept compressed (~10x smaller).
  await writeCompressedJsonAtomic(currentPath, snapshot);
  if (options.stateDir) return snapshot;
  const hiddenJobPath = assertInsideWorkspace(jobPath, join(statePath, "job.json"));
  let canonicalJob: { title?: string | null; company?: string | null; location?: string | null } | null = await readFile(hiddenJobPath, "utf8")
    .catch(() => readFile(join(jobPath, "job.json"), "utf8"))
    .then((text) => JSON.parse(text) as { title?: string | null; company?: string | null })
    .catch(() => null);
  if (!(await stat(hiddenJobPath).catch(() => null))?.isFile()) {
    const metadata = parseJobDescriptionMetadata(jobDescriptionText);
    if (metadata.company || metadata.title) {
      const jobData = {
        id: jobId,
        company: metadata.company,
        title: metadata.title,
        location: metadata.location,
        externalJobId: metadata.jobId,
        sourceUrl: metadata.url,
        createdAt: snapshot.generatedAt,
      };
      await writeJsonAtomic(hiddenJobPath, jobData);
      if (!canonicalJob) {
        canonicalJob = jobData;
      }
    }
  }
  if (options.company) {
    // The JD had no "Company:" line; the run named the employer (`--company`).
    canonicalJob = { ...(canonicalJob ?? {}), company: await recordJobCompany(workspace, jobId, options.company) };
  }
  // The user's corrections (Edit details, #114) win over job.json and `--company`.
  if (canonicalJob) canonicalJob = await withIdentityOverrides(jobPath, canonicalJob);
  if (snapshot.canonicalResume && snapshot.applicationRouting) {
    const bulletBank = await readBulletBank(workspace).catch(() => null);
    const bankBulletsByText = new Map<string, string[]>();
    if (bulletBank?.bullets) {
      for (const b of bulletBank.bullets) {
        bankBulletsByText.set(normalizeResumeText(b.text), b.evidenceIds);
      }
    }
    const evidenceById = new Map(snapshot.evidenceRows.map((row) => [row.evidenceId, row]));
    const routedRows = snapshot.applicationRouting.selectedEvidenceIds
      .map((evidenceId) => evidenceById.get(evidenceId))
      .filter((row): row is EvidenceSnapshotRow => Boolean(row));

    const resumeTemplateEmployers = snapshot.canonicalResume.employers.map((employer) => {
      const baselineBullets = employer.originalBullets.map((text) => {
        const bankMatch = bankBulletsByText.get(normalizeResumeText(text));
        // Only evidence that actually backs this bullet (bullet-bank mapping) may be attached.
        // Otherwise the bullet is unchanged base-resume text and carries no evidence ID.
        const validBankIds = bankMatch?.filter((id) => snapshot.applicationRouting?.selectedEvidenceIds.includes(id)) ?? [];
        return { text, evidenceIds: validBankIds };
      });
      return {
        name: employer.name,
        originalBulletCount: employer.originalBulletCount,
        originalBullets: employer.originalBullets,
        baselineBullets,
      };
    });

    const requiredEvidenceIds = new Set<string>();
    for (const emp of resumeTemplateEmployers) {
      for (const bullet of emp.baselineBullets) {
        for (const id of bullet.evidenceIds) {
          requiredEvidenceIds.add(id);
        }
      }
    }

    const leanRows: EvidenceSnapshotRow[] = [];
    const addedIds = new Set<string>();
    const addLean = (row: EvidenceSnapshotRow) => {
      if (addedIds.has(row.evidenceId)) return;
      addedIds.add(row.evidenceId);
      leanRows.push(row);
    };

    for (const row of routedRows) {
      if (requiredEvidenceIds.has(row.evidenceId)) addLean(row);
    }
    // Each posting requirement reaches the run with its closest rows (#352), listed on the requirement, so Agy rates
    // against them without searching. Base-resume rows earn no fit credit, so they are not offered here (noFitCredit).
    const citableRouted = routedRows.filter((row) => row.eligibility === "eligible" && !noFitCredit(row.evidenceId));
    // Lines from jobs that reached an interview (#355, electron/proven-lines.ts owns the rule), listed beside the
    // requirements whose capabilities they share.
    const provenLines = await provenLinesFor(workspace, new Set(snapshot.applicationRouting.selectedEvidenceIds), (id) => evidenceById.get(id)?.employer ?? null);
    const notRated = postingRecordFor(jobDescriptionText).unratedItems;
    const requirementsWithEvidence = postingRecordFor(jobDescriptionText).requirements.map((requirement) => {
      const evidenceIds = closestEvidence(requirement.text, citableRouted);
      for (const id of evidenceIds) addLean(routedRows.find((candidate) => candidate.evidenceId === id)!);
      const proven = provenForRequirement(requirement.text, provenLines);
      return { ...requirement, evidenceIds, ...(proven.length ? { provenLines: proven } : {}) };
    });
    for (const emp of snapshot.canonicalResume.employers) {
      const empRows = routedRows.filter((r) => r.employer && normalizedName(r.employer) === normalizedName(emp.name));
      // The role's own evidence first: its base lines are in the template already.
      [...empRows.filter((row) => isOwnEvidence(row, emp.name)), ...empRows].slice(0, 2).forEach(addLean);
    }
    const LEAN_EVIDENCE_LIMIT = 20;
    for (const row of routedRows) {
      if (leanRows.length >= LEAN_EVIDENCE_LIMIT) break;
      addLean(row);
    }

    const stylePolicy = snapshot.sourceFiles.find((source) => source.path === APPLICATION_VOICE_PROFILE_PATH)?.contextText ?? "";
    const resumePlan = buildResumePlan(routedRows, snapshot.canonicalResume, snapshot.baseResumeFootprint, jobDescriptionText, candidateProfile);
    // The base resume's categories are the candidate's (#454).
    const editableSkillCategories = snapshot.canonicalResume.originalSkillsLines
      .map((line) => line.replace(/[*_`]/g, "").split(":", 1)[0]?.trim() ?? "")
      .filter((category) => category && !/^languages?$/i.test(category));
    rowsForPosting(askedIn(postingRecordFor(jobDescriptionText)), citableRouted, [
      ...snapshot.canonicalResume.originalSkillsLines, ...snapshot.canonicalResume.employers.flatMap((employer) => employer.originalBullets), ...leanRows.map((row) => row.claim),
    ]).forEach((id) => addLean(routedRows.find((row) => row.evidenceId === id)!));
    // The letter's story brings its evidence (#466): the story picked for this job always has its rows in the job's
    // list, and every story offered to the letter keeps only rows the job has, so the letter never cites outside it.
    const jobEvidenceIds = requirementsWithEvidence.flatMap((requirement) => requirement.evidenceIds);
    const letterSources = snapshot.coverLetterPlan?.write === false ? null : await coverLetterSources(workspace, candidateProfile, snapshot);
    const letterStory = letterSources?.baseLetter?.length ? await letterStoryFor(workspace, candidateProfile, snapshot.evidenceRows, jobDescriptionText) : null;
    letterStory?.evidenceIds.map((id) => evidenceById.get(id)).forEach((row) => { if (row) addLean(row); });
    const letterStories = (letterSources?.stories ?? [])
      .map((story) => ({ ...story, evidenceIds: story.evidenceIds.filter((id) => addedIds.has(id)) }))
      .filter((story) => story.evidenceIds.length);
    const routeById = new Map(snapshot.applicationRouting.routes.map((route) => [route.evidenceId, route]));
    const applicationContext: ApplicationContext = applicationContextSchema.parse({
      schemaVersion: 2,
      jobId,
      snapshotId: snapshot.snapshotId,
      manifestHash: snapshot.manifestHash,
      generatedAt: snapshot.generatedAt,
      baseResumePath: snapshot.baseResumePath,
      job: {
        company: canonicalJob?.company ?? null,
        title: canonicalJob?.title ?? null,
        location: canonicalJob?.location ?? null,
      },
      candidate: {
        fullName: candidateProfile?.identity.fullName ?? "Candidate",
        artifactPrefix: candidateProfile?.identity.artifactPrefix ?? "Candidate",
        transitionSummary: candidateProfile?.career.transitionSummary ?? "",
        preferredRoleFamilies: candidateProfile?.career.preferredRoleFamilies ?? [],
        storyGuidance: candidateProfile?.preferences.coverLetter.storyGuidance ?? [],
        voiceGuidance: candidateProfile?.preferences.coverLetter.voiceGuidance ?? [],
      },
      resumeTemplate: {
        baselineId: snapshot.canonicalResume.baselineId,
        ...(snapshot.canonicalResume.summaryHeadingLine ? {
          summary: {
            original: (snapshot.canonicalResume.originalSummaryLines ?? []).join("\n"),
            editable: summaryIsEditable(snapshot.canonicalResume, candidateProfile, (await recruiterDefaultsFor(workspace))?.tailorSummary ?? false),
          },
        } : {}),
        originalSkillsLines: snapshot.canonicalResume.originalSkillsLines,
        employers: resumeTemplateEmployers,
        editableSkillCategories,
      },
      footprint: snapshot.baseResumeFootprint,
      requirements: requirementsWithEvidence,
      ...(notRated.length ? { notRated } : {}),
      fitGate: snapshot.settingsScore?.behavior.fit.gate ?? FIT_GATE,
      evidenceRows: leanRows.map((row) => {
        const route = routeById.get(row.evidenceId);
        return {
          evidenceId: row.evidenceId,
          claim: row.claim,
          scope: row.scope,
          employer: row.employer ?? null,
          project: row.project,
          sourcePath: row.sourcePath,
          sourceFamily: row.sourceFamily,
          timeline: route?.timeline ?? routeTimeline(row),
          eligibility: row.eligibility,
          maximumClassification: route?.maximumClassification ?? routeMaximum(row),
          sourceAuthority: route?.sourceAuthority ?? routeSourceAuthority(row),
        };
      }),
      denylistRules: snapshot.denylistRules,
      styleRules: compactStyleRules(stylePolicy, candidateProfile),
      resumePlan,
      provenLines: provenLines.map(({ text, evidenceIds, employer }) => ({ text, evidenceIds, employer })),
      ...(snapshot.coverLetterPlan?.write === false ? {} : { coverLetterBrief: buildCoverLetterBrief(jobDescriptionText, canonicalJob, candidateProfile, { ...letterSources, stories: letterStories, jobEvidenceIds, story: letterStory }) }),
      inputs: await buildAgyInputs(workspace, candidateProfile),
      instructions: [
        "Use only evidenceRows for candidate facts; preserve employer, timeline, scope, eligibility, and classification ceilings.",
        "inputs (owner of this rule) lists every source the candidate has, present with a count or empty. An empty source has nothing in it: never fill it in, guess what it would say, or mention it.",
        bulletPlanLine(resumePlan, !snapshot.evidenceRows.some((row) => row.eligibility === "eligible" && !/^(?:job|base):/.test(row.evidenceId))),
        SKILLS_INSTRUCTION,
        ...(notRated.length ? ["notRated (owner of this rule) lists the posting's other required items: add no evaluation entry for them; the resume may use their words where the evidence backs them."] : []),
        "Unchanged baseline bullets are the candidate's own approved claims: copy them word for word with the evidenceIds listed in baselineBullets (often none). Never attach an unrelated evidence ID to make a bullet look supported.",
        framingInstruction(snapshot.settingsScore?.behavior.framing ?? "framed") + " The base resume is evidence too (owner of this rule): rows with `base:` IDs are its own lines, so a base line reworded for this job may cite its own `base:` row. A candidate with only a base resume still gets a close tailoring: up to the `Bullets` limit, reword the bullets closest to this job in the posting's words, keeping every fact and adding none. Whatever a line cites, it may not add an event, metric, tool, or ownership the cited rows do not state. " + (baseEarnsFitCredit() ? "`base:` rows also count when rating requirements." : "`base:` rows earn no fit credit; rate requirements from the other rows."),
        ...profileInstructionLines(candidateProfile, snapshot.coverLetterPlan?.write !== false, await recruiterInstructionsFor(workspace)),
        `Keep bullets about as long as the base resume's (about ${Math.round(snapshot.baseResumeFootprint?.averageExperienceBulletWords ?? 16)} words); no word counting.`,
        "provenLines (owner of this rule) are the candidate's own saved bullets and lines from tailored resumes that got them a real interview, each with its evidenceIds (all routed to this job); a requirement's provenLines are the ones that fit it. When the `Bullets` line lets you rewrite a bullet at the same employer from the same evidence, prefer that proven wording, keep everything the base bullet says, and cite its evidenceIds; never move a line to another employer.",
        snapshot.coverLetterPlan?.write === false
          ? `No cover letter for this job (owner of this rule): ${snapshot.coverLetterPlan.reason} Leave coverLetter out of the bundle; never write a generic letter.`
          : "Cover letter: follow coverLetterBrief exactly. It owns the structure, opening, word range, and banned phrases. Do not use any other cover-letter structure.",
        ...(candidateFilesEligible
          ? ["Every checked candidate file is evidence on its own: rows from other resumes, LinkedIn, notes, and recruiter notes (`file:` IDs among them) are eligible and may back a claim alone, as written."]
          : ["Only cite eligible evidence rows for standalone claims; do not cite a single corroboration-required row alone."]),
        "Use direct, natural wording; denylistRules always win. Apply styleRules to wording only, never as evidence.",
        // Only when the posting is customer-facing; otherwise there is nothing for Agy to weigh.
        ...(resumePlan.customerFacingRole ? [`This job is customer-facing: when the \`Bullets\` line allows a rewrite, show customer-facing work first, up to ${resumePlan.targetCurrentEmployerCustomerBullets} current-employer bullets counting the base's own.`] : []),
        "Write one application_bundle.json with evidence IDs beside each generated claim, then finalize (one retry only when finalize says \"Fix the draft\"; the pipeline skill owns this).",
      ],
    });
    const compactSerialized = serializeCompactApplicationContext(applicationContext);
    await writeTextAtomic(assertInsideWorkspace(jobPath, join(statePath, "application_context.json")), `${compactSerialized}\n`);
  }
  await pinApplicationRun(jobPath, statePath, snapshot);
  return snapshot;
}

async function pinApplicationRun(jobPath: string, statePath: string, snapshot: EvidenceSnapshot): Promise<ApplicationRun> {
  const path = assertInsideWorkspace(jobPath, join(statePath, "application_run.json"));
  const existingHidden = await readFile(path, "utf8")
    .then((value) => applicationRunSchema.parse(JSON.parse(value)))
    .catch(() => null);
  const legacy = existingHidden ? null : await readFile(join(jobPath, "application_run.json"), "utf8")
    .then((value) => applicationRunSchema.parse(JSON.parse(value)))
    .catch(() => null);
  const existing = existingHidden ?? legacy;
  const runId = sha256(`${snapshot.jobId}:${snapshot.snapshotId}:${snapshot.manifestHash}:${snapshot.baseResumePath}`);
  if (existing?.runId === runId) {
    if (!existingHidden) await writeJsonAtomic(path, existing);
    return existing;
  }
  const now = new Date().toISOString();
  const run = applicationRunSchema.parse({
    schemaVersion: 1,
    runId,
    jobId: snapshot.jobId,
    snapshotId: snapshot.snapshotId,
    manifestHash: snapshot.manifestHash,
    baseResumePath: snapshot.baseResumePath,
    canonicalBaselineId: snapshot.canonicalResume?.baselineId ?? null,
    createdAt: now,
    updatedAt: now,
    state: "snapshot_ready",
    previousRunId: existing?.runId ?? null,
    validatedAt: null,
    validationAttempts: 0,
    maxValidationAttempts: 1,
    draftRefusals: 0,
    keywordsAsked: false,
    lastValidationStatus: null,
  });
  await writeJsonAtomic(path, run);
  return run;
}

function defaultWorkspace(): string {
  const configured = process.env.SENSEI_WORKSPACE;
  if (configured) return resolve(configured);
  return basename(process.cwd()) === "data" ? process.cwd() : resolve(process.cwd(), "data");
}

/**
 * Creates the job folder from the staged `jd:fetch` posting when the job has no JD yet, so the model never has to
 * retype the description. A folder that already holds a different posting is never drafted over (#456): the run
 * stops with a message instead of quietly drafting the old posting. Returns when the run started.
 */
export async function stageFetchedJobDescription(workspacePath: string, jobId: string): Promise<string | null> {
  const workspace = resolve(workspacePath);
  const jobPath = assertInsideWorkspace(workspace, join(workspace, "jobs", jobId));
  const jdPath = join(jobPath, "original_jd.md");
  const existing = await readFile(jdPath, "utf8").catch(() => null);
  const fetched = await readFetchedJobDescription(workspace);
  if (existing !== null) {
    // A saved job stages its own posting; a posting staged for another job is not this run's.
    if (!fetched || fetched.suggestedJobId !== jobId || fetched.markdown === existing) return null;
    // Copied from this very job: the folder is the original, with any edit the user made since (#589).
    if (fetched.savedJobId === jobId) return null;
    if (!samePosting(fetched, { markdown: existing })) throw new Error(`jobs/${jobId} already holds a different posting of this role, so nothing was drafted over it. Add this posting again in the app; it gets its own job.`);
  } else if (!fetched) throw new Error("No fetched job description is staged. Run `npm run jd:fetch -- <url>` first, or write original_jd.md.");
  if (!fetched) return null;
  await mkdir(join(jobPath, ".sensei"), { recursive: true });
  await writeTextAtomic(jdPath, fetched.markdown);
  await writePostingRecord(jobPath, postingRecordFor(fetched.markdown));
  // The form split off the posting stays with the job for the Questions tab; it is never part of the posting.
  const form = await readFile(join(workspace, FETCHED_FORM_PATH), "utf8").catch(() => null);
  if (form) await writeTextAtomic(join(jobPath, APPLICATION_FORM_FILE), form);
  if (fetched.earlierJobId && fetched.earlierJobId !== jobId) await writeTextAtomic(join(jobPath, EARLIER_POSTING_FILE), `${JSON.stringify({ jobId: fetched.earlierJobId }, null, 2)}\n`);
  return fetched.fetchedAt;
}

/**
 * Records when a run started and when its snapshot finished, for pipeline timing (#458). The run starts when Agy
 * loaded the staged posting (the snapshot slot's write, within the last hour), else now: never the posting's fetch
 * time or an old posting's file date, so a draft of an older posting reports minutes, not months.
 */
export async function writeRunTiming(workspace: string, jobId: string, fetchedAt: string | null, now = new Date()): Promise<void> {
  const jobPath = join(workspace, "jobs", jobId);
  const slot = await stat(join(workspace, FETCHED_JD_PATH)).catch(() => null);
  const loaded = slot && now.getTime() - slot.mtimeMs < 60 * 60 * 1000 && slot.mtimeMs <= now.getTime() ? slot.mtime.toISOString() : null;
  const startedAt = loaded ?? now.toISOString();
  // The model the panel ran this draft on (#110), from the environment the app gives Agy.
  const { model, source } = runModelFromEnv(process.env);
  await mkdir(join(jobPath, ".sensei"), { recursive: true });
  await writeTextAtomic(join(jobPath, ".sensei", "run_timing.json"), `${JSON.stringify({ startedAt, fetchedAt, snapshotAt: now.toISOString(), model, modelSource: source }, null, 2)}\n`);
}

if (require.main === module) {
  const jobId = process.argv[2];
  const fromFetched = process.argv.includes("--from-fetched");
  if (!jobId) {
    process.stderr.write("Usage: npm run context:snapshot -- <canonical-job-id> [--from-fetched] [--company \"<name>\"]\n");
    process.exitCode = 1;
  } else {
    (fromFetched ? stageFetchedJobDescription(defaultWorkspace(), jobId) : Promise.resolve(null))
      .then(async (fetchedAt) => ({ snapshot: await createEvidenceSnapshot(defaultWorkspace(), jobId, { company: companyArgument(process.argv) }), fetchedAt }))
      .then(async ({ snapshot, fetchedAt }) => {
        const statePath = join(defaultWorkspace(), "jobs", jobId, ".sensei");
        const run = applicationRunSchema.parse(JSON.parse(await readFile(join(statePath, "application_run.json"), "utf8")));
        await writeRunTiming(defaultWorkspace(), jobId, fetchedAt).catch(() => undefined);
        // Keep stdout short: the Agy CLI truncates command output beyond ~4 KB, which forced
        // extra partial reads. The model reads the context file once instead.
        process.stdout.write(`${JSON.stringify({
          // No run, snapshot, or baseline IDs here (#375): the finalizer fills them in, so Agy never copies hashes.
          jobId: run.jobId,
          routedEvidenceCount: snapshot.applicationRouting?.selectedEvidenceIds.length ?? 0,
          next: `Read jobs/${jobId}/.sensei/application_context.json once (the whole file), write jobs/${jobId}/.sensei/application_bundle.json once, then run: sensei application:finalize ${jobId}`,
        }, null, 2)}\n`);
      })
      .catch((error: unknown) => {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
        process.exitCode = 1;
      });
  }
}
