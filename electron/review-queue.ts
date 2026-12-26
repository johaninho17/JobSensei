// The recording review queue (U203): one review at a time, oldest first, never during a running draft. A path is
// claimed before the first await, so sweeps that arrive together (start, page load, folder watch) never review the
// same recording twice or two at once; a second run would overwrite the record of what the first one filed.
import { scanRecordings } from "./content-refresh";
import { correctRecordingDates } from "./recording-dates";
import { notYetReviewed, reviewDebrief } from "./debrief-review";
import type { AgyRunner } from "./headless-agy";
import { SHORT_RECORDING_WORDS } from "../src/shared/recordings";

export interface ReviewQueue {
  enqueue(path: string): void;
  state(path: string): "reviewing" | "queued" | "failed" | null;
  failedMessage(path: string): string | null;
}

export function createReviewQueue(options: {
  /** Reads one recording; throws when the review fails. */
  review: (path: string) => Promise<void>;
  /** True while a draft runs; the queue waits and looks again after `waitMs`. */
  draftRunning: () => Promise<boolean>;
  /** True while Agy has no quota for a review; the queue waits the same way (#750). */
  quotaSpent?: () => Promise<boolean>;
  /** The message a failed review shows, from its error. */
  failure: (error: unknown) => string;
  changed?: () => void;
  waitMs?: number;
}): ReviewQueue {
  const queue: string[] = [];
  const failed = new Map<string, string>();
  let reviewing: string | null = null;
  const changed = () => options.changed?.();
  const next = async (): Promise<void> => {
    if (reviewing || !queue.length) return;
    const path = queue.shift()!;
    reviewing = path;
    let waitForDraft = false;
    try {
      if (await options.draftRunning() || await options.quotaSpent?.()) { queue.unshift(path); waitForDraft = true; return; }
      changed();
      await options.review(path);
    } catch (error) {
      // The quota ended during the review: it waits for more rather than failing.
      if (await options.quotaSpent?.().catch(() => false)) { queue.unshift(path); waitForDraft = true; }
      else failed.set(path, options.failure(error));
    } finally {
      reviewing = null;
      changed();
      if (waitForDraft) setTimeout(() => void next(), options.waitMs ?? 60_000); else void next();
    }
  };
  return {
    enqueue(path) { if (reviewing !== path && !queue.includes(path)) { queue.push(path); failed.delete(path); changed(); void next(); } },
    state(path) { return reviewing === path ? "reviewing" : queue.includes(path) ? "queued" : failed.has(path) ? "failed" : null; },
    failedMessage(path) { return failed.get(path) ?? null; },
  };
}

/**
 * The recordings reader (U203): finds every recording with no review of the file as it is now, with no date limit,
 * and queues it. `electron/content-ipc.ts` calls `sweep` on start, on add, and on a change in `debrief/`; tests call
 * it with a fake Agy reply. Returns the workspace it swept, or null when none is open.
 */
export function createRecordingReader(options: {
  workspace: () => string | null;
  jobNames: () => Promise<Record<string, string>>;
  /** Agy for one review; throws when Agy isn't available. */
  runner: (workspace: string) => Promise<AgyRunner>;
  draftRunning: (workspace: string) => Promise<boolean>;
  quotaSpent?: (workspace: string) => Promise<boolean>;
  failure: (error: unknown) => string;
  changed?: () => void;
  waitMs?: number;
}): { queue: ReviewQueue; sweep: () => Promise<string | null> } {
  const queue = createReviewQueue({
    changed: options.changed,
    waitMs: options.waitMs,
    failure: options.failure,
    draftRunning: async () => { const workspace = options.workspace(); return workspace ? options.draftRunning(workspace) : true; },
    quotaSpent: async () => { const workspace = options.workspace(); return Boolean(workspace && await options.quotaSpent?.(workspace)); },
    review: async (path) => {
      const workspace = options.workspace();
      if (!workspace) throw new Error("No workspace is open.");
      await reviewDebrief(workspace, path, await options.jobNames(), await options.runner(workspace), new Date(), options.waitMs);
    },
  });
  // Older dates are put right once per start, before anything new is filed (#730), and never during a draft.
  const datesRight = new Set<string>();
  const correctDates = async (workspace: string): Promise<void> => {
    if (datesRight.has(workspace) || await options.draftRunning(workspace)) return;
    datesRight.add(workspace);
    try { if ((await correctRecordingDates(workspace)).changed.length) options.changed?.(); } catch (error) { console.error("Correcting recording dates failed:", error); }
  };
  const sweep = async (): Promise<string | null> => {
    const workspace = options.workspace();
    if (!workspace) return null;
    await correctDates(workspace);
    const recordings = await scanRecordings(workspace, Object.keys(await options.jobNames()));
    for (const path of await notYetReviewed(workspace, recordings, SHORT_RECORDING_WORDS)) if (queue.state(path) !== "failed") queue.enqueue(path);
    return workspace;
  };
  return { queue, sweep };
}
