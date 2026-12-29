import { QUOTA_WAIT, SIGN_IN_WAIT } from "./agy-waits";
import { clockTime } from "./dates";
import type { JobQueue, JobQueueItem, RunStatus } from "./schemas";

/** Minutes a sent link may run without a finished application before it needs attention. */
export const QUEUE_TIMEOUT_MINUTES = 12;

/** The issue code of a run that ended without a result. */
export const RUN_STOPPED = "RUN_STOPPED";

/** The one line Agy gets for a pasted JD; Agy loads it with `sensei jd:fetch --staged <paste-id>`. */
export function pastedJdPrompt(pasteId: string, label: string | null = null, note: string | null = null): string {
  const oneLine = (value: string, max: number) => value.replace(/[\r\n]+/g, " ").slice(0, max);
  const what = label ? `: ${oneLine(label, 120)}` : "";
  return `Evaluate the job description I pasted (paste ID ${pasteId}${what}) and draft the application${note ? `. Note: ${oneLine(note, 200)}` : ""}`;
}

export function queuePrompt(url: string): string {
  return `Evaluate this job and draft the application: ${url}`;
}

/** What Agy is sent for a queue item. */
export function promptForItem(item: JobQueueItem): string {
  return item.kind === "paste" ? pastedJdPrompt(item.id, item.label, item.note) : queuePrompt(item.url ?? "");
}

/** A new queue item; paste IDs start with "paste-" so `jd:fetch --staged` accepts them. */
export function newQueueItem(input: { kind: "link"; url: string } | { kind: "paste"; label: string | null; note?: string | null }, now: Date, manual = false, random = Math.random): JobQueueItem {
  const suffix = `${now.getTime().toString(36)}-${random().toString(36).slice(2, 6)}`;
  return {
    id: input.kind === "paste" ? `paste-${suffix}` : `job-${suffix}`,
    kind: input.kind,
    url: input.kind === "link" ? input.url : null,
    label: input.kind === "paste" ? input.label : null,
    note: input.kind === "paste" ? input.note?.trim().slice(0, 200) || null : null,
    manual,
    addedAt: now.toISOString(),
    status: "queued",
    sentAt: null,
    finishedAt: null,
    jobId: null,
    quotaRetried: false,
    reason: null,
  };
}

/**
 * One step of the queue: finish or time out the running item, then decide whether to send the next one.
 * Pure, so the rules are tested without Agy. `send` is the item to send now, if any.
 */
export function advanceQueue(queue: JobQueue, latest: RunStatus | null, now: number, agyReady = true): { queue: JobQueue; send: JobQueueItem | null } {
  const items = queue.items.map((item) => ({ ...item }));
  const running = items.find((item) => item.status === "running");
  if (running?.sentAt) {
    const sentAt = Date.parse(running.sentAt);
    if (latest?.kind === "application" && Date.parse(latest.at) >= sentAt && latest.state !== "running") {
      const stopped = latest.issues.some((issue) => issue.code === RUN_STOPPED);
      Object.assign(running, { status: stopped ? "needs_attention" : "done", finishedAt: new Date(now).toISOString(), jobId: latest.jobId });
    } else if (now - sentAt > QUEUE_TIMEOUT_MINUTES * 60_000) {
      Object.assign(running, { status: "needs_attention", finishedAt: new Date(now).toISOString() });
    }
  }
  // A run the queue gave up on may still read as running; with Agy idle at its prompt it holds nobody up.
  const givenUp = latest !== null && items.some((item) => item.status === "needs_attention" && item.sentAt && Date.parse(latest.at) >= Date.parse(item.sentAt));
  const busy = items.some((item) => item.status === "running") || (latest?.state === "running" && !givenUp);
  // A job that failed waits for the user by itself; the jobs behind it go on.
  // Items wait (and keep queueing) until Agy is running, signed in, and idle; one runs at a time.
  // Items sent from the chat run even while automatic running is paused. Without quota none is sent (#735).
  const next = agyReady && !busy && !queue.quotaWait ? items.find((item) => item.status === "queued" && (queue.autoRun || item.manual)) ?? null : null;
  if (next) Object.assign(next, { status: "running", sentAt: new Date(now).toISOString() });
  return { queue: { ...queue, items }, send: next };
}

