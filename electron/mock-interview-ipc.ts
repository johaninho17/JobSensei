// Mock interview IPC (#255). Loaded only when the edition has `features.mockInterview` (src/shared/edition.ts).
// Main holds the Gemini key and mints a single-use token locked to the model and session config; the renderer opens
// the live session with that token, so the key never reaches the page.
import { app, ipcMain, systemPreferences } from "electron";
import { readFile } from "node:fs/promises";
import type { FeatureContext } from "./feature-context";
import { MOCK_API_VERSION, MOCK_MODEL, buildSystemInstruction, mockLiveConfig, type MockSessionStart } from "../src/shared/mock-interview";
import { buildMockBrief, listMocks, mockRounds, saveMock } from "./mock-interview";

import { hasStoredGeminiKey, readGeminiKey, removeGeminiKey, saveGeminiKey } from "./gemini-key";

async function geminiKey(): Promise<string> {
  const key = await readGeminiKey();
  if (!key) throw new Error("Add your Gemini API key in Settings → Interview first.");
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

type StartInput = { jobId?: unknown; roundId?: unknown; instructions?: unknown; systemInstruction?: unknown };

export function registerMockInterviewIpc(ctx: FeatureContext): void {
  // The interviewer's brief is built here from the job's workspace; the page only names the job, round, and its extra
  // instructions. A raw instruction is accepted in development only (the recorded-answer test hook).
  ipcMain.handle("mock:start", async (_event, input: StartInput) => {
    let instruction: string;
    if (!app.isPackaged && typeof input?.systemInstruction === "string") instruction = input.systemInstruction;
    else {
      if (typeof input?.jobId !== "string" || typeof input?.roundId !== "string") throw new Error("Pick a job and a round first.");
      const brief = await buildMockBrief(ctx.requireWorkspace(), input.jobId, input.roundId);
      instruction = buildSystemInstruction(brief, typeof input.instructions === "string" ? input.instructions.slice(0, 2000) : "");
    }
    try {
      return await mintMockSession(await geminiKey(), instruction);
    } catch (error) {
      throw new Error(geminiErrorMessage(error));
    }
  });
  ipcMain.handle("mock:rounds", async (_event, jobId: unknown) => mockRounds(ctx.requireWorkspace(), String(jobId)));
  ipcMain.handle("mock:list", async () => listMocks(ctx.requireWorkspace()));
  ipcMain.handle("mock:save", async (_event, session: unknown) => {
    const file = await saveMock(ctx.requireWorkspace(), session);
    // The transcript is a new practice recording: the Interviews badge and "Learn from new recordings" pick it up.
    ctx.mainWindow()?.webContents.send("workspace:changed", ["debrief/mocks"]);
    return file;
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
  // Development only: a WAV file stands in for the microphone, so the whole flow can be checked without speaking.
  ipcMain.handle("mock:dev-audio", async () => {
    const file = process.env.JOBSENSEI_MOCK_AUDIO_FILE;
    if (app.isPackaged || !file) return null;
    const wav = await readFile(file);
    return new Uint8Array(wav.subarray(44));
  });
}
