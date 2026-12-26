/** Where a recording's review is kept: `.sensei/debrief-reviews/`, named after the recording (`electron/debrief-review.ts` writes and reads them). */
import { readdir, rm } from "node:fs/promises";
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

/** The content a recording's review was made from, and the kind it found; null when there is none. */
export async function debriefReviewStamp(workspace: string, path: string): Promise<{ hash: string; kind: "interview" | "notes" | "assistant-log" | "not-interview" } | null> {
  const review = await readJson<{ hash?: unknown; kind?: unknown }>(reviewFile(workspace, path)).catch(() => null);
  const kind = (["interview", "notes", "assistant-log", "not-interview"] as const).find((value) => value === review?.kind);
  return kind && typeof review?.hash === "string" ? { hash: review.hash, kind } : null;
}

/** Reviews whose recording isn't in `paths` any more, by the content they were made from: a renamed file finds its own (#730). */
export async function orphanReviews(workspace: string, paths: string[]): Promise<Map<string, string>> {
  const named = new Set(paths.map(reviewName));
  const out = new Map<string, string>();
  for (const name of await readdir(workspaceFile(workspace, DEBRIEF_REVIEWS_DIR)).catch(() => [] as string[])) {
    if (!name.endsWith(".json") || named.has(name)) continue;
    const review = await readJson<{ hash?: unknown; path?: unknown }>(workspaceFile(workspace, `${DEBRIEF_REVIEWS_DIR}/${name}`)).catch(() => null);
    if (typeof review?.hash === "string" && typeof review.path === "string" && reviewName(review.path) === name) out.set(review.hash, review.path);
  }
  return out;
}
