import { mkdtemp, readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// #256: the Gemini key is stored encrypted in the app's data folder and never reaches the page.
const state = vi.hoisted(() => ({ userData: "", packaged: true }));
vi.mock("electron", () => ({
  app: { getPath: () => state.userData, get isPackaged() { return state.packaged; } },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from(`enc:${Buffer.from(text).toString("base64")}`),
    decryptString: (data: Buffer) => Buffer.from(data.toString().replace(/^enc:/, ""), "base64").toString(),
  },
}));
const { hasStoredGeminiKey, readGeminiKey, removeGeminiKey, saveGeminiKey } = await import("../electron/gemini-key");

describe("Gemini key storage", () => {
  beforeEach(async () => { state.userData = await mkdtemp(join(tmpdir(), "sensei-key-")); state.packaged = true; delete process.env.GEMINI_API_KEY; });

  it("saves the key encrypted, reads it back, and removes it", async () => {
    expect(await readGeminiKey()).toBeNull();
    await saveGeminiKey("test-key-1234567890abcdef");
    expect((await readFile(join(state.userData, "gemini-key.bin"), "utf8"))).not.toContain("test-key-1234567890abcdef");
    expect(await readGeminiKey()).toBe("test-key-1234567890abcdef");
    expect(await hasStoredGeminiKey()).toBe(true);
    await removeGeminiKey();
    expect(await hasStoredGeminiKey()).toBe(false);
  });

  it("uses a shell key only in development", async () => {
    process.env.GEMINI_API_KEY = "shell-key-1234567890";
    expect(await readGeminiKey()).toBeNull();
    state.packaged = false;
    expect(await readGeminiKey()).toBe("shell-key-1234567890");
  });

  it("never gives the page a way to read the key", () => {
    const preload = readFileSync("electron/preload.ts", "utf8");
    const mock = preload.slice(preload.indexOf("  mock: {"), preload.indexOf("},", preload.indexOf("  mock: {")));
    expect(mock).not.toMatch(/getKey|readKey|key:\s*\(\)/);
    expect(readFileSync("src/renderer/GeminiKeySetting.tsx", "utf8")).toContain('type="password"');
  });

  it("asks macOS for the microphone with a reason, and allows audio but not the camera", () => {
    expect(JSON.parse(readFileSync("package.json", "utf8")).build.mac.extendInfo.NSMicrophoneUsageDescription).toMatch(/mock interviews/);
    expect(readFileSync("build-config/entitlements.mac.plist", "utf8")).toContain("com.apple.security.device.audio-input");
    expect(readFileSync("electron/main.ts", "utf8")).toContain('mediaTypes?: string[] }).mediaTypes ?? []).includes("video")');
  });
});
