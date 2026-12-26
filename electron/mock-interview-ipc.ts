// Mock interview IPC (#255). Loaded only when the edition has `features.mockInterview` (src/shared/edition.ts).
// Main holds the Gemini key and mints a single-use token locked to the model and session config; the renderer opens
// the live session with that token, so the key never reaches the page.
import { app, ipcMain, shell, systemPreferences } from "electron";
import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { FeatureContext } from "./feature-context";
import { GENERAL_JOB_ID, MOCK_API_VERSION, MOCK_MODEL, buildSystemInstruction, mockLiveConfig, type MockSessionStart } from "../src/shared/mock-interview";
import { buildMockBrief, deleteMock, listMocks, mockPrep, mockRounds, saveMock } from "./mock-interview";
import { decideEvidence, undoMock, MOCK_REVIEW_JSON_SCHEMA, readReview, reviewMock, unreviewedMocks } from "./mock-review";
import { buildGeneralMockBrief, generalMockRoles, generalMockRounds } from "./general-mock";
import { quotaSpent, whenQuota } from "./agy-usage";
import { headlessAgy } from "./headless-agy";
import { resolveAgyExecutable } from "./terminal";

import { hasStoredGeminiKey, readGeminiKey, removeGeminiKey, saveGeminiKey } from "./gemini-key";

async function geminiKey(): Promise<string> {
  const key = await readGeminiKey();
  if (!key) throw new Error("Add your Gemini API key in Settings → Interview prep first.");
  return key;
}

/**
 * A short-lived token: valid 30 minutes, must open its session within 2 minutes, locked to this model and config.
 * Three uses: the start plus resumes after Google's ~10-minute reconnect (a resume counts as a use, tested 2026-11-28).
 */
export async function mintMockSession(key: string, systemInstruction: string, now = Date.now()): Promise<MockSessionStart> {
  const config = mockLiveConfig(systemInstruction);
  // The SDK ships as an ES module; main is CommonJS, so it is loaded with import().
  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: MOCK_API_VERSION } });
  const token = await ai.authTokens.create({ config: {
    uses: 3,
    expireTime: new Date(now + 30 * 60_000).toISOString(),
    newSessionExpireTime: new Date(now + 2 * 60_000).toISOString(),
    liveConnectConstraints: { model: MOCK_MODEL, config: config as never },
    httpOptions: { apiVersion: MOCK_API_VERSION },
  } });
  if (!token.name) throw new Error("Gemini didn't return a session token.");
  return { token: token.name, model: MOCK_MODEL, apiVersion: MOCK_API_VERSION, config };
}

/** Plain words for Gemini's errors: a used-up free quota says so; anything else keeps Google's own reason. */
export function geminiErrorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/\b429\b|RESOURCE_EXHAUSTED|quota/i.test(text)) return "Gemini's free-tier limit is reached. Try again later (daily limits reset at midnight Pacific).";
  if (/\b(401|403)\b|API key not valid|PERMISSION_DENIED|UNAUTHENTICATED/i.test(text)) return "Gemini didn't accept the API key. Check it in Settings.";
  return `Gemini: ${text.replace(/^Error:\s*/, "").slice(0, 300)}`;
}

type StartInput = { jobId?: unknown; roundId?: unknown; instructions?: unknown; systemInstruction?: unknown; role?: unknown };