/** The queue's item for a job, while the job is still in the line (#595): waiting, running, or stopped. */
export function queueItemFor(queue: JobQueue, jobId: string | null | undefined): JobQueueItem | null {
  return jobId ? queue.items.find((item) => item.jobId === jobId && item.status !== "done") ?? null : null;
}

/**
 * Adds an item, keeping each job in the line once (#595): `added` is false when the job already waits or runs. A job that
 * failed goes back in as the new item. The queue holds 50
 * items, so the oldest finished ones make room. `first` puts it before every waiting job, behind the one being drafted (#823).
 */
export function joinQueue(queue: JobQueue, item: JobQueueItem, first = false): { queue: JobQueue; added: boolean; ahead: number } {
  const existing = queueItemFor(queue, item.jobId);
  if (existing && existing.status !== "needs_attention") return { queue, added: false, ahead: 0 };
  const items = queue.items.filter((candidate) => candidate !== existing);
  const ahead = items.filter((candidate) => candidate.status === "queued" || candidate.status === "running").length;
  const dropped = new Set(items.filter((candidate) => candidate.status === "done").slice(0, Math.max(0, items.length + 1 - 50)));
  const joined = { ...queue, items: [...items.filter((candidate) => !dropped.has(candidate)), item] };
  return first ? { queue: moveToFront(joined, item.id), added: true, ahead: items.filter((candidate) => candidate.status === "running").length } : { queue: joined, added: true, ahead };
}

/**
 * "Draft now" on a waiting job (#823): it goes before the other waiting jobs and counts as asked for, so a paused queue
 * still sends it. The job being drafted is never interrupted.
 */
export function moveToFront(queue: JobQueue, itemId: string): JobQueue {
  const item = queue.items.find((candidate) => candidate.id === itemId && candidate.status === "queued");
  if (!item) return queue;
  const rest = queue.items.filter((candidate) => candidate !== item);
  const at = rest.findIndex((candidate) => candidate.status === "queued");
  const moved = { ...item, manual: true };
  return { ...queue, items: at < 0 ? [...rest, moved] : [...rest.slice(0, at), moved, ...rest.slice(at)] };
}

/** Whether "Draft now" would change anything for a waiting job: others wait before it, or the queue is paused. */
export function canGoFirst(queue: JobQueue, jobId: string | null | undefined): boolean {
  const item = queueItemFor(queue, jobId);
  return item?.status === "queued" && (queue.items.find((candidate) => candidate.status === "queued") !== item || (!queue.autoRun && !item.manual));
}

/** Pausing holds every waiting job, the ones sent by hand too; one sent by hand after that still goes (it was asked for). */
export function setQueuePaused(queue: JobQueue, paused: boolean): JobQueue {
  return { ...queue, autoRun: !paused, items: paused ? queue.items.map((item) => item.status === "queued" ? { ...item, manual: false } : item) : queue.items };
}

/** The queue without a job that was moved to the Trash, so Agy never drafts it back. A run already under way ends by itself. */
export function withoutJob(queue: JobQueue, jobId: string): JobQueue {
  return { ...queue, items: queue.items.filter((item) => item.jobId !== jobId || item.status === "running") };
}

/** Puts a job's item back where it was, for the Undo of a move that took it out (#678); nothing if the job is in the line again. */
export function withJobBack(queue: JobQueue, item: JobQueueItem, before: JobQueue): JobQueue {
  if (queueItemFor(queue, item.jobId)) return queue;
  const behind = new Set(before.items.slice(before.items.indexOf(item) + 1).map((candidate) => candidate.id));
  const next = queue.items.findIndex((candidate) => behind.has(candidate.id));
  // None of them left: before the first that joined later, so two moves undone in any order keep the line's order.
  const at = next >= 0 ? next : queue.items.findIndex((candidate) => candidate.status === "queued" && candidate.addedAt > item.addedAt);
  return { ...queue, items: at < 0 ? [...queue.items, item] : [...queue.items.slice(0, at), item, ...queue.items.slice(at)] };
}

