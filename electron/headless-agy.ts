// One Agy request in the background, without a terminal. Every feature that asks Agy on its own uses this, so both
// editions carry it (src/shared/edition.ts lists the modules only some have).
import { spawn } from "node:child_process";
import { isQuotaError, modelFlag, type AgyTask, type ModelPick } from "../src/shared/agy-models";
import { NO_ANSWER } from "../src/shared/agy-waits";
import { recordHeadlessConversation } from "./agy-conversations";
import { agyCompactEnv } from "./agy-home";
import { markSpent, pickModel, recordUsage, type UsageRow } from "./agy-usage";

export type AgyRunner = (prompt: string, options: { conversationId: string | null; /** Ends the run: the process is stopped, and nothing is tried again. */ signal?: AbortSignal }) => Promise<{ response: string; conversationId: string | null }>;

/** How often the wall-clock deadline is checked. Timers pause while the computer sleeps; the clock doesn't. */
const DEADLINE_CHECK_MS = 15_000;
/** How long a stopped run may take to end by itself. */
const STOP_GRACE_MS = 3_000;
const STOPPED = "Agy was stopped.";

/** Runs `agy -p` with the app's Agy home; stdin closed, no terminal. */
export function headlessAgy(options: { agyPath: string; agyHome: string; cwd: string; task: AgyTask; timeoutSeconds?: number; jsonSchema: string; clock?: () => number; checkMs?: number }): AgyRunner {
  const clock = options.clock ?? Date.now;
  return async (prompt, context) => {
    // Each task runs its own model (#110): the user's pick or the chosen default, moved to the fallback when the
    // model isn't on the account or its quota pool is low. A run that reports a spent pool is retried once there.
    const context_ = { workspace: options.cwd, agyPath: options.agyPath, agyHome: options.agyHome };
    let pick = await pickModel(options.task, context_);
    for (let attempt = 0; ; attempt += 1) {
      if (context.signal?.aborted) throw new Error(STOPPED);
      const started = clock();
      try {
        const result = await runHeadless(prompt, context, modelFlag(pick.model));
        await recordUsage(options.cwd, usageRow(pick, "ok", result.usage, result.seconds ?? (clock() - started) / 1000)).catch(() => undefined);
        return { response: result.response, conversationId: result.conversationId };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const stopped = context.signal?.aborted === true;
        const quota = !stopped && isQuotaError(message);
        await recordUsage(options.cwd, usageRow(pick, stopped ? "stopped" : quota ? "quota" : "failed", null, (clock() - started) / 1000)).catch(() => undefined);
        if (!quota || attempt > 0 || !pick.model) throw error;
        markSpent(options.agyHome, pick.model);
        const next = await pickModel(options.task, context_);
        if (next.model === pick.model) throw error;
        pick = next;
      }
    }
  };
  function usageRow(pick: ModelPick, status: UsageRow["status"], usage: HeadlessUsage | null, seconds: number): UsageRow {
    return {
      at: new Date(clock()).toISOString(), task: options.task, model: pick.model, source: pick.source, status, seconds: Math.round(seconds * 10) / 10,
      inputTokens: usage?.input_tokens ?? null, outputTokens: usage?.output_tokens ?? null, thinkingTokens: usage?.thinking_tokens ?? null, totalTokens: usage?.total_tokens ?? null,
    };
  }
  function runHeadless(prompt: string, { conversationId, signal }: Parameters<AgyRunner>[1], modelArgs: string[]): Promise<{ response: string; conversationId: string | null; usage: HeadlessUsage | null; seconds: number | null }> {
  return new Promise((resolve, reject) => {
    const args = ["--sandbox", "-p", prompt, ...modelArgs, "--output-format", "json", "--json-schema", options.jsonSchema, "--print-timeout", `${options.timeoutSeconds ?? 240}s`, ...(conversationId ? ["--conversation", conversationId] : [])];
    const child = spawn(options.agyPath, args, { cwd: options.cwd, env: { ...process.env, ...agyCompactEnv(), HOME: options.agyHome, ...(process.platform === "win32" ? { USERPROFILE: options.agyHome } : {}) }, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    // Agy's own --print-timeout counts time it is awake; after a sleep or a dropped network it can hang far longer.
    // This deadline uses the wall clock (a minute past Agy's own limit) and ends the run.
    const deadline = clock() + ((options.timeoutSeconds ?? 240) + 60) * 1000;
    let timedOut = false;
    const watch = setInterval(() => {
      if (clock() < deadline) return;
      timedOut = true;
      clearInterval(watch);
      child.kill("SIGKILL");
      // Settle now: a child process Agy started can keep the output open after Agy itself is gone.
      reject(new Error("print_timeout: Agy didn't finish in time (the computer may have slept or lost its connection)."));
    }, options.checkMs ?? DEADLINE_CHECK_MS);
    // Asked politely first, so Agy ends what it started itself; then for certain.
    let ended = false;
    let force: ReturnType<typeof setTimeout> | null = null;
    const end = () => {
      child.kill("SIGTERM");
      force = setTimeout(() => { if (!ended) child.kill("SIGKILL"); }, STOP_GRACE_MS);
      clearInterval(watch);
      reject(new Error(STOPPED));
    };
    signal?.addEventListener("abort", end, { once: true });
    const over = () => { ended = true; clearInterval(watch); if (force) clearTimeout(force); signal?.removeEventListener("abort", end); };
    child.on("exit", () => { ended = true; });
    child.on("error", (error) => { over(); reject(error); });
    child.on("close", () => {
      over();
      if (signal?.aborted) return;
      if (timedOut) return;
      let result: { status?: string; response?: string; conversation_id?: string; error?: string; usage?: HeadlessUsage; duration_seconds?: number };
      try { result = JSON.parse(stdout); } catch {
        reject(new Error((stderr.trim().split("\n").pop() || NO_ANSWER).slice(0, 300)));
        return;
      }
      // Conversations the app starts are recorded so old ones can be cleaned up (never the terminal's own), also after a failure.
      if (result.conversation_id) void recordHeadlessConversation(options.agyHome, result.conversation_id).catch(() => undefined);
      if (result.status && result.status !== "SUCCESS") { reject(new Error(result.error ?? `Agy finished with ${result.status}.`)); return; }
      resolve({ response: result.response ?? "", conversationId: result.conversation_id ?? null, usage: result.usage ?? null, seconds: typeof result.duration_seconds === "number" ? result.duration_seconds : null });
    });
  });
}
}

/** Token counts in Agy's JSON reply. */
type HeadlessUsage = { input_tokens?: number; output_tokens?: number; thinking_tokens?: number; cache_read_tokens?: number; total_tokens?: number };
