// The job queue's runner: one step every few seconds sends the next job when Agy is free, moves a stopped one to the
// fallback model, and waits when no model has quota (#735). App.tsx gives it the queue, Agy and what to tell the user;
// the rules themselves are in src/shared/job-queue.ts.
import { advanceQueue, afterQuotaHit, agyReadiness, endQuotaWait, promptForItem, quotaHitOnRunning, quotaWaitOver, quotaWaitText, waitForQuota } from "../shared/job-queue";
import type { JobQueue, JobQueueItem, RunStatus, SenseiApi } from "../shared/schemas";

export type QueueRunnerParts = {
  queue: () => JobQueue;
  save: (queue: JobQueue) => Promise<void>;
  latestRun: () => RunStatus | null;
  terminal: Pick<SenseiApi["terminal"], "status" | "write"> & Partial<Pick<SenseiApi["terminal"], "quotaHit" | "useTask">>;
  onReady: (ready: boolean) => void;
  notify: (title: string, body: string) => void;
  /** Try now was pressed and there is still no quota. */
  stillNoQuota: () => void;
  /** The job has unsaved text on screen, so Agy must not write its documents now. */
  beingEdited: (jobId: string | null) => boolean;
  /** Something that must be ready before the first draft (the base letter); false holds the queue for now. */
  prepared: () => Promise<boolean>;
  /** The last job of the line ended; true when the queue moves on somewhere else and this step is over. */
  lineEnded: (queue: JobQueue) => Promise<boolean>;
  /** Just before a job is typed into Agy. */
  beforeSend: () => Promise<void>;
  onSent: (text: string, item: JobQueueItem) => void;
};

const labelOf = (item: JobQueueItem) => item.label ?? item.url ?? "Queued job";
const isRunning = (queue: JobQueue) => queue.items.some((item) => item.status === "running");

/** One step at a time: a slow one (Agy reading its quota) is never joined by a second that would send the job twice. */
export function createQueueRunner(current: () => QueueRunnerParts): () => Promise<void> {
  let stepping = false;
  /** Agy was restarted once to clear its quota notice; not again until a job was sent. */
  let noticeCleared = false;
  let asked = false;

  async function step(): Promise<void> {
    const parts = current();
    const state = await parts.terminal.status().catch(() => null);
    let ready = state ? agyReadiness(state, Date.now()) : false;
    parts.onReady(ready);

    // Agy's quota ran out on the running job (#430): rest that pool and send the job once more on the fallback; with
    // none left it waits (#735).
    const stopped = quotaHitOnRunning(parts.queue(), state?.quotaAt);
    if (stopped) {
      const hit = await parts.terminal.quotaHit?.("application").catch(() => null);
      const now = parts.queue();
      if (!now.items.some((item) => item.id === stopped.id && item.status === "running")) return;
      const next = afterQuotaHit(now, Boolean(hit?.switched), Date.now(), hit?.quota?.backAt ?? null);
      noticeCleared = false;
      await parts.save(next);
      if (next.quotaWait) parts.notify("Agy is out of quota", waitingBody(next, stopped));
      else parts.notify("Agy's quota ran out; trying again", `${labelOf(stopped)} on ${hit?.model ?? "the fallback model"}`);
      return;
    }

    if (quotaWaitOver(parts.queue(), Date.now())) {
      asked = parts.queue().quotaWait?.asked === true;
      await parts.save(endQuotaWait(parts.queue()));
    }

    // Only for a job that would go now (a paused or stopped line asks Agy nothing): is there quota, and is the panel on
    // the Applications model (#110)? A restart means Agy is not ready yet, so the job goes on a later step.
    const startedRunning = isRunning(parts.queue());
    const next = startedRunning ? null : advanceQueue(parts.queue(), parts.latestRun(), Date.now()).send;
    // Agy keeps its quota notice on screen, which reads as "not ready", so that screen is cleared by a restart.
    const clearNotice = !ready && Boolean(state?.running && state.agy && state.quotaAt) && !noticeCleared;
    if (next && (ready || clearNotice)) {
      if (parts.beingEdited(next.jobId)) return;
      const tried = asked;
      const use = await parts.terminal.useTask?.("application", { asked: tried, clearNotice }).catch(() => null);
      asked = false;
      if (use?.quota) {
        const waiting = waitForQuota(parts.queue(), use.quota.backAt, Date.now());
        await parts.save(waiting);
        if (tried) parts.stillNoQuota();
        else if (!next.quotaWaited) parts.notify("Agy is out of quota", waitingBody(waiting, next));
        return;
      }
      if (use?.switched) { noticeCleared = clearNotice; return; }
      if (!ready || !(await parts.prepared())) return;
      // The steps above take seconds: Agy may have been given something else meanwhile.
      const after = await parts.terminal.status().catch(() => null);
      ready = after ? agyReadiness(after, Date.now()) : false;
    }

    // Read after every wait above, so a pause, a removed job or an edit made meanwhile counts.
    const before = parts.queue();
    const latest = parts.latestRun();
    // A job that ends and the next one that starts are two steps, so each start is checked above.
    const { queue, send } = advanceQueue(before, latest, Date.now(), ready && next !== null && !isRunning(before));
    if (send && parts.beingEdited(send.jobId)) return;
    for (const item of queue.items) {
      const was = before.items.find((candidate) => candidate.id === item.id)?.status;
      if (was === "running" && item.status === "done") parts.notify("Application drafted", latest?.label ?? item.label ?? item.url ?? "");
      if (was === "running" && item.status === "needs_attention") parts.notify("A queued job needs attention", item.label ?? item.url ?? "");
    }
    if (isRunning(before) && !queue.items.some((item) => item.status === "queued" || item.status === "running")) {
      if (await parts.lineEnded(queue)) return;
      parts.notify("Job queue finished", `${queue.items.filter((item) => item.status === "done").length} drafted, ${queue.items.filter((item) => item.status === "needs_attention").length} need attention`);
    }
    if (JSON.stringify(queue) !== JSON.stringify(parts.queue())) await parts.save(queue);
    if (!send) return;
    noticeCleared = false;
    await parts.beforeSend();
    const text = promptForItem(send);
    await parts.terminal.write(`${text}\r`);
    parts.onSent(text, send);
  }

  return async () => {
    if (stepping) return;
    stepping = true;
    try { await step(); } finally { stepping = false; }
  };
}

const waitingBody = (queue: JobQueue, item: JobQueueItem) => `${labelOf(item)}: ${(quotaWaitText(queue) ?? "waiting for Agy").replace(/^W/, "w")}`;
