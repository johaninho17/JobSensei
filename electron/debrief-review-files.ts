/** Where a recording's review is kept: `.sensei/debrief-reviews/`, named after the recording (`electron/debrief-review.ts` writes and reads them). */
import { rm } from "node:fs/promises";
import { readJson, writeJsonAtomic } from "./persistence";
import { workspaceFile } from "./layout";

export const DEBRIEF_REVIEWS_DIR = ".sensei/debrief-reviews";
export const reviewName = (path: string) => `${path.replace(/^debrief\//, "").replace(/[\\/]/g, "__")}.json`;
const reviewFile = (workspace: string, path: string) => workspaceFile(workspace, `${DEBRIEF_REVIEWS_DIR}/${reviewName(path)}`);

/** A renamed recording keeps its review (#656). One already at the new name stays. */
export async function moveDebriefReview(workspace: string, from: string, to: string): Promise<void> {
  const review = await readJson<Record<string, unknown>>(reviewFile(workspace, from)).catch(() => null);
  if (!review || await readJson(reviewFile(workspace, to)).catch(() => null)) return;
  await writeJsonAtomic(reviewFile(workspace, to), { ...review, path: to });
  await rm(reviewFile(workspace, from), { force: true });
}

export async function hasDebriefReview(workspace: string, path: string): Promise<boolean> {
  return Boolean(await readJson(reviewFile(workspace, path)).catch(() => null));
}
