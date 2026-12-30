import { noFitCredit } from "./candidate-evidence";
import { checkYearsOfWork } from "./years-of-work";
import { splitApplicationForm, stripInvisible } from "./posting-clean";
import { GOAL_HEADING, postingLists, sectionKind } from "./posting-lists";
import { parseJobDescriptionMetadata } from "./job-description";
import { isPageMarkLine, normalCompany } from "../src/shared/posting-fields";
import { DEFAULT_AGY_BEHAVIOR, type AgyBehavior } from "../src/shared/agy-behavior";
import { FIT_CLASSIFICATION_CREDIT, FIT_GATE } from "../src/shared/fit-credit";
import { FIT_CATEGORIES, FIT_CLASSIFICATIONS, MUST_HAVE_STATUSES, SCORE_NAME, scoreLine, type EvaluationView } from "../src/shared/evaluation";
export { FIT_CATEGORIES, FIT_CLASSIFICATIONS, MUST_HAVE_STATUSES };
export type FitCategory = typeof FIT_CATEGORIES[number];

export type FitClassification = typeof FIT_CLASSIFICATIONS[number];

export type FitRequirement = {
  requirement: string;
  category: FitCategory;
  weight: number;
  material: boolean;
  classification: FitClassification;
  evidence: string;
};

export type MustHaveStatus = typeof MUST_HAVE_STATUSES[number];
export type MustHaveRequirement = { requirement: string; status: MustHaveStatus; evidence: string; note: string };

/** Each learnable must-have lowers the visible score by this much, up to the cap. */
export const LEARNABLE_MUST_HAVE_PENALTY = 0.15;
export const LEARNABLE_MUST_HAVE_PENALTY_CAP = 0.45;
export { FIT_GATE };

export type FitScoreResult = {
  score: number;
  rawScore: number;
  confidence: "high" | "medium" | "low";
  directWeightPercent: number;
  directCorePercent: number;
  materialTransferableCoreCount: number;
  /** Score before learnable must-have penalties. The apply gate uses this, so a learnable gap never turns YES into NO. */
  scoreBeforeMustHaves?: number;
  gateScore?: number;
  mustHaves?: MustHaveRequirement[];
  learnablePenalty?: number;
  blockers?: MustHaveRequirement[];
  categoryCredits: Record<FitCategory, number>;
  requirements: FitRequirement[];
};

export type FitClassificationAdjustment = {
  requirement: string;
  from: FitClassification;
  to: FitClassification;
  evidenceIds: string[];
  reason: string;
  evidenceChanged: boolean;
  originalEvidence: string;
  resolvedEvidence: string;
};

/** Credit per match level and the gate a score is judged by. Each job is scored under the settings stamped on its snapshot (#37). */
export type FitSettings = AgyBehavior["fit"];
export const DEFAULT_FIT_SETTINGS: FitSettings = DEFAULT_AGY_BEHAVIOR.fit;
/** The fit settings a run was made under; snapshots from before the settings score use today's defaults. */
export function fitSettingsOf(snapshot?: { settingsScore?: { behavior: AgyBehavior } } | null): FitSettings {
  return snapshot?.settingsScore?.behavior.fit ?? DEFAULT_FIT_SETTINGS;
}
function creditTable(settings: FitSettings = DEFAULT_FIT_SETTINGS): Record<FitClassification, number> {
  return { ...FIT_CLASSIFICATION_CREDIT, strong_transferable: settings.strong, adjacent_transferable: settings.adjacent, unclear: settings.unclear };
}

/** Today's category weights; each job uses the weights stamped on its snapshot (the user's setting, #92). */
const EXPECTED_CATEGORY_WEIGHTS: Record<FitCategory, number> = DEFAULT_AGY_BEHAVIOR.fit.weights;

/**
 * Each category's share of 100: the fixed weights, rescaled over the categories that have rows (a
 * posting may list nothing for domain or learning). Core is always required.
 */
export function categoryTargets(present: Iterable<FitCategory>, weights: Record<FitCategory, number> = EXPECTED_CATEGORY_WEIGHTS): Record<FitCategory, number> {
  const have = new Set(present);
  const total = FIT_CATEGORIES.filter((category) => have.has(category)).reduce((sum, category) => sum + weights[category], 0);
  return Object.fromEntries(FIT_CATEGORIES.map((category) => [category, have.has(category) && total ? weights[category] * 100 / total : 0])) as Record<FitCategory, number>;
}

export function calculateFitScore(requirements: FitRequirement[], settings: FitSettings = DEFAULT_FIT_SETTINGS): FitScoreResult {
  const CREDIT = creditTable(settings);
  if (!requirements.length) throw new Error("Requirement scoring needs at least one material JD requirement.");
  const categoryWeights = Object.fromEntries(FIT_CATEGORIES.map((category) => [category, 0])) as Record<FitCategory, number>;
  for (const row of requirements) {
    if (!FIT_CATEGORIES.includes(row.category)) throw new Error(`Unknown fit category: ${row.category}.`);
    if (!FIT_CLASSIFICATIONS.includes(row.classification)) throw new Error(`Unknown fit classification: ${row.classification}.`);
    if (!Number.isFinite(row.weight) || row.weight <= 0) throw new Error(`Requirement weights must be positive: ${row.requirement}.`);
    categoryWeights[row.category] += row.weight;
  }
  // A posting whose duties weren't read has no `core` row. It is rated on the rows it has, never refused: a finished
  // draft must not be lost over its rating.
  const targets = categoryTargets(FIT_CATEGORIES.filter((category) => categoryWeights[category] > 0), settings.weights);
  for (const category of FIT_CATEGORIES) {
    if (Math.abs(categoryWeights[category] - targets[category]) > 0.05) {
      throw new Error(`${category} requirements must total ${Math.round(targets[category] * 100) / 100}%, received ${categoryWeights[category]}%.`);
    }
  }

  const weightedCredit = requirements.reduce((sum, row) => sum + row.weight * CREDIT[row.classification], 0);
  const categoryCredits = Object.fromEntries(FIT_CATEGORIES.map((category) => [
    category,
    requirements.filter((row) => row.category === category).reduce((sum, row) => sum + row.weight * CREDIT[row.classification], 0),
  ])) as Record<FitCategory, number>;
  const rawScore = weightedCredit / 20;
  const directWeight = requirements.filter((row) => row.classification === "direct").reduce((sum, row) => sum + row.weight, 0);
  const coreRows = requirements.filter((row) => row.category === "core");
  const directCoreWeight = coreRows.filter((row) => row.classification === "direct").reduce((sum, row) => sum + row.weight, 0);
  const directCorePercent = coreRows.length ? directCoreWeight / targets.core * 100 : directWeight;
  const materialTransferableCoreCount = coreRows.filter((row) => row.material && row.classification !== "direct").length;
  const materialCore = coreRows.filter((row) => row.material);
  // Core caps scale with how much of the core is missing, so splitting core into many rows can't dodge them.
  const coreShare = (classification: FitClassification) => coreRows.length ? materialCore.filter((row) => row.classification === classification).reduce((sum, row) => sum + row.weight, 0) / targets.core : 0;
  let score = rawScore;
  if (directCorePercent < 80) score = Math.min(score, 4.4);
  if (coreShare("gap") >= 0.25) score = Math.min(score, 3.4);
  else if (coreShare("unclear") + coreShare("gap") >= 0.25) score = Math.min(score, 3.8);
  else if (materialCore.some((row) => row.classification === "adjacent_transferable")) score = Math.min(score, 4.2);
  else if (materialCore.filter((row) => row.classification === "strong_transferable").length > 1) score = Math.min(score, 4.3);
  const uncertainWeight = requirements
    .filter((row) => row.classification === "unclear" || row.classification === "gap")
    .reduce((sum, row) => sum + row.weight, 0);
  const strongTransferableWeight = requirements
    .filter((row) => row.classification === "strong_transferable")
    .reduce((sum, row) => sum + row.weight, 0);
  const materialRows = requirements.filter((row) => row.material);
  const materialWeight = materialRows.reduce((sum, row) => sum + row.weight, 0);
  const materialDirectOrStrongWeight = materialRows
    .filter((row) => row.classification === "direct" || row.classification === "strong_transferable")
    .reduce((sum, row) => sum + row.weight, 0);
  const materialDirectOrStrongPercent = materialDirectOrStrongWeight / Math.max(1, materialWeight) * 100;
  const materialUnclearCount = materialRows.filter((row) => row.classification === "unclear").length;
  const materialCoreGap = materialCore.some((row) => row.classification === "gap");
  const confidence = directWeight >= 75 && materialTransferableCoreCount === 0
    ? "high"
    : directWeight >= 45
      || (uncertainWeight === 0 && strongTransferableWeight >= 45)
      || (materialDirectOrStrongPercent >= 70 && !materialCoreGap && materialUnclearCount <= 1)
      ? "medium"
      : "low";
  return {
    score: Math.round(score * 100) / 100,
    rawScore: Math.round(rawScore * 100) / 100,
    confidence,
    directWeightPercent: Math.round(directWeight * 100) / 100,
    directCorePercent: Math.round(directCorePercent * 100) / 100,
    materialTransferableCoreCount,
    categoryCredits,
    requirements,
  };
}

function normalizedHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z]+/g, " ").trim();
}

/**
 * A row's requirement as the scorer keys it. The evaluation file keeps IDs (`req:N`, `must:N`) in their own ID column
 * so the requirement reads as plain text (#329); older files have the ID at the start of the requirement cell. Both
 * come back as "ID text", which every reader strips for display.
 */
function keyedRequirement(row: string[], index: (name: string) => number): string {
  const id = index("id") >= 0 ? (row[index("id")] ?? "").trim() : "";
  const text = row[index("requirement")] ?? "";
  return id && text ? `${id} ${text}` : text;
}

export function parseFitRequirements(markdown: string): FitRequirement[] | null {
  const section = /###\s+Requirement Scoring\s*\n([\s\S]*?)(?=\n#{1,3}\s+|$)/i.exec(markdown)?.[1];
  if (!section) return null;
  const lines = section.split("\n").filter((line) => /^\s*\|.*\|\s*$/.test(line));
  if (lines.length < 3) return null;
  const cells = (line: string) => line.trim().slice(1, -1).split("|").map((value) => value.trim().replaceAll("`", ""));
  const headers = cells(lines[0]).map(normalizedHeader);
  const index = (name: string) => headers.indexOf(name);
  const required = ["requirement", "category", "weight", "material", "classification", "evidence"];
  if (required.some((name) => index(name) < 0)) return null;
  return lines.slice(2).map(cells).map((row) => ({
    requirement: keyedRequirement(row, index),
    category: (row[index("category")] ?? "").toLowerCase().replaceAll(" ", "_") as FitCategory,
    weight: Number((row[index("weight")] ?? "").replace("%", "")),
    material: /^(?:yes|true)$/i.test(row[index("material")] ?? ""),
    classification: (row[index("classification")] ?? "").toLowerCase().replaceAll(" ", "_") as FitClassification,
    evidence: row[index("evidence")] ?? "",
  })).filter((row) => row.requirement);
}

/** Parses the optional `### Must-Have Requirements` table (Requirement | Status | Evidence | Note). */
export function parseMustHaves(markdown: string): MustHaveRequirement[] {
  const section = /###\s+Must-Have Requirements\s*\n([\s\S]*?)(?=\n#{1,3}\s+|$)/i.exec(markdown)?.[1];
  if (!section) return [];
  const lines = section.split("\n").filter((line) => /^\s*\|.*\|\s*$/.test(line));
  if (lines.length < 3) return [];
  const cells = (line: string) => line.trim().slice(1, -1).split("|").map((value) => value.trim().replaceAll("`", ""));
  const headers = cells(lines[0]!).map(normalizedHeader);
  const index = (name: string) => headers.indexOf(name);
  if (index("requirement") < 0 || index("status") < 0) return [];
  return lines.slice(2).map(cells).map((row) => {
    const raw = (row[index("status")] ?? "").toLowerCase();
    const status: MustHaveStatus = raw.includes("block") ? "blocker" : raw.includes("learn") ? "learnable" : raw.includes("met") ? "met" : "learnable";
    return {
      requirement: keyedRequirement(row, index),
      status,
      evidence: index("evidence") >= 0 ? row[index("evidence")] ?? "" : "",
      note: index("note") >= 0 ? row[index("note")] ?? "" : "",
    };
  }).filter((row) => row.requirement);
}

const sameRequirement = (value: string) => plainRequirement(value).toLowerCase().replace(/\s+/g, " ").replace(/[.;]+$/, "").trim();
const SCORED_SHORT: FitClassification[] = ["adjacent_transferable", "unclear", "gap"];

/**
 * Learnable must-haves (e.g. a language the candidate can pick up) lower the visible score by
 * 0.15 each, capped at 0.45, but the gate uses the score before that penalty. Only blockers
 * (legal, credential, clearance, location) can stop an application. A must-have whose own row is
 * already scored adjacent, unclear, or gap has paid for it in the weighted score, so it isn't
 * charged twice (#343); the penalty is for shortfalls the score doesn't already show.
 */
export function applyMustHaves(result: FitScoreResult, mustHaves: MustHaveRequirement[], requirements: FitRequirement[] = []): FitScoreResult {
  const scoredShort = new Set(requirements.filter((row) => SCORED_SHORT.includes(row.classification)).map((row) => sameRequirement(row.requirement)));
  const learnable = mustHaves.filter((row) => row.status === "learnable" && !scoredShort.has(sameRequirement(row.requirement)) && !isLogisticsLine(row.requirement));
  const blockers = mustHaves.filter((row) => row.status === "blocker");
  const learnablePenalty = Math.round(Math.min(LEARNABLE_MUST_HAVE_PENALTY_CAP, learnable.length * LEARNABLE_MUST_HAVE_PENALTY) * 100) / 100;
  const score = Math.max(0, Math.round((result.score - learnablePenalty) * 100) / 100);
  const confidence = (learnable.length || blockers.length) && result.confidence === "high" ? "medium" : result.confidence;
  return { ...result, score, confidence, scoreBeforeMustHaves: result.score, gateScore: result.score, mustHaves, learnablePenalty, blockers };
}

