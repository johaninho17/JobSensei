// Evidence rows that come from the candidate's own files rather than from evidence tables (ledger T8, recruiter plan R4).
// - The base resume's lines are rows in both editions (`base:` IDs), so a reworded base line can cite the line it rewords.
//   They earn fit credit only in the Recruiter Edition, where the resume is often all a candidate has; the solo
//   edition keeps ledger T5 (no fit credit). noFitCredit() owns this rule.
// - With features.candidateFilesEligible (Recruiter Edition), checked files without evidence tables (other resumes,
//   LinkedIn, notes, recruiter notes) become line rows (`file:` IDs) that may back a claim alone.
import type { CanonicalResumeBaseline, EvidenceSnapshotRow } from "../src/shared/schemas";
import { featuresFor } from "../src/shared/edition";
import { currentEdition } from "./edition";

export const BASE_ROW_PREFIX = "base:";
export const FILE_ROW_PREFIX = "file:";
export const BASE_RESUME_FAMILY = "base-resume";

export const isBaseResumeRow = (evidenceId: string) => evidenceId.startsWith(BASE_ROW_PREFIX);

/** Base-resume lines earn fit credit only when every candidate file counts as evidence (Recruiter Edition). */
export const baseEarnsFitCredit = () => featuresFor(currentEdition()).candidateFilesEligible;
export const noFitCredit = (evidenceId: string) => isBaseResumeRow(evidenceId) && !baseEarnsFitCredit();

/**
 * The one date rule for every evidence row (ledger T9): a row is ongoing when its dates say so (Present, ongoing,
 * current, now); otherwise it is recent when it ended this year or last, and earlier work before that.
 */
export function recency(value: string, currentYear = new Date().getFullYear()): Pick<EvidenceSnapshotRow, "startYear" | "endYear" | "isOngoing" | "recencyBand"> {
  const years = [...value.matchAll(/\b(?:19|20)\d{2}\b/g)].map((match) => Number(match[0]));
  const isOngoing = /\bpresent\b|\bcurrent\b|\bongoing\b|\bnow\b/i.test(value);
  const startYear = years[0] ?? null;
  const endYear = isOngoing ? currentYear : years.at(-1) ?? null;
  const recencyBand = isOngoing ? "current" : endYear !== null && endYear >= currentYear - 1 ? "recent" : endYear !== null ? "foundation" : "unknown";
  return { startYear, endYear, isOngoing, recencyBand };
}

