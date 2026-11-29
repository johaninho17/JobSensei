// Development only (#255): runs one mock with a recorded answer in place of the mic and resolves with the result, so the
// live flow can be checked from a test script without speaking. Registered only when main has a recording to give.
import type { MockEndReason, MockTurn } from "../../shared/mock-interview";
import { LiveCall, RecordedSource } from "./live-call";

export async function registerMockDevHook(): Promise<void> {
  const pcm = await window.sensei.mock.devAudio().catch(() => null);
  if (!pcm) return;
  (window as unknown as { __senseiMockSpike: (instruction: string, limits?: { nudgeAtMs: number; hardStopMs: number }, resumeAtMs?: number) => Promise<unknown> }).__senseiMockSpike = async (instruction, limits, resumeAtMs) => {
    const start = await window.sensei.mock.start({ systemInstruction: instruction });
    const log: string[] = [];
    return new Promise<{ reason: MockEndReason; turns: MockTurn[]; message: string | null; log: string[] }>((resolve) => {
      const call = new LiveCall(new RecordedSource(pcm), {
        onTurns: () => undefined,
        onState: (state) => log.push(`${new Date().toISOString()} ${state}`),
        onEnd: (result) => resolve({ ...result, log }),
      }, limits);
      void call.begin(start);
      // Checks the reconnect Google forces about every 10 minutes, without waiting 10 minutes.
      if (resumeAtMs) window.setTimeout(() => { log.push(`${new Date().toISOString()} forced resume`); void (call as unknown as { resume(): Promise<void> }).resume(); }, resumeAtMs);
    });
  };
}