export function gateStatusFor(result: FitScoreResult, gate: number = FIT_GATE): string {
  if (result.blockers?.length) return "manual review: hard blocker";
  return (result.gateScore ?? result.score) >= gate ? "accepted" : "accepted at screening; evidence-calibrated score below threshold";
}

/** A requirement as people read it: without its `req:N` / `must:N` key (#329). */
export function plainRequirement(value: string): string {
  return value.replace(/^(?:req|must):\d+\s*[-:·]?\s*/i, "").trim();
}
/** The same, as a bullet's bold lead-in ("Requirement:"), without a sentence's closing stop before the colon. */
const bulletLead = (value: string) => plainRequirement(value).replace(/[.;]+$/, "");

/** Rows spread again over their categories' targets after some were left out, each keeping its share within its category. */
function reweighted(rows: FitRequirement[], settings: FitSettings): FitRequirement[] {
  const targets = categoryTargets(new Set(rows.map((row) => row.category)), settings.weights);
  const totals = new Map<FitCategory, number>();
  for (const row of rows) totals.set(row.category, (totals.get(row.category) ?? 0) + row.weight);
  return rows.map((row) => ({ ...row, weight: targets[row.category] * row.weight / totals.get(row.category)! }));
}

export function scoreEvaluation(markdown: string, settings: FitSettings = DEFAULT_FIT_SETTINGS): FitScoreResult | null {
  const parsed = parseFitRequirements(completeFallbackTable(markdown, settings.weights));
  // A logistics row an older run scored is left out, so a job keeps no gap for living where the job is (#347).
  // So is a row with no words (a stray "-" an older posting read gave as a requirement, #422).
  const kept = parsed?.filter((row) => !isLogisticsLine(row.requirement) && /\p{L}{2}/u.test(plainRequirement(row.requirement).replace(/^(?:req|must):\d+\s*/i, ""))) ?? null;
  // Only an evaluation that already scores is rescaled; one that doesn't keeps its saved score, as before.
  const scoresAsIs = (() => { try { return Boolean(parsed && calculateFitScore(parsed, settings)); } catch { return false; } })();
  const requirements = scoresAsIs && kept && kept.length < parsed!.length && kept.some((row) => row.category === "core") ? reweighted(kept, settings) : parsed;
  return requirements ? applyMustHaves(calculateFitScore(requirements, settings), parseMustHaves(markdown), requirements) : null;
}

/**
 * What the job page draws for a scored evaluation (#306): built from the evaluation the finalizer wrote (an app-owned
 * format) plus Agy's three lines from the bundle, so the page never parses markdown itself.
 */
export function evaluationView(markdown: string, settings: FitSettings, notes?: { topStrength: string | null; mainGap: string | null; recommendation: string | null } | null): EvaluationView | null {
  const result = scoreEvaluation(markdown, settings);
  if (!result) return null;
  const evidenced = (value: string) => evidenceIds(value).length > 0;
  return {
    score: result.score,
    confidence: result.confidence,
    gateStatus: gateStatusFor(result, settings.gate),
    learnablePenalty: result.learnablePenalty ?? 0,
    requirements: result.requirements.map((row) => ({ requirement: plainRequirement(row.requirement), category: row.category, weight: row.weight, classification: row.classification, hasEvidence: evidenced(row.evidence), evidenceId: evidenceIds(row.evidence)[0] ?? null })),
    mustHaves: (result.mustHaves ?? []).map((row) => ({ requirement: plainRequirement(row.requirement), status: row.status, note: row.note.trim() || null })),
    topStrength: notes?.topStrength ?? null,
    mainGap: notes?.mainGap ?? null,
    recommendation: notes?.recommendation ?? null,
  };
}

const CLASSIFICATION_ORDER: FitClassification[] = ["gap", "unclear", "adjacent_transferable", "strong_transferable", "direct"];

function lowerClassification(left: FitClassification, right: FitClassification): FitClassification {
  return CLASSIFICATION_ORDER[Math.min(CLASSIFICATION_ORDER.indexOf(left), CLASSIFICATION_ORDER.indexOf(right))] ?? "gap";
}

function evidenceIds(value: string): string[] {
  return [...value.matchAll(/[a-z][a-z0-9-]*(?::[a-z0-9][a-z0-9-]*){2,}/gi)]
    .map((match) => match[0].replace(/^evidence:(?=context:|linkedin:|job:)/i, ""));
}

const TOKEN_EQUIVALENCE: Record<string, string> = {
  clients: "customer",
  client: "customer",
  customers: "customer",
  debugging: "debug",
  debugged: "debug",
  diagnose: "debug",
  diagnosed: "debug",
  diagnosing: "debug",
  troubleshoot: "debug",
  troubleshot: "debug",
  troubleshooting: "debug",
  integrations: "integrate",
  integration: "integrate",
  integrated: "integrate",
  connecting: "integrate",
  connected: "integrate",
  connectors: "integrate",
  onboarding: "adopt",
  onboarded: "adopt",
  enablement: "adopt",
  enabling: "adopt",
  adoption: "adopt",
  developing: "build",
  developed: "build",
  implemented: "build",
  implementing: "build",
  building: "build",
};

function normalizedFitToken(token: string): string {
  const equivalent = TOKEN_EQUIVALENCE[token];
  if (equivalent) return equivalent;
  if (token.length > 5 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 5 && token.endsWith("ing")) return token.slice(0, -3);
  if (token.length > 4 && token.endsWith("ed")) return token.slice(0, -2);
  if (token.length > 4 && token.endsWith("s")) return token.slice(0, -1);
  return token;
}

function fitTokens(value: string): Set<string> {
  const stop = new Set(["ability", "about", "across", "also", "and", "are", "experience", "from", "have", "into", "knowledge", "more", "that", "the", "their", "this", "through", "using", "with", "work"]);
  return new Set(value.toLowerCase().split(/[^a-z0-9+#.]+/)
    .filter((token) => token.length >= 3 && !stop.has(token))
    .map(normalizedFitToken));
}

function editDistance(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_value, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        (current[rightIndex - 1] ?? 0) + 1,
        (previous[rightIndex] ?? 0) + 1,
        (previous[rightIndex - 1] ?? 0) + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      );
    }
    previous.splice(0, previous.length, ...current);
  }
  return previous[right.length] ?? Math.max(left.length, right.length);
}

function idSimilarity(left: string, right: string): number {
  const maximum = Math.max(left.length, right.length, 1);
  return 1 - editDistance(left, right) / maximum;
}

function stableEvidencePrefix(id: string): string {
  return id.split(":").slice(0, 2).join(":");
}

function tokenCoverage(requirement: string, evidence: string): number {
  const requirementTokens = fitTokens(requirement);
  const evidenceTokens = fitTokens(evidence);
  return [...requirementTokens].filter((token) => evidenceTokens.has(token)).length / Math.max(1, requirementTokens.size);
}

function resolveEvidenceId(id: string, requirement: string, snapshot: EvidenceSnapshot): string | null {
  if (snapshot.evidenceRows.some((candidate) => candidate.evidenceId === id)) return id;
  const selected = new Set(snapshot.applicationRouting?.selectedEvidenceIds ?? snapshot.evidenceRows.map((candidate) => candidate.evidenceId));
  const prefix = stableEvidencePrefix(id);
  const ranked = snapshot.evidenceRows
    .filter((candidate) => selected.has(candidate.evidenceId) && stableEvidencePrefix(candidate.evidenceId) === prefix)
    .map((candidate) => {
      const structuralSimilarity = idSimilarity(id, candidate.evidenceId);
      return {
        id: candidate.evidenceId,
        structuralSimilarity,
        score: structuralSimilarity * 0.7
          + tokenCoverage(requirement, `${candidate.claim} ${candidate.scope} ${candidate.project}`) * 0.3,
      };
    })
    .sort((left, right) => right.score - left.score);
  const best = ranked[0];
  const runnerUp = ranked[1];
  if (!best
    || (best.structuralSimilarity < 0.78 && best.score < 0.68)
    || (runnerUp && best.score - runnerUp.score < 0.08)) return null;
  return best.id;
}

type ClassificationCeiling = {
  classification: FitClassification;
  evidenceIds: string[];
  originalEvidenceIds: string[];
  reason: string;
  evidenceChanged: boolean;
};

/**
 * The highest rating the evidence allows, then capped again when the requirement asks for years and the candidate's
 * dated records show fewer years of matching work (#435).
 */
function classificationCeiling(row: FitRequirement, snapshot: EvidenceSnapshot): ClassificationCeiling {
  const ceiling = evidenceCeiling(row, snapshot);
  const years = checkYearsOfWork(row.requirement, snapshot, fitSettingsOf(snapshot).strictness);
  if (!years?.ceiling) return ceiling;
  const capped = lowerClassification(ceiling.classification, years.ceiling);
  return capped === ceiling.classification ? ceiling : { ...ceiling, classification: capped, reason: `${years.note}.` };
}

function evidenceCeiling(row: FitRequirement, snapshot: EvidenceSnapshot): ClassificationCeiling {
  const originalIds = evidenceIds(row.evidence);
  const resolved = originalIds.map((id) => resolveEvidenceId(id, row.requirement, snapshot));
  const ids = resolved.filter((id): id is string => Boolean(id));
  const evidenceChanged = ids.some((id, index) => id !== originalIds[index]);
  const rows = ids.map((id) => snapshot.evidenceRows.find((candidate) => candidate.evidenceId === id)).filter((candidate): candidate is EvidenceSnapshot["evidenceRows"][number] => Boolean(candidate));
  if (!ids.length || rows.length !== ids.length || rows.some((candidate) => candidate.evidenceId.startsWith("job:"))) {
    return { classification: "gap", evidenceIds: ids, originalEvidenceIds: originalIds, evidenceChanged, reason: "No unique in-scope candidate-evidence mapping exists in the pinned snapshot." };
  }
  if (ids.every(noFitCredit)) {
    return { classification: "gap", evidenceIds: ids, originalEvidenceIds: originalIds, evidenceChanged, reason: "The base resume's own lines earn no fit credit; cite the context evidence that shows this." };
  }
  if (snapshot.applicationRouting && ids.some((id) => !snapshot.applicationRouting!.selectedEvidenceIds.includes(id))) {
    return { classification: "gap", evidenceIds: ids, originalEvidenceIds: originalIds, evidenceChanged, reason: "The cited evidence is outside the job-scoped application context." };
  }
  const eligible = rows.filter((candidate) => candidate.eligibility === "eligible" && !noFitCredit(candidate.evidenceId));
  const needsCorroboration = rows.some((candidate) => candidate.eligibility === "corroboration-required");
  const selectedStructuredRows = rows.filter((candidate) => candidate.sourcePath.startsWith("context/structured/"));
  const families = new Set(rows.map((candidate) => candidate.sourceFamily ?? candidate.sourcePath));
  const requirementTokens = fitTokens(row.requirement);
  const evidenceTokens = fitTokens(rows.filter((candidate) => !noFitCredit(candidate.evidenceId)).map((candidate) => `${candidate.claim} ${candidate.scope} ${candidate.project}`).join(" "));
  const overlap = [...requirementTokens].filter((token) => evidenceTokens.has(token)).length;
  const coverage = overlap / Math.max(1, requirementTokens.size);
  if (!eligible.length) {
    if (needsCorroboration && selectedStructuredRows.length) {
      const routeCeiling = snapshot.applicationRouting?.routes.find((route) => route.evidenceId === ids[0])?.maximumClassification;
      const evidenceClass: FitClassification = coverage >= 0.14
        ? "strong_transferable"
        : coverage >= 0.06
          ? "adjacent_transferable"
          : "unclear";
      return {
        classification: routeCeiling ? lowerClassification(evidenceClass, routeCeiling) : evidenceClass,
        evidenceIds: ids,
        originalEvidenceIds: originalIds,
        evidenceChanged,
        reason: `Selected structured context provides ${evidenceClass.replaceAll("_", " ")} overlap; corroboration-required rows cannot independently make the requirement direct.`,
      };
    }
    return {
      classification: needsCorroboration ? "unclear" : "gap",
      evidenceIds: ids,
      originalEvidenceIds: originalIds,
      evidenceChanged,
      reason: needsCorroboration ? "Corroboration-required evidence cannot independently earn direct or transferable credit." : "No eligible candidate evidence supports this requirement.",
    };
  }
  let ceiling: FitClassification = eligible.some((candidate) => candidate.classification === "verified" || candidate.classification === "summary-derived")
    ? "direct"
    : eligible.some((candidate) => candidate.classification === "supported-inference")
      ? "strong_transferable"
      : "adjacent_transferable";
  if (snapshot.applicationRouting) {
    for (const id of ids) {
      const route = snapshot.applicationRouting.routes.find((candidate) => candidate.evidenceId === id);
      if (route) ceiling = lowerClassification(ceiling, route.maximumClassification);
    }
  }
  const currentEmployer = snapshot.canonicalResume?.employers[0]?.name
    ?? snapshot.evidenceRows.find((row) => row.recencyBand === "current" && row.employer)?.employer;
  const linkedinOnlyCurrentEmployer = Boolean(currentEmployer) && rows.length > 0 && rows.every((candidate) =>
    candidate.sourceFamily === "linkedin-profile" && candidate.employer && normalizedEmployerName(candidate.employer) === normalizedEmployerName(currentEmployer!));
  if (linkedinOnlyCurrentEmployer) ceiling = lowerClassification(ceiling, "strong_transferable");
  if (needsCorroboration && families.size < 2) ceiling = lowerClassification(ceiling, "unclear");

  // Literal overlap is a safety signal for direct claims, not a semantic-fit
  // scorer. Valid transferable judgments survive vocabulary differences.
  const directDowngrade = ceiling === "direct" && coverage < 0.1;
  if (directDowngrade) ceiling = "strong_transferable";

  const responsibilitySignals = /\b(?:lead|own|executive|architect|manage|strategy|enterprise|production|deploy|administer)\w*\b/gi;
  const requiredSignals = row.requirement.match(responsibilitySignals) ?? [];
  const evidenceText = rows.map((candidate) => `${candidate.claim} ${candidate.scope}`).join(" ");
  if (requiredSignals.length && !requiredSignals.some((signal) => evidenceText.toLowerCase().includes(signal.toLowerCase()))) {
    ceiling = lowerClassification(ceiling, "strong_transferable");
  }
  if (row.category === "outcomes" && !/\b(?:improv|reduc|increas|accelerat|enhanc|enabled|result|outcome|\d+(?:\.\d+)?%?)\w*\b/i.test(evidenceText)) {
    ceiling = lowerClassification(ceiling, "adjacent_transferable");
  }
  return {
    classification: ceiling,
    evidenceIds: ids,
    originalEvidenceIds: originalIds,
    evidenceChanged,
    reason: ceiling === "direct"
      ? evidenceChanged
        ? "A unique in-scope evidence ID was resolved and its eligible evidence has sufficient requirement and scope coverage."
        : "Eligible evidence has sufficient requirement and scope coverage."
      : `Evidence coverage or scope supports at most ${ceiling.replaceAll("_", " ")}.`,
  };
}

