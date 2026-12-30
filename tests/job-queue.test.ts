import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readJobQueue, saveJobQueue } from "../electron/job-queue";
import { advanceQueue, afterQuotaHit, agyReadiness, canGoFirst, classifyAgyScreen, joinQueue, moveToFront, queuePlace, setQueuePaused, withJobBack, withoutJob, newQueueItem, nextAgyScreen, promptForItem, quotaHitOnRunning, RUN_STOPPED } from "../src/shared/job-queue";
import { isAgyQuotaNotice } from "../src/shared/agy-models";
import type { JobQueue, RunStatus } from "../src/shared/schemas";

const item = (id: string, status: JobQueue["items"][number]["status"] = "queued", sentAt: string | null = null) => ({ id, kind: "link" as const, url: `https://jobs.example.com/${id}`, label: null, note: null, manual: false, addedAt: "2026-10-25T10:00:00Z", status, sentAt, finishedAt: null, jobId: null, quotaRetried: false, reason: null });
const run = (at: string, state: RunStatus["state"]): RunStatus => ({ kind: "application", jobId: "northstar-analyst", roundId: null, label: "Northstar Labs", at, durationSeconds: 60, state, fitScore: 4, gate: null, issues: [] });

describe("job queue", () => {
  it("sends one link at a time and finishes it when its application run completes", () => {
    const now = Date.parse("2026-10-25T12:00:00Z");
    const start = advanceQueue({ autoRun: true, items: [item("job-aaaa"), item("job-bbbb")] }, null, now);
    expect(start.send?.id).toBe("job-aaaa");
    expect(start.queue.items.map((entry) => entry.status)).toEqual(["running", "queued"]);
    const waiting = advanceQueue(start.queue, run("2026-10-25T12:00:30Z", "running"), now + 60_000);
    expect(waiting.send).toBeNull();
    const finished = advanceQueue(waiting.queue, run("2026-10-25T12:01:30Z", "warnings"), now + 120_000);
    expect(finished.queue.items[0]).toMatchObject({ status: "done", jobId: "northstar-analyst" });
    expect(finished.send?.id).toBe("job-bbbb");
  });

  it("ignores runs from before the link was sent, pauses on timeout, and respects auto-run off", () => {
    const now = Date.parse("2026-10-25T12:00:00Z");
    const queue: JobQueue = { autoRun: true, items: [item("job-aaaa", "running", "2026-10-25T12:00:00Z"), item("job-bbbb")] };
    expect(advanceQueue(queue, run("2026-10-25T11:50:00Z", "passed"), now + 60_000).queue.items[0]!.status).toBe("running");
    const late = advanceQueue(queue, null, now + 13 * 60_000);
    expect(late.queue.items[0]!.status).toBe("needs_attention");
    expect(late.send?.id).toBe("job-bbbb");
    expect(advanceQueue({ autoRun: false, items: [item("job-cccc")] }, null, now).send).toBeNull();
  });

  it("saves only valid queues", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-queue-"));
    expect(await readJobQueue(root)).toEqual({ autoRun: true, items: [] });
    await saveJobQueue(root, { autoRun: false, items: [item("job-aaaa")] });
    expect((await readJobQueue(root)).items).toHaveLength(1);
    await expect(saveJobQueue(root, { items: [{ ...item("job-bbbb"), url: "javascript:alert(1)" }] })).rejects.toThrow();
  });

  it("waits for Agy: queued links stay queued until Agy is running, signed in, and idle", () => {
    const now = Date.parse("2026-10-25T12:00:00Z");
    const waiting = advanceQueue({ autoRun: true, items: [item("job-aaaa"), item("job-bbbb")] }, null, now, false);
    expect(waiting.send).toBeNull();
    expect(waiting.queue.items.map((entry) => entry.status)).toEqual(["queued", "queued"]);
    const base = { running: true, agy: true, startedAt: now - 60_000, lastOutputAt: now - 10_000, recentOutput: "Welcome to the Antigravity CLI. You are currently not signed in. Signing in...\n> \u001b[2mGemini 3.8 Flash · medium\u001b[0m" };
    expect(agyReadiness(base, now)).toBe(true);
    expect(agyReadiness({ ...base, running: false }, now)).toBe(false);
    expect(agyReadiness({ ...base, agy: false }, now)).toBe(false);
    expect(agyReadiness({ ...base, startedAt: now - 1000 }, now)).toBe(false);
    expect(agyReadiness({ ...base, lastOutputAt: now - 1000 }, now)).toBe(false);
    // Never signed in: the login menu, and no status line.
    expect(agyReadiness({ ...base, recentOutput: "Welcome to the Antigravity CLI. You are currently not signed in. Signing in... Select login method: > 1. Google OAuth 2. Use a Google Cloud project" }, now)).toBe(false);
    // Signed in but asked to trust the folder (captured order: the question, then the status line).
    expect(agyReadiness({ ...base, recentOutput: "You are currently not signed in. Signing in...Accessing workspace: /tmp/ws Do you trust the contents of this project? Antigravity CLI requires permission to read, edit, and execute files here. > Yes, I trust this folder No, exit ↑/↓ Navigate · enter ConfirmGemini 3.8 Flash · medium" }, now)).toBe(false);
    expect(agyReadiness({ ...base, recentOutput: "Waiting for authentication (timeout 60s)... Or, paste the authorization code here" }, now)).toBe(false);
    expect(advanceQueue(waiting.queue, null, now, true).send?.id).toBe("job-aaaa");
  });

  it("keeps the screen state when the status line scrolls out of the buffer", () => {
    const now = Date.parse("2026-10-25T12:00:00Z");
    expect(classifyAgyScreen("> ? for shortcutsGemini 4 Argon · medium")).toBe("ready");
    expect(classifyAgyScreen("┃ Verbosity is now medium by default ┃ esc to dismiss")).toBe("unknown");
    expect(classifyAgyScreen("Gemini 4 Argon · medium ⣯ Generating... ⚠ Individual quota reached. Please upgrade your subscription to increase your limits.")).toBe("blocked");
    // A sandbox-bypass approval waits for the user even with the status line drawn below it.
    expect(classifyAgyScreen("Confirm the command is safe to run outside of the sandbox with full network and disk access. Gemini 4 Argon · medium")).toBe("blocked");
    expect(classifyAgyScreen("Reason: outside workspace Allow access to this file? > 1. Yes, allow access esc to cancelGemini 4 Argon · medium")).toBe("blocked");
    // U207: Agy's first-run colour picker with an "auto ·" model status line read as ready, so the queue could type into it.
    expect(classifyAgyScreen("Welcome to Antigravity CLI!\nChoose your color scheme:\n> terminal\n[Next]   ↑/↓ Navigate · enter Confirm\n auto · Gemini Hydrogen · medium")).toBe("blocked");
    expect(classifyAgyScreen("> ? for shortcuts auto · Gemini Hydrogen · medium")).toBe("ready");
    // A resize redraws the status line in pieces after the picker's hint: still the open picker.
    expect(classifyAgyScreen("Choose your color scheme:\n> terminal\n[Next]   ↑/↓ Navigate · enter Confirm\nGemini Hydrogen · medium\nauto · \na\nuto · Hydrogen · medium")).toBe("blocked");
    expect(classifyAgyScreen("Welcome to the Antigravity CLI. You are currently not signed in.\nSelect login method:\n> 1. Continue with Google\n↑/↓ Navigate · enter Select")).toBe("blocked");
    // The main process remembers "ready" even though the recent output no longer contains the status line.
    expect(agyReadiness({ running: true, agy: true, startedAt: now - 60_000, lastOutputAt: now - 20_000, recentOutput: "(Google AI Pro)", screen: "ready" }, now)).toBe(true);
    expect(agyReadiness({ running: true, agy: true, startedAt: now - 60_000, lastOutputAt: now - 20_000, recentOutput: "(Google AI Pro)", screen: "blocked" }, now)).toBe(false);
  });
});

