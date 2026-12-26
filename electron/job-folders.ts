import { jobCompany } from "../src/shared/job-company";
import { EARLIER_POSTING_FILE } from "./job-identity";
import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { jobSettingsScore, settingsScoreSchema } from "../src/shared/agy-behavior";
import { focusLocation, normalCompany, normalLocation, normalTitle, workSetupInLocation } from "../src/shared/posting-fields";
import { areasFor, defaultSearchPlaces } from "../src/shared/job-search";
import { readCandidateProfile } from "./candidate-profile";
import { readJson as readJsonFile } from "./persistence";
import { basename, join } from "node:path";
import { evidenceSnapshotSchema, stretchScoreSchema, type ArtifactFile, type FileTreeNode, type JobFolderSummary } from "../src/shared/schemas";
import { previewFile } from "./files";
import { assertInsideWorkspace } from "./workspace";
import { fitSettingsOf, normalizeEvidenceClassifications, parseFitRequirements, plainRequirement, parseMustHaves, scoreEvaluation } from "./fit-scoring";
import { parseJobDescriptionMetadata } from "./job-description";
import { readJobTracker } from "./tracker";
import { POSTING_RECORD_FILE, readPostingRecord } from "./posting-record";
import { readJobOverrides } from "./job-overrides";
import { applyJobOverrides, JOB_OVERRIDES_FILE } from "../src/shared/job-overrides";
import { buildJobRecord, JOB_RECORD_FILE, saveJobRecord } from "./job-record";
import { currentEdition } from "./edition";
import { fileStamp, loadJobListCache, saveJobListCache, settled, type CachedJob, type FileStamp } from "./job-list-cache";
import type { PostingRecord } from "../src/shared/posting";
import { effectiveStatus } from "../src/shared/tracker";
import { roleFacts } from "./role-facts";
import { readTextFile } from "./persistence";

type JsonRecord = Record<string, unknown>;

async function readJson(path: string): Promise<JsonRecord> {
  return readFile(path, "utf8").then((raw) => JSON.parse(raw) as JsonRecord).catch(() => ({}));
}

function stringValue(...values: unknown[]): string | null {
  return values.find((value): value is string => typeof value === "string" && Boolean(value.trim()))?.trim() ?? null;
}

function parseCompanyAndTitle(value: string): { company: string | null; title: string | null } {
  const roleAtCompany = /^(.+?)\s+@\s+(.+)$/.exec(value.trim());
  if (roleAtCompany) return { company: roleAtCompany[2].trim() || null, title: roleAtCompany[1].trim() || null };
  const roleAt = /^(.+?)\s+at\s+(.+)$/i.exec(value.trim());
  if (roleAt) return { company: roleAt[2].trim() || null, title: roleAt[1].trim() || null };
  const separator = value.search(/\s+-\s+/);
  if (separator < 0) return { company: value.trim() || null, title: null };
  return {
    company: value.slice(0, separator).trim() || null,
    title: value.slice(separator).replace(/^\s+-\s+/, "").trim() || null,
  };
}

