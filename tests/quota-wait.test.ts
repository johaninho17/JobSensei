// #735: without quota the queued job waits, says when Agy is back, and goes on by itself once.
import { mkdtemp, writeFile, chmod, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetSpent, markSpent, pickModel, readQuota, reportedSpent, resetUsageState } from "../electron/agy-usage";
import { readJobQueue, saveJobQueue } from "../electron/job-queue";
import { addedToast } from "../src/renderer/AddJobPanel";
import { JobQueueBox } from "../src/renderer/JobQueueBox";
import { createQueueRunner } from "../src/renderer/queue-runner";
import { TASK_DEFAULTS, chooseModel, quotaBackAt, type QuotaLimit } from "../src/shared/agy-models";
import { clockTime } from "../src/shared/dates";
import { QUOTA_RECHECK_MS, newQueueItem, queuePlace, quotaWaitText, setQueuePaused, tryQuotaNow, waitForQuota, withoutJob } from "../src/shared/job-queue";
import { jobQueueSchema, type JobQueue, type RunStatus } from "../src/shared/schemas";

const START = new Date(2026, 0, 8, 12, 0).getTime();
const HOUR = 3_600_000;
const at = (hours: number) => new Date(START + hours * HOUR).toISOString();
const limit = (pool: QuotaLimit["pool"], window: QuotaLimit["window"], remaining: number, resetsAt: string | null): QuotaLimit => ({ pool, window, remaining, resetsAt });
const job = (name: string) => ({ ...newQueueItem({ kind: "paste", label: `Northstar Labs, ${name}` }, new Date(START), false, () => name.length / 40), jobId: `northstar-${name.toLowerCase()}` });

/** The app's queue with a stand-in Agy: quota that comes back at a time, a screen, and a log of what it was sent. */
function app(items: JobQueue["items"], saved?: JobQueue) {
  const box = { queue: jobQueueSchema.parse(saved ?? { items }) as JobQueue };
  const agy = { sent: [] as string[], looks: 0, backAt: null as string | null, tellsTime: true, hitOnSend: false, quotaAt: null as number | null, restarts: 0, latest: null as RunStatus | null, editing: null as string | null, slow: 0, running: true };
  const told: string[] = [];
  const spent = () => agy.backAt !== null && Date.now() < Date.parse(agy.backAt);
  const quota = () => ({ backAt: agy.tellsTime ? agy.backAt : null });
  const step = createQueueRunner(() => ({
    queue: () => box.queue,
    save: async (next) => { box.queue = jobQueueSchema.parse(JSON.parse(JSON.stringify(next))); },
    latestRun: () => agy.latest,
    terminal: {
      status: async () => ({ running: agy.running, agy: true, startedAt: START - HOUR, lastOutputAt: null, recentOutput: "", quotaAt: agy.quotaAt, screen: agy.quotaAt ? "blocked" as const : "ready" as const }),
      quotaHit: async () => ({ switched: false, model: null, note: null, quota: quota() }),
      useTask: async (_task, queued) => {
        agy.looks += 1;
        if (agy.slow) await new Promise((resolve) => setTimeout(resolve, agy.slow));
        if (spent()) return { switched: false, model: null, note: null, quota: quota() };
        if (queued?.clearNotice) { agy.quotaAt = null; agy.restarts += 1; return { switched: true, model: null, note: null }; }
        return { switched: false, model: null, note: null };
      },
      write: async (text) => { agy.sent.push(text); agy.quotaAt = agy.hitOnSend ? Date.now() + 1000 : null; },
    },
    onReady: () => undefined,
    notify: (title) => { told.push(title); },
    stillNoQuota: () => { told.push("still none"); },
    beingEdited: (jobId) => jobId !== null && jobId === agy.editing,
    prepared: async () => true,
    lineEnded: async () => false,
    beforeSend: async () => undefined,
    onSent: () => undefined,
  }));
  const timer = setInterval(() => void step(), 5000);
  return { box, agy, told, pass: (ms: number) => vi.advanceTimersByTimeAsync(ms), close: () => clearInterval(timer) };
}

