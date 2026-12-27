// Adds interview recordings, debrief notes, and practice-interview transcripts from inside the app (Interviews → Your
// content), so nobody has to make folders by hand. The recording scan (electron/content-refresh.ts) then lists them as new.
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";
import { copyFilesInto, type ImportResult } from "./context-import";
import { documentText } from "./document-text";
import { linkRecordings, matchJob } from "./content-refresh";
import { writeTextAtomic } from "./persistence";
import { workspaceFile } from "./workspace";
import { RECORDING_TEXT, isRoundName, jobAtCompany, recordingFolder, recordingName, stageOf, type RecordingKind } from "../src/shared/recordings";
import { readdir } from "node:fs/promises";
import { localDay } from "../src/shared/dates";

/** Transcripts and notes: text, documents, and subtitle files. */
export const RECORDING_EXTENSIONS = [".md", ".txt", ".pdf", ".docx", ".rtf", ".json", ".csv", ".vtt", ".srt"];

export async function importRecordings(workspacePath: string, sources: string[], kind: RecordingKind, jobId: string | null): Promise<ImportResult> {
  const prefix = await namePrefix(workspacePath, jobId);
  const copied = await copyFilesInto(workspacePath, recordingFolder(kind, jobId), sources, RECORDING_EXTENSIONS, (name) => recordingName(name, kind, prefix, stageOf(name)));
  const result = await asText(workspacePath, copied);
  if (kind === "interview") await saveLinks(workspacePath, result.added, jobId);
  return result;
}

/**
 * The job the user picked is kept, so the link holds whatever the name says. With none picked, a name that seems to say
 * a job (more than `<company>-<round>`, #244) only suggests it (#730).
 */
async function saveLinks(workspacePath: string, added: string[], jobId: string | null): Promise<void> {
  if (jobId) return linkRecordings(workspacePath, added, jobId);
  const ids = await readdir(workspaceFile(workspacePath, "jobs")).catch(() => [] as string[]);
  const guessed = added.filter((path) => { const job = matchJob(path, ids); const name = basename(path); return job && !isRoundName(name.startsWith(`${job}-`) ? `x-${name.slice(job.length + 1)}` : name); });
  if (guessed.length) await linkRecordings(workspacePath, guessed, null);
  // A choice made for an earlier file of the same name isn't this one's.
  await linkRecordings(workspacePath, added.filter((path) => !guessed.includes(path)), undefined);
}

/**
 * A recording added as a document (PDF, Word, RTF, JSON, CSV) is saved as Markdown text (#338), read by the one document
 * reader, so the list, the review, and Learn all read words, never a file's bytes. The user's original is not touched;
 * only the copy is converted. A document with no text in it (a scanned PDF) is not kept, and says why.
 */
async function asText(workspacePath: string, copied: ImportResult): Promise<ImportResult> {
  const result: ImportResult = { added: [], skipped: [...copied.skipped] };
  for (const path of copied.added) {
    if (RECORDING_TEXT.test(path)) { result.added.push(path); continue; }
    const full = workspaceFile(workspacePath, path);
    const text = (await documentText(path, await readFile(full)))?.replace(/\r\n/g, "\n").trim();
    await rm(full, { force: true });
    if (!text || text.split(/\s+/).length < 5) { result.skipped.push({ name: basename(path), reason: "no text in it to read (a scanned PDF needs a text version)" }); continue; }
    const stem = path.slice(0, path.length - extname(path).length);
    let target = `${stem}.md`;
    for (let n = 2; await stat(workspaceFile(workspacePath, target)).catch(() => null); n += 1) target = `${stem}-${n}.md`;
    await writeTextAtomic(workspaceFile(workspacePath, target), `${text}\n`);
    result.added.push(target);
  }
  return result;
}

/** The start of a recording's name (#244): the company, or the job ID when the company has more than one job. */
async function namePrefix(workspacePath: string, jobId: string | null): Promise<string | null> {
  if (!jobId || !/^[a-z0-9][a-z0-9-]*$/.test(jobId)) return null;
  const company = jobId.split("-")[0]!;
  const jobs = await readdir(workspaceFile(workspacePath, "jobs")).catch(() => [] as string[]);
  return jobs.filter((id) => jobAtCompany(id, company)).length > 1 ? jobId : company;
}

/**
 * Pasted notes or a transcript (#213): saved as a Markdown recording in the same folder a file would go to, so the
 * recording scan lists it as new. A job is optional; without one it is still interview content and evidence.
 */
export async function importRecordingText(workspacePath: string, text: string, kind: RecordingKind, jobId: string | null, now = new Date(), stage: string | null = null): Promise<ImportResult> {
  const body = text.replace(/\r\n/g, "\n").trim();
  if (!body) throw new Error("Paste the notes or transcript first.");
  if (body.length < 20) throw new Error("These notes are too short to learn from. Add a sentence or two about how it went.");
  if (body.length > 400_000) throw new Error("That's too long to paste; add it as a file instead.");
  const day = localDay(now);
  const folder = recordingFolder(kind, jobId);
  const prefix = await namePrefix(workspacePath, jobId);
  // A debrief added from a round page (#268) is named for its round: `<company>-<stage>-notes-<date>`.
  const round = stage ? `${stage.toLowerCase().replace(/^\d+-/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-` : "";
  const base = kind === "practice" ? `mock-notes-${day}` : `${prefix ? `${prefix}-` : ""}${round || "interview-"}notes-${day}`;
  let name = `${base}.md`;
  for (let n = 2; await stat(workspaceFile(workspacePath, `${folder}/${name}`)).catch(() => null); n += 1) name = `${base}-${n}.md`;
  const path = workspaceFile(workspacePath, `${folder}/${name}`);
  await mkdir(dirname(path), { recursive: true });
  await writeTextAtomic(path, `# ${kind === "practice" ? "Practice interview" : "Interview"} notes, ${day}\n\n${body}\n`);
  if (kind === "interview") await saveLinks(workspacePath, [`${folder}/${name}`], jobId);
  // Workspace-relative, like a file import's, so Undo can remove it (#349).
  return { added: [`${folder}/${name}`], skipped: [] };
}