/** What a waiting job's row in the Jobs table says in place of its date (#827); null when it is not in the line. */
export function queueWord(queue: JobQueue, jobId: string): "Drafting" | "Waiting for Agy" | null {
  const status = queueItemFor(queue, jobId)?.status;
  return status === "running" ? "Drafting" : status === "queued" ? "Waiting for Agy" : null;
}

export type QueuePlace = { state: "waiting" | "running" | "stopped"; text: string; /** What the link to the queue says. */ link: string };

/** What a job's page says while the job is in the line, or null when it is not (#595). */
export function queuePlace(queue: JobQueue, jobId: string, /** Agy is not signed in, so nothing starts yet. */ needsSignIn = false): QueuePlace | null {
  const item = queueItemFor(queue, jobId);
  if (!item) return null;
  if (item.status === "running") return { state: "running", text: "Agy is drafting this job", link: "See the queue" };
  if (item.status === "needs_attention") return { state: "stopped", text: item.reason ?? "The last draft didn't finish", link: "See the queue" };
  if (!queue.autoRun && !item.manual) return { state: "waiting", text: "Waiting: the queue is paused.", link: "Start the queue" };
  if (needsSignIn) return { state: "waiting", text: SIGN_IN_WAIT, link: "See the queue" };
  const quota = quotaWaitText(queue);
  if (quota) return { state: "waiting", text: `${quota}.`, link: "See the queue" };
  const ahead = queue.items.slice(0, queue.items.indexOf(item)).filter((candidate) => candidate.status === "queued" || candidate.status === "running").length;
  return { state: "waiting", text: ahead ? `Waiting for Agy, ${ahead} ahead` : "Waiting for Agy", link: "See the queue" };
}

/** Whether Agy reported a used-up quota after the running item was sent (#430). */
export function quotaHitOnRunning(queue: JobQueue, quotaAt: number | null | undefined): JobQueueItem | null {
  const running = queue.items.find((item) => item.status === "running");
  return running?.sentAt && quotaAt && quotaAt >= Date.parse(running.sentAt) ? running : null;
}

/**
 * Agy's quota ran out on the running item (#430): send it again once when the panel moved to a fallback model,
 * otherwise it waits for the quota (#735). Never left "running" with Agy idle.
 */
export function afterQuotaHit(queue: JobQueue, onFallback: boolean, now: number, backAt: string | null = null): JobQueue {
  const running = queue.items.find((item) => item.status === "running");
  if (!running) return queue;
  if (!onFallback || running.quotaRetried) return waitForQuota(queue, backAt, now);
  return { ...queue, items: queue.items.map((item) => item === running ? { ...item, status: "queued" as const, sentAt: null, quotaRetried: true } : item) };
}

/** Without a known time the app looks again this often; a job that waited before never waits shorter than this. */
export const QUOTA_RECHECK_MS = 15 * 60_000;
/** Agy's quota is read this long after its reset, so clocks a few seconds apart don't cost another wait. */
const QUOTA_GRACE_MS = 30_000;

/** No model has quota left (#735): the running item goes back in the line, and nothing is sent until Agy is back. */
export function waitForQuota(queue: JobQueue, backAt: string | null, now: number): JobQueue {
  const back = backAt ? Date.parse(backAt) : Number.NaN;
  const known = back > now;
  const again = queue.items.some((item) => item.quotaWaited);
  const soonest = known && !again ? 0 : now + QUOTA_RECHECK_MS;
  return {
    ...queue,
    items: queue.items.map((item) => item.status === "running" ? { ...item, status: "queued" as const, sentAt: null, quotaRetried: false } : item),
    quotaWait: { since: new Date(now).toISOString(), until: new Date(Math.max(known ? back : 0, soonest)).toISOString(), known },
  };
}