const employerKey = (value: string | null | undefined) => (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * Work still held (ledger T9). Career files often date a role still held as "2021-2026" rather than "2021-Present".
 * The base resume owns chronology, so a row at an employer the base resume dates as ongoing, whose range runs to this
 * year, is current work too. A finished project there (ended before this year) stays earlier work, and so does every
 * row at any other employer. A candidate between jobs has no ongoing base role, so nothing changes for them.
 */
export function withCurrentRole<Row extends Pick<EvidenceSnapshotRow, "employer" | "endYear" | "isOngoing" | "recencyBand">>(
  row: Row,
  roles: Array<{ name: string; dateRange?: string | null }>,
  currentYear = new Date().getFullYear(),
): Row {
  if (row.isOngoing || row.endYear !== currentYear || !row.employer) return row;
  const held = roles.some((role) => employerKey(role.name) === employerKey(row.employer) && recency(role.dateRange ?? "", currentYear).isOngoing);
  return held ? { ...row, isOngoing: true, recencyBand: "current" } : row;
}

const plain = (value: string) => value.replace(/\\([\\().,+-])/g, "$1").replace(/\[([^\]]+)]\([^)]*\)/g, "$1").replace(/[*_`#]/g, "").replace(/\s+/g, " ").trim();

/** One row per base-resume bullet (assigned to its role's employer) and per skills line (no employer). */
export function baseResumeRows(resume: CanonicalResumeBaseline | null | undefined, baseResumePath: string | null | undefined): EvidenceSnapshotRow[] {
  if (!resume || !baseResumePath) return [];
  const common = { sourcePath: baseResumePath, sourceFamily: BASE_RESUME_FAMILY, confidence: "high", classification: "verified", eligibility: "eligible" } as const;
  const roles = resume.employers.flatMap((employer, roleIndex) => employer.originalBullets.map((bullet, bulletIndex) => ({
    ...common,
    evidenceId: `${BASE_ROW_PREFIX}r${roleIndex + 1}:b${bulletIndex + 1}`,
    year: employer.dateRange ?? "",
    ...recency(employer.dateRange ?? ""),
    project: [employer.name, employer.title].filter(Boolean).join(", "),
    employer: employer.name,
    claim: plain(bullet),
    scope: "The base resume's own line: the candidate's approved claim, at the confidence the base states it.",
    sourceLocator: `${employer.name}, bullet ${bulletIndex + 1}`,
  })));
  const skills = (resume.originalSkillsLines ?? []).map((line, index) => ({
    ...common,
    evidenceId: `${BASE_ROW_PREFIX}skills:${index + 1}`,
    year: "",
    ...recency(""),
    project: "Skills",
    employer: null,
    claim: plain(line),
    scope: "A skills line from the base resume; names what the candidate lists, not where they used it.",
    sourceLocator: `Skills, line ${index + 1}`,
  }));
  return [...roles, ...skills].filter((row) => row.claim);
}

const slug = (path: string) => path.replace(/^context\//, "").replace(/\.[a-z0-9]+$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const MAX_FILE_ROWS = 80;

/**
 * Line rows from a checked candidate file that has no evidence table: each bullet or sentence-length line becomes a
 * row. The employer is the base-resume employer the line (or the heading above it) names; otherwise none, so the row
 * can back skills, letters, and career-wide claims but never a bullet under a specific role. A line with no dates of its
 * own takes its role's dates from the base resume.
 */
export function candidateFileRows(text: string, sourcePath: string, sourceFamily: string | null, roles: Array<{ name: string; dateRange?: string | null }>): EvidenceSnapshotRow[] {
  const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const named = (line: string) => roles.find((role) => key(role.name).length >= 3 && key(line).includes(key(role.name)))?.name ?? null;
  const roleDates = (employer: string | null) => roles.find((role) => role.name === employer)?.dateRange ?? "";
  const rows: EvidenceSnapshotRow[] = [];
  let sectionEmployer: string | null = null;
  let sectionYears = "";
  for (const raw of text.replaceAll("\r\n", "\n").split("\n")) {
    const trimmed = raw.trim();
    if (!trimmed || /^\|/.test(trimmed) || /^[-*]\s*(?:source_role|source_locator|confidence|employer|factual_authority|public_use):/i.test(trimmed) || /^-{3,}$/.test(trimmed)) continue;
    const isBullet = /^[-*+•]\s+/.test(trimmed) || /^\d+[.)]\s+/.test(trimmed);
    const line = plain(trimmed.replace(/^[-*+•]\s+|^\d+[.)]\s+/, ""));
    const words = line.split(/\s+/).length;
    if (!isBullet && (words < 6 || /^#/.test(trimmed))) {
      // A heading or short line starts a section; it may name an employer and dates for the lines below it.
      sectionEmployer = named(line) ?? (words <= 12 ? null : sectionEmployer);
      sectionYears = /\b(?:19|20)\d{2}\b|present/i.test(line) ? line : "";
      continue;
    }
    if (words < 4) continue;
    const employer = named(line) ?? sectionEmployer;
    const years = /\b(?:19|20)\d{2}\b/.test(line) ? line : sectionYears || roleDates(employer);
    rows.push({
      evidenceId: `${FILE_ROW_PREFIX}${slug(sourcePath)}:${rows.length + 1}`,
      year: years.match(/\b(?:19|20)\d{2}\b(?:\s*[-–]\s*(?:\b(?:19|20)\d{2}\b|present))?/i)?.[0] ?? "",
      ...recency(years),
      project: employer ?? "",
      employer,
      claim: line,
      scope: "From a file the candidate or their recruiter supplied; usable as written, without adding to it.",
      sourcePath,
      sourceFamily,
      sourceLocator: `Line ${rows.length + 1}`,
      confidence: "candidate-supplied",
      classification: "verified",
      eligibility: "eligible",
    });
    if (rows.length >= MAX_FILE_ROWS) break;
  }
  return rows;
}