describe("pasted jobs in the queue", () => {
  const now = new Date("2026-10-26T10:00:00Z");
  const paste = (label: string, manual = true) => newQueueItem({ kind: "paste", label }, now, manual);

  it("never sends a second paste while the first is running", () => {
    const first = paste("Northstar Labs, Support Engineer");
    const second = paste("Northstar Labs, Solution Analyst");
    const start = advanceQueue({ autoRun: true, items: [first, second] }, null, now.getTime());
    expect(start.send?.id).toBe(first.id);
    expect(promptForItem(start.send!)).toContain(`paste ID ${first.id}`);
    const later = advanceQueue(start.queue, run("2026-10-26T10:01:00Z", "running"), now.getTime() + 90_000);
    expect(later.send).toBeNull();
    expect(later.queue.items[1]!.status).toBe("queued");
  });

  it("runs chat items while automatic running is paused, but not other queued links", () => {
    const fromChat = paste("Northstar Labs, Support Engineer");
    const paused = advanceQueue({ autoRun: false, items: [item("job-aaaa"), fromChat] }, null, now.getTime());
    expect(paused.send?.id).toBe(fromChat.id);
    expect(paused.queue.items[0]!.status).toBe("queued");
  });

  it("gives pastes IDs that jd:fetch --staged accepts and sends links as before", () => {
    expect(paste("x").id).toMatch(/^paste-[a-z0-9-]{4,40}$/);
    const link = newQueueItem({ kind: "link", url: "https://jobs.example.com/1" }, now);
    expect(promptForItem(link)).toBe("Evaluate this job and draft the application: https://jobs.example.com/1");
    const noted = newQueueItem({ kind: "paste", label: null, note: "focus on\nthe API work" }, now, true);
    expect(promptForItem(noted)).toBe(`Evaluate the job description I pasted (paste ID ${noted.id}) and draft the application. Note: focus on the API work`);
  });
});

