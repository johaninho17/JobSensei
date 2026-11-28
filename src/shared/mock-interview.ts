// Mock interview (#255–#258, decision U125): a spoken mock with Gemini Live as the interviewer. This file owns the
// model, the live session config (the same object locks the ephemeral token in main and opens the session in the
// renderer), and the time limits.

/** Google's stable Live model (free tier). */
export const MOCK_MODEL = "gemini-3.8-live";
/** Both the token mint and the session use this API version (ephemeral tokens are v1alpha). */
export const MOCK_API_VERSION = "v1alpha";

/** The interviewer wraps up after a handful of questions; these are safety nets for the quota. */
export const MOCK_NUDGE_AT_MS = 9 * 60_000;
export const MOCK_HARD_STOP_MS = 13 * 60_000;
export const MOCK_NUDGE_TEXT = "(Time check: please start wrapping up the interview now.)";
export const MOCK_FIRST_TURN = "Hi, I'm ready for the interview.";

/** Mic audio Gemini expects, and the audio it sends back. */
export const MOCK_INPUT_RATE = 16_000;
export const MOCK_OUTPUT_RATE = 24_000;

export const END_INTERVIEW_TOOL = "end_interview";

/**
 * The live session config. Plain strings stand in for the SDK's enums so main and the renderer share one object
 * without importing the SDK here. A longer silence and low end-of-speech sensitivity let the candidate pause to think.
 */
export function mockLiveConfig(systemInstruction: string) {
  return {
    responseModalities: ["AUDIO"],
    systemInstruction: { parts: [{ text: systemInstruction }] },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    realtimeInputConfig: { automaticActivityDetection: { silenceDurationMs: 1200, prefixPaddingMs: 300, endOfSpeechSensitivity: "END_SENSITIVITY_LOW" } },
    sessionResumption: {},
    tools: [{ functionDeclarations: [{ name: END_INTERVIEW_TOOL, description: "Call right after your closing line to end the interview.", parameters: { type: "OBJECT", properties: {} } }] }],
  };
}
export type MockLiveConfig = ReturnType<typeof mockLiveConfig>;

/** What main hands the renderer to open one session: a single-use token locked to this model and config. */
export type MockSessionStart = { token: string; model: string; apiVersion: string; config: MockLiveConfig };

export type MockTurn = { speaker: "interviewer" | "candidate"; text: string; startedAt: string; endedAt: string };
export type MockEndReason = "gemini" | "user" | "time" | "quota" | "error";
