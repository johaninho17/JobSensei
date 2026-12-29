/**
 * Whether Agy is still working on what the user sent in its panel: typed in the chat (the panel sets `answering`) or
 * straight into the Console (`consoleSentAt`). Jobs from the queue don't count.
 */
import { chatRunState } from "../shared/job-queue";

export const agyChat = { answering: false, consoleSentAt: null as number | null };

/** Keys typed since the last Enter, and whether Agy's own screen was up when last looked at. */
let typed = false;
let agyUp = false;

/** What the user types in the Console. A request is something written, then Enter, on Agy's ready screen. */
export function consoleInput(data: string, now: number): void {
  const paste = data.startsWith("\x1b[200~");
  // Arrows, control keys and the terminal's own replies write nothing.
  if (paste || (!data.startsWith("\x1b") && /[^\x00-\x20\x7f]/.test(data))) typed = true;
  if (paste || !data.endsWith("\r")) return;
  if (typed && agyUp) agyChat.consoleSentAt = now;
  typed = false;
}

/** Forgets a Console request once Agy is idle again, or once it can't be told whether it is working. */
export function watchConsole(state: Parameters<typeof chatRunState>[0], now: number): void {
  agyUp = state.running && state.agy && state.screen === "ready";
  const sentAt = agyChat.consoleSentAt;
  if (sentAt !== null && (state.screen === "unknown" || chatRunState(state, sentAt, now) !== "running")) agyChat.consoleSentAt = null;
}