function normalizedEmployerName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "").replace(/inc$/, "");
}

export function normalizeEvidenceClassifications(markdown: string, snapshot: EvidenceSnapshot): { markdown: string; adjustments: FitClassificationAdjustment[] } {
  const section = /###\s+Requirement Scoring\s*\n([\s\S]*?)(?=\n#{1,3}\s+|$)/i.exec(markdown);
  if (!section) return { markdown, adjustments: [] };
  const table = section[1];
  const lines = table.split("\n");
  const tableLines = lines.filter((line) => /^\s*\|.*\|\s*$/.test(line));
  if (tableLines.length < 3) return { markdown, adjustments: [] };
  const cells = (line: string) => line.trim().slice(1, -1).split("|").map((value) => value.trim().replaceAll("`", ""));
  const headers = cells(tableLines[0]).map(normalizedHeader);
  const indexes = {
    requirement: headers.indexOf("requirement"),
    category: headers.indexOf("category"),
    weight: headers.indexOf("weight"),
    material: headers.indexOf("material"),
    classification: headers.indexOf("classification"),
    evidence: headers.indexOf("evidence"),
  };
  if (Object.values(indexes).some((index) => index < 0)) return { markdown, adjustments: [] };
  const adjustments: FitClassificationAdjustment[] = [];
  const rewritten = lines.map((line) => {
    if (!/^\s*\|.*\|\s*$/.test(line) || /^\s*\|\s*:?-+/.test(line)) return line;
    const values = cells(line);
    const classification = (values[indexes.classification] ?? "").toLowerCase().replaceAll(" ", "_") as FitClassification;
    if (!FIT_CLASSIFICATIONS.includes(classification)) return line;
    const requirement: FitRequirement = {
      requirement: values[indexes.requirement] ?? "",
      category: (values[indexes.category] ?? "").toLowerCase().replaceAll(" ", "_") as FitCategory,
      weight: Number((values[indexes.weight] ?? "").replace("%", "")),
      material: /^(?:yes|true)$/i.test(values[indexes.material] ?? ""),
      classification,
      evidence: values[indexes.evidence] ?? "",
    };
    const ceiling = classificationCeiling(requirement, snapshot);
    const normalized = lowerClassification(classification, ceiling.classification);
    if (normalized === classification) return line;
    adjustments.push({
      requirement: requirement.requirement,
      from: classification,
      to: normalized,
      evidenceIds: ceiling.evidenceIds,
      reason: ceiling.reason,
      evidenceChanged: ceiling.evidenceChanged,
      originalEvidence: requirement.evidence,
      resolvedEvidence: ceiling.evidenceChanged ? ceiling.evidenceIds.join(", ") : requirement.evidence,
    });
    const rawCells = line.trim().slice(1, -1).split("|").map((value) => value.trim());
    rawCells[indexes.classification] = normalized;
    if (ceiling.evidenceChanged) rawCells[indexes.evidence] = ceiling.evidenceIds.join(", ");
    return `| ${rawCells.join(" | ")} |`;
  }).join("\n");
  return { markdown: markdown.replace(table, rewritten), adjustments };
}

/**
 * A heading's meaning, in one written form: lower case, straight quotes, contractions spelled out ("You'll" and "You
 * will" read the same), emoji and punctuation dropped. Every heading pattern below is written in this form and tested
 * through `means`, so a new wording is one entry in one pattern.
 */