describe("Agy first-run screens", () => {
  it("treats the theme picker and the terms consent as waiting for the user, even below a status line", async () => {
    const { classifyAgyScreen } = await import("../src/shared/job-queue");
    const status = "Gemini 4 Argon · medium";
    expect(classifyAgyScreen(`${status}\n  ↑/↓ Navigate · enter Confirm`)).toBe("blocked");
    expect(classifyAgyScreen(`${status}\nTerms of Service & Data Use\n> [x] Yes, I agree to help improve Antigravity CLI`)).toBe("blocked");
    expect(classifyAgyScreen(`Terms of Service & Data Use\n[Done]\n\n${status}`)).toBe("ready");
  });
});

describe("Agy's first-run screens", () => {
  it("never count as ready, so the queue doesn't type a job into them", async () => {
    const { classifyAgyScreen } = await import("../src/shared/job-queue");
    expect(classifyAgyScreen("Welcome to Antigravity CLI!\nChoose your color scheme:\n  > terminal\n    light\n[Next]\n  ↑/↓ Navigate · enter ConfirmGemini 4 Argon · medium")).toBe("blocked");
    expect(classifyAgyScreen("Terms of Service & Data Use\n  > [x] Yes, I agree\n[Previous]      [Done]\nToggle")).toBe("blocked");
    expect(classifyAgyScreen("> Type your message\nGemini 4 Argon · medium")).toBe("ready");
  });
});

describe("when a chat run ends", () => {
  const base = { running: true, agy: true, startedAt: 1_000, lastOutputAt: 100_000, recentOutput: "", screen: "ready" as const };
  it("stays running through a quiet stretch until Agy is idle on its ready screen", async () => {
    const { chatRunState } = await import("../src/shared/job-queue");
    const started = 100_000;
    // Just sent: never done in the first seconds, whatever the screen says.
    expect(chatRunState({ ...base, lastOutputAt: 90_000 }, started, started + 2_000)).toBe("running");
    // Output 3 s ago (a pause while Agy thinks): still running. This is the case the old 2.5 s timer got wrong.
    expect(chatRunState({ ...base, lastOutputAt: started + 20_000 }, started, started + 23_000)).toBe("running");
    // Waiting on an approval screen: still running.
    expect(chatRunState({ ...base, screen: "blocked", lastOutputAt: started + 20_000 }, started, started + 60_000)).toBe("running");
    // Idle on the ready screen: done.
    expect(chatRunState({ ...base, lastOutputAt: started + 20_000 }, started, started + 26_000)).toBe("done");
    expect(chatRunState({ ...base, running: false }, started, started + 26_000)).toBe("stopped");
    expect(chatRunState({ ...base, agy: false }, started, started + 26_000)).toBe("unknown");
  });
});

