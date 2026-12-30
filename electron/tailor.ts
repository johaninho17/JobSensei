// A resume and letter for a kind of job, without a posting (#836). The job type (src/shared/job-types.ts) is written as
// a posting and drafted by the one application pipeline, on a copy of the workspace inside `.sensei/`, so no job,
// status, or application count ever comes from it. The app then puts the resume's sections in the type's set order,
// takes the stand-in company out of the letter, and saves both in `ready-to-send/<type>/`.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ANY_COMPANY, JOB_TYPES, jobType, typePosting, type JobType, type JobTypeFormat } from "../src/shared/job-types";
import type { TailoredFile, TailoredSet } from "../src/shared/schemas";
import { markSpent, pickModel, recordUsage } from "./agy-usage";
import { recordHeadlessConversation } from "./agy-conversations";
import { readCandidateProfile } from "./candidate-profile";
import { draftTexts, prepareDraftCopy, runDraft, type Spawn } from "./draft-run";
import { namesTerm } from "./keyword-check";
import { freshnessState } from "./pdf-freshness";
import { writeJsonAtomic, writeTextAtomic } from "./persistence";
import { READY_DIR, readyPdfName } from "./ready-files";
import { assertInsideWorkspace } from "./workspace";

const RUN_COPY = ".sensei/tailor-run";
const RECORD = "tailored.json";
/** A save this close after the draft is the draft itself. */
const EDIT_SLACK_MS = 2_000;

type Part = "skills" | "experience" | "education";
const ORDER: Record<JobTypeFormat, Part[]> = {
  "skills-first": ["skills", "experience", "education"],
  "experience-first": ["experience", "skills", "education"],
  "credentials-first": ["education", "experience", "skills"],
};

/** A section heading: `## Experience`, or a bold line in capitals (`**PROFESSIONAL EXPERIENCE**`, `**SKILLS & Languages**`). */
function headingOf(line: string): string | null {
  const marked = /^#{1,2}\s+(.+?)\s*$/.exec(line)?.[1];
  if (marked) return marked.replace(/\*/g, "");
  const bold = /^\*\*([^*]+)\*\*\s*$/.exec(line)?.[1];
  return bold && /^[^a-z]{4,}/.test(bold) ? bold : null;
}
function partOf(heading: string): Part | null {
  if (/experience|employment|work history/i.test(heading)) return "experience";
  if (/skill|competenc|technolog|tools/i.test(heading)) return "skills";
  if (/education|certific|licen[sc]|credential/i.test(heading)) return "education";
  return null;
}

/**
 * The resume with its sections in the format's order. Every line is kept: the name, contact line and summary stay on
 * top, and a section of another kind (projects, volunteering) moves with the one it follows.
 */
export function inFormat(resume: string, format: JobTypeFormat): string {
  const head: string[] = [];
  const blocks: Array<{ part: Part; lines: string[] }> = [];
  for (const [index, line] of resume.replaceAll("\r\n", "\n").split("\n").entries()) {
    const part = index === 0 ? null : partOf(headingOf(line) ?? "");
    if (part) blocks.push({ part, lines: [line] });
    else (blocks.at(-1)?.lines ?? head).push(line);
  }
  const order = ORDER[format];
  const sorted = [...blocks].sort((one, other) => order.indexOf(one.part) - order.indexOf(other.part));
  return `${[head, ...sorted.map((block) => block.lines)].map((lines) => lines.join("\n").trim()).filter(Boolean).join("\n\n")}\n`;
}

/** The letter without the stand-in company: it is sent to whoever the person picks. */
export function generalLetter(letter: string): string {
  const name = ANY_COMPANY;
  return letter
    .replace(new RegExp(`^\\**${name}\\**[ \\t]*\\n+`, "gim"), "")
    .replace(new RegExp(`(Dear )(?:the )?${name}(?:['’]s)? (?=\\S)`, "gi"), "$1")
    .replace(new RegExp(`\\bat ${name}\\b(?!['’])`, "gi"), "on your team")
    .replace(new RegExp(`(^|[.!?]\\s+)${name}`, "gim"), "$1Your company")
    .replace(new RegExp(name, "g"), "your company");
}

