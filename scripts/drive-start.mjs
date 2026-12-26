// Whether `npm run drive` starts the app again (scripts/drive-app.mjs).

/** The first copy of Agy's files sometimes fails under Playwright's debugger on a busy computer, never in the app itself (#655). */
const START_FAULT = /startup initialization error: Error: (?:ENOTSUP|EISDIR)/;
export const STARTS = 3;

/**
 * Whether the app said that its start failed. Its saved folder does not tell: the Recruiter Edition saves it before it
 * opens the candidate (electron/main.ts), so there a broken start still looks opened.
 */
export const startFailed = (log) => log.includes("startup initialization error");

/**
 * At most two new starts, only for the known start errors, and only before the first step, so no step ever runs twice.
 * `log` is the main process's output; `start` is 1 for the first start.
 */
export function startsAgain({ failed, stepRan, start, log }) {
  return failed && !stepRan && start < STARTS && START_FAULT.test(log);
}