describe("quota on a queued run (#430)", () => {
  const sent = "2026-10-25T12:00:00Z";
  const queue: JobQueue = { autoRun: true, items: [item("job-aaaa", "running", sent), item("job-bbbb")] };

  it("reads Agy's quota notice, not a posting that mentions a sales quota", () => {
    expect(isAgyQuotaNotice("Third-party quota reached. Please switch to Gemini models or upgrade your plan. Resets in 156h29m")).toBe(true);
    expect(isAgyQuotaNotice("Account Executives who consistently exceed quota; quota reached in 3 of 4 quarters.")).toBe(false);
  });

  it("only counts a notice after the running job was sent", () => {
    expect(quotaHitOnRunning(queue, Date.parse(sent) - 1000)).toBeNull();
    expect(quotaHitOnRunning(queue, Date.parse(sent) + 1000)?.id).toBe("job-aaaa");
    expect(quotaHitOnRunning(queue, null)).toBeNull();
  });

  it("sends the job again once on the fallback, then waits for the quota (#735)", () => {
    const now = Date.parse(sent) + 60_000;
    const retried = afterQuotaHit(queue, true, now);
    expect(retried.items[0]).toMatchObject({ status: "queued", sentAt: null, quotaRetried: true });
    expect(retried.items[1]!.status).toBe("queued");
    const again = afterQuotaHit({ ...retried, items: retried.items.map((entry, index) => index === 0 ? { ...entry, status: "running" as const, sentAt: sent } : entry) }, true, now);
    expect(again).toMatchObject({ items: [{ status: "queued" }, { status: "queued" }], quotaWait: { known: false } });
    expect(afterQuotaHit(queue, false, now)).toMatchObject({ items: [{ status: "queued", sentAt: null }, {}], quotaWait: { known: false } });
  });
});

// U207: the screen state as output arrives, the way the terminal keeps it: Chat's banner and the queue both read it.
describe("Agy's screen state over a run", () => {
  const feed = (chunks: string[]) => {
    let tail = "";
    let screen: "ready" | "blocked" | "unknown" = "unknown";
    return chunks.map((chunk) => { tail = (tail + chunk).slice(-2000); screen = nextAgyScreen(screen, tail); return screen; });
  };

  it("goes blocked on an approval, stays blocked through partial redraws, and clears once Agy works and is back at its prompt", () => {
    expect(feed([
      "> ? for shortcuts Gemini 4 Argon · medium",
      "Reason: outside workspace Allow access to this file? > 1. Yes, allow access esc to cancel",
      "\u28ef",
      "1",
      `${"Reading the posting and the evidence snapshot. ".repeat(16)}Gemini 4 Argon · medium \u28ef Generating...`,
      "> ? for shortcuts Gemini 4 Argon · medium",
    ])).toEqual(["ready", "blocked", "blocked", "blocked", "ready", "ready"]);
  });

  it("clears an answered approval as soon as Agy's prompt comes back, even after little output", () => {
    expect(feed([
      "Allow access to this file? > 1. Yes, allow access esc to cancel Gemini 4 Argon · medium",
      "\n> ? for shortcuts Gemini 4 Argon · medium",
    ])).toEqual(["blocked", "ready"]);
  });

  it("clears an answered picker once Agy's prompt comes back", () => {
    expect(feed([
      "Choose your color scheme:\n> terminal\n[Next]   ↑/↓ Navigate · enter Confirm\nauto · Gemini Hydrogen · medium",
      "uto · Hydrogen · medium",
      "\n> ? for shortcuts auto · Gemini Hydrogen · medium",
    ])).toEqual(["blocked", "blocked", "ready"]);
  });
});