export function headingMeaning(text: string): string {
  return sectionHeadingText(text).toLowerCase()
    // Without accents, so "Qualités" and "Über uns" are matched by plain patterns.
    .replace(/ß/g, "ss").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘`´]/g, "'")
    .replace(/\bwon't\b/g, "will not").replace(/\bcan't\b/g, "can not").replace(/\b(\w+)n't\b/g, "$1 not")
    .replace(/\b(you|we|they|i)'ll\b/g, "$1 will").replace(/\b(you|we|they)'re\b/g, "$1 are").replace(/\b(you|we|they|i)'ve\b/g, "$1 have")
    .replace(/\b(what|who|it|that|here|there)'s\b/g, "$1 is").replace(/\b(you|we|they|i)'d\b/g, "$1 would")
    .replace(/[^a-z0-9&/+' -]+/g, " ").replace(/\s+/g, " ").trim();
}
/** Whether a heading means what `pattern` (written in `headingMeaning` form) says. */
export const means = (pattern: RegExp, heading: string): boolean => pattern.test(headingMeaning(heading));

/** A heading pattern with the same meaning in German, French and Spanish, written as `headingMeaning` gives them. */
const inLanguages = (english: RegExp, others: string): RegExp => new RegExp(`${english.source}|\\b(?:${others})\\b`, "i");

/** Headings are matched by meaning (`means`), not exact text, across ATS formats (Workday, Greenhouse, Lever, Ashby, bank postings). */
export const REQUIRED_HEADING = inLanguages(/\b(?:required|requirements?|minimum|essential (?:skills|criteria|experience|knowledge)|person specification|to qualify|your profile|basic qualifications|qualifications|what you will need|what you need|what you will bring|what you bring|we are looking for(?! you to)|who we are looking for|what we look for|what we need(?: to see)?|what we require|what we are seeking|what excites us|excited by people who|must[- ]haves?|you have|you will have|you should have|who you are|about you|ideal candidates?|(?:great|good) fit|a fit if|skills and experience|looking for someone|someone who (?:has|is)|you are someone who|you should (?:apply|join) if|you might (?:excel|thrive|be a (?:great )?fit)|you will (?:love|thrive in|excel in) this (?:job|role) if|you will (?:do well|thrive|succeed|excel)(?: here)? if|perfect for this role if|could be great for|candidates? (?:will )?have|your (?:background|experience|skills)|experience (?:and|&) skills|skills you will need|(?:what )?skills (?:do )?(?:i|you) need|you (?:likely|probably|ideally|already) have|you (?:are|have)\/(?:are|have)|(?:skills|knowledge|expertise) (?:(?:and|&) )?(?:knowledge|expertise|abilities|competenc\w+)|our (?:kind of )?person if|\bif(?: you(?: are| have)?)?$|(?:your |key )?strengths|what makes you (?:a )?(?:great )?(?:fit|successful)|what will help you succeed|to be successful|if you have got it|it requires|you bring$|^licen[cs](?:es?|ure|ing)(?: (?:and|or|&) certifications?)?$|^certifications?(?: (?:and|or|&) licen[cs]\w+)?$|^education(?: ?(?:and\/or|and|&|\/) ?(?:work )?(?:experience|training))?$|^to be considered(?: you (?:will need|need|must have|should have))?$)\b/i,
  "(?:dein|ihr|das) (?:profil|anforderungsprofil)|^profil|(?:das )?(?:bringst du|bringen sie) mit|was (?:du mitbringst|sie mitbringen|dich auszeichnet|sie auszeichnet|wir (?:erwarten|suchen|uns wunschen))|wer du bist|wen wir suchen|anforderungen|qualifikation(?:en)?|voraussetzungen|(?:damit|womit|so) (?:begeisterst|uberzeugst|punktest) du|(?:damit|womit|so) (?:begeistern|uberzeugen|punkten) sie|zeichnet (?:dich|sie) aus|(?:votre|ton|le) profil|profil recherche|competences(?: requises)?|pre-?requis|ce que nous (?:recherchons|attendons)|qui etes-vous|exigences|requisitos|(?:tu |el )?perfil(?: buscado)?|(?:que|lo que) (?:buscamos|estamos buscando|necesitas|esperamos|pedimos)|formacion y experiencia");
export const NOT_REQUIRED_HEADING = /\b(?:preferred|nice|bonus|(?:additional|added|extra|other) (?:strengths|assets)|von vorteil|wunschenswert|idealerweise|idealement|idealmente|se valorara|les plus|atouts?|valorables?|deseables?|wir bieten|bieten wir|nous (?:vous )?(?:offrons|proposons)|avantages|ofrecemos|beneficios|stand out|set you apart|plus(?:es)?|desired|desirable|optional|extra credit|not (?:strictly |necessarily )?required|(?:even better|great|nice|it helps) if|benefits|perks|compensation|salary|about us|about the company|required fields?|not (?:be )?(?:a |the )?(?:right )?(?:fit|role)|not for you|what this role is not)\b/i;
/**
 * The posting itself, without the application form a fetched page often ends with, and with headings that were
 * glued together on copy ("Who You AreQualifications") split back into words.
 */
export function postingBody(jobDescription: string): string {
  const body = splitApplicationForm(stripInvisible(jobDescription.replaceAll("\r\n", "\n"))).posting
    // "-Load and unload freight": a list whose marks have no space behind them.
    .replace(/^([ \t]*[-•])(?=\p{Lu}[\p{Ll} ]|\d+\+)/gmu, "$1 ")
    // A bullet marker alone on its line, with the item on the next ("-" then the text): one bullet (#422).
    .replace(/^([ \t]*)([-*•▪◦–])[ \t]*\n(?:[ \t]*\n)*[ \t]*(?=\S)(?![-*•▪◦–#][ \t]*$)/gm, "$1$2 ");
  // A printed page's running header or number ("Northstar | Role Page 2") is not the posting's text (#527).
  const lines = body.split("\n").filter((line) => !isPageMarkLine(line));
  return joinOptions(joinWrappedLines(lines)).flatMap(gluedHeadings).map(bulletHeading).flatMap((line) => {
    // A sentence and the next heading glued into one bold line ("**…4x per week.Your Impact**", #265): the sentence
    // stays as text, the heading becomes its own line.
    const glued = /^(\s*)\*\*(.+?[a-z0-9)][.!?])\s*([A-Z][A-Za-z'’&/ ]{2,40})\*\*(:?)\s*$/.exec(line);
    if (glued) return [`${glued[1]}${glued[2]}`, `${glued[1]}**${glued[3]!.trim()}**${glued[4]}`];
    return [/^\s*(?:#|\*\*)/.test(line) ? line.replace(/([a-z\u2019'])([A-Z][a-z])/g, "$1 $2") : line];
  }).join("\n");
}
/**
 * Two lines the copy ran together, where the second is a heading the app knows (#829): two bold headings
 * ("**Bonus points:Work experience:**", "**Privacy noticeWho we are:**"), or a list item and the next heading
 * ("- Forklift card **PREFERREDRequired Skills:**").
 */
function gluedHeadings(line: string): string[] {
  const bold = /^\s*\*\*([^*]{6,120}?):?\*\*:?\s*$/.exec(line)?.[1];
  if (bold) {
    const labels = /^([^:]{3,40}):\s*([A-Z][^:]{2,50})$/.exec(bold);
    if (labels && sectionKind(labels[1]!) !== "other") return [`**${labels[1]}**`, `**${labels[2]}**`];
    const glue = /^(.{3,}?[a-z.!?)])([A-Z][a-z].{4,})$/.exec(bold);
    if (glue && sectionKind(glue[2]!) !== "other" && sectionKind(glue[1]!) !== sectionKind(glue[2]!) && !/\S+(?:Mc|Mac|De|Le)$/.test(glue[1]!)) return [`**${glue[1]}**`, `**${glue[2]}**`];
    return [line];
  }
  const tail = /^(\s*[-*•▪◦]\s.*?(?:[a-z.)]|[A-Z]{4}))((?:[A-Z][a-z]+)(?:[ ,&/]+[\w-]+){0,7}):\**\s*$/.exec(line);
  return tail && tail[2]!.length <= 60 && sectionKind(tail[2]!) !== "other" ? [tail[1]!, `**${tail[2]}**`] : [line];
}
/** Where the page's own title stands ("# Paralegal (Clearance Required)"): it names the job, never a section. -1 when it has none. */
export function titleLine(lines: string[]): number {
  const first = lines.findIndex((line) => line.trim());
  return first >= 0 && /^#\s/.test(lines[first]!) && !/^#\s+\W*(?:requirements|qualifications|responsibilities)\W*$/i.test(lines[first]!) ? first : -1;
}
/** "- Qualifications:", a list item that is a heading itself (#829). */
function bulletHeading(line: string): string {
  const name = /^\s*[-*•▪◦–]\s+(?:\*\*\s*)?(\p{Lu}[^:*.]{3,50}?)\s*(?::\s*(?:\*\*)?|\*\*\s*:)\s*$/u.exec(line)?.[1];
  return name && name.split(/\s+/).length <= 6 && ["requirements", "responsibilities", "preferred", "benefits"].includes(sectionKind(name)) ? `**${name}:**` : line;
}
/**
 * Ways to meet one ask, written one under the other with OR between them ("A degree in nursing; OR" / "Four years on a
 * ward"): one item that keeps its options, behind the title it stands under ("- **Education**") (#829).
 */
function joinOptions(lines: string[]): string[] {
  const out: string[] = [];
  const bare = (line: string) => line.replace(/^\s*[-*•▪◦–]\s+/, "").replace(/\*\*/g, "").trim();
  const goesOn = (line: string) => /(?:^|[\s;,.)])OR$/.test(bare(line)) || /^or$/i.test(bare(line));
  for (let index = 0; index < lines.length; index += 1) {
    const options: string[] = [];
    let at = index;
    const next = (from: number) => { let to = from + 1; while (to < lines.length && !lines[to]!.trim()) to += 1; return to; };
    // "OR" alone on the next line belongs to the option above it.
    const continues = (from: number) => goesOn(lines[from]!) ? next(from) : lines[next(from)] !== undefined && /^or$/i.test(bare(lines[next(from)]!)) ? next(next(from)) : -1;
    if (lines[index]!.trim() && !/^\s*#/.test(lines[index]!) && !/^or$/i.test(bare(lines[index]!))) {
      for (let to = continues(at); to > 0 && to < lines.length && !/^\s*#/.test(lines[to]!); to = continues(at)) { if (!options.length) options.push(bare(lines[index]!)); options.push(bare(lines[to]!)); at = to; }
    }
    if (!options.length) { out.push(lines[index]!); continue; }
    const text = options.map((option) => option.replace(/[\s;,]*\bOR$/, "").trim()).join(" OR ");
    let above = out.length - 1;
    while (above >= 0 && !out[above]!.trim()) above -= 1;
    const title = /^\s*[-*•▪◦–]\s+\*\*([^*:]{3,60}):?\s*\*\*:?\s*$/.exec(out[above] ?? "")?.[1]?.trim();
    if (title && !/^\s*[-*•▪◦–]\s/.test(lines[index]!)) out.splice(above, out.length - above, `- ${title}: ${text}`);
    else out.push(`- ${text}`);
    index = at;
  }
  return out;
}
/** A word a sentence can't end on: a line ending in one was cut by the copy's line width, not by the writer. */
const OPEN_ENDING = /(?:,|\b(?:the|a|an|and|or|but|of|to|in|on|for|with|by|from|at|as|into|across|between|your|our|their|its|that|which|who|is|are|be|will|can|you|we))$/i;
const MARKED_LINE = /^\s*(?:#|\*\*|[-*•▪◦–]\s|\d+[.)]\s|\|)/;
/**
 * Lines a copy wrapped mid-sentence, joined back: a line goes on into the next when it is long, has no closing
 * punctuation, and either ends on an open word ("…between customer data and the") or the next line starts in lower
 * case. Bullets, headings, tables, labels and blank lines are never joined, so plain lists keep one item per line.
 */
export function joinWrappedLines(lines: string[]): string[] {
  const out: string[] = [];
  for (const [index, line] of lines.entries()) {
    const previous = out.at(-1);
    const prev = previous?.trim() ?? "";
    const next = line.trim();
    // A bullet a PDF wrapped at the page width: a long item with no closing mark, then a line that itself goes on
    // ("…set up and use" / "Northstar and its API by answering questions, preparing" / "recipes, and…", #529).
    // An unmarked line between two bullets that ends complete is the list's next item, never a continuation.
    const bulletGoesOn = /^\s*[-*•▪◦–]\s/.test(previous ?? "") && prev.length >= 70 && next !== next.toUpperCase()
      && (/[,;]$/.test(next) || OPEN_ENDING.test(next) || /^[a-z(]/.test(lines[index + 1]?.trim() ?? ""));
    const wrapped = prev.length >= 40 && next.length > 0 && !/[.!?:;]$/.test(prev) && !MARKED_LINE.test(line) && !/^#/.test(prev)
      && !/^\*\*[^*]+\*\*:?$/.test(prev) && (!/^[^:]{2,40}:\s/.test(next) || bulletGoesOn) && (OPEN_ENDING.test(prev) || (prev.length >= 60 && /^[a-z(]/.test(next)) || bulletGoesOn);
    if (wrapped && previous !== undefined) out[out.length - 1] = `${previous.replace(/\s+$/, "")} ${next}`;
    else out.push(line);
  }
  return out;
}

/** A line that reads like a section heading: markdown heading, bold line, "Label:", or a short line without a full stop. */
export function isHeadingLike(line: string): boolean {
  const trimmed = line.trim();
  if (/^\s*(?:[-*•▪◦]|\d+[.)])\s+/.test(line) || trimmed.length > 80) return false;
  return /^#/.test(trimmed) || /^\*\*[^*]+\*\*:?$/.test(trimmed) || /:$/.test(trimmed) || (trimmed.length <= 60 && (!/[.!?]$/.test(trimmed) || /\.{3}$/.test(trimmed)));
}
export function isRequiredHeading(text: string): boolean {
  return means(REQUIRED_HEADING, text) && !means(NOT_REQUIRED_HEADING, text) && !means(GOAL_HEADING, text) && !means(/\bimpact you will\b/, text);
}
export const OTHER_SECTION = /\b(?:about|benefits|what we offer|(?:the )?role offers|we offer|perks|equal opportunity|compensation|salary|pay range|our (?:team|company|culture|mission|values)|why (?:join|you will love)|how to apply|applications?|keywords)\b/i;
export const sectionHeadingText = (line: string) => line.replace(/^#+\s*/, "").replace(/[*_]/g, "").replace(/:\s*$/, "").trim();
/**
 * In a list copied without bullet markers, the line that ends it: a marked heading (#, bold, or a
 * trailing colon) or a short line naming another section.
 */
function isSectionBreak(line: string): boolean {
  const trimmed = line.trim();
  if (/^#/.test(trimmed) || /^\*\*[^*]+\*\*:?$/.test(trimmed) || /:$/.test(trimmed)) return true;
  if (PREFERRED_ENDING.test(trimmed)) return false;
  const text = sectionHeadingText(line);
  return isHeadingLike(line) && (means(REQUIRED_HEADING, text) || means(NOT_REQUIRED_HEADING, text) || means(RESPONSIBILITY_HEADING, text) || means(OTHER_SECTION, text));
}
/** "Bilingual English and Spanish is a plus", "One year in an office, dental preferred": an item of the list, never a heading. */
const PREFERRED_ENDING = /^\S+(?:\s+\S+)*\s+(?:is|are) (?:an? (?:big |huge |definite )?(?:plus|bonus)|preferred|desired|desirable|helpful)\.?$|^\S+(?:\s+\S+){3,}\s+(?:preferred|a plus)\.?$/i;
/** A line in capitals only ("SUPPLEMENTAL INFORMATION"): the next section, in a posting whose headings are in capitals. */
const isCapitalsLine = (line: string) => line === line.toUpperCase() && (line.match(/[A-Z]{4,}/g) ?? []).length >= 2;
/** Headings that never title a group of duties or requirements: they open the company's own sections. */
export const GROUP_STOP = /^(?:employer|address|contact|disclosure|certificate of|supporting documents|date posted|closing date|reference number|working pattern|details|for questions|why|our|how we|what we (?:offer|value|do|build)|who we are|about|success|interview|equal|location|level|compensation|benefits|perks)\b|\b(?:values|principles|success (?:looks|measures|metrics)|is measured)\b/;
/**
 * A marked heading (#, bold) that titles a group inside a duty or requirement list ("## Responsibilities" then
 * "### Build & Ship", "### Data & Integrations"): it names no section kind of its own.
 */
export function isGroupHeading(line: string): boolean {
  const trimmed = line.trim();
  if (!(/^#/.test(trimmed) || /^\*\*[^*]+\*\*:?$/.test(trimmed))) return false;
  return !isRequiredHeading(line) && !means(RESPONSIBILITY_HEADING, line) && !means(NOT_REQUIRED_HEADING, line) && !means(OTHER_SECTION, line) && !means(GROUP_STOP, line);
}
/** Personality items are folded into observable work rows, never rated as must-haves. */
const SOFT_REQUIREMENT = /\b(?:communicat\w*|mindset|self-starter|ambiguity|team player|attitude|curious|curiosity|passion\w*|instincts?|detail-oriented|collaborat\w*|proactive|interpersonal|fast-paced|enthusias\w*|empath\w*|humble|hungry|grit)\b/i;
/** Logistics can't be shown by career evidence; their status is taken as written. */
const LOGISTICS_REQUIREMENT = /\b(?:authori[sz]ed|authori[sz]ation|visa|sponsorship|citizen\w*|clearance|relocat\w*|located|location|on-?site|in-office|travel|driver'?s licen[cs]e|background check|shifts?|weekends?)\b/i;

/**
 * A line about where or how the job is worked, or about the right to work there (#347): "excited to work in-person in
 * SF", "must reside in CA", "hybrid, 3 days a week in our NYC office", "authorized to work in the US". Career evidence
 * can't show these, so they are never scored; the finalizer checks them against the profile. A line that also asks for
 * a skill or experience ("experience running on-site deployments") is a real requirement and stays.
 */
const PLACE_LINE = /\b(?:in[- ]person|on-?site|in[- ]office|hybrid|resid(?:e|es|ent|ing|ency) (?:in|within|near)|relocat\w*|commut\w*|days? (?:a|per) week (?:in|at|from)|within commuting distance)\b/i;
/** "based in Austin", "live near our SF office": a place word, then a named place. */
const LIVE_IN_PLACE = /\b(?:based|located|live|living) (?:in|near|within|out of) (?:the |our )?(?:sf|nyc|bay area|[A-Z][\w.]+)/;
const WORK_IN_PLACE = /\bwork(?:ing)? (?:in|from|out of) (?:sf|nyc|[A-Z][\w.]+)/;
const AUTHORIZATION_LINE = /\b(?:(?:authori[sz]ed|authori[sz]ation|permitted|entitled|eligib\w*|right) to (?:legally |lawfully )?(?:work|be employed)|work (?:authori[sz]ation|permit)|(?:visa )?sponsorship|arbeitserlaubnis|autorisation de travail|permis de travail|permiso de trabajo|green card|permanent resident|u\.?s\.? citizen\w*)\b/i;
/** "Willingness to travel", "able to be on call", "travel up to 25%": a yes-or-no about the job's terms, not a skill (#422). */
const WILLING_LINE = /\b(?:willing(?:ness)?|able|available|open|comfortable|happy) to (?:travel|relocate|commute|be on[- ]?call|work (?:evenings|weekends|nights|overtime|shifts|on[- ]?call|in(?: the)? office|from (?:the|our) office))\b|\btravel(?:ing|s)? (?:up to|regularly|frequently|occasionally|as needed|to (?:customers?|clients?|client sites?|customer sites?))\b|\b\d+\s*%\s*(?:of the time )?travel\b|\bon[- ]?call (?:rotation|shifts?|duties)\b/i;
const SKILL_ASK = /\b(?:experience|years?|proficien\w*|knowledge|familiar\w*|skills?|expertise|background in|degree|deploy\w*|implement\w*)\b/i;
export function isLogisticsLine(value: string): boolean {
  const text = plainRequirement(value);
  if (text.split(/\s+/).length > 30 || SKILL_ASK.test(text)) return false;
  return PLACE_LINE.test(text) || LIVE_IN_PLACE.test(text) || WORK_IN_PLACE.test(text) || AUTHORIZATION_LINE.test(text) || WILLING_LINE.test(text);
}
export const isAuthorizationLine = (value: string) => AUTHORIZATION_LINE.test(plainRequirement(value));

/** What the finalizer knows about the candidate to check logistics lines (#347). */
export type LogisticsContext = { areas: string[]; workAuthorization: string | null; postingLocation: string | null };

/** "met" (in the candidate's area, or authorization the profile states), "outside" (names a place outside it), or null (can't tell). */
export function logisticsStatus(line: string, context: LogisticsContext): "met" | "outside" | "blocker" | null {
  const text = plainRequirement(line).toLowerCase().replace(/\bsf\b/g, "san francisco").replace(/\bnyc\b/g, "new york");
  const inArea = (value: string) => context.areas.some((area) => new RegExp(`\\b${area.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(value));
  if (isAuthorizationLine(line)) {
    const stated = context.workAuthorization?.trim();
    if (!stated) return null;
    // A candidate who needs sponsorship can't meet a line that requires the right to work without it.
    if (/\b(?:require|need)s?\s+(?:visa\s+)?sponsorship\b|\bsponsorship\s+(?:is\s+)?required\b|\bnot\s+(?:yet\s+)?authori[sz]ed\b/i.test(stated)) return "blocker";
    return "met";
  }
  if (inArea(text)) return "met";
  const namesPlace = /\b(?:in|from|out of|near|within)\s+(?:the\s+|our\s+)?[a-z][a-z.]+(?:\s+[a-z][a-z.]+)?(?:\s+(?:office|area|hq))?\b/.test(text)
    && /\b(?:office|hq|headquarters|area|city|state|[a-z]+,\s*[a-z]{2})\b|\b(?:san francisco|new york|california|texas|washington|seattle|boston|austin|chicago|denver|london|toronto)\b/.test(text);
  if (namesPlace) return "outside";
  // No place in the line ("in-person 4 days a week"): the posting's own location decides.
  return context.postingLocation ? (inArea(context.postingLocation) ? "met" : "outside") : null;
}

/** The posting's must-haves and its duties, all of them, in its own order (electron/posting-lists.ts reads them). */
export const extractRequiredItems = (jobDescription: string): string[] => [...postingLists(jobDescription).required];
export const extractResponsibilityItems = (jobDescription: string): string[] => [...postingLists(jobDescription).duties];

/**
 * The items of the posting's first requirements section: the bullets under its heading, stopping at the next heading,
 * and the lists whose heading names skills. `postingLists` adds the sections this scan stops before.
 */
