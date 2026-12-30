// What the app says when Agy can't work yet, or gave no answer: the one owner of these words (#827). A waiting job
// (job-queue.ts) and a question (the job page) say the same thing for the same reason.
import { isQuotaError } from "./agy-models";

export const SIGN_IN_WAIT = "Waiting for you to sign in to Agy.";
export const QUOTA_WAIT = "Waiting until Agy has quota again";
export const NO_ANSWER = "Agy stopped without an answer.";

/** Why a request to Agy came to nothing. Never an exit code, also for one saved by an earlier version. */
export function agyProblem(message: string | null, needsSignIn: boolean): { waits: "signIn" | "quota" | null; text: string } {
  if (needsSignIn) return { waits: "signIn", text: SIGN_IN_WAIT };
  if (message && isQuotaError(message)) return { waits: "quota", text: `${QUOTA_WAIT}.` };
  return { waits: null, text: !message || /exited with code|finished with [A-Z_]+/.test(message) ? NO_ANSWER : message.replace(/^print_timeout: /, "") };
}
