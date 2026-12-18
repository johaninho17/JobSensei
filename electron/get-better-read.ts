// Reads the Get better list (U204) for every edition: letters, answers, interview prep, and What Agy Sees use it. The
// writes, and starting the list from older interview files, are in electron/get-better.ts (a feature module).
import { getBetterSchema, GET_BETTER_PATH, type GetBetter } from "../src/shared/get-better";
import { readJson } from "./persistence";
import { assertInsideWorkspace, workspaceFile } from "./workspace";

export async function readGetBetter(workspace: string): Promise<GetBetter | null> {
  const parsed = getBetterSchema.safeParse(await readJson<unknown>(assertInsideWorkspace(workspace, workspaceFile(workspace, GET_BETTER_PATH))).catch(() => null));
  return parsed.success ? parsed.data : null;
}

/** The list, started from the candidate's older interview files the first time it is read (no Agy call). */
export async function getBetter(workspace: string, now = new Date()): Promise<GetBetter> {
  const saved = await readGetBetter(workspace);
  if (saved) return saved;
  const { startGetBetter } = await import("./get-better.js");
  return startGetBetter(workspace, now);
}
