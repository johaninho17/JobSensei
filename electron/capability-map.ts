// The candidate's capability map (#352): for each universal capability (src/shared/capabilities.ts), the evidence rows
// that show it, best first, with how strong and how recent that evidence is. Built by the app from the evidence rows,
// never by Agy, so it costs no tokens and holds nothing the rows don't say. It is a pure function of the rows: when they
// change (a career file accepted, an answer filed, an interview story confirmed) the next build reflects it, and the
// saved copy in .sensei/capability_map.json is rewritten only when the rows' hash changes.
import { createHash } from "node:crypto";
import { join } from "node:path";
import { CAPABILITIES, capabilitiesIn } from "../src/shared/capabilities";
import type { EvidenceSnapshotRow } from "../src/shared/schemas";
import { bestEvidenceForRequirement } from "./fit-scoring";
import { readJson, writeJsonAtomic } from "./persistence";

export const CAPABILITY_MAP_FILE = ".sensei/capability_map.json";
const ROWS_PER_CAPABILITY = 5;
const ROWS_PER_REQUIREMENT = 3;

type MapRow = Pick<EvidenceSnapshotRow, "evidenceId" | "claim" | "scope" | "project" | "eligibility" | "recencyBand" | "employer" | "endYear">;

export type CapabilityEntry = {
  id: string;
  name: string;
  /** production: paid work, current or recent; project: other eligible work; foundation: older or study. */
  level: "production" | "project" | "foundation";
  lastYear: number | null;
  evidenceIds: string[];
};
export type CapabilityMap = {
  schemaVersion: 1;
  rowsHash: string;
  capabilities: CapabilityEntry[];
  /** The rows the map was built from, so Job Search's light rating picks each requirement's closest rows from the same rows a draft does (#354). */
  rows?: MapRow[];
};

const rowText = (row: MapRow) => `${row.project} ${row.claim} ${row.scope}`;
const recencyRank = (row: MapRow) => row.recencyBand === "current" ? 3 : row.recencyBand === "recent" ? 2 : row.recencyBand === "foundation" ? 1 : 0;
/** Stronger evidence first: eligible, paid work, recent, then the most specific claim. */
const strength = (row: MapRow) => (row.eligibility === "eligible" ? 100 : 0) + (row.employer ? 20 : 0) + recencyRank(row) * 5;
const levelOf = (row: MapRow): CapabilityEntry["level"] => row.eligibility !== "eligible" ? "foundation" : row.employer && recencyRank(row) >= 2 ? "production" : recencyRank(row) >= 2 ? "project" : "foundation";
const LEVEL_ORDER = { production: 2, project: 1, foundation: 0 } as const;

export function rowsHash(rows: MapRow[]): string {
  return createHash("sha256").update(JSON.stringify(rows.map((row) => [row.evidenceId, row.claim, row.scope, row.eligibility, row.recencyBand]).sort())).digest("hex").slice(0, 16);
}

export function buildCapabilityMap(rows: MapRow[]): CapabilityMap {
  const usable = rows.filter((row) => row.eligibility !== "blocked" && !row.evidenceId.startsWith("job:"));
  const tagged = usable.map((row) => ({ row, caps: new Set(capabilitiesIn(rowText(row))) }));
  const capabilities = CAPABILITIES.flatMap((capability): CapabilityEntry[] => {
    const matched = tagged.filter((item) => item.caps.has(capability.id)).map((item) => item.row)
      .sort((a, b) => strength(b) - strength(a) || a.evidenceId.localeCompare(b.evidenceId));
    if (!matched.length) return [];
    const best = matched.slice(0, ROWS_PER_CAPABILITY);
    const level = best.map(levelOf).sort((a, b) => LEVEL_ORDER[b] - LEVEL_ORDER[a])[0]!;
    const years = matched.map((row) => row.endYear).filter((year): year is number => typeof year === "number");
    return [{ id: capability.id, name: capability.name, level, lastYear: years.length ? Math.max(...years) : null, evidenceIds: best.map((row) => row.evidenceId) }];
  });
  const kept = usable.map(({ evidenceId, claim, scope, project, eligibility, recencyBand, employer, endYear }) => ({ evidenceId, claim, scope, project, eligibility, recencyBand, employer, endYear }));
  return { schemaVersion: 1, rowsHash: rowsHash(usable), capabilities, rows: kept };
}

/**
 * A requirement's closest evidence rows: rows sharing the most of its capabilities, then its rarest shared terms
 * (bestEvidenceForRequirement), strongest first. Up to three, so the run rates against the right rows without searching.
 */
export function closestEvidence(requirement: string, rows: MapRow[], limit = ROWS_PER_REQUIREMENT): string[] {
  const wanted = new Set(capabilitiesIn(requirement));
  const byTerms = bestEvidenceForRequirement(requirement, rows);
  const shared = (row: MapRow) => wanted.size ? capabilitiesIn(rowText(row)).filter((id) => wanted.has(id)).length : 0;
  const scored = rows
    .filter((row) => row.eligibility !== "blocked" && !row.evidenceId.startsWith("job:"))
    .map((row) => ({ row, shared: shared(row) }))
    .filter((item) => item.shared > 0)
    .sort((a, b) => b.shared - a.shared || strength(b.row) - strength(a.row) || a.row.evidenceId.localeCompare(b.row.evidenceId));
  // The rare-term match leads only when it shares as many capabilities as the best capability match (or none matched).
  const termRow = byTerms ? rows.find((row) => row.evidenceId === byTerms) : undefined;
  const termLeads = termRow && (!scored.length || shared(termRow) >= scored[0]!.shared);
  const ordered = termLeads ? [byTerms!, ...scored.map((item) => item.row.evidenceId)] : [...scored.map((item) => item.row.evidenceId), ...(byTerms ? [byTerms] : [])];
  return [...new Set(ordered)].slice(0, limit);
}

/** Saves the map beside the workspace's other app state, only when the rows changed since the last save. */
export async function saveCapabilityMap(workspacePath: string, rows: MapRow[]): Promise<CapabilityMap> {
  const map = buildCapabilityMap(rows);
  const path = join(workspacePath, CAPABILITY_MAP_FILE);
  const saved = await readJson<CapabilityMap>(path).catch(() => null);
  // A map saved before it kept its rows is rewritten once.
  if (saved?.rowsHash !== map.rowsHash || !saved.rows) await writeJsonAtomic(path, map);
  return map;
}

/** The saved map, or null before the first draft has built one. */
export async function readCapabilityMap(workspacePath: string): Promise<CapabilityMap | null> {
  const saved = await readJson<CapabilityMap>(join(workspacePath, CAPABILITY_MAP_FILE)).catch(() => null);
  return saved && Array.isArray(saved.capabilities) ? saved : null;
}