/** Whether to look at the quota again now: the time came, the user asked, or the computer's clock was set back. */
export function quotaWaitOver(queue: JobQueue, now: number): boolean {
  const wait = queue.quotaWait;
  if (!wait) return false;
  return wait.asked === true || !(now < Date.parse(wait.until) + (wait.known ? QUOTA_GRACE_MS : 0)) || now < Date.parse(wait.since);
}

/** The wait is over: the line may move again. Its items are marked, so quota that is still spent never makes a quick loop. */
export function endQuotaWait(queue: JobQueue): JobQueue {
  const asked = queue.quotaWait?.asked;
  return { ...queue, quotaWait: null, items: asked ? queue.items : queue.items.map((item) => item.status === "queued" ? { ...item, quotaWaited: true } : item) };
}

/** Try now: the app looks at the quota at once and starts the job if there is some. */
export function tryQuotaNow(queue: JobQueue): JobQueue {
  return queue.quotaWait ? { ...queue, quotaWait: { ...queue.quotaWait, asked: true } } : queue;
}

/** "Waiting for Agy until 3:40 PM", or null when the quota is not what holds the line. */
export function quotaWaitText(queue: JobQueue, now = Date.now()): string | null {
  if (!queue.quotaWait || quotaWaitOver(queue, now)) return null;
  if (!queue.items.some((item) => item.status === "queued" && (queue.autoRun || item.manual))) return null;
  return queue.quotaWait.known ? `Waiting for Agy until ${clockTime(queue.quotaWait.until, now)}` : QUOTA_WAIT;
}

/** Screens where Agy cannot take a prompt: sign-in, folder trust, or a used-up quota. */
// Agy's first-run setup (theme picker, Terms of Service and data-use consent) waits for the user too: a job sent
// there is lost, and only the user may accept the terms.
const BLOCKING = /select login method|waiting for authentication|authorization code|authentication (?:failed|timed out)|do you trust the contents|use a google cloud project|quota reached|upgrade your subscription|safe to run outside of the sandbox|do you want to proceed\?|allow access to this file\?|terms of service & data use|i agree to help improve|navigate · enter confirm/gi;
/** Agy's status line (model and effort), drawn once it is signed in and at its prompt. */
const READY_LINE = /(?:gemini|claude|gpt)[^\n·]{0,40}·\s*(?:low|medium|high|xhigh|max)\b/gi;
/** Agy redraws while it works, so this long without output means it is idle. */
const IDLE_MS = 5000;

/** How much output may follow an open picker's key hint (status-line redraws) before the picker counts as gone. */
const PICKER_TAIL = 300;
function lastMatchEnd(pattern: RegExp, text: string): number {
  let end = -1;
  for (const match of text.matchAll(pattern)) end = (match.index ?? 0) + match[0].length;
  return end;
}

/** The terminal's visible rows as one text for `classifyAgyScreen`: trailing blank rows dropped (U207). */
export function drawnScreenText(rows: string[]): string {
  const kept = rows.map((row) => row.replace(/\s+$/, ""));
  while (kept.length && !kept.at(-1)) kept.pop();
  return kept.join("\n");
}

/**
 * The screen state after new output (U207): output that shows neither a status line nor a known screen (a partial
 * redraw, a spinner frame) keeps the last state, so a short chunk never flips it; a ready status line or a blocking
 * screen replaces it.
 */
export function nextAgyScreen(previous: "ready" | "blocked" | "unknown", plainTail: string): "ready" | "blocked" | "unknown" {
  const screen = classifyAgyScreen(plainTail);
  return screen === "unknown" ? previous : screen;
}

function lastIndex(pattern: RegExp, text: string): number {
  let index = -1;
  for (const match of text.matchAll(pattern)) index = match.index ?? index;
  return index;
}

