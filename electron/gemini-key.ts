// The Gemini API key for mock interviews (#256). Stored encrypted with the operating system's keychain (Electron
// safeStorage) in the app's own data folder, never in the workspace or settings.json, and never sent to the page:
// main mints short-lived session tokens from it (electron/mock-interview-ipc.ts).
import { app, safeStorage } from "electron";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const keyFile = () => join(app.getPath("userData"), "gemini-key.bin");

export async function readGeminiKey(): Promise<string | null> {
  const stored = await readFile(keyFile()).catch(() => null);
  if (stored && safeStorage.isEncryptionAvailable()) {
    try { return safeStorage.decryptString(stored); } catch { /* unreadable: treated as no key */ }
  }
  // Development only: a key in the shell environment, so the app can be tested without saving one.
  return !app.isPackaged && process.env.GEMINI_API_KEY?.trim() ? process.env.GEMINI_API_KEY.trim() : null;
}

export async function hasStoredGeminiKey(): Promise<boolean> {
  return Boolean(await readFile(keyFile()).catch(() => null));
}

export async function saveGeminiKey(key: string): Promise<void> {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("This computer's keychain isn't available, so the key can't be stored safely.");
  await writeFile(keyFile(), safeStorage.encryptString(key), { mode: 0o600 });
}

export async function removeGeminiKey(): Promise<void> {
  await rm(keyFile(), { force: true });
}
