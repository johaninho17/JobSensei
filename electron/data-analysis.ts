// Data analysis (#200, decision U120). The app finds the facts (posting demand without evidence, row years, file dates,
// clashing years, duplicate claims) and writes them as a brief; one background Agy call answers in the findings JSON
// (src/shared/data-analysis.ts, rules for Agy: .agents/workflows/jobsensei-data-analysis.md); `checkFindings` drops what
// breaks a rule; the user decides each finding. Accept and Edit write through answer filing's `writeRecordRow` (after a
// backup); Ask becomes a Profile question; Refuse is remembered. Nothing changes without a pick.
import { localDay } from "../src/shared/dates";
import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { z } from "zod";
import type { CandidateProfile, JobFolderSummary } from "../src/shared/schemas";
import { computeLearnings } from "../src/shared/learnings";
import { checkFindings, findingSchema, replySchema, type AnalysisView, type FixRow, type StoredFinding, findingKey } from "../src/shared/data-analysis";
import { createRecordFile, writeRecordRow } from "./answer-filing";
import { documentText, READABLE_EXTENSIONS } from "./document-text";
import { loadCanonicalResumeBaseline } from "./canonical-resume";
import { loadVocabulary } from "./job-search";
import { readJson, writeJsonAtomic } from "./persistence";
import { addQuestion } from "./profile-questions";
import type { AgyRunner } from "./question-agent";
import { workspaceFile } from "./workspace";

const RECORDS_DIR = "context/structured";
const WORKFLOW = ".agents/workflows/jobsensei-data-analysis.md";
export const ANALYSIS_DIR = ".sensei/analysis";
const BRIEF = `${ANALYSIS_DIR}/brief.json`;
const FINDINGS = `${ANALYSIS_DIR}/findings.json`;
const REFUSED = `${ANALYSIS_DIR}/refused.json`;
/** Career files already read into the brief once, by content hash: a changed file is read again (U145). */
const READ = `${ANALYSIS_DIR}/read.json`;
const NEW_FILE_FOLDERS = ["context/structured", "context/broad"];
const MAX_NEW_FILES = 6;
const MAX_NEW_FILE_CHARS = 12_000;

type RecordRowView = { id: string; year: string; project: string; claim: string; scope: string; line: string };
type RecordFile = { path: string; title: string; header: string; changed: string; rows: RecordRowView[]; text: string };

export type AnalysisBrief = {
  builtAt: string;
  demand: Array<{ term: string; postings: number; inEvidence: boolean }>;
  conflicts: Array<{ project: string; rows: Array<{ file: string; rowId: string; year: string }> }>;
  duplicates: Array<{ claim: string; rows: Array<{ file: string; rowId: string }> }>;
  files: Array<{ path: string; title: string; header: string; changed: string; rows: string[] }>;
  resume: { path: string; lines: string[] } | null;
  /** Career files not read yet (no evidence table): their text, and the record file their rows go into (U145). */
  newFiles: Array<{ path: string; recordFile: string; text: string }>;
};

type NewFile = AnalysisBrief["newFiles"][number] & { sha: string };
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "file";
/** Where a new file's rows go: `<name>-records.md` beside the other record files, never the file itself. */
export const recordFileFor = (path: string) => `${RECORDS_DIR}/${slug(basename(path, extname(path)).replace(/-records$/i, ""))}-records.md`;