export function registerMockInterviewIpc(ctx: FeatureContext): void {
  const changed = () => ctx.mainWindow()?.webContents.send("mock:changed");
  const reviewing = new Set<string>();
  // Held for quota: shown as not reviewed yet, with nothing new said (#750).
  const resting = new Set<string>();
  const failed = new Map<string, string>();
  // Agy reviews a saved mock in the background (U44: leaving the page doesn't stop it).
  const review = (file: string) => {
    if (reviewing.has(file)) return;
    const agyPath = resolveAgyExecutable();
    if (!agyPath) { failed.set(file, "Agy isn't on this computer yet, so the mock wasn't reviewed. Open the Agy panel to get it."); changed(); return; }
    reviewing.add(file);
    failed.delete(file);
    changed();
    void (async () => {
      try {
        const workspace = ctx.requireWorkspace();
        const agyHome = await ctx.agyHomeFor(workspace);
        const runner = headlessAgy({ task: "reviews", agyPath, agyHome, cwd: workspace, timeoutSeconds: 300, jsonSchema: MOCK_REVIEW_JSON_SCHEMA });
        await whenQuota(() => quotaSpent("reviews", { workspace, agyPath, agyHome }), () => reviewMock(workspace, file, runner), { waiting: (on) => { if (on === resting.has(file)) return; if (on) resting.add(file); else resting.delete(file); changed(); } });
      } catch (error) {
        console.error("Mock review failed:", error);
        // Say why (#284): a timeout, Agy's own error, or a reply the review couldn't read.
        const reason = error instanceof Error ? error.message : String(error);
        failed.set(file, `The review didn't finish (${/print_timeout|didn't finish in time/i.test(reason) ? "Agy ran out of time" : /JSON|Unexpected token|invalid_type|ZodError|expected/i.test(reason) ? "Agy's reply wasn't in the review format" : reason.slice(0, 120)}). Try again.`);
      } finally {
        reviewing.delete(file);
        changed();
      }
    })();
  };
  // The interviewer's brief is built here from the job's workspace; the page only names the job, round, and its extra
  // instructions. A raw instruction is accepted in development only (the recorded-answer test hook).
  ipcMain.handle("mock:start", async (_event, input: StartInput) => {
    let instruction: string;
    if (!app.isPackaged && typeof input?.systemInstruction === "string") instruction = input.systemInstruction;
    else {
      if (typeof input?.jobId !== "string" || typeof input?.roundId !== "string") throw new Error("Pick a job and a round first.");
      const brief = input.jobId === GENERAL_JOB_ID
        ? await buildGeneralMockBrief(ctx.requireWorkspace(), input.roundId, typeof input.role === "string" ? input.role : "")
        : await buildMockBrief(ctx.requireWorkspace(), input.jobId, input.roundId);
      instruction = buildSystemInstruction(brief, typeof input.instructions === "string" ? input.instructions.slice(0, 2000) : "");
    }
    try {
      return await mintMockSession(await geminiKey(), instruction);
    } catch (error) {
      throw new Error(geminiErrorMessage(error));
    }
  });
  ipcMain.handle("mock:rounds", async (_event, jobId: unknown) => jobId === GENERAL_JOB_ID ? generalMockRounds(ctx.requireWorkspace()) : mockRounds(ctx.requireWorkspace(), String(jobId)));
  ipcMain.handle("mock:roles", async () => generalMockRoles(ctx.requireWorkspace()));
  ipcMain.handle("mock:list", async () => listMocks(ctx.requireWorkspace()));
  ipcMain.handle("mock:prep", async (_event, jobId: unknown, roundId: unknown) => mockPrep(ctx.requireWorkspace(), String(jobId), String(roundId)));
  ipcMain.handle("mock:delete", async (_event, file: unknown) => {
    await deleteMock(ctx.requireWorkspace(), String(file), (path) => shell.trashItem(path));
    ctx.mainWindow()?.webContents.send("workspace:changed", ["debrief/mocks"]);
    changed();
  });
  ipcMain.handle("mock:save", async (_event, session: unknown) => {
    const file = await saveMock(ctx.requireWorkspace(), session);
    // The transcript is saved under debrief/mocks; its mock review (not the recording reader) covers it.
    ctx.mainWindow()?.webContents.send("workspace:changed", ["debrief/mocks"]);
    review(file);
    return file;
  });
  // Each mock with its review, or whether one is running or failed.
  ipcMain.handle("mock:reviews", async () => {
    const workspace = ctx.requireWorkspace();
    const waiting = new Set(await unreviewedMocks(workspace));
    const out: Record<string, { review: Awaited<ReturnType<typeof readReview>>; state: "done" | "reviewing" | "failed" | "waiting"; message: string | null }> = {};
    for (const { file } of await listMocks(workspace)) {
      out[file] = { review: waiting.has(file) ? null : await readReview(workspace, file), state: reviewing.has(file) && !resting.has(file) ? "reviewing" : failed.has(file) ? "failed" : waiting.has(file) || resting.has(file) ? "waiting" : "done", message: failed.get(file) ?? null };
    }
    return out;
  });
  ipcMain.handle("mock:review", async (_event, file: unknown) => { review(String(file)); });
  // Undo puts back what one mock's review changed (U204).
  ipcMain.handle("mock:undo", async (_event, file: unknown) => {
    await undoMock(ctx.requireWorkspace(), String(file));
    changed();
  });
  ipcMain.handle("mock:decide-evidence", async (_event, file: unknown, id: unknown, accept: unknown) => {
    const result = await decideEvidence(ctx.requireWorkspace(), String(file), String(id), accept === true);
    if (result.queued) void import("./profile-questions-ipc.js").then((module) => module.requestAnswerFiling()).catch(() => undefined);
    changed();
    return result;
  });
  ipcMain.handle("mock:key-status", async () => ({ saved: await hasStoredGeminiKey(), usable: Boolean(await readGeminiKey()) }));
  // A key is checked by minting one session token before it is saved, so a wrong key fails here, not mid-interview.
  ipcMain.handle("mock:set-key", async (_event, key: unknown) => {
    const value = typeof key === "string" ? key.trim() : "";
    if (value.length < 20) throw new Error("That doesn't look like a Gemini API key.");
    try { await mintMockSession(value, "Key check."); } catch (error) { throw new Error(geminiErrorMessage(error)); }
    await saveGeminiKey(value);
    return { saved: true, usable: true };
  });
  ipcMain.handle("mock:clear-key", async () => { await removeGeminiKey(); return { saved: false, usable: Boolean(await readGeminiKey()) }; });
  // macOS asks once for the microphone; Windows answers in the page (getUserMedia) and the page explains a refusal.
  ipcMain.handle("mock:prepare-mic", async () => {
    if (process.platform !== "darwin") return true;
    return systemPreferences.getMediaAccessStatus("microphone") === "granted" || systemPreferences.askForMediaAccess("microphone");
  });
  // Development only: WAV answers stand in for the microphone, so the whole flow can be checked without speaking.
  // A folder of WAV files gives a different answer per question, in name order.
  ipcMain.handle("mock:dev-audio", async () => {
    const path = process.env.JOBSENSEI_MOCK_AUDIO_FILE;
    if (app.isPackaged || !path) return null;
    const files = (await stat(path)).isDirectory() ? (await readdir(path)).filter((name) => name.endsWith(".wav")).sort().map((name) => join(path, name)) : [path];
    return Promise.all(files.map(async (file) => new Uint8Array((await readFile(file)).subarray(44))));
  });
}