const quotaBackText = (at: string | null | undefined) => `Agy is out of quota${at ? ` until ${new Date(at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}` : ""}. Try again then.`;
const folder = (typeId: string) => `${READY_DIR}/${typeId}`;
const modified = (path: string) => stat(path).then((info) => info.mtimeMs, () => null);

/** What was tailored before, newest first. */
export async function tailoredSets(workspace: string): Promise<TailoredSet[]> {
  const prefix = (await readCandidateProfile(workspace).catch(() => null))?.identity.artifactPrefix;
  const sets = await Promise.all(JOB_TYPES.map(async ({ id }): Promise<TailoredSet | null> => {
    const at = join(workspace, folder(id));
    const names = await readdir(at).catch(() => [] as string[]);
    const record = JSON.parse(await readFile(join(at, RECORD), "utf8").catch(() => "null")) as { madeAt?: string } | null;
    const { resume } = await draftTexts(at);
    if (!record?.madeAt || !resume) return null;
    const files: TailoredFile[] = [];
    let edited = false;
    for (const name of names.filter((entry) => entry.endsWith(".md")).sort((one) => (one === "cover_letter.md" ? 1 : -1))) {
      const kind = name === "cover_letter.md" ? "cover-letter" as const : "resume" as const;
      const source = `${folder(id)}/${name}`;
      const pdf = `${folder(id)}/${readyPdfName(source, kind, prefix)}`;
      const [sourceAt, pdfAt] = await Promise.all([modified(join(workspace, source)), modified(join(workspace, pdf))]);
      edited ||= (sourceAt ?? 0) > new Date(record.madeAt).getTime() + EDIT_SLACK_MS;
      files.push({ kind, source, pdf: pdfAt === null ? null : pdf, state: freshnessState(sourceAt ?? 0, pdfAt) });
    }
    // Read from the resume as it is now, so an edit counts at once.
    const { keywords } = jobType(id)!;
    return { typeId: id, madeAt: record.madeAt, files, edited, named: keywords.filter((term) => namesTerm(resume, term)), unnamed: keywords.filter((term) => !namesTerm(resume, term)) };
  }));
  return sets.filter((set) => set !== null).sort((one, other) => other.madeAt.localeCompare(one.madeAt));
}

/** Saves one draft as the type's documents. Returns false when the draft has no resume. */
export async function saveTailored(workspace: string, type: JobType, draftedJob: string, now = new Date()): Promise<boolean> {
  const { resume, letter } = await draftTexts(draftedJob);
  if (!resume) return false;
  const prefix = (await readCandidateProfile(workspace).catch(() => null))?.identity.artifactPrefix || "Candidate";
  const at = assertInsideWorkspace(workspace, join(workspace, folder(type.id)));
  await mkdir(at, { recursive: true });
  await writeTextAtomic(join(at, `${prefix}_${type.title.replace(/[^A-Za-z0-9]+/g, "_")}_Resume.md`), inFormat(resume, type.format));
  if (letter) await writeTextAtomic(join(at, "cover_letter.md"), generalLetter(letter));
  else await rm(join(at, "cover_letter.md"), { force: true });
  await writeJsonAtomic(join(at, RECORD), { version: 1, typeId: type.id, madeAt: now.toISOString() });
  return true;
}

/** Drafts one type and saves it; throws a sentence the person can read when it can't. */
export async function tailorTo(options: { workspace: string; typeId: string; agyPath: string; agyHome: string; signal?: AbortSignal; spawnFn?: Spawn }): Promise<void> {
  const { workspace, agyPath, agyHome, signal } = options;
  const type = jobType(options.typeId);
  if (!type) throw new Error("That job type isn't in the list.");
  const context = { workspace, agyPath, agyHome };
  const pick = await pickModel("application", context);
  if (pick.quota) throw new Error(quotaBackText(pick.quota.backAt));
  const copy = assertInsideWorkspace(workspace, join(workspace, RUN_COPY));
  try {
    const job = await prepareDraftCopy(workspace, type.id, copy);
    await writeFile(join(job, "original_jd.md"), typePosting(type), "utf8");
    await writeJsonAtomic(join(job, ".sensei", "job.json"), { id: type.id, company: ANY_COMPANY, title: type.title, createdAt: new Date().toISOString() });
    if (signal?.aborted) throw new Error("Stopped.");
    const start = (...args: Parameters<Spawn>) => {
      const child = (options.spawnFn ?? spawn)(...args) as ChildProcess;
      signal?.addEventListener("abort", () => child.kill(), { once: true });
      return child;
    };
    const run = await runDraft({ agyPath, agyHome, copy, jobId: type.id, model: pick.model, timeoutSeconds: 600, spawnFn: start as unknown as Spawn });
    const stopped = signal?.aborted === true;
    await recordUsage(workspace, { at: new Date().toISOString(), task: "application", model: pick.model, source: pick.source, status: stopped ? "stopped" : run.status, seconds: run.seconds, ...(run.usage ?? { inputTokens: null, outputTokens: null, thinkingTokens: null, totalTokens: null }) }).catch(() => undefined);
    if (run.conversationId) await recordHeadlessConversation(agyHome, run.conversationId).catch(() => undefined);
    if (stopped) throw new Error("Stopped.");
    if (run.status === "quota") { if (pick.model) markSpent(agyHome, pick.model); throw new Error(quotaBackText(null)); }
    if (!await saveTailored(workspace, type, job)) throw new Error(run.reply?.split("\n")[0]?.slice(0, 300) || run.error?.split("\n")[0] || "Agy finished without a resume. Try again.");
  } finally { await rm(copy, { recursive: true, force: true }); }
}