describe("a job waits in the line once, and says what holds it up (#595)", () => {
  const waiting = (id: string, jobId: string, status: JobQueue["items"][number]["status"] = "queued") => ({ ...item(id, status), jobId, label: `${jobId} label` });

  it("refuses a second press while the job waits or runs, and takes a stopped job back", () => {
    for (const status of ["queued", "running"] as const) {
      const queue: JobQueue = { autoRun: true, items: [waiting("job-aaaa", "northstar-analyst", status)] };
      expect(joinQueue(queue, waiting("job-bbbb", "northstar-analyst"))).toEqual({ queue, added: false, ahead: 0 });
    }
    const stopped: JobQueue = { autoRun: true, items: [waiting("job-aaaa", "northstar-analyst", "needs_attention"), waiting("job-cccc", "brightway-lead")] };
    const again = joinQueue(stopped, waiting("job-bbbb", "northstar-analyst"));
    expect(again).toMatchObject({ added: true, ahead: 1 });
    expect(again.queue.items.map((entry) => entry.id)).toEqual(["job-cccc", "job-bbbb"]);
    expect(advanceQueue(again.queue, null, Date.now()).send?.id).toBe("job-cccc");
  });

  it("keeps items without a job apart and drops the oldest finished ones past 50", () => {
    expect(joinQueue({ autoRun: true, items: [item("job-aaaa")] }, item("job-bbbb")).queue.items).toHaveLength(2);
    const full: JobQueue = { autoRun: true, items: [...Array(50)].map((_, index) => item(`job-${1000 + index}`, index < 2 ? "done" : "queued")) };
    const joined = joinQueue(full, item("job-new1")).queue.items;
    expect(joined).toHaveLength(50);
    expect(joined[0]!.id).toBe("job-1001");
  });

  it("a job that failed holds nobody up: the next one goes", () => {
    const queue: JobQueue = { autoRun: true, items: [waiting("job-aaaa", "northstar-analyst", "needs_attention"), waiting("job-bbbb", "brightway-lead")] };
    expect(advanceQueue(queue, null, Date.now()).send?.id).toBe("job-bbbb");
    expect(queuePlace(queue, "northstar-analyst")).toMatchObject({ state: "stopped" });
    expect(queuePlace(queue, "brightway-lead")).toMatchObject({ state: "waiting", text: "Waiting for Agy" });
  });

  it("a run that ended without a result needs attention at once, and one still marked running after its time holds nobody up", () => {
    const sent = "2026-10-25T12:00:00Z";
    const now = Date.parse(sent);
    const queue: JobQueue = { autoRun: true, items: [item("job-aaaa", "running", sent), item("job-bbbb")] };
    const ended = advanceQueue(queue, { ...run("2026-10-25T12:00:30Z", "failed"), issues: [{ severity: "error", code: RUN_STOPPED, message: "" }] }, now + 60_000);
    expect(ended.queue.items[0]!.status).toBe("needs_attention");
    expect(ended.send?.id).toBe("job-bbbb");
    const stillRunning = run("2026-10-25T12:00:30Z", "running");
    expect(advanceQueue(queue, stillRunning, now + 13 * 60_000).send?.id).toBe("job-bbbb");
    expect(advanceQueue(queue, stillRunning, now + 13 * 60_000, false).send).toBeNull();
    expect(advanceQueue({ autoRun: true, items: [item("job-bbbb")] }, stillRunning, now + 60_000).send).toBeNull();
  });

  it("pausing holds jobs sent by hand too, and one sent by hand after that still goes", () => {
    const paused = setQueuePaused({ autoRun: true, items: [{ ...waiting("job-aaaa", "northstar-analyst"), manual: true }] }, true);
    expect(advanceQueue(paused, null, Date.now()).send).toBeNull();
    const sent = joinQueue(paused, { ...waiting("job-bbbb", "brightway-lead"), manual: true });
    expect(advanceQueue(sent.queue, null, Date.now()).send?.id).toBe("job-bbbb");
  });

  it("Draft now goes before the waiting jobs, never before the one being drafted, and stands in the line once (#823)", () => {
    const queue: JobQueue = { autoRun: true, items: [waiting("job-aaaa", "northstar-analyst", "running"), waiting("job-bbbb", "brightway-lead"), waiting("job-cccc", "harbor-manager")] };
    const ids = (value: JobQueue) => value.items.map((entry) => entry.id);
    const sent = joinQueue(queue, waiting("job-dddd", "lakeside-writer"), true);
    expect([ids(sent.queue), sent.added, sent.ahead]).toEqual([["job-aaaa", "job-dddd", "job-bbbb", "job-cccc"], true, 1]);
    expect(sent.queue.items[0]).toBe(queue.items[0]);
    expect(joinQueue(sent.queue, waiting("job-eeee", "lakeside-writer"), true)).toMatchObject({ added: false });
    // A job already waiting moves; it is not added again.
    const moved = moveToFront(queue, "job-cccc");
    expect(ids(moved)).toEqual(["job-aaaa", "job-cccc", "job-bbbb"]);
    expect(moveToFront(queue, "job-aaaa")).toBe(queue);
    expect([canGoFirst(queue, "harbor-manager"), canGoFirst(moved, "harbor-manager"), canGoFirst(queue, "northstar-analyst"), canGoFirst(queue, "unknown")]).toEqual([true, false, false, false]);
  });

  it("a paused queue still sends the job asked for now, and only that one (#823)", () => {
    const paused = setQueuePaused({ autoRun: true, items: [waiting("job-aaaa", "northstar-analyst"), waiting("job-bbbb", "brightway-lead")] }, true);
    expect(canGoFirst(paused, "northstar-analyst")).toBe(true);
    const next = advanceQueue(moveToFront(paused, "job-bbbb"), null, Date.now());
    expect(next.send?.id).toBe("job-bbbb");
    const left = { ...next.queue, items: next.queue.items.filter((entry) => entry.id !== "job-bbbb") };
    expect(advanceQueue(left, null, Date.now()).send).toBeNull();
  });

  it("drops a trashed job from the line unless Agy is already on it", () => {
    const items = [waiting("job-aaaa", "northstar-analyst"), waiting("job-bbbb", "brightway-lead", "running")];
    expect(withoutJob({ autoRun: true, items }, "northstar-analyst").items.map((entry) => entry.id)).toEqual(["job-bbbb"]);
    expect(withoutJob({ autoRun: true, items }, "brightway-lead").items).toHaveLength(2);
  });
});