export function extractHeadedRequirements(jobDescription: string): string[] {
  const heading = (line: string) => line.replace(/^#+\s*/, "").replace(/[*_]/g, "").replace(/:\s*$/, "").trim();
  const bullet = /^\s*(?:[-*•▪◦]|\d+[.)])\s+(.*)$/;
  const lines = postingBody(jobDescription).split("\n");
  const items: string[] = [];
  let inside = false;
  let plain = false;
  let grouped = false;
  let capitals = false;
  const title = titleLine(lines);
  for (const [index, line] of lines.entries()) {
    if (!line.trim() || index === title) continue;
    const item = bullet.exec(line)?.[1]?.replace(/[*_]/g, "").trim();
    // Titled groups right under the heading ("### Technical skills", "### Domain"): their bullets are the list.
    if (inside && !item && (grouped || !items.length) && isGroupHeading(line)) { grouped = true; plain = false; continue; }
    if (inside && item) {
      // Plain lines before a bulleted list were an intro, not items.
      if (plain) { items.length = 0; plain = false; }
      // A bullet that only finishes the one above ("…such as", then "this might have been as…") joins it (#347).
      if (/^[a-z]/.test(item) && items.length && /(?:[,;(]|\b(?:and|or|as|such as|including|like|a|an|the|to|of|with))$/i.test(items.at(-1)!)) { items[items.length - 1] = `${items.at(-1)} ${item}`; continue; }
      if (!isSoftItem(item)) items.push(item);
      continue;
    }
    // A list without bullet markers: each line is an item until the next section.
    if (inside && (plain || !items.length) && !isSectionBreak(line) && !(capitals && plain && isCapitalsLine(line.trim()))) {
      plain = true;
      const text = line.replace(/[*_]/g, "").trim();
      // A lowercase line that goes on from an unfinished line above is the same item (#347).
      if (/^[a-z]/.test(text) && items.length && !/[.!?:]$/.test(items.at(-1)!)) { items[items.length - 1] = `${items.at(-1)} ${text}`; continue; }
      if (!isSoftItem(text)) items.push(text);
      continue;
    }
    if (inside && isHeadingLike(line)) {
      // A sub-heading like "Basic Qualifications" under "Qualifications" continues the section, and so does a second
      // requirements section right after a bulleted one ("Who we're looking for", then "Experience requirements").
      if ((!items.length || plain) && isRequiredHeading(heading(line))) { items.length = 0; plain = false; continue; }
      if (!plain && items.length && isRequiredHeading(heading(line))) { grouped = false; continue; }
      // "What we're looking for" written as paragraphs describes the role, not requirements: keep looking.
      if (plain && (isProse(items) || isParagraphs(items))) { items.length = 0; plain = false; inside = isRequiredHeading(heading(line)); continue; }
      break;
    }
    // A bold paragraph inside a bulleted list ("**Strong coding skills - You can build…, specifically:**") is one of
    // its items, often introducing sub-bullets; the list goes on after it (issue #173).
    if (inside && items.length && !plain && /^\s*\*\*/.test(line) && line.replace(/[*_]/g, "").trim().length > 80) {
      const text = line.replace(/[*_]/g, "").trim();
      if (!isSoftItem(text)) items.push(text);
      continue;
    }
    if (inside && items.length) break;
    if (!inside && isHeadingLike(line) && isRequiredHeading(heading(line))) { inside = true; capitals = isCapitalsLine(line.trim()); }
  }
  if (plain && (isProse(items) || isParagraphs(items))) items.length = 0;
  const extra = skillSectionItems(lines).filter((item) => !items.includes(item));
  return [...items, ...extra].flatMap(splitSkillList).filter((item) => !isSoftItem(item));
}

/** No requirements anywhere: the experience and tech-stack lines are what the posting asks for. */
export const askedAnywhere = (jobDescription: string): string[] => askedLines(postingBody(jobDescription).split("\n"));

/** "3+ years of experience…", "2-5 YOE as a solutions engineer": an experience ask, wherever it sits. */
const EXPERIENCE_ASK = /\b\d+\s*(?:[-–]\s*\d+\s*)?\+?\s*(?:years?|yrs)\b[^.]{0,60}\b(?:experience|in an? |as an? |of (?:professional|hands-on|relevant|industry|working))|^(?:\d+\s*(?:[-–]\s*\d+\s*)?\+?\s*)?yoe\b|\byoe as\b/i;
const MUST_SENTENCE = /^(?:you|candidates?|applicants?)(?:(?:'|’)ll| will)? (?:must|need to|should) (?:have|hold|know|be able to)\b|^(?:you(?:'|’)ll|you will|you) need (?!to\b)/i;
/** "You must be able to work in the US", "…have reliable transport", "…pass a check": terms, not experience. */
const MUST_LEGAL = /\b(?:authori[sz]\w*|visa|sponsor\w*|background check|drug (?:test|screen)|transport\w*|18|21|apply|account|cookies?|javascript)\b/i;
/** "We want someone who has a year on a hot line…": the ask, written as a sentence. */
const WANT_SENTENCE = /^we(?:(?:'|’)re| are)? (?:want|need|looking for|seeking|(?:would|(?:'|’)d) (?:like|love)) (?:someone|somebody|a person|people|candidates?) (?:who (?:has|have|holds?|knows?|brings?|(?:is|are) (?:certified|licensed|trained|experienced))|with)\b/i;
const STACK_HEADING = /^(?:tech(?:nology)? stack|our stack|stack|tools we use|technologies(?: we use)?|what we build with)$/;

/**
 * What a posting with no requirements heading still asks for: its experience lines ("3+ years of experience in…") and
 * its tech stack ("Tech stack: Python, AWS"), in order. Lines about the company ("We've grown 3x in 2 years") never count.
 */
