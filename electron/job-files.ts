import { stat } from "node:fs/promises";
import { READABLE_EXTENSIONS } from "./document-text";
import { copyFilesInto, type ImportResult } from "./context-import";
import { workspaceFile } from "./workspace";

const JOB_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
/** Where files the user adds to a job go (#548): shown under the job's Files tab, "Other". */
export const jobFilesFolder = (jobId: string) => `jobs/${jobId}/files`;

/** Copies files the user picked or dropped into a job's files folder; same rules as career files (copies only, 20 MB, no duplicates). */
export async function addJobFiles(workspacePath: string, jobId: unknown, sources: string[]): Promise<ImportResult> {
  if (typeof jobId !== "string" || !JOB_ID.test(jobId)) throw new Error("The job ID is invalid.");
  const folder = await stat(workspaceFile(workspacePath, `jobs/${jobId}`)).catch(() => null);
  if (!folder?.isDirectory()) throw new Error("That job no longer exists.");
  return copyFilesInto(workspacePath, jobFilesFolder(jobId), sources, READABLE_EXTENSIONS);
}