describe("a waiting job marked applied leaves the line (#678)", () => {
  it("Undo puts it back in its place, once", () => {
    const item = (id: string, jobId: string) => ({ ...newQueueItem({ kind: "paste", label: jobId }, new Date("2026-12-01T10:00:00Z")), id, jobId });
    const [first, second, third] = [item("paste-aaaa", "northstar-analyst"), item("paste-bbbb", "brightway-lead"), item("paste-cccc", "juniper-nurse")];
    const before = { autoRun: true, items: [first!, second!, third!] };
    const without = withoutJob(before, "brightway-lead");
    expect(without.items).toEqual([first, third]);
    expect(withJobBack(without, second!, before).items).toEqual([first, second, third]);
    // The ones behind it are done meanwhile: it goes last. Drafted by hand meanwhile: it isn't added twice.
    expect(withJobBack({ autoRun: true, items: [first!] }, second!, before).items).toEqual([first, second]);
    // Two jobs moved and undone oldest first keep their order.
    const later = { ...third!, addedAt: "2026-12-01T11:00:00.000Z" };
    expect(withJobBack({ autoRun: true, items: [later] }, first!, { autoRun: true, items: [first!] }).items).toEqual([first, later]);
    const again = { autoRun: true, items: [item("paste-dddd", "brightway-lead")] };
    expect(withJobBack(again, second!, before)).toBe(again);
  });
});