/** Plain text of terminal output: escape sequences and control characters removed. */
export function plainTerminalText(output: string): string {
  return output.replace(/\x1b\[[0-9;?<>=$]*[A-Za-z~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Z0-9]|[\x00-\x08\x0e-\x1f]/g, "");
}

/**
 * What the latest Agy screen shows, from a rolling tail of plain output: its status line after any
 * sign-in or trust screen ("ready"), a sign-in or trust screen ("blocked"), or neither ("unknown").
 */
export function classifyAgyScreen(plainTail: string): "ready" | "blocked" | "unknown" {
  // These screens keep the status line drawn below them, so a recent one wins over it, until Agy's prompt comes back
  // after it (the user answered, U207).
  const approval = lastMatchEnd(/do you trust the contents|safe to run outside of the sandbox|do you want to proceed\?|allow access to this file\?/gi, plainTail);
  if (approval >= 0 && plainTail.length - approval <= 700 && !/\? for shortcuts/i.test(plainTail.slice(approval))) return "blocked";
  // A picker that is still open (Agy's first-run colour scheme, sign-in, a model menu) ends with its key hint, then the
  // status line, which a resize redraws in pieces ("auto · / a / uto · Hydrogen · medium"). So the hint wins when it is
  // near the end and Agy's prompt hasn't come back after it, whatever follows (U207): the queue never types into it.
  const hint = lastMatchEnd(/navigate · enter (?:confirm|select)/gi, plainTail);
  if (hint >= 0 && plainTail.length - hint <= PICKER_TAIL && !/\? for shortcuts/i.test(plainTail.slice(hint))) return "blocked";
  const ready = lastIndex(READY_LINE, plainTail);
  const blocked = lastIndex(BLOCKING, plainTail);
  if (ready < 0 && blocked < 0) return "unknown";
  return ready > blocked ? "ready" : "blocked";
}

/** Whether Agy waits on a screen of its own (sign-in, first-run picker, an approval), so the user must answer it there (U207). */
export function agyWaitsOnScreen(state: { running: boolean; agy: boolean; screen?: "ready" | "blocked" | "unknown" }): boolean {
  return state.running && state.agy && state.screen === "blocked";
}

/**
 * What the Agy panel does about a screen Agy waits on (U207): told once per waiting screen, on Console, and cleared as
 * soon as Agy stops waiting, so the note never outlives the question it explains.
 */
export function agyScreenStep(state: { waiting: boolean; told: boolean; view: "chat" | "console" }): { told: boolean; note: "show" | "clear" | "keep"; switchToConsole: boolean } {
  if (!state.waiting) return { told: false, note: "clear", switchToConsole: false };
  if (state.told) return { told: true, note: "keep", switchToConsole: false };
  return { told: true, note: "show", switchToConsole: state.view === "chat" };
}

/**
 * Whether Agy can take a queued prompt: running, its latest screen classified "ready" (status line after
 * any sign-in or trust screen), and idle for a few seconds. The main process keeps `screen` up to date as
 * output arrives, so the status line is never lost from a short buffer.
 */
export function agyReadiness(state: { running: boolean; agy: boolean; startedAt: number | null; lastOutputAt?: number | null; recentOutput: string; screen?: "ready" | "blocked" | "unknown" }, now: number): boolean {
  if (!state.running || !state.agy || state.startedAt === null) return false;
  // A time still to come means the computer's clock was set back since; it says nothing about Agy (#735).
  const within = (since: number, ms: number) => now >= since && now - since < ms;
  if (within(state.startedAt, 4000)) return false;
  if (state.lastOutputAt && within(state.lastOutputAt, IDLE_MS)) return false;
  return (state.screen ?? classifyAgyScreen(plainTerminalText(state.recentOutput))) === "ready";
}

/**
 * Whether a run shown in the Agy chat has ended. It uses the queue's own idle rule (`agyReadiness`), never a silence
 * timer: Agy is routinely quiet for seconds while it thinks or waits on a command. "unknown" = a plain shell (no Agy),
 * where the caller falls back to quiet output.
 */
export function chatRunState(state: Parameters<typeof agyReadiness>[0], startedAt: number, now: number): "running" | "done" | "stopped" | "unknown" {
  if (!state.running) return "stopped";
  if (!state.agy) return "unknown";
  if (now - startedAt < 4000) return "running";
  return agyReadiness(state, now) ? "done" : "running";
}