function askedLines(lines: string[]): string[] {
  const out: string[] = [];
  const text = (line: string) => line.replace(/^\s*(?:[-*•▪◦]|\d+[.)])\s+/, "").replace(/[*_]/g, "").trim();
  for (let index = 0; index < lines.length; index += 1) {
    const line = text(lines[index]!);
    if (!line || line.length > 220 || /^(?:we|our|founded|since)\b/i.test(line)) continue;
    if (EXPERIENCE_ASK.test(line)) { out.push(line); continue; }
    const label = /^(?:tech(?:nology)? stack|our stack|stack|tools)\s*:\s*(.{3,})$/i.exec(line);
    if (label) { out.push(`Tech stack: ${label[1]!.trim()}`); continue; }
    if (isHeadingLike(lines[index]!) && STACK_HEADING.test(headingMeaning(lines[index]!))) {
      // The line under it is the stack ("Python, REST APIs, AWS"), unless it is a marked heading of its own.
      const raw = lines.slice(index + 1).find((candidate) => candidate.trim());
      const next = raw ? text(raw) : "";
      if (raw && next && next.length <= 220 && !/^\s*(?:#|\*\*[^*]+\*\*:?\s*$)/.test(raw)) out.push(`Tech stack: ${next}`);
    }
  }
  if (!out.length) {
    // A posting written as sentences: "You must have three years in a busy kitchen and a ServSafe card."
    const sentences = lines.filter((line) => line.trim().length >= 60 && !MARKED_LINE.test(line)).flatMap((line) => text(line).split(/(?<=[.!?])\s+(?=[A-Z])/));
    out.push(...sentences.filter((sentence) => (MUST_SENTENCE.test(sentence) && sentence.length <= 220 || WANT_SENTENCE.test(sentence) && sentence.length <= 300) && !MUST_LEGAL.test(sentence)).slice(0, 6));
  }
  return [...new Set(out)];
}

/** A line about the company or the role in the third person ("Acme is looking to hire…", "This role is…", "We…"). */
const ROLE_TALK = /^(?:we\b|we(?:'|’)re\b|our\b|(?:this|the) (?:role|position|job|team|company)\b|[A-Z][\w&.'’-]*(?: [A-Z][\w&.'’-]*){0,3} (?:is|are) (?:looking|hiring|seeking)\b)/i;
/**
 * A plain-line "list" under a requirements-style heading that is really the role overview: most lines talk about the
 * company or role ("Acme is looking to hire…", "This role is…") instead of the candidate. Labeled lines
 * ("Skills Required: …") and semicolon lists are items, never overview.
 */
/**
 * Lines that are paragraphs, not list items: every line runs long with more than one sentence (a "Who you are"
 * section written as prose, #265). Requirements are read from the next requirements heading instead.
 */
export function isParagraphs(lines: string[]): boolean {
  return lines.length > 0 && lines.every((line) => line.length > 160 && (line.match(/[.!?](?:\s|$)/g) ?? []).length >= 2);
}

export function isProse(lines: string[]): boolean {
  const about = lines.filter((line) => !/^[^.:;]{2,40}:/.test(line) && !line.includes(";") && ROLE_TALK.test(line)).length;
  return lines.length > 0 && about * 2 > lines.length;
}

/** An item that opens with a trait ("High sense of urgency and ownership, with…") is personality at any length (#343). */
const TRAIT_LEAD = /^(?:an?\s+)?(?:(?:very\s+)?(?:high|strong|genuine|real|deep|natural|relentless)\s+)?(?:sense of (?:urgency|ownership)|bias (?:for|toward|towards) action|growth mindset|low ego|self-starter|intellectual curiosity|curiosity|passion|hunger|grit|work ethic)\b/i;

/** Personality items are dropped only when short; a long technical item that mentions teamwork is kept. */
export function isSoftItem(item: string): boolean {
  return TRAIT_LEAD.test(item.trim()) || (SOFT_REQUIREMENT.test(item) && item.split(/\s+/).length <= 15);
}

/** Facts about the job (where, hours, pay), not something the candidate must have. */
export const NOT_A_REQUIREMENT = /^we(?:(?:'|’)ll| will| offer)\b|^[^.;(—]{0,80}\b(?:is|are) not (?:strictly |necessarily )?(?:required|necessary|needed)\.?$|^(?:job\s+)?location\s*:|^pay (?:transparency|rate)\b|^(?:reasonable )?accommodations?\b|[$£€]\s?\d[\d,.]*\s*(?:\/|per|an?)\s*(?:hour|hr|year|class|session|visit|shift|day|week|month)\b|^(?:full|part)[- ]time\b|\bsalary\b|\bper (?:year|hour|annum)\b|^pay(?: range)?\s*:|^pay range\b|^(?:please )?note\s*:|\brecruit(?:ing|ment) (?:communications?|emails?)\b/i;
/** Benefits that lost their heading and ended up at the end of a qualifications list. */
export const BENEFIT_ITEM = /^(?:training(?: &| and) development|work from home|remote work|health(?:care)? insurance|dental|vision|401\(?k\)?|pto|paid time off|paid (?:parental )?leave|equity|stock options?|wellness|learning budget|career growth)\b/i;
const REQUIREMENT_SHAPED = /^(?:\d+\s*[-–]?\s*\d*\+?\s*years?|(?:programming |hands-on |working |professional )?experience|familiarity|exposure|proficiency|knowledge|(?:basic |solid |strong )?understanding|ability|degree|bachelor|master|fluency)\b/i;

/**
 * "…requires experience with the following: A; B; C" packs several required skills into one long
 * line; each becomes its own item.
 */
export function splitSkillList(item: string): string[] {
  if (item.length < 200 || !item.includes(";") || /\sOR\s/.test(item)) return [item];
  return item.replace(/^[\s\S]*?\bfollowing\s*:\s*/i, "").split(/;\s*/).map((part) => part.trim()).filter((part) => part.split(/\s+/).length >= 4);
}

/**
 * Required skills grouped under headings the main parse doesn't know ("Deployment & Integration",
 * "Operational & Professional Skills"): a section counts when its heading names skills (not soft
 * skills) or most of its bullets read like requirements ("Experience…", "Familiarity…").
 */
function skillSectionItems(lines: string[]): string[] {
  const bullet = /^\s*(?:[-*•▪◦]|\d+[.)])\s+(.*)$/;
  const sections: Array<{ heading: string; items: string[] }> = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const item = bullet.exec(line)?.[1]?.replace(/[*_]/g, "").trim();
    if (item) sections.at(-1)?.items.push(item);
    else if (isHeadingLike(line)) sections.push({ heading: sectionHeadingText(line), items: [] });
  }
  return sections.flatMap(({ heading, items }) => {
    if (!items.length || isRequiredHeading(heading) || means(RESPONSIBILITY_HEADING, heading) || means(NOT_REQUIRED_HEADING, heading) || means(OTHER_SECTION, heading) || /\bsoft\s+skills\b/i.test(heading)) return [];
    const namesSkills = /\bskills\b/i.test(heading);
    const shaped = items.filter((item) => REQUIREMENT_SHAPED.test(item)).length / items.length >= 0.6 && items.length >= 2;
    return namesSkills || shaped ? items : [];
  });
}

/** The words that make a line or its tail a plus, in the languages the app reads. */
const PLUS_WORDS = String.raw`(?:is|are|would be|will be|being)?\s*(?:(?:an?|considered an?|seen as an?)\s+)?(?:(?:strongly|highly|very|big|huge|definite|strong|real|added|distinct|major|great|sind|ist|wären?)\s+)*(?:preferred|plus|bonus|asset|advantage|desired|desirable|advantageous|beneficial|nice[- ]to[- ]have|von vorteil|wünschenswert|(?:serai(?:t|ent) |est |sont |constituent? |sería |es )?(?:un )?(?:vrai |gros |r[ée]el )?(?:plus|atouts?)|(?:se )?(?:valora|valoran|valorarán)|appréciée?s?|valorable|deseable|se valorará)`;
/** A clause that ends in those words: "Spanish preferred", "a design degree is a plus", "HR licence desirable". */
const PLUS_CLAUSE = new RegExp(String.raw`(?:^|\s)${PLUS_WORDS}\s*[.;!)]*$`, "i");
/** The words inside the clause, before what it goes on to say: "Retail experience preferred, including…". */
const PLUS_INSIDE = /^[^,;.(]*\b(?:(?:is|are) (?:strongly |highly )?(?:preferred|desired|desirable|advantageous|beneficial)|preferred|an? (?:big |huge |added |definite )?(?:plus|bonus|advantage|asset))\b(?:\s*,|\s+(?:including|especially|but|besides|for|if|in|when|over|as)\b)/i;
const PLUS_START = /^(?:bonus\b|nice[- ]to[- ]have|preferred\b|preferably|ideally|a plus\b|optional|idealerweise|wünschenswert|idéalement|un plus|idealmente|se valorará|(?:muy )?(?:deseable|valorable)\b|wünschenswert\b|souhaité|de préférence)/i;
/** A line that says it is a must stays one, whatever else it names. */
const isPlusClause = (clause: string) => (PLUS_CLAUSE.test(clause.trim()) || PLUS_INSIDE.test(clause.trim()) || PLUS_START.test(clause.trim())) && !/\bnot (?:a |an )?(?:preferred|plus|optional)\b/i.test(clause);
/** A head that asks for something by itself: years, a "required", a licence, or a clause of its own. */
const YEARS_HEAD = /^(?:at least |minimum (?:of )?)?(?:\d+\+?|one|two|three|four|five|six|seven|eight|nine|ten)\+?(?:\s*[-–]\s*\d+\+?)?\s*(?:years?|yrs)\b[^,;]*[a-z]/i;

/**
 * One owner of the rule "a must stays a must when only its tail names a plus" (#829). "5+ years of X. Y is a plus" is
 * the must "5+ years of X" and the plus "Y is a plus"; "Spanish preferred" is wholly a plus.
 */
export function splitPreferred(item: string): { must: string | null; plus: string | null } {
  // "Bonus: latte art; a barista course": the label covers the whole line.
  if (/^\W*(?:bonus|nice[- ]to[- ]haves?|preferred|a plus|optional|von vorteil|idealerweise|un plus|se valorar[áa])\b[^:.;]{0,25}:/i.test(item)) return { must: null, plus: item.trim() };
  // "… is a plus, not required": the second half says nothing new.
  const text = item.trim().replace(/,?\s*(?:\(|\b(?:but|and)\s+)?not (?:strictly |necessarily )?(?:required|a must|mandatory)\)?\.?$/i, (tail, at: number) => isPlusClause(item.trim().slice(0, at)) ? "" : tail);
  // A bracket holding the plus: "a clean licence (HR preferred)", "motion tools (After Effects, Premiere is a plus)".
  for (const found of text.matchAll(/\s*\(([^()]*)\)/g)) {
    const [before, after] = [text.slice(0, found.index).trim(), text.slice(found.index + found[0].length)];
    if (!before || !isPlusClause(found[1]!) || isPlusClause(`${before}${after}`)) continue;
    const parts = found[1]!.split(/[,;]\s+/);
    const kept = parts.slice(0, -1).join(", ");
    return { must: `${before}${kept ? ` (${kept})` : ""}${after}`.trim(), plus: parts.at(-1)!.trim() };
  }
  if (!isPlusClause(text) && !text.split(/(?<=[.;])\s+/).some(isPlusClause)) return { must: text, plus: null };
  // Sentences and semicolon parts: each is a must or a plus by itself.
  const clauses = text.split(/(?<=[.;])\s+(?=\S)/);
  if (clauses.length > 1) {
    // "Sugar work is a plus; tempering, moulding or casting": what follows the semicolon explains the plus.
    const explains = (index: number) => index > 0 && /;$/.test(clauses[index - 1]!) && isPlusClause(clauses[index - 1]!) && !/\b(?:required|must|minimum|\d+\+? years?)\b/i.test(clauses[index]!);
    const read = clauses.map((clause, index) => explains(index) || NOT_NEEDED.test(clause.replace(/;$/, "")) ? { must: null, plus: clause } : splitPreferred(clause.replace(/;$/, "")));
    const must = read.flatMap((clause) => clause.must ? [clause.must] : []).join(" ");
    return { must: must.split(/\s+/).length >= 3 ? must : null, plus: read.flatMap((clause) => clause.plus ? [clause.plus] : []).join(" ") || null };
  }
  // "…, with AP experience strongly preferred", "3 years in an office, dental preferred", "Diploma required, degree preferred".
  const tail = /^(.+),\s+((?!or\b|and\b)[^,]+)$/.exec(text);
  if (tail && isPlusClause(tail[2]!) && !isPlusClause(tail[1]!) && (YEARS_HEAD.test(tail[1]!) || /\b(?:required|must)\b/i.test(tail[1]!) || /^(?:with|but|ideally|preferably)\b/i.test(tail[2]!))) return { must: tail[1]!.trim(), plus: tail[2]!.replace(/^(?:with|but)\s+/i, "").trim() };
  // "Deutsch auf Niveau B2, Englisch von Vorteil": the head names a level or a paper of its own.
  if (tail && FOREIGN_PLUS.test(tail[2]!) && !FOREIGN_PLUS.test(tail[1]!) && /\b[ABC][12]\b|\d|\b(?:abgeschlossen\w*|ausbildung|abschluss|führerschein|titulaire|diplôme|permis|titulaci[óo]n|t[íi]tulo|carnet)\b/iu.test(tail[1]!)) return { must: tail[1]!.trim(), plus: tail[2]!.trim() };
  return { must: null, plus: text };
}
const FOREIGN_PLUS = /(?:von vorteil|wünschenswert|un (?:plus|atout)|appréciée?s?|valorará|valorable|deseable)\W*$/iu;
/** "A diploma is not required": says what is no must, so it stays with the plus beside it. */
const NOT_NEEDED = /\b(?:is|are) not (?:strictly |necessarily )?(?:required|necessary|needed|mandatory)\.?$/i;
/** One nice-to-have inside a requirements list ("Spanish preferred"): wholly a plus, no must before it. */
export const isPreferredItem = (item: string) => splitPreferred(item).must === null;

/** Duty headings in German, French and Spanish. */
const DUTY_WORDS = "aufgaben(?:gebiet|bereich)?|tatigkeiten|verantwortlichkeiten|verantwortungsbereich|was dich erwartet|was sie erwartet|(?:das|was) (?:machst|bewegst|tust) du|was du (?:bei uns )?(?:machst|bewegst|tust)|(?:sieht|gestaltet sich) dein (?:arbeits)?tag|dein (?:arbeits)?(?:tag|alltag)|deine rolle|(?:vos|tes|les|votre|ta) missions?(?: principales?)?|responsabilites|activites(?: principales)?|taches|description du poste|au quotidien|funciones|responsabilidades|tareas|que haras|tus retos|tu mision|tu dia a dia|descripcion del puesto";
export const RESPONSIBILITY_HEADING = inLanguages(/\b(?:responsibilit(?:y|ies)|activities|(?:your |key |main )?tasks|what you (?:will|would|'d|d) (?:actually )?(?:do|own|tackle|work on|achieve|build|ship|deliver)|what you will (?:actually )?be (?:doing|working on)|what you own|what will (?:i|you) (?:be )?(?:do|doing)|accountabilities|^role$|what you get to do|you will be responsible for|you will work on|looking for you to|the role|in this role|in this position|your role|your impact|impact you will (?:have|own|make)|how you will (?:make|drive) (?:an )?impact|your contribution|areas of ownership|key ownership areas|day[- ]to[- ]day|duties|your missions?|(?:essential|primary|principal|key|core|major|job) (?:job )?functions|the work|the job|what the job involves|you will$)\b/i, DUTY_WORDS);

/** Headings that name the duties outright; "the role" / "your role" headings are often an overview instead. */
const DUTY_HEADING = inLanguages(/\b(?:responsibilit(?:y|ies)|activities|(?:your |key |main )?tasks|what you (?:will|would|'d|d) (?:actually )?(?:do|own|tackle|work on|achieve|build|ship|deliver)|what you will (?:actually )?be (?:doing|working on)|what you own|what will (?:i|you) (?:be )?(?:do|doing)|accountabilities|^role$|what you get to do|you will be responsible for|you will work on|looking for you to|in this role|in this position|your impact|impact you will (?:have|own|make)|how you will (?:make|drive) (?:an )?impact|your contribution|areas of ownership|key ownership areas|day[- ]to[- ]day|duties|your missions?|(?:essential|primary|principal|key|core|major|job) (?:job )?functions|you will$)\b/i, DUTY_WORDS.replace("|description du poste", "").replace("|descripcion del puesto", ""));

function responsibilityScan(body: string, headingRe: RegExp): string[] {
  const heading = (line: string) => line.replace(/^#+\s*/, "").replace(/[*_]/g, "").replace(/:\s*$/, "").trim();
  const bullet = /^\s*(?:[-*•▪◦]|\d+[.)])\s+(.*)$/;
  const items: string[] = [];
  let inside = false;
  let plain = false;
  let grouped = false;
  for (const line of body.split("\n")) {
    if (!line.trim()) continue;
    const item = bullet.exec(line)?.[1]?.replace(/[*_]/g, "").trim();
    // Titled groups right under the heading ("### Embedded discovery", "### Build & ship"): their bullets are the duties.
    if (inside && !item && (grouped || !items.length) && isGroupHeading(line)) { grouped = true; plain = false; continue; }
    if (inside && item) {
      if (plain) { items.length = 0; plain = false; }
      items.push(item);
      continue;
    }
    if (inside && (plain || !items.length) && !isSectionBreak(line)) {
      plain = true;
      items.push(line.replace(/[*_]/g, "").trim());
      continue;
    }
    // A plain list ends at the next section line ("What the role offers:", "Applications:").
    if (inside && plain && items.length && isSectionBreak(line) && !means(RESPONSIBILITY_HEADING, heading(line).replace(/\boffers?\b.*/i, "") || "")) break;
    if (inside && plain && items.length && means(OTHER_SECTION, heading(line))) break;
    // "What success looks like", "Our values": the company's sections end the duties, marked or not.
    if (inside && items.length && !item && isHeadingLike(line) && means(GROUP_STOP, heading(line))) break;
    if (inside && (/^#/.test(line.trim()) || (isHeadingLike(line) && (isRequiredHeading(heading(line)) || means(NOT_REQUIRED_HEADING, heading(line)))))) {
      if (means(RESPONSIBILITY_HEADING, heading(line)) && (!items.length || plain)) { items.length = 0; plain = false; continue; }
      break;
    }
    if (!inside && isHeadingLike(line) && means(headingRe, heading(line))) inside = true;
  }
  return items;
}

/** The bullets under the headings that name the duties outright ("What you'll do"). */
export const extractHeadedDuties = (jobDescription: string): string[] => responsibilityScan(postingBody(jobDescription), DUTY_HEADING);

/**
 * The duties of a posting that lists none under a heading: "About the role" style sections (often an overview, issue
 * #173), then the bullets under "Job Description", then the sentences that say what the reader will do.
 */
export function fallbackDuties(jobDescription: string): string[] {
  const body = postingBody(jobDescription);
  const items = withoutCompanyParagraphs(responsibilityScan(body, RESPONSIBILITY_HEADING), jobDescription);
  if (!items.length) items.push(...jobDescriptionBullets(body));
  if (!items.length) items.push(...shiftSentences(body));
  if (!items.length) items.push(...youWillSentences(body));
  if (!items.length) {
    // Some postings give duties as one paragraph ("Duties: Build… Review…"): each sentence is a duty.
    const paragraph = /^(?:duties|responsibilities|key responsibilities|what you(?:'|’)?ll do)\s*:\s*(.{40,})$/im.exec(body)?.[1] ?? "";
    items.push(...paragraph.split(/(?<=[.!?])\s+/).map((sentence) => sentence.trim()).filter((sentence) => sentence.split(/\s+/).length >= 4).slice(0, 6));
  }
  return items;
}

const YOU_WILL = /\byou(?:'|’)?ll\b|\byou will\b/i;
/** "You will…" sentences about benefits or the hiring process, not the work. */
const OFFER_SENTENCE = /\byou(?:'|’)?ll (?:get|receive|enjoy|love|have access|be eligible|be paid|be offered|join|hear|meet with)\b|\byou will (?:get|receive|enjoy|love|have access|be eligible|be paid|be offered|join|hear|meet with)\b|\b(?:interview|recruit|apply|application|benefit|salary|equity|pto)\w*|^(?:if|when|once) you\b|\blimitless\b/i;
const sentencesOf = (line: string) => line.replace(/[*_]/g, "").split(/(?<=[.!?])\s+(?=[A-Z])/).map((sentence) => sentence.trim());
const isParagraph = (line: string) => /[.!?]$/.test(line) && line.split(/\s+/).length >= 12;

/**
 * Under "About the job", beside a paragraph that says "you'll…", one that opens on the company ("Acme moves freight…",
 * "We…") and never speaks of the reader or the role is about the company, not a duty.
 */
function withoutCompanyParagraphs(items: string[], posting: string): string[] {
  if (!items.some((item) => isParagraph(item) && YOU_WILL.test(item))) return items;
  const company = normalCompany(parseJobDescriptionMetadata(posting).company)?.toLowerCase();
  const opensOnCompany = (item: string) => /^(?:we|our)\b/i.test(item) || (!!company && [`${company} `, `${company}'s `, `${company}’s `, `at ${company}`].some((start) => item.toLowerCase().startsWith(start)));
  return items.filter((item) => !isParagraph(item) || !opensOnCompany(item) || /\b(?:you|your|role|position|job|candidate|person|hire|hiring|looking|seeking)\b/i.test(item));
}

/** "Your shift", "Your day": a heading over a paragraph of the work, or over the hours alone. */
const SHIFT_HEADING = /^(?:your|a) (?:typical )?(?:shift|day|week)$/;

/** The sentences of a paragraph under a "Your shift" heading, when it tells the reader what they will do. */
function shiftSentences(body: string): string[] {
  const lines = body.split("\n").filter((line) => line.trim());
  return lines.flatMap((line, index) => {
    const under = lines[index + 1]?.trim() ?? "";
    if (!isHeadingLike(line) || !means(SHIFT_HEADING, line) || !isParagraph(under) || MARKED_LINE.test(under) || !YOU_WILL.test(under)) return [];
    return sentencesOf(under).filter((sentence) => !OFFER_SENTENCE.test(sentence) && !/^(?:we|our)\b/i.test(sentence) && sentence.split(/\s+/).length >= 4);
  });
}

/**
 * A posting that states its duties only in its overview ("As a Solutions Engineer, you will build custom demos… You
 * will serve as the technical lead…"): each "you will" sentence in a paragraph is a duty, when no list says otherwise.
 */
function youWillSentences(body: string): string[] {
  const sentences = body.split("\n").filter((line) => line.trim().length >= 60 && !MARKED_LINE.test(line) && !isHeadingLike(line))
    .flatMap(sentencesOf);
  return sentences.filter((sentence) => YOU_WILL.test(sentence) && !OFFER_SENTENCE.test(sentence) && sentence.split(/\s+/).length >= 6).slice(0, 6);
}

/** Headings that hold the whole job ("Job Description", "About the job"): their bullets are duties when nothing else is. */
const JOB_HEADING = /^(?:job description|description|about the (?:job|position)|position (?:summary|description|overview)|role (?:description|overview)|job summary)$/i;

/**
 * The bullets right under a "Job Description" heading, when the posting has no duties heading (issue #173). Only
 * bullets count, never plain lines (they are the overview), and the next heading ends them.
 */
function jobDescriptionBullets(body: string): string[] {
  const bullet = /^\s*(?:[-*•▪◦]|\d+[.)])\s+(.*)$/;
  const items: string[] = [];
  let inside = false;
  for (const line of body.split("\n")) {
    if (!line.trim()) continue;
    const item = bullet.exec(line)?.[1]?.replace(/[*_]/g, "").trim();
    if (inside && item) { items.push(item); continue; }
    if (inside && items.length && (/^#/.test(line.trim()) || isHeadingLike(line))) break;
    if (/^#/.test(line.trim()) || isHeadingLike(line)) inside = means(JOB_HEADING, line);
  }
  return items;
}

const GENERIC_MUST_HAVE_TOKENS = new Set(["strong", "clear", "hands-on", "concept", "understanding", "including", "common", "similar", "role", "year", "years", "2+", "3+", "5+", "able", "comfort", "proficiency", "fluency", "familiarity", "solid", "good", "excellent", "plus", "etc", "other", "related", "both", "keep", "even", "when", "thing", "get", "hard", "natural"]);

function meaningfulTokens(value: string): Set<string> {
  return new Set([...fitTokens(value)].map((token) => token.replace(/\.+$/, "")).filter((token) => token.length >= 2 && !GENERIC_MUST_HAVE_TOKENS.has(token)));
}

/** The evidence row sharing the most concrete terms with a must-have, so the run can cite it. */
export function bestEvidenceForRequirement(requirement: string, rows: Array<{ evidenceId: string; claim: string; scope?: string | null }>): string | null {
  const wanted = meaningfulTokens(requirement);
  const rowTokens = rows.map((row) => meaningfulTokens(`${row.claim} ${row.scope ?? ""}`));
  // Rare shared terms (e.g. a specific language) outweigh terms many rows share (e.g. "data").
  const frequency = new Map<string, number>();
  for (const tokens of rowTokens) for (const token of tokens) if (wanted.has(token)) frequency.set(token, (frequency.get(token) ?? 0) + 1);
  let best: string | null = null;
  let bestScore = 0;
  rows.forEach((row, index) => {
    const score = [...rowTokens[index]!].filter((token) => wanted.has(token)).reduce((sum, token) => sum + 1 / (frequency.get(token) ?? 1), 0);
    if (score > bestScore) { best = row.evidenceId; bestScore = score; }
  });
  return best;
}

/**
 * Makes the Must-Have table answerable to the posting and the evidence:
 * - one row per required item in the posting (missing items count as learnable, "not assessed");
 * - rows the posting doesn't require are dropped, except blockers;
 * - "met" needs a real evidence ID whose claim shares a concrete term with the requirement,
 *   otherwise it becomes learnable.
 */
export function verifyMustHaves(markdown: string, requiredItems: string[], snapshot?: EvidenceSnapshot, logistics?: LogisticsContext): { markdown: string; adjustments: string[] } {
  const rows = parseMustHaves(markdown);
  if (!requiredItems.length && !rows.length) return { markdown, adjustments: [] };
  const adjustments: string[] = [];
  const evidenceById = new Map((snapshot?.evidenceRows ?? []).map((row) => [row.evidenceId, `${row.claim} ${row.scope}`]));
  const idPattern = /must:(\d+)/i;
  const used = new Set<number>();
  const matchRow = (item: string, index: number): MustHaveRequirement | undefined => {
    const byId = rows.findIndex((row, rowIndex) => !used.has(rowIndex) && Number(idPattern.exec(row.requirement)?.[1]) === index + 1);
    if (byId >= 0) { used.add(byId); return rows[byId]; }
    let best = -1;
    let bestCoverage = 0.3;
    rows.forEach((row, rowIndex) => {
      if (used.has(rowIndex) || idPattern.test(row.requirement)) return;
      const coverage = tokenCoverage(row.requirement, item);
      if (coverage >= bestCoverage) { best = rowIndex; bestCoverage = coverage; }
    });
    if (best >= 0) { used.add(best); return rows[best]; }
    return undefined;
  };
  const verifyMet = (requirement: string, row: MustHaveRequirement): MustHaveRequirement => {
    // Where and the right to work come from the profile, not from Agy's guess (#347).
    if (logistics && isLogisticsLine(requirement)) {
      const status = logisticsStatus(requirement, logistics);
      if (status === "met") return { ...row, status: "met", evidence: "profile", note: isAuthorizationLine(requirement) ? "stated in your profile" : "in your area" };
      if (status === "outside") return { ...row, status: row.status === "blocker" ? "blocker" : "learnable", evidence: "profile", note: "outside your area" };
      if (status === "blocker") return { ...row, status: "blocker", evidence: "profile", note: "your profile says you need sponsorship" };
      return row;
    }
    if (row.status !== "met" || !snapshot || LOGISTICS_REQUIREMENT.test(requirement)) return row;
    const ids = evidenceIds(row.evidence).filter((id) => evidenceById.has(id));
    const wanted = meaningfulTokens(requirement);
    const shown = ids.some((id) => [...meaningfulTokens(evidenceById.get(id)!)].some((token) => wanted.has(token)));
    if (shown) return row;
    adjustments.push(`${requirement}: met -> learnable (cited evidence doesn't show it)`);
    return { ...row, status: "learnable", note: `${row.note ? `${row.note}; ` : ""}cited evidence doesn't show this` };
  };
  // The posting's own wording, in full (#329: no cut at 100 characters).
  const shorten = (value: string) => value.replace(/\s+/g, " ").trim().replace(/[.;]$/, "");
  const verified: MustHaveRequirement[] = requiredItems.length
    ? requiredItems.map((item, index) => {
      const row = matchRow(item, index);
      if (!row) {
        adjustments.push(`${shorten(item)}: not assessed -> learnable`);
        // A logistics line is never rated by Agy; the profile answers it (#347).
        return verifyMet(item, { requirement: shorten(item), status: "learnable" as const, evidence: "", note: "not assessed in the run" });
      }
      return verifyMet(item, { ...row, requirement: shorten(item) });
    })
    : rows.map((row) => verifyMet(row.requirement, row));
  // Where, how and when the job is worked isn't fit: those lines leave the table unless they stop the application (#422).
  for (let index = verified.length - 1; index >= 0; index -= 1) {
    const row = verified[index]!;
    if (isLogisticsLine(row.requirement) && row.status !== "blocker") { verified.splice(index, 1); adjustments.push(`${row.requirement}: left out (logistics, checked against the profile)`); }
  }
  if (requiredItems.length) {
    rows.forEach((row, rowIndex) => {
      if (used.has(rowIndex)) return;
      if (row.status === "blocker") verified.push(row);
      else adjustments.push(`${row.requirement}: dropped (not a required item in the posting)`);
    });
  }
  const table = [
    "### Must-Have Requirements",
    "| Requirement | Status | Evidence | Note |",
    "| --- | --- | --- | --- |",
    ...verified.map((row) => `| ${[row.requirement.replace(/^must:\d+\s*/i, ""), row.status, row.evidence, row.note].map((cell) => cell.replaceAll("|", "/")).join(" | ")} |`),
  ].join("\n");
  const section = /###\s+Must-Have Requirements\s*\n[\s\S]*?(?=\n#{1,3}\s+|\n- \*\*|$)/i;
  const updated = section.test(markdown)
    ? markdown.replace(section, `${table}\n`)
    : markdown.replace(/(###\s+Requirement Scoring\s*\n(?:\s*\|.*\|\s*\n?)+)/i, `$1\n${table}\n`);
  return { markdown: updated, adjustments };
}

/**
 * The app owns the weights: each row of the Requirement Scoring table gets its category's fixed
 * weight, shared evenly when a category has several rows. The model only picks categories.
 */
/**
 * When the posting had no requirement sections, the model writes its own rows in the short form
 * (Requirement | Category | Classification | Evidence | Blocker). This adds the Weight and Material columns
 * and the app's weights, so those evaluations are scored like any other. Tables that already have weights,
 * or that aren't in the short form, come back unchanged.
 */
export function completeFallbackTable(markdown: string, weights?: Record<FitCategory, number>): string {
  const section = /(###\s+Requirement Scoring\s*\n)([\s\S]*?)(?=\n#{1,3}\s+|$)/i.exec(markdown);
  if (!section) return markdown;
  const tableLines = section[2]!.split("\n").filter((line) => /^\s*\|.*\|\s*$/.test(line));
  if (tableLines.length < 3) return markdown;
  const cells = (line: string) => line.trim().slice(1, -1).split("|").map((value) => value.trim());
  const headers = cells(tableLines[0]!).map(normalizedHeader);
  if (headers.includes("weight") || !["requirement", "category", "classification"].every((name) => headers.includes(name))) return markdown;
  const at = (row: string[], name: string) => headers.indexOf(name) >= 0 ? row[headers.indexOf(name)] ?? "" : "";
  const rows = tableLines.slice(2).map(cells).filter((row) => at(row, "requirement")).map((row) => `| ${tableText(at(row, "requirement"))} | ${at(row, "category")} | 0% | yes | ${at(row, "classification")} | ${tableText(at(row, "evidence"))} | ${at(row, "blocker")} |`);
  const table = ["| Requirement | Category | Weight | Material | Classification | Evidence | Blocker |", "| --- | --- | ---: | --- | --- | --- | --- |", ...rows].join("\n");
  return assignCategoryWeights(markdown.replace(section[0], `${section[1]}${table}\n`), weights);
}

export function assignCategoryWeights(markdown: string, weights?: Record<FitCategory, number>): string {
  const section = /(###\s+Requirement Scoring\s*\n)([\s\S]*?)(?=\n#{1,3}\s+|$)/i.exec(markdown);
  if (!section) return markdown;
  const lines = section[2]!.split("\n");
  const tableLines = lines.filter((line) => /^\s*\|.*\|\s*$/.test(line));
  if (tableLines.length < 3) return markdown;
  const cells = (line: string) => line.trim().slice(1, -1).split("|").map((value) => value.trim());
  const headers = cells(tableLines[0]!).map(normalizedHeader);
  const categoryIndex = headers.indexOf("category");
  const weightIndex = headers.indexOf("weight");
  if (categoryIndex < 0 || weightIndex < 0) return markdown;
  const isRow = (line: string) => /^\s*\|.*\|\s*$/.test(line) && line !== tableLines[0] && !/^\s*\|\s*:?-+/.test(line);
  const categoryOf = (line: string) => cells(line)[categoryIndex]!.replaceAll("`", "").toLowerCase().replaceAll(" ", "_") as FitCategory;
  const counts = new Map<FitCategory, number>();
  for (const line of lines.filter(isRow)) counts.set(categoryOf(line), (counts.get(categoryOf(line)) ?? 0) + 1);
  const targets = categoryTargets([...counts.keys()].filter((category) => FIT_CATEGORIES.includes(category)), weights);
  const seen = new Map<FitCategory, number>();
  const rewritten = lines.map((line) => {
    if (!isRow(line)) return line;
    const category = categoryOf(line);
    if (!FIT_CATEGORIES.includes(category)) return line;
    // Two-decimal shares; the category's last row takes the remainder so the total stays exact.
    const count = counts.get(category)!;
    const index = (seen.get(category) ?? 0) + 1;
    seen.set(category, index);
    const even = Math.round(targets[category] / count * 100) / 100;
    const share = index < count ? even : Math.round((targets[category] - even * (count - 1)) * 100) / 100;
    const values = cells(line);
    values[weightIndex] = `${share}%`;
    return `| ${values.join(" | ")} |`;
  });
  return markdown.replace(section[0], `${section[1]}${rewritten.join("\n")}`);
}

export type JobRequirement = { id: string; text: string; kind: "required" | "responsibility" };
/** What one run rates: enough to judge the fit, few enough that each gets its own evidence. */
const MAX_REQUIRED_ROWS = 12;
const MAX_RESPONSIBILITY_ROWS = 6;

/** A paper the work can't be done without: a licence, a permit, a certification, a degree. Always rated (#829). */
const CREDENTIAL = /\b(?:degree|diploma|bachelor|master'?s|doctorate|ph\.?d|ged|licen[cs](?:e|es|ed|ure)|permit|certifi(?:ed|cate|cation)s?|registered nurse|registration|abschluss|ausbildung|studium|fuhrerschein|führerschein|dipl[oô]m[ée]?|permis|titulaci[oó]n|t[ií]tulo|licenciatura|carnet)\b/iu;
const isCredential = (text: string) => CREDENTIAL.test(text) && !/\b(?:software|product|saas) licen[cs]|\bcertificate management\b/i.test(text);

/** How much a line says about the fit: a degree, years or a licence first, what every job asks for last. */
function lineWeight(text: string): number {
  let weight = isCredential(text) ? 10 : 0;
  if (/\b\d+\s*\+?\s*(?:[-–]\s*\d+\s*\+?\s*)?(?:years?|yrs)\b|\bdegree\b|\bdiploma\b|\bbachelor|\bmaster'?s\b|\blicen[cs]\w*|\bcertifi\w+|\bregistration\b/i.test(text)) weight += 3;
  if (/\b(?:must|required|minimum|essential)\b/i.test(text)) weight += 2;
  if (/\b(?:experience|expertise|proficien\w*|fluen\w*|knowledge)\b/i.test(text)) weight += 1;
  if (/\b(?:lift|carry|stand|walk|bend|stoop|seated|sitting|manual dexterity|pounds|lbs|attendance)\b/i.test(text)) weight -= 3;
  if (SOFT_REQUIREMENT.test(text) || /\b(?:time management|multitask|organi[sz]ed|positive|friendly|honest|ethical)\b/i.test(text)) weight -= 2;
  if (/\bother duties\b|\bas assigned\b|\bapplicable (?:laws|regulations)\b/i.test(text)) weight -= 3;
  if (text.split(/\s+/).length <= 3) weight -= 1;
  return weight;
}
/** The `limit` weightiest lines, in the posting's order; of two that weigh the same, the earlier one. */
function weightiest(items: string[], limit: number): string[] {
  if (items.length <= limit) return items;
  const kept = new Set(items.map((text, index) => ({ index, weight: lineWeight(text) })).sort((left, right) => right.weight - left.weight || left.index - right.index).slice(0, limit).map((row) => row.index));
  return items.filter((_item, index) => kept.has(index));
}

/** The must-haves the evaluation rates. Logistics lines are checked against the profile, never scored (#347). */
const ratedRequired = (jobDescription: string): string[] => {
  const items = extractRequiredItems(jobDescription).filter((item) => !isLogisticsLine(item));
  return weightiest(items, Math.max(MAX_REQUIRED_ROWS, items.filter(isCredential).length));
};

/** The must-haves of a long posting that no run rates, so they can be named instead of dropped without a word (#829). */
export function unratedRequired(jobDescription: string): string[] {
  const rated = new Set(ratedRequired(jobDescription));
  return extractRequiredItems(jobDescription).filter((item) => !isLogisticsLine(item) && !rated.has(item));
}

const UNRATED_SECTION = /\n*###\s+Also Asked, Not Rated\s*\n[\s\S]*?(?=\n#{1,3}\s+|\n<!--|$)/i;
/** The evaluation with the required items it doesn't rate named under their own heading; written anew on every finalize. */
export function nameUnrated(markdown: string, unrated: string[]): string {
  const without = markdown.replace(UNRATED_SECTION, "");
  if (!unrated.length) return without;
  const section = `### Also Asked, Not Rated\n${unrated.map((item) => `- ${item}`).join("\n")}`;
  const mustHaves = /###\s+Must-Have Requirements\s*\n[\s\S]*?(?=\n#{1,3}\s+|\n<!--|$)/i;
  return mustHaves.test(without) ? without.replace(mustHaves, (table) => `${table.trimEnd()}\n\n${section}\n`) : `${without.trimEnd()}\n\n${section}\n`;
}

/**
 * What the evaluation rates: the posting's required items, then its main responsibilities (those not
 * already covered by a required item), each with a stable ID the model fills by. A posting that lists more than a run
 * rates is bounded by weight, not by order.
 */
export function jobRequirements(jobDescription: string): JobRequirement[] {
  const required = ratedRequired(jobDescription);
  const responsibilities = weightiest(extractResponsibilityItems(jobDescription)
    .filter((item) => !required.some((requirement) => tokenCoverage(requirement, item) >= 0.6)), MAX_RESPONSIBILITY_ROWS);
  return [
    ...required.map((text) => ({ kind: "required" as const, text })),
    ...responsibilities.map((text) => ({ kind: "responsibility" as const, text })),
  ].map((item, index) => ({ id: `req:${index + 1}`, ...item }));
}

const REQUIREMENT_ID = /\breq:(\d+)\b/i;
type RatedRequirement = { category: string; classification: string; evidence: string; blocker: boolean };

/** The model's rows of the Requirement Scoring table, keyed by `req:N`. */
function ratedRequirements(markdown: string): Map<number, RatedRequirement> {
  const rated = new Map<number, RatedRequirement>();
  const section = /###\s+Requirement Scoring\s*\n([\s\S]*?)(?=\n#{1,3}\s+|$)/i.exec(markdown)?.[1];
  if (!section) return rated;
  const lines = section.split("\n").filter((line) => /^\s*\|.*\|\s*$/.test(line));
  if (lines.length < 3) return rated;
  const cells = (line: string) => line.trim().slice(1, -1).split("|").map((value) => value.trim().replaceAll("`", ""));
  const headers = cells(lines[0]!).map(normalizedHeader);
  const at = (row: string[], name: string) => headers.indexOf(name) >= 0 ? row[headers.indexOf(name)] ?? "" : "";
  for (const line of lines.slice(2)) {
    const row = cells(line);
    const id = Number(REQUIREMENT_ID.exec(at(row, "id") || at(row, "requirement"))?.[1]);
    if (!id || rated.has(id)) continue;
    rated.set(id, {
      category: at(row, "category").toLowerCase().replaceAll(" ", "_"),
      classification: at(row, "classification").toLowerCase().replaceAll(" ", "_"),
      evidence: at(row, "evidence"),
      blocker: /^(?:yes|true|blocker)$/i.test(at(row, "blocker")),
    });
  }
  return rated;
}

const tableText = (value: string) => value.replace(/\|/g, "/").replace(/\s+/g, " ").trim();

/**
 * Rewrites the Requirement Scoring table with one row per posting requirement, in the posting's own
 * words (so the evidence check compares evidence to the posting, not to the model's label). A
 * requirement the model skipped is a gap; rows it invented are dropped. Weights are filled in later.
 */
function writeRequirementTable(markdown: string, requirements: JobRequirement[]): string {
  const rated = ratedRequirements(markdown);
  const rows = requirements.map((requirement) => {
    const row = rated.get(Number(requirement.id.slice(4)));
    const category = row && FIT_CATEGORIES.includes(row.category as FitCategory) ? row.category : requirement.kind === "required" ? "technical" : "core";
    const classification = row && FIT_CLASSIFICATIONS.includes(row.classification as FitClassification) ? row.classification : "gap";
    const blocker = requirement.kind === "required" && row?.blocker ? "yes" : "";
    return `| ${requirement.id} | ${tableText(requirement.text)} | ${category} | 0% | yes | ${classification} | ${tableText(row?.evidence ?? "")} | ${blocker} |`;
  });
  const table = ["| ID | Requirement | Category | Weight | Material | Classification | Evidence | Blocker |", "| --- | --- | --- | ---: | --- | --- | --- | --- |", ...rows].join("\n");
  const section = /###\s+Requirement Scoring\s*\n[\s\S]*?(?=\n#{1,3}\s+|$)/i;
  return section.test(markdown)
    ? markdown.replace(section, `### Requirement Scoring\n${table}\n`)
    // Behind the lines under the title, which would otherwise count as part of the table and be lost the next time.
    : markdown.replace(/^(#{1,2}\s+[^\n]+(?:\n(?!#{1,3}\s)[^\n]*)*)/, (opening) => `${opening.trimEnd()}\n\n### Requirement Scoring\n${table}\n`);
}

/**
 * The Must-Have table follows from the required rows (after the evidence check): blocker when the
 * model flagged it, met when rated direct or strong transferable, otherwise learnable. `verifyMustHaves`
 * then checks every "met" against its evidence, as before.
 */
function writeMustHaveTable(markdown: string, requirements: JobRequirement[], snapshot?: EvidenceSnapshot): string {
  const required = requirements.filter((requirement) => requirement.kind === "required");
  if (!required.length) return markdown;
  const rated = ratedRequirements(markdown);
  const rows = required.map((requirement, index) => {
    const row = rated.get(Number(requirement.id.slice(4)));
    const status = row?.blocker ? "blocker" : row && (row.classification === "direct" || row.classification === "strong_transferable") ? "met" : "learnable";
    // A years ask shows its count, so the user can check it (#435).
    const years = snapshot ? checkYearsOfWork(requirement.text, snapshot, fitSettingsOf(snapshot).strictness) : null;
    return `| must:${index + 1} | ${tableText(requirement.text)} | ${status} | ${tableText(row?.evidence ?? "")} | ${years ? tableText(years.note) : ""} |`;
  });
  const table = ["### Must-Have Requirements", "| ID | Requirement | Status | Evidence | Note |", "| --- | --- | --- | --- | --- |", ...rows].join("\n");
  const section = /###\s+Must-Have Requirements\s*\n[\s\S]*?(?=\n#{1,3}\s+|$)/i;
  if (section.test(markdown)) return markdown.replace(section, `${table}\n`);
  return markdown.replace(/(###\s+Requirement Scoring\s*\n[\s\S]*?)(?=\n#{1,3}\s+|$)/i, `$1\n\n${table}\n`);
}

export function normalizeEvaluationScore(markdown: string, snapshot?: EvidenceSnapshot, requiredItems: string[] = [], requirements: JobRequirement[] = [], logistics?: LogisticsContext): string {
  const weights = fitSettingsOf(snapshot).weights;
  const rated = requirements.length ? writeRequirementTable(markdown, requirements) : completeFallbackTable(markdown, weights);
  const weighted = assignCategoryWeights(rated, weights);
  const bounded = snapshot ? normalizeEvidenceClassifications(weighted, snapshot) : { markdown: weighted, adjustments: [] };
  const withMustHaves = requirements.length ? writeMustHaveTable(bounded.markdown, requirements, snapshot) : bounded.markdown;
  const checked = verifyMustHaves(withMustHaves, requiredItems, snapshot, logistics).markdown;
  const result = scoreEvaluation(checked, fitSettingsOf(snapshot));
  if (!result) return checked;
  const line = scoreLine(result.score);
  const scorePattern = new RegExp(`^[^\\w\\n]*${SCORE_NAME.source}\\*{0,2}\\s*:\\*{0,2}\\s*\\d(?:\\.\\d+)?\\s*/\\s*5(?:\\.0)?.*$`, "im");
  let normalized = checked
    .replace(/##\s+Executive Summary\s*\n[\s\S]*?(?=\n#{1,3}\s+|$)/gi, "")
    .replace(/###\s+(?:Category Summary Arithmetic|Category Arithmetic|Category Breakdown|Scoring Breakdown)\s*\n[\s\S]*?(?=\n#{1,3}\s+|$)/gi, "")
    .replace(/\s*\(\d(?:\.\d+)?\s*\/\s*5(?:\.0)?\)/g, "")
    .replace(/\n{3,}/g, "\n\n");
  normalized = scorePattern.test(normalized)
    ? normalized.replace(scorePattern, line)
    : normalized.replace(/^(#{1,2}\s+[^\n]+\n)/, `$1\n${line}\n`);
  const confidenceLine = `- **Fit Confidence:** ${result.confidence}`;
  const confidencePattern = /^.*Fit Confidence\*{0,2}\s*:\*{0,2}\s*[^\n]+$/im;
  normalized = confidencePattern.test(normalized)
    ? normalized.replace(confidencePattern, confidenceLine)
    : normalized.replace(line, `${line}\n${confidenceLine}`);
  const gateLine = `- **Gate Status:** ${gateStatusFor(result, fitSettingsOf(snapshot).gate)}`;
  const gatePattern = /^.*Gate Status\*{0,2}\s*:\*{0,2}\s*[^\n]+$/im;
  normalized = gatePattern.test(normalized)
    ? normalized.replace(gatePattern, gateLine)
    : normalized.replace(confidenceLine, `${confidenceLine}\n${gateLine}`);

  const categoryLabels: Record<FitCategory, string> = {
    core: "Core responsibilities",
    technical: "Technical requirements",
    scope: "Scope and seniority",
    outcomes: "Outcomes",
    domain: "Domain",
    learning: "Learning and adaptability",
  };
  const summaryTargets = categoryTargets(new Set(result.requirements.map((row) => row.category)), fitSettingsOf(snapshot).weights);
  const categorySummary = [
    "### Category Summary",
    ...FIT_CATEGORIES.filter((category) => summaryTargets[category] > 0).map((category) => `- **${categoryLabels[category]}:** ${result.categoryCredits[category].toFixed(1)} / ${Math.round(summaryTargets[category] * 10) / 10}`),
    `- **Weighted total:** ${(result.rawScore * 20).toFixed(1)} / 100`,
    `- **Canonical fit score:** ${result.score.toFixed(2)} / 5`,
    ...(result.learnablePenalty ? [`- **Fit before must-have gaps:** ${(result.scoreBeforeMustHaves ?? result.score).toFixed(2)} / 5 (learnable must-haves: −${result.learnablePenalty.toFixed(2)})`] : []),
  ].join("\n");
  const categoryPattern = /###\s+Category Summary\s*\n[\s\S]*?(?=\n#{1,3}\s+|$)/i;
  normalized = categoryPattern.test(normalized)
    ? normalized.replace(categoryPattern, categorySummary)
    : normalized.replace(/(###\s+Requirement Scoring\s*\n)/i, `${categorySummary}\n\n$1`);

  const canonicalSections: Array<[RegExp, string, FitRequirement[]]> = [
    [/Direct Matches/i, "## Direct Matches", result.requirements.filter((row) => row.classification === "direct")],
    [/Transferable Evidence/i, "## Transferable Evidence", result.requirements.filter((row) => row.classification === "strong_transferable" || row.classification === "adjacent_transferable")],
    [/(?:Important Gaps|Gaps and Risks|Hard Blockers)/i, "## Important Gaps or Hard Blockers", result.requirements.filter((row) => row.classification === "gap" || row.classification === "unclear")],
  ];
  const mustHaveGaps = (result.mustHaves ?? []).filter((row) => row.status !== "met");
  for (const [heading, title, rows] of canonicalSections) {
    const isGaps = title.startsWith("## Important Gaps");
    const lines = [
      // Reading text: the requirement in plain words and how it was rated; IDs stay in the tables (#329).
      ...rows.map((row) => `- **${bulletLead(row.requirement)}:** ${row.classification.replaceAll("_", " ")}${row.evidence && !/^none\b/i.test(row.evidence) ? "" : " (no evidence on file)"}.`),
      ...(isGaps ? mustHaveGaps.map((row) => `- **${bulletLead(row.requirement)}** (must-have, ${row.status === "blocker" ? "hard blocker" : "learnable"})${row.note ? `: ${row.note}` : "."}`) : []),
    ];
    const body = lines.length ? lines.join("\n") : "- None identified in the calibrated requirement table.";
    const section = `${title}\n${body}`;
    const pattern = new RegExp(`##\\s+[^\\n]*${heading.source}[^\\n]*\\n[\\s\\S]*?(?=\\n##\\s+|$)`, "i");
    normalized = pattern.test(normalized) ? normalized.replace(pattern, section) : `${normalized.trimEnd()}\n\n${section}\n`;
  }
  const calibrationPattern = /\n?<!-- jobsensei-score-calibration:start -->[\s\S]*?<!-- jobsensei-score-calibration:end -->\n?/g;
  normalized = normalized.replace(calibrationPattern, "\n").trimEnd();
  if (bounded.adjustments.length) {
    const findings = bounded.adjustments.slice(0, 5).map((adjustment) => {
      const classification = adjustment.from === adjustment.to ? adjustment.to.replaceAll("_", " ") : `${adjustment.from.replaceAll("_", " ")} -> ${adjustment.to.replaceAll("_", " ")}`;
      return `- **${bulletLead(adjustment.requirement)}:** ${classification}. ${adjustment.reason}`;
    }).join("\n");
    normalized += `\n\n<!-- jobsensei-score-calibration:start -->\n## Score Calibration\n${findings}\n<!-- jobsensei-score-calibration:end -->\n`;
  }
  // One blank line before each heading, so finalizing the same evaluation twice writes the same text (#829).
  return normalized.replace(/([^\n])\n(?=#{1,3} )/g, "$1\n\n").replace(/\n{3,}/g, "\n\n");
}
import type { EvidenceSnapshot } from "../src/shared/schemas";
