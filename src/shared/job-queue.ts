import type { JobQueue, JobQueueItem, RunStatus } from "./schemas";

/** Minutes a sent link may run without a finished application before it needs attention. */
export const QUEUE_TIMEOUT_MINUTES = 12;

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
      Object.assign(running, { status: "done", finishedAt: new Date(now).toISOString(), jobId: latest.jobId });
    } else if (now - sentAt > QUEUE_TIMEOUT_MINUTES * 60_000) {
      Object.assign(running, { status: "needs_attention", finishedAt: new Date(now).toISOString() });
    }
  }
  const busy = items.some((item) => item.status === "running") || latest?.state === "running";
  const blocked = items.some((item) => item.status === "needs_attention");
  // Items wait (and keep queueing) until Agy is running, signed in, and idle; one runs at a time.
  // Items sent from the chat run even while automatic running is paused.
  const next = agyReady && !busy && !blocked ? items.find((item) => item.status === "queued" && (queue.autoRun || item.manual)) ?? null : null;
  if (next) Object.assign(next, { status: "running", sentAt: new Date(now).toISOString() });
  return { queue: { ...queue, items }, send: next };
}

/** Whether Agy reported a used-up quota after the running item was sent (#430). */
export function quotaHitOnRunning(queue: JobQueue, quotaAt: number | null | undefined): JobQueueItem | null {
  const running = queue.items.find((item) => item.status === "running");
  return running?.sentAt && quotaAt && quotaAt >= Date.parse(running.sentAt) ? running : null;
}

/**
 * Agy's quota ran out on the running item (#430): send it again once when the panel moved to a fallback model,
 * otherwise it needs attention with the reason. Never left "running" with Agy idle.
 */
export function afterQuotaHit(queue: JobQueue, onFallback: boolean, now: number): JobQueue {
  return { ...queue, items: queue.items.map((item) => {
    if (item.status !== "running") return item;
    if (onFallback && !item.quotaRetried) return { ...item, status: "queued" as const, sentAt: null, quotaRetried: true };
    return { ...item, status: "needs_attention" as const, finishedAt: new Date(now).toISOString(), reason: onFallback ? "Agy's quota ran out again on the fallback model." : "Agy's quota ran out and no other model has quota left." };
  }) };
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
  if (now - state.startedAt < 4000) return false;
  if (state.lastOutputAt && now - state.lastOutputAt < IDLE_MS) return false;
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
