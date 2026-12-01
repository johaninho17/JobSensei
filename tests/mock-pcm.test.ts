import { describe, expect, it } from "vitest";
import { base64ToBytes, bytesToBase64, floatToPcm16, pcm16ToFloat, pcmChunks } from "../src/renderer/mock/pcm";
import { mockLiveConfig, MOCK_MODEL } from "../src/shared/mock-interview";
import { geminiErrorMessage } from "../electron/mock-interview-ipc";

// #255: the audio Gemini Live takes and sends, and the session config both sides share.
describe("mock interview audio", () => {
  it("round-trips float samples through 16-bit PCM and base64", () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
    const back = pcm16ToFloat(base64ToBytes(bytesToBase64(floatToPcm16(samples))));
    back.forEach((value, i) => expect(value).toBeCloseTo(samples[i]!, 3));
  });

  it("clips out-of-range samples and splits into 40 ms chunks", () => {
    expect(pcm16ToFloat(floatToPcm16(new Float32Array([2, -2])))[0]).toBeCloseTo(1, 3);
    const chunks = pcmChunks(new Uint8Array(16000 * 2), 16000, 40);
    expect(chunks).toHaveLength(25);
    expect(chunks[0]!.length).toBe(1280);
  });
});

describe("mock interview session", () => {
  it("asks for audio, both transcripts, a resumable session, and the end tool", () => {
    const config = mockLiveConfig("Be the interviewer.");
    expect(MOCK_MODEL).toBe("gemini-3.8-live");
    expect(config.responseModalities).toEqual(["AUDIO"]);
    expect(config.inputAudioTranscription).toEqual({});
    expect(config.outputAudioTranscription).toEqual({});
    expect(config.sessionResumption).toEqual({});
    expect(config.tools[0]!.functionDeclarations[0]!.name).toBe("end_interview");
    expect(config.realtimeInputConfig.automaticActivityDetection.silenceDurationMs).toBeGreaterThanOrEqual(1000);
  });

  it("says plainly when the free quota is used up or the key is wrong", () => {
    expect(geminiErrorMessage(new Error("got status: 429 RESOURCE_EXHAUSTED"))).toMatch(/free-tier limit/);
    expect(geminiErrorMessage(new Error("API key not valid. Please pass a valid API key."))).toMatch(/didn't accept the API key/);
    expect(geminiErrorMessage(new Error("socket hang up"))).toBe("Gemini: socket hang up");
  });
});

describe("mic level (#284)", () => {
  it("is 0 for silence and rises with loudness, capped at 1", async () => {
    const { micLevel } = await import("../src/renderer/mock/live-call");
    expect(micLevel(new Float32Array(640))).toBe(0);
    const quiet = micLevel(new Float32Array(640).fill(0.02));
    const loud = micLevel(new Float32Array(640).fill(0.3));
    expect(quiet).toBeGreaterThan(0);
    expect(loud).toBeGreaterThan(quiet);
    expect(micLevel(new Float32Array(640).fill(1))).toBe(1);
  });
  it("the mock screen shows the level and Listening while live", async () => {
    const { readFileSync } = await import("node:fs");
    const view = readFileSync("src/renderer/MockInterviewView.tsx", "utf8");
    expect(view).toContain('className="mock-mic"');
    expect(view).toContain('"Hearing you"');
    expect(view).toContain('"Listening…"');
  });
});
