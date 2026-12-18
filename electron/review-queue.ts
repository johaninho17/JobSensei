// The recording review queue (U203): one review at a time, oldest first, never during a running draft. A path is
// claimed before the first await, so sweeps that arrive together (start, page load, folder watch) never review the
// same recording twice or two at once; a second run would overwrite the record of what the first one filed.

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
      if (await options.draftRunning()) { queue.unshift(path); waitForDraft = true; return; }
      changed();
      await options.review(path);
    } catch (error) {
      failed.set(path, options.failure(error));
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
