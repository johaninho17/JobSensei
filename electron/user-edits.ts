// Which protected parts of a job's resume or letter (header, sections, jobs, education) the user changed themselves (#718).
// The finalizer composes both documents from the base resume, so a fresh draft never differs there. A later difference is
// the user's own only when the app's editor saved it, which is recorded here; anything else (Agy or another program
// writing the file) stays a failure of the check. The finalizer removes the record when it writes a new draft.
import { rm, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { canonicalResumeBaselineSchema, type CanonicalResumeBaseline } from "../src/shared/schemas";
import { canonicalCoverLetterDrifts, canonicalResumeDrifts, type CanonicalDrift } from "./canonical-resume";
import { assertInsideWorkspace } from "./layout";
import { readTextFile, writeJsonAtomic } from "./persistence";
import { jobLock, withWriteLock } from "./write-lock";

export const USER_EDITS_FILE = "user-edits.json";
const userEditsSchema = z.object({
  /** Each protected part as the user left it. The same part with other content is not theirs. */
  changes: z.array(z.object({ code: z.string(), field: z.string(), actual: z.string() })).default([]),
  /** Parts that already differed before a save of the user's, so a later save never takes them over. */
  notTheirs: z.array(z.string()).default([]),
});
export type UserEdits = z.infer<typeof userEditsSchema>;

export type EditedDocument = "resume" | "letter";
const part = (drift: { code: string; field: string }) => `${drift.code} ${drift.field}`;
const isLetterPart = (name: string) => name.includes(" coverLetter.");
const driftsOf = (document: EditedDocument, markdown: string, baseline: CanonicalResumeBaseline) => document === "resume" ? canonicalResumeDrifts(markdown, baseline) : canonicalCoverLetterDrifts(markdown, baseline);

export async function readUserEdits(statePath: string): Promise<UserEdits> {
  return readTextFile(join(statePath, USER_EDITS_FILE)).then((raw) => userEditsSchema.parse(JSON.parse(raw))).catch(() => ({ changes: [], notTheirs: [] }));
}

export async function clearUserEdits(statePath: string): Promise<void> {
  await rm(join(statePath, USER_EDITS_FILE), { force: true });
}

/** The parts that differ now because the user changed them. A document that can't be read is never their kept edit. */
export function userChangedParts(document: EditedDocument, markdown: string, baseline: CanonicalResumeBaseline, edits: UserEdits): Set<string> {
  return new Set(driftsOf(document, markdown, baseline)
    .filter((drift) => !drift.unreadable && edits.changes.some((change) => part(change) === part(drift) && change.actual === drift.actual))
    .map(part));
}
export const isUserChanged = (parts: Set<string>, drift: CanonicalDrift): boolean => parts.has(part(drift));

/** The record after the user saved `after` over `before`. */
export function withUserSave(edits: UserEdits, document: EditedDocument, before: string, after: string, baseline: CanonicalResumeBaseline): UserEdits {
  const known = (drift: CanonicalDrift) => edits.changes.some((change) => part(change) === part(drift) && change.actual === drift.actual);
  const ours = (name: string) => isLetterPart(name) === (document === "letter");
  const was = driftsOf(document, before, baseline);
  const now = driftsOf(document, after, baseline);
  // Back to the base resume's own parts: nothing that isn't the user's is left in them.
  const notTheirs = now.length ? [...new Set([...edits.notTheirs, ...was.filter((drift) => !known(drift)).map(part)])] : edits.notTheirs.filter((name) => !ours(name));
  // A document that couldn't be read before the save may have hidden a part that already differed.
  const hidden = was.some((drift) => drift.unreadable && !known(drift));
  const theirs = now.filter((drift) => known(drift) || (!hidden && !notTheirs.includes(part(drift)))).map(({ code, field, actual }) => ({ code, field, actual }));
  return { changes: [...edits.changes.filter((change) => !ours(part(change))), ...theirs], notTheirs };
}

/** Called before the app's editor saves a file, so the check never sees the new text without the record. */
export async function recordUserSave(workspacePath: string, relativePath: string, before: string, after: string): Promise<void> {
  const match = /^jobs\/([a-z0-9][a-z0-9-]*)\/(?:[^/]+_Resume|(cover_letter))\.md$/i.exec(relativePath);
  if (!match) return;
  const statePath = assertInsideWorkspace(workspacePath, join(resolve(workspacePath), "jobs", match[1]!, ".sensei"));
  if (!(await stat(statePath).catch(() => null))?.isDirectory()) return;
  await withWriteLock(jobLock(match[1]!), async () => {
    const snapshot = await readTextFile(join(statePath, "evidence_snapshot.json")).then((raw) => JSON.parse(raw) as { canonicalResume?: unknown }).catch(() => null);
    const baseline = canonicalResumeBaselineSchema.safeParse(snapshot?.canonicalResume);
    if (!baseline.success) return;
    const edits = await readUserEdits(statePath);
    const next = withUserSave(edits, match[2] ? "letter" : "resume", before, after, baseline.data);
    if (JSON.stringify(next) !== JSON.stringify(edits)) await writeJsonAtomic(join(statePath, USER_EDITS_FILE), next);
  });
}