function headingMetadata(markdown: string): { company: string | null; title: string | null } {
  const heading = markdown.match(/^#\s+(?:Job\s+)?Evaluation:\s*(.+)$/im)?.[1]?.trim();
  if (!heading) return { company: null, title: null };
  return parseCompanyAndTitle(heading);
}

async function legacyJobMetadata(jobPath: string): Promise<{ company: string | null; title: string | null }> {
  const evaluation = await readFile(join(jobPath, "evaluation.md"), "utf8").catch(() => "");
  const labeledEvaluation = parseJobDescriptionMetadata(evaluation, { headingFallback: false });
  if (labeledEvaluation.company || labeledEvaluation.title) {
    return { company: labeledEvaluation.company, title: labeledEvaluation.title };
  }
  const fromEvaluation = headingMetadata(evaluation);
  if (fromEvaluation.company || fromEvaluation.title) return fromEvaluation;

  const jobDescription = await readFile(join(jobPath, "original_jd.md"), "utf8")
    .catch(() => readFile(join(jobPath, "original_jd.txt"), "utf8"))
    .catch(() => "");
  const labeledDescription = parseJobDescriptionMetadata(jobDescription);
  if (labeledDescription.company || labeledDescription.title) {
    return { company: labeledDescription.company, title: labeledDescription.title };
  }
  const lines = jobDescription.split(/\r?\n/).map((line) => line.replace(/^#+\s*/, "").trim()).filter(Boolean);
  const first = lines.find((line) => !/^original job description$/i.test(line)
    && !/^(summary|about|description|job summary)$/i.test(line)
    && !/^(location|department|employment|commitment|compensation):/i.test(line));
  if (!first) return { company: null, title: null };
  const next = lines[lines.indexOf(first) + 1];
  const parsed = parseCompanyAndTitle(first);
  if (parsed.title) return parsed;
  // "Company" then "Title" on the next line, but only when the next line is a short title, not the opening paragraph.
  const titleLike = (value: string | undefined) => Boolean(value && value.length <= 90 && !/[.!?]$/.test(value) && !/^[^:]{1,30}:/.test(value));
  if (titleLike(next)) return { company: first, title: next! };
  return { company: null, title: titleLike(first) ? first : null };
}

function normalizedDate(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

async function creationDate(jobPath: string, entries: Array<{ name: string; isFile(): boolean }>, metadataCreatedAt: unknown, fallback: string): Promise<string> {
  // The JD is written when a workspace is first added. Its birth time avoids
  // AI-authored timestamps that may incorrectly label local time as UTC.
  const jobDescriptions = entries
    .filter((entry) => entry.isFile() && /^original_jd\.(md|txt)$/i.test(entry.name))
    .map((entry) => join(jobPath, entry.name));
  const descriptionDates = await Promise.all(jobDescriptions.map(async (candidate) => {
    try { return (await stat(candidate)).birthtimeMs; }
    catch { return null; }
  }));
  const validDescriptionDates = descriptionDates.filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value > 0);
  if (validDescriptionDates.length) return new Date(Math.min(...validDescriptionDates)).toISOString();

  const runCreatedAt = await readJson(join(jobPath, ".sensei", "application_run.json"))
    .then((run) => normalizedDate(run.createdAt));
  return runCreatedAt ?? normalizedDate(metadataCreatedAt) ?? fallback;
}

function cleanMarkdownLine(value: string): string {
  return value
    .replace(/^\s*[-*+]\s+/, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function sectionBullets(markdown: string, headingPattern: RegExp, limit = 4): string[] {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const headingIndex = lines.findIndex((line) => /^#{2,4}\s+/.test(line) && headingPattern.test(line));
  if (headingIndex < 0) return [];
  const result: string[] = [];
  for (const line of lines.slice(headingIndex + 1)) {
    if (/^#{1,4}\s+/.test(line)) break;
    if (!/^\s*[-*+]\s+/.test(line)) continue;
    const cleaned = cleanMarkdownLine(line);
    if (cleaned) result.push(cleaned);
    if (result.length >= limit) break;
  }
  return result;
}

function evaluationInsights(markdown: string): Pick<JobFolderSummary, "ratingDecision" | "ratingConfidence" | "ratingHighlights" | "ratingGaps" | "mustHaves" | "requirementGaps"> {
  const decision = markdown.match(/(?:gate status|screening status|recommendation)\s*[:|]\s*\*{0,2}`?([^\n*`|]+)/i)?.[1]?.trim() ?? null;
  const confidence = markdown.match(/(?:fit confidence|confidence)\s*[:|]\s*\*{0,2}`?([^\n*`|]+)/i)?.[1]?.trim() ?? null;
  // The Fit card's lists come from the rated requirement rows (#329), never from the file's bullet lines, so they
  // read as plain requirements without IDs. Files without a scoring table fall back to their bullets, cleaned.
  const rows = parseFitRequirements(markdown) ?? [];
  // A bullet line "Requirement: rating (evidence-id)." or "Requirement (must-have, learnable): note" → "Requirement".
  const readable = (line: string) => plainRequirement(line
    .replace(/\s*\(must-have,[^)]*\)[\s\S]*$/i, "")
    .replace(/:\s*(?:direct|strong transferable|adjacent transferable|unclear|gap)\b[\s\S]*$/i, "")
    .replace(/\s*\([^()]*:[^()]*:[^()]*\)\.?$/, "")
    .replace(/[:.]$/, ""));
  const strongRows = rows.filter((row) => row.classification === "direct" || row.classification === "strong_transferable").map((row) => plainRequirement(row.requirement));
  const ratingHighlights = rows.length ? strongRows.slice(0, 4) : sectionBullets(markdown, /direct matches?|strengths?|transferable evidence/i).map(readable);
  const ratingGaps = sectionBullets(markdown, /gaps?|risks?|hard blockers?/i).map(readable);
  const mustHaves = parseMustHaves(markdown).map((row) => ({ requirement: plainRequirement(row.requirement), status: row.status }));
  const requirementGaps = rows
    .filter((row) => row.classification === "gap" || row.classification === "unclear")
    .map((row) => plainRequirement(row.requirement));
  return { ratingDecision: decision, ratingConfidence: confidence, ratingHighlights, ratingGaps, mustHaves, requirementGaps };
}

export async function readRating(jobPath: string, status: JsonRecord): Promise<number | null> {
  const evaluation = await readFile(join(jobPath, "evaluation.md"), "utf8").catch(() => "");
  try {
    // Apply the same evidence ceiling used by validation without rewriting old evaluations.
    const snapshot = await readTextFile(join(jobPath, ".sensei", "evidence_snapshot.json"))
      .then((raw) => evidenceSnapshotSchema.parse(JSON.parse(raw)))
      .catch(() => null);
    const boundedEvaluation = snapshot ? normalizeEvidenceClassifications(evaluation, snapshot).markdown : evaluation;
    // Each job keeps the score it was made under: the credit stamped on its snapshot, not today's settings (#37).
    const deterministic = scoreEvaluation(boundedEvaluation, fitSettingsOf(snapshot));
    if (deterministic) return deterministic.score;
  } catch {
    // Preserve the declared legacy score when a generated scoring table is malformed.
  }
  for (const value of [status.screeningScore, status.gateScore, status.rating, status.score]) {
    if (typeof value === "number" && value >= 0 && value <= 5) return value;
  }
  const labels = /overall\s+(?:fit\s+)?(?:score|rating)|weighted\s+(?:fit\s+|match\s+|experience\s+)?(?:score|rating)|fit\s+(?:score|rating)|total\s*\/\s*final\s+score|total\s+weighted\s+score|original\s+score|(?:^|\n)\s*(?:[-*]\s*)?(?:\*\*)?score\s*:/ig;
  const candidates: string[] = [];
  for (const match of evaluation.matchAll(labels)) {
    candidates.push(evaluation.slice(match.index ?? 0, (match.index ?? 0) + 320));
  }
  // Table rows can place the label and value in separate Markdown cells, so
  // also accept a row whose label contains both "total" and "score".
  candidates.push(...evaluation.split("\n").filter((line) => /total|final|weighted|overall|fit/i.test(line) && /\d+(?:\.\d+)?\s*\/\s*(?:5(?:\.0)?|100)/i.test(line)));
  for (const candidate of candidates) {
    const match = candidate.match(/(\d{1,3}(?:\.\d+)?)\s*\/\s*(100|5(?:\.0)?)/i);
    if (!match) continue;
    const raw = Number(match[1]);
    const denominator = Number(match[2]);
    const parsed = denominator === 100 ? raw / 20 : raw;
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 5) return parsed;
  }
  return null;
}

async function readRoleFacts(jobPath: string, posting: PostingRecord | null) {
  if (!posting) return null;
  const research = await readFile(join(jobPath, "interviews", "company_research.md"), "utf8").catch(() => "");
  return roleFacts(posting, research);
}

export async function countInterviewRounds(jobPath: string): Promise<number> {
  const entries = await readdir(join(jobPath, "interviews"), { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).length;
}

async function readCurrentInterviewLabel(jobPath: string): Promise<string | null> {
  const interview = await readJson(join(jobPath, "interviews", "interview.json"));
  const rounds = Array.isArray(interview.rounds) ? interview.rounds.filter((round): round is JsonRecord => Boolean(round && typeof round === "object" && !Array.isArray(round))) : [];
  const currentId = stringValue(interview.currentRoundId);
  const current = rounds.find((round) => stringValue(round.id) === currentId) ?? rounds.at(-1);
  return current ? stringValue(current.label, current.stage) : stringValue(interview.round, interview.stage);
}

// Per-job caches so a refresh rereads only the jobs that changed; the summaries are also saved between starts
// (`job-list-cache.ts`). A summary is keyed by the stamps of every file it reads: .sensei writes never reach the
// watcher, so they cannot rely on invalidation. Trees exclude .sensei, so the watcher clears them.
const SUMMARY_INPUTS = [
  "", "interviews", ".sensei/job.json", "job.json", ".sensei/status.json", "status.json", "evaluation.md",
  "original_jd.md", "original_jd.txt", ".sensei/application_run.json", ".sensei/evidence_snapshot.json", ".sensei/tracker.json",
  "interviews/interview.json", ".sensei/validation_report.json", "interviews/company_research.md", "pdfs", JOB_OVERRIDES_FILE, EARLIER_POSTING_FILE,
];
/** Records the read itself writes when they are missing or old: part of the key, so a deleted one is written again. */
const DERIVED_INPUTS = [POSTING_RECORD_FILE, JOB_RECORD_FILE];
type JobStamps = { files: Array<{ path: string; stamp: FileStamp }>; sources: string; key: string };
type SummaryCache = { jobs: Map<string, CachedJob>; reading: Map<string, { sources: string; job: Promise<JobFolderSummary> }>; saved: string };
const summaryCaches = new Map<string, Promise<SummaryCache>>();
const treeCache = new Map<string, { key: string; node: FileTreeNode | null }>();

const cacheKeys = (jobs: Map<string, CachedJob>) => [...jobs].map(([id, job]) => `${id}:${job.key}`).sort().join("\n");

/** This workspace's summaries, read from the saved cache once. */
function summaryCacheFor(workspacePath: string): Promise<SummaryCache> {
  const known = summaryCaches.get(workspacePath);
  if (known) return known;
  const loading = loadJobListCache(workspacePath).then((jobs) => ({ jobs, reading: new Map(), saved: cacheKeys(jobs) }));
  summaryCaches.set(workspacePath, loading);
  return loading;
}

async function jobStamps(jobPath: string): Promise<JobStamps> {
  const pdfs = (await readdir(join(jobPath, "pdfs")).catch(() => [] as string[])).filter((name) => /\.pdf$/i.test(name)).sort().map((name) => `pdfs/${name}`);
  const inputs = [...SUMMARY_INPUTS, ...pdfs];
  const [sources, derived] = await Promise.all([inputs, DERIVED_INPUTS].map((list) => Promise.all(list.map((input) => fileStamp(join(jobPath, input))))));
  // The edition decides some of the health notes and what a PDF says about a job's status.
  const text = [currentEdition(), ...inputs.map((input, index) => `${input}=${sources![index]!.text}`)].join("|");
  return {
    files: inputs.map((path, index) => ({ path, stamp: sources![index]! })),
    sources: text,
    key: createHash("sha256").update([text, ...derived!.map((stamp) => stamp.text)].join("|")).digest("hex"),
  };
}

/** Every file that is there could be read. A summary read while one was locked is shown, but never kept. */
async function allReadable(jobPath: string, stamps: JobStamps): Promise<boolean> {
  const folders = new Set(["", "interviews", "pdfs"]);
  const files = stamps.files.filter(({ path, stamp }) => stamp.changedNs && !folders.has(path) && !path.startsWith("pdfs/"));
  return Promise.all([
    ...files.map(({ path }) => readFile(join(jobPath, path))),
    ...["interviews", "pdfs"].filter((path) => stamps.files.some((file) => file.path === path && file.stamp.changedNs)).map((path) => readdir(join(jobPath, path))),
  ]).then(() => true, () => false);
}

/**
 * One job's summary: the kept one while its files are unchanged, else read again. Calls that arrive while the same
 * files are being read share that read; a call made after a change never gets the older one.
 */
async function cachedSummary(cache: SummaryCache, jobPath: string, id: string): Promise<JobFolderSummary> {
  const before = await jobStamps(jobPath);
  const kept = cache.jobs.get(id);
  if (kept?.key === before.key) return kept.summary;
  const isSettled = settled(before.files.map((file) => file.stamp), Date.now());
  const running = cache.reading.get(id);
  if (isSettled && running?.sources === before.sources) return running.job;
  const job = (async () => {
    const summary = await readJobSummary(jobPath, id);
    const readable = isSettled && await allReadable(jobPath, before);
    const after = await jobStamps(jobPath);
    // Changed during the read, or too recently to be sure: this answer is shown once and the job is read again.
    if (readable && after.sources === before.sources) cache.jobs.set(id, { key: after.key, summary });
    else if (cache.jobs.get(id)?.key !== after.key) cache.jobs.delete(id);
    return summary;
  })();
  const entry = { sources: before.sources, job };
  cache.reading.set(id, entry);
  try { return await job; }
  finally { if (cache.reading.get(id) === entry) cache.reading.delete(id); }
}

/** Keeps the summaries for the next start when any changed. A cache that can't be written only costs that start time. */
async function keepSummaries(workspacePath: string, cache: SummaryCache, ids: Set<string>): Promise<void> {
  for (const id of cache.jobs.keys()) if (!ids.has(id)) cache.jobs.delete(id);
  const keys = cacheKeys(cache.jobs);
  if (!ids.size || keys === cache.saved) return;
  cache.saved = keys;
  await saveJobListCache(workspacePath, cache.jobs).catch(() => undefined);
}

/** Called by the workspace watcher with a workspace-relative path; clears that job's cached tree (its summary checks its files itself). */
export function invalidateJobCache(workspacePath: string, changedPath: string): void {
  const match = /^jobs\/([^/]+)/.exec(changedPath.replaceAll("\\", "/"));
  if (!match) return;
  const path = join(workspacePath, "jobs", match[1]);
  treeCache.delete(path);
}

/** The user's places: Job Search settings when saved, else the profile (`defaultSearchPlaces`). */
async function userAreas(workspacePath: string): Promise<string[]> {
  const saved = await readJsonFile<{ locations?: unknown }>(join(workspacePath, ".sensei", "job-search", "settings.json")).catch(() => null);
  const places = Array.isArray(saved?.locations) ? saved.locations.filter((place): place is string => typeof place === "string") : defaultSearchPlaces(await readCandidateProfile(workspacePath).catch(() => null));
  return areasFor(places);
}

/** The place Job Search showed for each job saved from a match (#592). */
async function searchPlaces(workspacePath: string): Promise<Map<string, string>> {
  const state = await readJsonFile<{ items?: Array<{ jobId?: unknown; location?: unknown }> }>(join(workspacePath, ".sensei", "job-search", "state.json")).catch(() => null);
  return new Map((Array.isArray(state?.items) ? state.items : []).flatMap((item) => typeof item.jobId === "string" && typeof item.location === "string" ? [[item.jobId, item.location] as const] : []));
}

export async function listJobFolders(workspacePath: string): Promise<JobFolderSummary[]> {
  const root = assertInsideWorkspace(workspacePath, join(workspacePath, "jobs"));
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const ids = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  const cache = await summaryCacheFor(workspacePath);
  const summaries = await Promise.all(ids.map((id) => cachedSummary(cache, join(root, id), id)));
  await keepSummaries(workspacePath, cache, new Set(ids));
  // Many offices show as the user's area plus "Multiple locations" (#249); the posting keeps the full list.
  const [areas, found] = await Promise.all([userAreas(workspacePath), searchPlaces(workspacePath)]);
  return summaries.map((summary) => ({ ...summary, location: focusLocation(summary.location ?? normalLocation(found.get(summary.id)), areas) }))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.name.localeCompare(b.name));
}

async function readJobSummary(path: string, name: string): Promise<JobFolderSummary> {
  const files = await readdir(path, { withFileTypes: true });
  const info = await stat(path);
  const metadata = await readFile(join(path, ".sensei", "job.json"), "utf8")
    .catch(() => readFile(join(path, "job.json"), "utf8"))
    .then((raw) => JSON.parse(raw) as JsonRecord)
    .catch(() => ({} as JsonRecord));
  const status = await readJson(join(path, ".sensei", "status.json"));
  const legacyStatus = Object.keys(status).length ? status : await readJson(join(path, "status.json"));
  const metadataFallback = await legacyJobMetadata(path);
  // The list, filters, and grouping show each field's normal form (src/shared/posting-fields.ts).
  const rawCompany = stringValue(metadata.company, legacyStatus.company, metadataFallback.company);
  const company = normalCompany(rawCompany) ?? rawCompany;
  const rawTitle = stringValue(metadata.title, metadata.role, legacyStatus.title, legacyStatus.role, metadataFallback.title);
  const title = normalTitle(rawTitle, company) ?? rawTitle;
  const hasResume = files.some((file) => file.isFile() && /_Resume\.md$/i.test(file.name));
  const hasCoverLetter = files.some((file) => file.isFile() && file.name.toLowerCase() === "cover_letter.md");
  const hasApplicationMaterials = hasResume || hasCoverLetter;
  const applicationStage = stringValue(legacyStatus.status, legacyStatus.stage, legacyStatus.pipelineStage, metadata.status)
    ?? (hasApplicationMaterials ? "application_ready" : null);
  const evaluation = await readFile(join(path, "evaluation.md"), "utf8").catch(() => "");
  const [rating, interviewRoundLabel] = await Promise.all([readRating(path, legacyStatus), readCurrentInterviewLabel(path)]);
  const insights = evaluationInsights(evaluation);
  const createdAt = await creationDate(path, files, metadata.createdAt, info.birthtime.toISOString());
  const tracker = await readJobTracker(path);
  const interviewRoundCount = await countInterviewRounds(path);
  // Saves .sensei/posting.json when it is missing or older than the posting or the parser (one-time for old jobs).
  const posting = await readPostingRecord(path);
  const pdfNames = await readdir(join(path, "pdfs")).then((names) => names.filter((file) => /\.pdf$/i.test(file)), () => [] as string[]);
  const pdfs = pdfNames.length;
  const pdfTimes = await Promise.all(pdfNames.map((file) => stat(join(path, "pdfs", file)).then((entry) => entry.mtimeMs, () => 0)));
  const pdfsAt = pdfs ? new Date(Math.max(...pdfTimes)).toISOString() : null;
  const record = buildJobRecord({
    jobId: name,
    posting,
    evaluation,
    rating,
    decision: insights.ratingDecision,
    confidence: insights.ratingConfidence,
    documents: { evaluation: Boolean(evaluation.trim()), resume: hasResume, coverLetter: hasCoverLetter, answers: files.some((file) => file.isFile() && file.name === "application_answers.md"), pdfs },
    preparedRounds: interviewRoundCount,
    tracker,
    status: effectiveStatus({ tracker, hasApplicationMaterials, interviewRoundLabel, hasPdfs: pdfs > 0 }),
    letterSkipped: Boolean(await readJson(join(path, ".sensei", "validation_report.json")).then((report) => report.coverLetterSkipped)),
    gate: await readJson(join(path, ".sensei", "validation_report.json")).then((report) => jobSettingsScore(report.settingsScore).behavior.fit.gate),
  });
  await saveJobRecord(path, record).catch(() => undefined);
  // The user's corrections (Edit details, #114) win over what the app read.
  return applyJobOverrides({
    id: name,
    relativePath: `jobs/${name}`,
    name: name,
    title,
    company,
    createdAt,
    modifiedAt: info.mtime.toISOString(),
    artifactCount: files.filter((file) => file.isFile()).length,
    applicationStage,
    rating,
    ...insights,
    // Shown clean everywhere, without rewriting old postings (#209); a setup note in it fills the work setup.
    location: normalLocation(stringValue(metadata.location, legacyStatus.location, posting?.location)),
    interviewRoundLabel,
    interviewRoundCount,
    role: await (async () => {
      const role = await readRoleFacts(path, posting);
      const noted = workSetupInLocation(stringValue(metadata.location, legacyStatus.location));
      return role && !role.workMode && noted ? { ...role, workMode: noted } : role;
    })(),
    hasApplicationMaterials,
    hasPdfs: pdfs > 0,
    pdfsAt,
    tracker,
    health: record.health,
    gapTerms: record.gapTerms,
    earlierJobId: await readJson(join(path, EARLIER_POSTING_FILE)).then((value) => (typeof value.jobId === "string" ? value.jobId : null)),
    stretch: await readJson(join(path, ".sensei", "validation_report.json")).then((report) => stretchScoreSchema.nullable().catch(null).parse(report.stretch ?? null)),
    settingsScore: await readJson(join(path, ".sensei", "validation_report.json")).then((report) => settingsScoreSchema.nullable().catch(null).parse(report.settingsScore ?? null)),
    editedFields: [],
  }, await readJobOverrides(path));
}

export async function listJobArtifacts(workspacePath: string, jobId: string): Promise<ArtifactFile[]> {
  const root = assertInsideWorkspace(workspacePath, join(workspacePath, "jobs", jobId));
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const artifacts: ArtifactFile[] = [];
  const hasMarkdownJobDescription = entries.some((entry) => entry.isFile() && entry.name === "original_jd.md");
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (entry.name === "original_jd.txt" && hasMarkdownJobDescription) continue;
    const path = join(root, entry.name);
    const info = await stat(path);
    const preview = await previewFile(workspacePath, `jobs/${jobId}/${entry.name}`);
    artifacts.push({ relativePath: preview.relativePath, name: basename(path), fileType: preview.fileType, sizeBytes: info.size, modifiedAt: info.mtime.toISOString() });
  }
  return artifacts.sort((a, b) => a.name.localeCompare(b.name));
}

