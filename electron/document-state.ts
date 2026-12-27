// What the person did with a job's resume and letter, line by line (U229, #718): the document as they last saved it, the
// changed parts they kept, the lines they opened, and the lines they asked Agy to change. One file per job, so it
// survives closing the app. Lines kept as written stay in framing-choices.json, which the check reads.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { canonicalResumeBaselineSchema, type CanonicalResumeBaseline } from "../src/shared/schemas";
import type { NoteDocument } from "../src/shared/line-notes";
import { canonicalCoverLetterDrifts, canonicalResumeDrifts, type CanonicalDrift } from "./canonical-resume";
import { applyContactChanges, withContactChanges, type ContactChanges } from "./contact-details";
import { assertInsideWorkspace } from "./layout";
import { readTextFile, writeJsonAtomic } from "./persistence";
import { readContactChanges } from "./resume-additions";
import { jobLock, withWriteLock } from "./write-lock";

export const DOCUMENT_STATE_FILE = "document-state.json";
const agyAskSchema = z.object({
  id: z.string(),
  document: z.enum(["resume", "letter"]),
  /** The line's words when the person asked; once Agy changed it, the words it wrote. */
  line: z.string(),
  words: z.string(),
  state: z.enum(["waiting", "working", "changed", "same", "failed"]),
  reason: z.string().nullable().default(null),
  /** The line in the file before Agy changed it, marks included, so Undo puts back exactly that. */
  before: z.string().nullable().default(null),
  check: z.string().nullable().default(null),
});
export type StoredAsk = z.infer<typeof agyAskSchema>;
const documentStateSchema = z.object({
  /** The whole document as the app last saved it for the person, as a fingerprint. */
  saved: z.object({ resume: z.string().optional(), letter: z.string().optional() }).default({}),
  /** Protected parts the person changed and kept: a later change of the same part is asked about again. */
  keptParts: z.array(z.string()).default([]),
  opened: z.object({ runId: z.string().nullable(), lines: z.array(z.string()) }).default({ runId: null, lines: [] }),
  agy: z.array(agyAskSchema).default([]),
  /** Lines the person reworded, with the base document's line each one stood for: a big rewrite can't be matched by its words. */
  earlier: z.array(z.object({ document: z.enum(["resume", "letter"]), line: z.string(), before: z.string() })).default([]),
  /** Every line the person reworded on the job's page, also one Agy had added, which stood for no line of the base. */
  reworded: z.array(z.object({ document: z.enum(["resume", "letter"]), line: z.string() })).default([]),
  /** Agy's lines the person put an earlier line in place of, until the next draft: `line` stands there now, `rows` are Agy's in the file as they were, and `ask` is the request the choice settled. */
  replaced: z.array(z.object({ document: z.enum(["resume", "letter"]), runId: z.string().nullable(), line: z.string(), rows: z.array(z.string()), ask: agyAskSchema.nullable() })).default([]),
});
export type DocumentState = z.infer<typeof documentStateSchema>;

export const fingerprint = (text: string): string => createHash("sha256").update(text).digest("hex");
export const partKey = (drift: { code: string; field: string; actual: string }): string => fingerprint(`${drift.code}\n${drift.field}\n${drift.actual}`).slice(0, 24);

export function jobFolder(workspacePath: string, jobId: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(jobId)) throw new Error("The job ID is invalid.");
  return assertInsideWorkspace(workspacePath, join(resolve(workspacePath), "jobs", jobId));
}
const stateFile = (workspacePath: string, jobId: string) => join(jobFolder(workspacePath, jobId), ".sensei", DOCUMENT_STATE_FILE);

/** A missing or damaged file reads as empty: then nothing is claimed about what the person did. */
export async function readDocumentState(workspacePath: string, jobId: string): Promise<DocumentState> {
  const raw = await readFile(stateFile(workspacePath, jobId), "utf8").catch(() => null);
  let value: unknown = {};
  try { value = raw === null ? {} : JSON.parse(raw); } catch { /* damaged */ }
  const parsed = documentStateSchema.safeParse(value);
  return parsed.success ? parsed.data : documentStateSchema.parse({});
}

/** Changes the state inside a job lock the caller already holds. */
export async function changeStateLocked(workspacePath: string, jobId: string, change: (state: DocumentState) => void): Promise<DocumentState> {
  const state = await readDocumentState(workspacePath, jobId);
  change(state);
  await writeJsonAtomic(stateFile(workspacePath, jobId), state);
  return state;
}
export const changeDocumentState = (workspacePath: string, jobId: string, change: (state: DocumentState) => void): Promise<DocumentState> =>
  withWriteLock(jobLock(jobId), () => changeStateLocked(workspacePath, jobId, change));

/**
 * The parts of a document that a draft takes over from the base resume unchanged, where it differs from it. The contact
 * details changed since are allowed for (#705): a document corrected by hand is not "changed", and one that still shows
 * the old detail is OLD_CONTACT_DETAILS's to say.
 */
export function protectedDrifts(document: NoteDocument, markdown: string, baseline: CanonicalResumeBaseline, changes: ContactChanges): CanonicalDrift[] {
  const held = { ...baseline, headerLines: applyContactChanges(baseline.headerLines, changes, "compare").lines };
  const text = withContactChanges(markdown, changes, document, "compare");
  return document === "resume" ? canonicalResumeDrifts(text, held) : canonicalCoverLetterDrifts(text, held);
}

/**
 * After the app saved a document for the person: from now on its differences are their own (#718), as long as the text
 * before was a sound draft or their own last save. What another program changed in between is never taken over.
 */
export async function noteOwnSaveLocked(workspacePath: string, jobId: string, document: NoteDocument, before: string, after: string): Promise<void> {
  const state = await readDocumentState(workspacePath, jobId);
  if (state.saved[document] !== fingerprint(before)) {
    const raw = await readTextFile(join(jobFolder(workspacePath, jobId), ".sensei", "evidence_snapshot.json")).then((text) => JSON.parse(text) as { canonicalResume?: unknown }).catch(() => null);
    const baseline = canonicalResumeBaselineSchema.safeParse(raw?.canonicalResume);
    if (!baseline.success || protectedDrifts(document, before, baseline.data, await readContactChanges(workspacePath)).length) return;
  }
  await changeStateLocked(workspacePath, jobId, (next) => { next.saved[document] = fingerprint(after); });
}

/** The same for a file saved in the editor, by its workspace path. Other files are left alone. */
export async function noteOwnSave(workspacePath: string, relativePath: string, before: string, after: string): Promise<void> {
  const [, jobId, name] = /^jobs\/([a-z0-9][a-z0-9-]*)\/([^/]+\.md)$/i.exec(relativePath) ?? [];
  const document = !name ? null : /_Resume\.md$/i.test(name) ? "resume" as const : /(?:^|_)cover_?letter\.md$/i.test(name) ? "letter" as const : null;
  if (!jobId || !document || before === after) return;
  await withWriteLock(jobLock(jobId), () => noteOwnSaveLocked(workspacePath, jobId, document, before, after));
}
