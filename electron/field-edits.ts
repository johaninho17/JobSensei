// Reads and saves the user's text for lines Agy left empty (#309). src/shared/field-edits.ts owns the shape and keys.
import { jobLock, withWriteLock } from "./write-lock";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { FIELD_EDITS_FILE, NO_FIELD_EDITS, applyFieldEdit, fieldEditsSchema, type FieldEdits } from "../src/shared/field-edits";
import { assertInsideWorkspace } from "./layout";
import { writeJsonAtomic } from "./persistence";

function jobPath(workspacePath: string, jobId: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(jobId)) throw new Error("The job ID is invalid.");
  return assertInsideWorkspace(workspacePath, join(resolve(workspacePath), "jobs", jobId));
}

export async function readFieldEdits(workspacePath: string, jobId: string): Promise<FieldEdits> {
  const raw = await readFile(join(jobPath(workspacePath, jobId), FIELD_EDITS_FILE), "utf8").catch(() => null);
  if (!raw) return NO_FIELD_EDITS;
  try { return fieldEditsSchema.safeParse(JSON.parse(raw)).data ?? NO_FIELD_EDITS; } catch { return NO_FIELD_EDITS; }
}

/** Saves one line; a blank text goes back to what Agy wrote. Returns all the job's edits. */
export async function saveFieldEdit(workspacePath: string, jobId: string, key: string, text: string | null): Promise<FieldEdits> {
  return withWriteLock(jobLock(jobId), async () => {
    const next = applyFieldEdit(await readFieldEdits(workspacePath, jobId), key, text);
    await writeJsonAtomic(join(jobPath(workspacePath, jobId), FIELD_EDITS_FILE), next);
    return next;
  });
}