async function readMarks(workspace: string): Promise<Record<string, string>> {
  const value = await readJson<Record<string, unknown>>(workspaceFile(workspace, READ));
  return Object.fromEntries(Object.entries(value ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

/**
 * Career files the brief hasn't read yet: anything in context/structured or context/broad the app can read that has no
 * evidence table (plain notes, an old resume as a PDF or Word file), newest first. Employer context (`company/`) only
 * describes companies, so it is left out. A file read before is skipped until its content changes.
 */
export async function readNewFiles(workspace: string, limit = MAX_NEW_FILES): Promise<NewFile[]> {
  const marks = await readMarks(workspace);
  const found: Array<{ path: string; full: string; mtime: number }> = [];
  const walk = async (relative: string, depth: number) => {
    for (const entry of await readdir(workspaceFile(workspace, relative), { withFileTypes: true }).catch(() => [])) {
      const path = `${relative}/${entry.name}`;
      if (entry.isDirectory()) { if (depth < 2 && entry.name !== "company" && !entry.name.startsWith(".")) await walk(path, depth + 1); continue; }
      if (!entry.isFile() || entry.name.startsWith(".") || /^readme\.md$/i.test(entry.name) || !READABLE_EXTENSIONS.includes(extname(entry.name).toLowerCase())) continue;
      const full = workspaceFile(workspace, path);
      found.push({ path, full, mtime: (await stat(full).catch(() => null))?.mtimeMs ?? 0 });
    }
  };
  for (const folder of NEW_FILE_FOLDERS) await walk(folder, 0);
  // A file a record file names as its source (`- source_path:`) has already been read into rows.
  const sourced = new Set((await readRecordFiles(workspace)).flatMap((file) => [...file.text.matchAll(/^-\s*source_path:\s*`?([^`\n]+?)`?\s*$/gim)].map((match) => match[1]!.trim())));
  const out: NewFile[] = [];
  for (const file of found.sort((a, b) => b.mtime - a.mtime || a.path.localeCompare(b.path))) {
    if (out.length >= limit) break;
    const content = await readFile(file.full).catch(() => null);
    if (!content) continue;
    const sha = createHash("sha256").update(content).digest("hex");
    if (marks[file.path] === sha || sourced.has(file.path)) continue;
    const text = (await documentText(file.path, content))?.trim();
    if (!text || /^\|\s*Evidence ID\s*\|/im.test(text)) continue;
    out.push({ path: file.path, recordFile: recordFileFor(file.path), text: text.slice(0, MAX_NEW_FILE_CHARS), sha });
  }
  return out;
}

const storedSchema = z.object({
  ranAt: z.string().nullable().default(null),
  findings: z.array(findingSchema.extend({ key: z.string(), status: z.enum(["open", "accepted", "asked", "refused"]) })).default([]),
  dropped: z.array(z.object({ id: z.string(), reason: z.string() })).default([]),
  error: z.string().nullable().default(null),
});
type Stored = z.infer<typeof storedSchema>;

const cells = (line: string) => line.split("|").slice(1, -1).map((cell) => cell.trim());
const normal = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

async function readRecordFiles(workspace: string): Promise<RecordFile[]> {
  const folder = workspaceFile(workspace, RECORDS_DIR);
  const out: RecordFile[] = [];
  for (const name of (await readdir(folder).catch(() => [] as string[])).filter((entry) => entry.endsWith(".md") && entry !== "README.md").sort()) {
    const full = join(folder, name);
    const text = await readFile(full, "utf8").catch(() => "");
    if (!/^\|\s*Evidence ID\s*\|/m.test(text)) continue;
    const rows = text.split("\n").filter((line) => /^\|\s*context:/.test(line)).map((line) => {
      const [id = "", year = "", project = "", claim = "", scope = ""] = cells(line);
      return { id, year, project, claim, scope, line };
    });
    out.push({
      path: `${RECORDS_DIR}/${name}`,
      title: /^#\s+(.+)$/m.exec(text)?.[1]?.trim() ?? name,
      header: text.split("\n").filter((line) => /^-\s+(years|source_role|projects):/.test(line)).join("\n"),
      changed: await stat(full).then((info) => localDay(info.mtime), () => ""),
      rows,
      text,
    });
  }
  return out;
}

async function resumeLines(workspace: string, profile: CandidateProfile | null): Promise<{ path: string; lines: string[] } | null> {
  const path = profile?.sources.baseResumePath;
  if (!path) return null;
  const baseline = await loadCanonicalResumeBaseline(workspace, path).catch(() => null);
  if (!baseline) return null;
  return { path, lines: [...baseline.employers.flatMap((employer) => [...employer.protectedLines, ...employer.originalBullets]), ...baseline.originalSkillsLines].map((line) => line.replace(/[*_`]/g, "").trim()).filter(Boolean) };
}

/** The facts the app finds itself, with no AI: what Agy judges and words fixes for. */
export async function buildBrief(workspace: string, input: { jobs: JobFolderSummary[]; profile: CandidateProfile | null; now?: Date }): Promise<{ brief: AnalysisBrief; files: RecordFile[]; newFiles: NewFile[] }> {
  const files = await readRecordFiles(workspace);
  const newFiles = await readNewFiles(workspace);
  const vocab = await loadVocabulary(workspace, input.profile).catch(() => ({ text: "" }));
  const known = (term: string) => new RegExp(`(?:^|[^a-z0-9])${term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z0-9])`).test(vocab.text.toLowerCase());
  const demand = computeLearnings(input.jobs).gapTerms.map((gap) => ({ term: gap.term, postings: gap.noInterview + gap.interviewed, inEvidence: known(gap.term) })).filter((gap) => gap.postings >= 2);

  const all = files.flatMap((file) => file.rows.map((row) => ({ file: file.path, row })));
  const byProject = new Map<string, typeof all>();
  for (const entry of all) if (entry.row.project) byProject.set(normal(entry.row.project), [...(byProject.get(normal(entry.row.project)) ?? []), entry]);
  const conflicts = [...byProject.values()]
    .filter((entries) => new Set(entries.map((entry) => entry.file)).size > 1 && new Set(entries.map((entry) => normal(entry.row.year))).size > 1)
    .map((entries) => ({ project: entries[0]!.row.project, rows: entries.map((entry) => ({ file: entry.file, rowId: entry.row.id, year: entry.row.year })) }));
  const byClaim = new Map<string, typeof all>();
  for (const entry of all) if (entry.row.claim.length > 20) byClaim.set(normal(entry.row.claim), [...(byClaim.get(normal(entry.row.claim)) ?? []), entry]);
  const duplicates = [...byClaim.values()].filter((entries) => entries.length > 1).map((entries) => ({ claim: entries[0]!.row.claim, rows: entries.map((entry) => ({ file: entry.file, rowId: entry.row.id })) }));

  const brief: AnalysisBrief = {
    builtAt: (input.now ?? new Date()).toISOString(),
    demand,
    conflicts,
    duplicates,
    files: files.map((file) => ({ path: file.path, title: file.title, header: file.header, changed: file.changed, rows: file.rows.map((row) => [row.id, row.year, row.project, row.claim, row.scope].join(" | ")) })),
    resume: await resumeLines(workspace, input.profile),
    newFiles: newFiles.map(({ path, recordFile, text }) => ({ path, recordFile, text })),
  };
  return { brief, files, newFiles };
}

export function buildAnalysisPrompt(brief: AnalysisBrief): string {
  return [
    `Follow ${WORKFLOW}. Read nothing else and run no commands; reply with JSON only.`,
    "",
    "Brief (built by the app from the candidate's own files):",
    JSON.stringify(brief, null, 1),
  ].join("\n");
}

async function readStored(workspace: string): Promise<Stored> {
  const parsed = storedSchema.safeParse(await readJson<unknown>(workspaceFile(workspace, FINDINGS)));
  return parsed.success ? parsed.data : storedSchema.parse({});
}
const saveStored = (workspace: string, stored: Stored) => writeJsonAtomic(workspaceFile(workspace, FINDINGS), stored);
async function readRefused(workspace: string): Promise<Set<string>> {
  const value = await readJson<{ keys?: unknown }>(workspaceFile(workspace, REFUSED));
  return new Set(Array.isArray(value?.keys) ? value.keys.filter((key): key is string => typeof key === "string") : []);
}

export async function readAnalysis(workspace: string, running = false): Promise<AnalysisView> {
  const stored = await readStored(workspace);
  return { ranAt: stored.ranAt, running, findings: stored.findings as StoredFinding[], dropped: stored.dropped, error: stored.error };
}

/** One analysis: brief, one Agy call, the checks, then the open findings are replaced by the new ones. */
export async function runAnalysis(workspace: string, runner: AgyRunner, input: { jobs: JobFolderSummary[]; profile: CandidateProfile | null; now?: Date }): Promise<AnalysisView> {
  const now = input.now ?? new Date();
  const { brief, files, newFiles } = await buildBrief(workspace, { ...input, now });
  await writeJsonAtomic(workspaceFile(workspace, BRIEF), brief);
  const previous = await readStored(workspace);
  try {
    const response = (await runner(buildAnalysisPrompt(brief), { conversationId: null })).response.replace(/^```(?:json)?\s*|\s*```$/g, "");
    const reply = replySchema.parse(JSON.parse(response));
    const texts: Record<string, string> = Object.fromEntries(files.map((file) => [file.path, file.text]));
    if (brief.resume) texts[brief.resume.path] = brief.resume.lines.join("\n");
    const records: Record<string, Map<string, string>> = Object.fromEntries(files.map((file) => [file.path, new Map(file.rows.map((row) => [row.id.toLowerCase(), row.line]))]));
    for (const file of newFiles) { texts[file.path] = file.text; records[file.recordFile] ??= new Map(); }
    const { kept, dropped } = checkFindings(reply.findings, { texts, records, refused: await readRefused(workspace), newFiles: Object.fromEntries(newFiles.map((file) => [file.path, file.recordFile])) });
    const stored: Stored = {
      ranAt: now.toISOString(),
      // Decided findings stay as history; open ones are replaced by this run's.
      findings: [...previous.findings.filter((finding) => finding.status !== "open"), ...kept.map((finding) => ({ ...finding, id: `${now.getTime().toString(36)}-${finding.id}`.slice(0, 40), key: findingKey(finding), status: "open" as const }))]
        .filter((finding, index, list) => finding.status !== "open" || !list.slice(0, index).some((other) => other.key === finding.key)),
      dropped,
      error: null,
    };
    await saveStored(workspace, stored);
    // The new files were read; they come back only when their content changes.
    if (newFiles.length) await writeJsonAtomic(workspaceFile(workspace, READ), { ...(await readMarks(workspace)), ...Object.fromEntries(newFiles.map((file) => [file.path, file.sha])) });
    return readAnalysis(workspace);
  } catch (error) {
    await saveStored(workspace, { ...previous, error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

export type Decision = "accept" | "edit" | "ask" | "refuse";

/** The user's pick for one finding. Returns the record file it changed, if any. */
export async function decideFinding(workspace: string, id: string, decision: Decision, edited: Partial<FixRow> | null = null, now = new Date()): Promise<{ changed: string | null }> {
  const stored = await readStored(workspace);
  const finding = stored.findings.find((candidate) => candidate.id === id && candidate.status === "open");
  if (!finding) throw new Error("That finding was already decided. Run the check again for a fresh list.");
  let changed: string | null = null;
  let status: StoredFinding["status"];
  if (decision === "refuse") {
    const refused = await readRefused(workspace);
    refused.add(finding.key);
    await writeJsonAtomic(workspaceFile(workspace, REFUSED), { keys: [...refused].sort() });
    status = "refused";
  } else if (decision === "ask" || finding.fix.action === "ask") {
    if (decision !== "ask") throw new Error("This finding asks you a question; answer it in About you.");
    await addQuestion(workspace, {
      id: `analysis:${finding.key}`, kind: "skill", subject: finding.subject, options: [],
      text: finding.fix.question ?? finding.issue, why: finding.issue,
    }, now);
    status = "asked";
  } else {
    const action = finding.fix.action as "update" | "add" | "remove";
    const row = { ...(finding.fix.row ?? { evidenceId: "", year: "", project: "", claim: "", scope: "", publicUse: "eligible" }), ...(decision === "edit" ? edited ?? {} : {}) };
    const source = finding.kind === "import" ? finding.basis[0]!.file : null;
    // A new file's first accepted row creates its record file, with the standard table (U145).
    if (source) await createRecordFile(workspace, finding.file, source);
    const evidenceId = action === "add" ? row.evidenceId || `context:${source ? slug(basename(source, extname(source))) : "analysis"}:${slug(finding.subject)}` : (finding.rowId ?? row.evidenceId);
    const locator = source ? `From ${basename(source)}` : `Data analysis, ${localDay(now)}`;
    // The candidate approved this row from their own file, so it is citable evidence whatever word Agy put in Public use.
    const publicUse = source ? "eligible" : row.publicUse;
    const written = await writeRecordRow(workspace, finding.file, action, { ...row, evidenceId, locator, publicUse }, now);
    if (!written) throw new Error("That row has changed since the check. Run the check again.");
    changed = finding.file;
    status = "accepted";
  }
  await saveStored(workspace, { ...stored, findings: stored.findings.map((candidate) => candidate.id === id ? { ...candidate, status } : candidate) });
  return { changed };
}
