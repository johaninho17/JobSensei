// The review screen's data (Recruiter Edition, plan R8 P2): every line of the resume as it is now, whether it changed
// from the base resume, and the evidence each changed line cites, so the recruiter can check it before sending it.
// Read-only: the lines come from the resume file, so edits made after the draft show too (#718).
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { compareResume, type ComparedSection } from "../src/shared/resume-changes";
import { applicationDraftSchema, applicationEvidenceSchema, canonicalResumeBaselineSchema, type CanonicalResumeBaseline, type EvidenceSnapshotRow } from "../src/shared/schemas";
import type { ApplicationReview, ReviewLine, ReviewSection } from "../src/shared/review";
import { resumeLineSections } from "./canonical-resume";
import { displayText, resumeSections } from "./resume-sections";
import { assertInsideWorkspace } from "./workspace";


/** Reads a JSON state file, plain or gzip-compressed (newer snapshots are stored compressed under the same name). */
async function readStateJson(path: string): Promise<unknown> {
  const raw = await readFile(path).catch(() => null);
  if (!raw) return null;
  const text = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw).toString("utf8") : raw.toString("utf8");
  try { return JSON.parse(text) as unknown; } catch { return null; }
}

const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function sourceLabel(row: EvidenceSnapshotRow | undefined, id: string): string {
  if (id.startsWith("base:")) return "Base resume";
  if (!row) return "Not in this run's evidence";
  const name = row.sourcePath.split("/").pop() ?? row.sourcePath;
  return name === "recruiter-notes.md" ? "Recruiter notes" : name;
}

type FoundLine = { text: string; state: "same" | "changed" | "removed" };
type FoundSection = { title: string; lines: FoundLine[] };

/** The resume's lines now against the base resume's. */
function linesNow(markdown: string, baseline: CanonicalResumeBaseline): FoundSection[] {
  const base = resumeLineSections(baseline);
  let now: ComparedSection[];
  try {
    now = resumeLineSections(baseline, markdown);
  } catch {
    // A section or job the app can't find any more: the lines are matched wherever they stand.
    const { headerLines, sections } = resumeSections(markdown);
    const lines = (all: string[]) => all.map((line) => displayText(line.replace(/^\s*[-+*]\s+/, ""))).filter(Boolean);
    const found = [{ title: "Name and contact", lines: lines(headerLines) }, ...sections.map((section) => ({ title: displayText(section.headingLine), lines: lines(section.lines) }))];
    const before = base.flatMap((section) => lines([...section.exact ?? [], ...section.lines]));
    const kept = new Set(found.flatMap((section) => section.lines));
    const gone = before.filter((text) => !kept.has(text));
    return [
      ...found.map((section) => ({ ...section, lines: section.lines.map((text) => ({ text, state: before.includes(text) ? "same" as const : "changed" as const })) })),
      ...(gone.length ? [{ title: "No longer on the resume", lines: gone.map((text) => ({ text, state: "removed" as const })) }] : []),
    ];
  }
  return compareResume(base, now).sections.map((section) => ({ title: section.name, lines: section.changes.map((change) => ({ text: change.text, state: change.state === "unchanged" ? "same" : change.state === "removed" ? "removed" : "changed" })) }));
}

export async function applicationReview(workspacePath: string, jobId: string): Promise<ApplicationReview> {
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(jobId)) throw new Error("The job ID is invalid.");
  const state = assertInsideWorkspace(workspacePath, join(workspacePath, "jobs", jobId, ".sensei"));
  const [draftRaw, evidenceRaw, snapshotRaw] = await Promise.all(["application_draft.json", "application_evidence.json", "evidence_snapshot.json"].map((name) => readStateJson(join(state, name))));
  const draft = applicationDraftSchema.safeParse(draftRaw);
  const evidence = applicationEvidenceSchema.safeParse(evidenceRaw);
  if (!draft.success || !evidence.success) return null;
  const rows = new Map(((snapshotRaw as { evidenceRows?: EvidenceSnapshotRow[] } | null)?.evidenceRows ?? []).map((row) => [row.evidenceId, row]));
  const mappings = new Map(evidence.data.resume.claimMappings.map((mapping) => [key(mapping.publicText), mapping]));
  const { summary, skillsLines, employers } = draft.data.resume;
  const drafted = new Set([...mappings.keys(), ...[...(summary ? [summary] : []), ...skillsLines, ...employers.flatMap((employer) => employer.bullets)].map(key)]);
  const line = (text: string, state?: FoundLine["state"]): ReviewLine => {
    const mapping = mappings.get(key(text));
    const changed = state ? state !== "same" : !mapping || mapping.claimType !== "baseline";
    const how = state === "removed" ? "removed" : state === "changed" && !drafted.has(key(text)) ? "after" : null;
    return {
      text,
      changed,
      ...(how ? { how } : {}),
      evidence: changed ? (mapping?.evidenceIds ?? []).map((id) => ({ id, text: rows.get(id)?.claim ?? "", source: sourceLabel(rows.get(id), id) })) : [],
    };
  };
  const baseline = canonicalResumeBaselineSchema.safeParse((snapshotRaw as { canonicalResume?: unknown } | null)?.canonicalResume);
  const markdown = await readFile(join(state, "..", basename(evidence.data.resume.publicArtifact)), "utf8").catch(() => null);
  // A job from before the base resume was kept with the draft shows the lines Agy wrote.
  const sections: ReviewSection[] = baseline.success && markdown !== null ? linesNow(markdown, baseline.data).map((section) => ({ title: section.title, lines: section.lines.map((entry) => line(entry.text, entry.state)) })) : [
    ...(summary ? [{ title: "Summary", lines: [line(summary)] }] : []),
    { title: "Skills", lines: skillsLines.map((text) => line(text)) },
    ...employers.map((employer) => ({ title: employer.name, lines: employer.bullets.map((text) => line(text)) })),
  ];
  const all = sections.flatMap((section) => section.lines);
  return { resumeName: evidence.data.resume.publicArtifact, sections, changed: all.filter((entry) => entry.changed).length, total: all.length, letter: Boolean(draft.data.coverLetter) };
}