describe("a queued job waits for Agy's quota (#735)", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(START); });
  afterEach(() => { vi.useRealTimers(); });

  it("with quota gone before the start it waits with the time, then goes once by itself", async () => {
    const { box, agy, told, pass } = app([job("Analyst")]);
    agy.backAt = at(3);
    await pass(10_000);
    expect(agy.sent).toEqual([]);
    expect(box.queue.items[0]!.status).toBe("queued");
    expect(quotaWaitText(box.queue)).toBe(`Waiting for Agy until ${clockTime(at(3))}`);
    await pass(2.9 * HOUR);
    expect(agy.looks).toBe(1);
    await pass(HOUR);
    expect(agy.sent).toHaveLength(1);
    expect(box.queue.quotaWait).toBeNull();
    expect(told[0]).toBe("Agy is out of quota");
  });

  it("with quota gone in the middle of a draft it waits, and Agy's notice is cleared before the job goes again", async () => {
    const { box, agy, pass } = app([job("Analyst"), job("Engineer")]);
    agy.hitOnSend = true;
    await pass(5000);
    agy.backAt = at(2);
    await pass(10_000);
    expect(agy.sent).toHaveLength(1);
    expect(box.queue.items.map((item) => item.status)).toEqual(["queued", "queued"]);
    agy.hitOnSend = false;
    await pass(2 * HOUR + 60_000);
    expect(agy.restarts).toBe(1);
    expect(agy.sent).toHaveLength(2);
    expect(agy.sent[1]).toBe(agy.sent[0]);
  });

  it("keeps the wait over a restart, also when the time passed while the app was closed", async () => {
    const folder = await vi.waitFor(() => mkdtemp(join(tmpdir(), "sensei-wait-")));
    await saveJobQueue(folder, waitForQuota({ autoRun: true, items: [job("Analyst")] }, at(3), START));
    const early = app([], await readJobQueue(folder));
    early.agy.backAt = at(3);
    await early.pass(HOUR);
    expect([early.agy.looks, early.agy.sent.length]).toEqual([0, 0]);
    early.close();
    vi.setSystemTime(START + 30 * HOUR);
    const late = app([], await readJobQueue(folder));
    await late.pass(60_000);
    expect(late.agy.sent).toHaveLength(1);
  });

  it("without a known time looks again every 15 minutes, no more", async () => {
    const { box, agy, pass } = app([job("Analyst")]);
    Object.assign(agy, { backAt: at(10), tellsTime: false });
    await pass(2 * HOUR);
    expect(quotaWaitText(box.queue)).toBe("Waiting until Agy has quota again");
    expect(agy.looks).toBeGreaterThan(6);
    expect(agy.looks).toBeLessThanOrEqual(2 * HOUR / QUOTA_RECHECK_MS + 1);
    expect(agy.sent).toEqual([]);
  });

  it("waits again when the quota is still spent at its time, never in a quick loop, with one message", async () => {
    const { box, agy, told, pass } = app([job("Analyst")]);
    agy.backAt = at(1);
    await pass(5000);
    agy.backAt = new Date(START + HOUR + 60_000).toISOString();
    await pass(HOUR + 35_000);
    expect(Date.parse(box.queue.quotaWait!.until) - Date.now()).toBeGreaterThan(QUOTA_RECHECK_MS - 20_000);
    expect([agy.looks, told.length]).toEqual([2, 1]);
    await pass(QUOTA_RECHECK_MS + 40_000);
    expect(agy.sent).toHaveLength(1);
  });

  it("Try now looks at once: it starts the job, or says there is still none and keeps the time", async () => {
    const { box, agy, told, pass } = app([job("Analyst")]);
    agy.backAt = at(3);
    await pass(5000);
    box.queue = tryQuotaNow(box.queue);
    await pass(5000);
    expect(told.at(-1)).toBe("still none");
    expect(box.queue.quotaWait).toMatchObject({ until: at(3), known: true });
    agy.backAt = null;
    box.queue = tryQuotaNow(box.queue);
    await pass(5000);
    expect(agy.sent).toHaveLength(1);
  });

  it("a paused queue stays paused when the time comes, and Agy is not asked anything", async () => {
    const { box, agy, pass } = app([job("Analyst")]);
    agy.backAt = at(1);
    await pass(5000);
    box.queue = setQueuePaused(box.queue, true);
    expect(quotaWaitText(box.queue)).toBeNull();
    await pass(5 * HOUR);
    expect([agy.sent.length, agy.looks]).toEqual([0, 1]);
    box.queue = setQueuePaused(box.queue, false);
    await pass(10_000);
    expect(agy.sent).toHaveLength(1);
  });

  it("never sends a job twice when reading the quota takes longer than a step", async () => {
    const { agy, pass } = app([job("Analyst")]);
    agy.slow = 12_000;
    await pass(60_000);
    expect(agy.sent).toHaveLength(1);
  });

  it("never starts a job removed or paused while the quota was read", async () => {
    for (const change of [(queue: JobQueue) => withoutJob(queue, "northstar-analyst"), (queue: JobQueue) => setQueuePaused(queue, true)]) {
      const { box, agy, pass, close } = app([job("Analyst")]);
      agy.slow = 4000;
      await pass(6000);
      box.queue = change(box.queue);
      await pass(60_000);
      expect(agy.sent).toEqual([]);
      close();
    }
  });

  it("holds a job while its documents are being edited", async () => {
    const { agy, pass } = app([job("Analyst")]);
    agy.editing = "northstar-analyst";
    await pass(HOUR);
    expect(agy.sent).toEqual([]);
    agy.editing = null;
    await pass(5000);
    expect(agy.sent).toHaveLength(1);
  });

  it("handles sleep, a clock set back, and a reset time in the past", async () => {
    const asleep = app([job("Analyst")]);
    asleep.agy.backAt = at(3);
    await asleep.pass(5000);
    vi.setSystemTime(START + 9 * HOUR);
    await asleep.pass(5000);
    expect(asleep.agy.sent).toHaveLength(1);
    asleep.close();

    vi.setSystemTime(START);
    const back = app([job("Analyst")]);
    back.agy.backAt = at(3);
    await back.pass(5000);
    back.agy.backAt = null;
    vi.setSystemTime(START - 48 * HOUR);
    await back.pass(5000);
    expect(back.agy.sent).toHaveLength(1);
    back.close();

    expect(waitForQuota({ autoRun: true, items: [job("Analyst")] }, at(-1), START).quotaWait).toEqual({ since: at(0), until: new Date(START + QUOTA_RECHECK_MS).toISOString(), known: false });
  });

  it("loads queues saved before this, and a damaged wait never loses the queue", () => {
    const { quotaWait: _wait, ...old } = jobQueueSchema.parse({ autoRun: false, items: [job("Analyst")] });
    expect(jobQueueSchema.parse(old)).toMatchObject({ autoRun: false, items: [{ status: "queued" }] });
    expect(jobQueueSchema.parse({ ...old, quotaWait: "soon" })).toMatchObject({ items: [{ status: "queued" }], quotaWait: null });
  });

  it("says it in one line with Try now, on the job's page and after Add job", () => {
    const queue = waitForQuota({ autoRun: true, items: [job("Analyst")] }, at(3), START);
    const line = `Waiting for Agy until ${clockTime(at(3))}`;
    const html = renderToStaticMarkup(createElement(JobQueueBox, { open: false, focus: false, onClose: () => undefined, queue, jobs: [], agyReady: false, onOpenAgy: () => undefined, onSave: () => undefined, onQueueJob: async () => 0, onOpenJob: () => undefined }));
    expect(html).toContain(line);
    expect(html).toContain("Try now");
    expect(html).not.toContain("signed in");
    expect(queuePlace(queue, "northstar-analyst")).toMatchObject({ state: "waiting", text: `${line}.` });
    expect(addedToast(1, 0, "queued", true, [], false, line)).toBe(`Job saved to Jobs. ${line}.`);
  });
});

