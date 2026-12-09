import { agyReadiness } from "../shared/job-queue";

/** After the panel restarts on another model (#110): waits until Agy is idle at its prompt again, up to `timeoutMs`. */
export async function waitForAgyReady(timeoutMs = 90_000, stepMs = 1000): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    await new Promise((resolve) => window.setTimeout(resolve, stepMs));
    const state = await window.sensei.terminal.status().catch(() => null);
    if (state && agyReadiness(state, Date.now())) return true;
  }
  return false;
}