function typeForName(name: string): FileTreeNode["fileType"] {
  const extension = name.slice(name.lastIndexOf(".")).toLowerCase();
  if (extension === ".pdf") return "pdf";
  if (extension === ".docx" || extension === ".doc") return "docx";
  if (extension === ".rtf") return "rtf";
  if (extension === ".json") return "json";
  if ([".txt", ".md", ".log", ".csv"].includes(extension)) return "text";
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"].includes(extension)) return "image";
  return "unknown";
}

async function treeNode(workspacePath: string, path: string, relativePath: string): Promise<FileTreeNode | null> {
  const info = await stat(path).catch(() => null);
  if (!info) return null;
  if (info.isDirectory()) {
    const entries = await readdir(path, { withFileTypes: true });
    const children: FileTreeNode[] = [];
    const hasMarkdownJobDescription = entries.some((entry) => entry.isFile() && entry.name === "original_jd.md");
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === ".DS_Store" || entry.name === ".sensei") continue;
      if (entry.name === "original_jd.txt" && hasMarkdownJobDescription) continue;
      const child = await treeNode(workspacePath, join(path, entry.name), `${relativePath}/${entry.name}`);
      if (child) children.push(child);
    }
    return { name: basename(path), relativePath, kind: "directory", children };
  }
  return { name: basename(path), relativePath, kind: "file", fileType: typeForName(basename(path)), sizeBytes: info.size, modifiedAt: info.mtime.toISOString() };
}

export async function listJobTree(workspacePath: string): Promise<FileTreeNode[]> {
  const root = assertInsideWorkspace(workspacePath, join(workspacePath, "jobs"));
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const nodes: FileTreeNode[] = [];
  const summaries = new Map((await listJobFolders(workspacePath)).map((job) => [job.id, job]));
  const jobs = entries.filter((item) => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));
  const treeNodes = await Promise.all(jobs.map(async (entry) => {
    const path = join(root, entry.name);
    // The folder mtime guards against missed watcher events (entries added or removed).
    const key = String(await stat(path).then((info) => info.mtimeMs, () => 0));
    const cached = treeCache.get(path);
    if (cached?.key === key) return cached.node;
    const node = await treeNode(workspacePath, path, `jobs/${entry.name}`);
    treeCache.set(path, { key, node });
    return node;
  }));
  for (const [index, entry] of jobs.entries()) {
    const node = treeNodes[index];
    if (node) {
      const summary = summaries.get(entry.name);
      nodes.push({
        ...node,
        displayName: summary ? jobCompany(summary) : node.name,
        subtitle: summary?.title ?? undefined,
        rating: summary?.rating ?? null,
      });
    }
  }
  return nodes;
}