describe("when Agy's quota is back (#735)", () => {
  beforeEach(() => resetUsageState());

  it("waits for the weekly reset when the week is spent, not the five-hour one", () => {
    const limits = [limit("gemini", "weekly", 0, at(90)), limit("gemini", "five-hour", 0, at(2))];
    expect(quotaBackAt(limits, ["gemini"], START)).toBe(at(90));
    // Only the spent window counts, and the pool that is back first.
    expect(quotaBackAt([limit("gemini", "weekly", 60, at(90)), limit("gemini", "five-hour", 1, at(2))], ["gemini"], START)).toBe(at(2));
    expect(quotaBackAt([...limits, limit("claude-gpt", "weekly", 0, at(30))], ["gemini", "claude-gpt"], START)).toBe(at(30));
    // One pool without a time may be back sooner, and a time already past says nothing.
    expect(quotaBackAt(limits, ["gemini", "claude-gpt"], START)).toBeNull();
    expect(quotaBackAt([limit("gemini", "five-hour", 0, at(-1))], ["gemini"], START)).toBeNull();
  });

  it("rests a pool a run reported spent until its spent week resets", async () => {
    const usage = `Gemini\tWeekly Limit Remaining\t0%\t${at(90)}\nGemini\tFive Hour Limit Remaining\t40%\t${at(2)}\n`;
    await readQuota("agy", null, { now: START, run: async () => usage });
    markSpent(null, TASK_DEFAULTS.application.model, START);
    expect(reportedSpent(null)).toEqual({ gemini: at(90) });
    // The reading is kept when the next one fails, without the windows that reset since.
    expect(await readQuota("agy", null, { now: START + HOUR, run: async () => "" })).toHaveLength(2);
    expect((await readQuota("agy", null, { now: START + 3 * HOUR, run: async () => "" })).map((entry) => entry.window)).toEqual(["weekly"]);
    forgetSpent(null);
    expect(reportedSpent(null)).toEqual({});
  });

  it("waits only when no model on the account has quota", () => {
    const both = new Set(["gemini", "claude-gpt"] as const);
    expect(chooseModel("application", {}, { spent: both }).noQuota?.pools.sort()).toEqual(["claude-gpt", "gemini"]);
    expect(chooseModel("application", {}, { available: new Set(["some-other-model"]), spent: both }).noQuota).toBeUndefined();
    // The user's own pick shares the fallback's pool: the default still has quota.
    expect(chooseModel("application", { application: "claude-opus-5-5-high" }, { spent: new Set(["claude-gpt"] as const) })).toMatchObject({ model: TASK_DEFAULTS.application.model, source: "fallback" });
  });

  it("reads it from a stand-in Agy with both pools spent", async () => {
    if (process.platform === "win32") return;
    const dir = await mkdtemp(join(tmpdir(), "sensei-quota-"));
    const agy = join(dir, "agy");
    const reset = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
    const [week, soon] = [reset(50), reset(2)];
    await mkdir(join(dir, ".sensei"));
    await writeFile(agy, `#!/bin/sh\nif [ "$1" = usage ]; then printf 'Gemini\\tWeekly Limit Remaining\\t2%%\\t${week}\\nGemini\\tFive Hour Limit Remaining\\t0%%\\t${soon}\\nClaude and GPT\\tWeekly Limit Remaining\\t0%%\\t${reset(99)}\\n'; fi\n`);
    await chmod(agy, 0o755);
    expect(await pickModel("application", { workspace: dir, agyPath: agy, agyHome: dir })).toMatchObject({ model: null, quota: { backAt: week } });
  });
});
