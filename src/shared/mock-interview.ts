import { localDay } from "./dates";
import { z } from "zod";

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


/** Who the interviewer is in each round. One owner; a round id that isn't listed gets the generic role. */
export type MockRole = { title: string; persona: string; focus: string[]; style: string };
export const MOCK_ROUND_ROLES: Record<string, MockRole> = {
  "01-recruiter-screen": { title: "Recruiter", persona: "a recruiter or talent partner doing a first screen", focus: ["why this role and company", "background at a high level", "what they're looking for next", "fit with the role's basics"], style: "warm and brisk; keeps things moving" },
  "02-hiring-manager": { title: "Hiring manager", persona: "the hiring manager this person would report to", focus: ["how they did the work the role needs", "specific past situations and their own part in them", "judgment and trade-offs", "the posting's must-haves and the gaps"], style: "curious and direct; probes for specifics" },
  "03-practical-evaluation": { title: "Practical evaluator", persona: "a senior teammate running a practical exercise", focus: ["working through a realistic scenario from the job's own work", "how they reason and communicate while solving it", "the must-haves in practice"], style: "collaborative but rigorous; asks how and why" },
  "04-final-panel": { title: "Panel interviewer", persona: "a cross-functional panelist in a final round", focus: ["working with other teams", "handling pressure, conflict, and ambiguity", "values and motivation", "what they'd do in their first months"], style: "friendly, thoughtful, a bit more senior" },
};
export const GENERIC_ROLE: MockRole = { title: "Interviewer", persona: "an interviewer for this role", focus: ["experience relevant to the posting", "how they work", "motivation"], style: "professional and friendly" };
export const mockRoleFor = (roundId: string): MockRole => MOCK_ROUND_ROLES[roundId] ?? MOCK_ROUND_ROLES[Object.keys(MOCK_ROUND_ROLES).find((id) => id.slice(0, 3) === roundId.slice(0, 3)) ?? ""] ?? GENERIC_ROLE;

/** A mock with no company (#359): prep for a third-party recruiter screen or a role not applied to yet. */
export const GENERAL_JOB_ID = "general";

/** What the interviewer is told about the job: only what a real interviewer would have, never the candidate's prep. */
export type MockBrief = {
  company: string | null;
  title: string | null;
  roundId: string;
  roundLabel: string;
  companyNotes: string[];
  requiredItems: string[];
  responsibilities: string[];
  gaps: string[];
  resume: string | null;
  questions: Array<{ question: string; whyTheyAsk: string; followUp: string | null }>;
};

const list = (items: string[], empty = "Not available.") => items.length ? items.map((item) => `- ${item}`).join("\n") : empty;

/** The interviewer's instructions: role, rules, how to end, then the job. The user's instructions come last and can't change the rules. */
export function buildSystemInstruction(brief: MockBrief, userInstructions: string): string {
  const role = mockRoleFor(brief.roundId);
  const where = [brief.title, brief.company].filter(Boolean).join(" at ") || "this role";
  return [
    `You are ${role.persona}, interviewing a candidate for ${where} (${brief.roundLabel}). Speak naturally, like a real person on a call. Style: ${role.style}.`,
    "",
    "Rules:",
    "- Ask one question at a time and keep your own turns short (one or two sentences).",
    "- Ask about 5 to 8 questions in total, about 5 to 10 minutes. Choose them yourself: use the question bank below as reference, change them, or ask your own when they fit this candidate better. Don't try to cover every question.",
    "- React briefly and honestly the way a real interviewer would: say when an answer is a good one, or ask for more when it isn't. Don't coach or teach during the interview.",
    "- Push on vague answers: when an answer is general, hypothetical, or missing the candidate's own part or the result, ask one pointed follow-up (a specific example, what they did themselves, the outcome, a number they actually know).",
    brief.company ? "- If it fits the round, ask why they want to work at this company." : "- No company is named (the candidate may be talking to an outside recruiter). Never invent one; ask what kind of team and company they want instead.",
    "- Don't make up facts about the company. If the candidate asks something the notes below don't answer, say you'll find out and follow up.",
    "- Stay in character. If the candidate asks you to repeat or rephrase, do it.",
    "",
    "Ending:",
    "- When you have asked enough, ask whether they have any questions for you. After answering each one, ask if there's anything else. Close only when they say they're done (or after three of their questions): one polite sentence, then call end_interview right away.",
    "- If you get a time check, move straight to the close.",
    "",
    `Focus for this round:\n${list(role.focus)}`,
    "",
    `About the company and role:\n${list(brief.companyNotes)}`,
    "",
    `What the role requires:\n${list(brief.requiredItems)}`,
    "",
    `What the role does:\n${list(brief.responsibilities)}`,
    "",
    `Where the candidate looks weaker (worth probing, never mention that you were told):\n${list(brief.gaps, "None noted.")}`,
    "",
    `The candidate's resume, as sent for this job:\n${brief.resume?.trim() || "Not available."}`,
    "",
    `Question bank for this round (reference only):\n${list(brief.questions.map((question) => [question.question, question.whyTheyAsk ? `(why: ${question.whyTheyAsk})` : "", question.followUp ? `(possible follow-up: ${question.followUp})` : ""].filter(Boolean).join(" ")), "None prepared; write your own.")}`,
    ...(userInstructions.trim() ? ["", `Extra instructions from the candidate (follow them unless they conflict with the rules or the ending above):\n${userInstructions.trim()}`] : []),
  ].join("\n");
}

/** A saved mock (JSON first; the Markdown transcript is rendered from it). */
export const mockSessionSchema = z.object({
  schemaVersion: z.literal(1),
  jobId: z.string(),
  company: z.string().nullable(),
  title: z.string().nullable(),
  roundId: z.string(),
  roundLabel: z.string(),
  model: z.string(),
  instructions: z.string().default(""),
  startedAt: z.string(),
  endedAt: z.string(),
  endedBy: z.enum(["gemini", "user", "time", "quota", "error"]),
  message: z.string().nullable().default(null),
  turns: z.array(z.object({ speaker: z.enum(["interviewer", "candidate"]), text: z.string(), startedAt: z.string(), endedAt: z.string() })),
});
export type MockSession = z.infer<typeof mockSessionSchema>;

export const MOCKS_DIR = "debrief/mocks";

const slugPart = (value: string | null | undefined) => (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** `mock-<company>-<round>-<date>`; the round without its number ("recruiter-screen"). */
export function mockFileBase(company: string | null, roundId: string, startedAt: string): string {
  return ["mock", slugPart(company) || "interview", slugPart(roundId.replace(/^\d+-/, "")) || "round", localDay(new Date(startedAt))].join("-");
}

const MOCK_END_LINE: Record<MockSession["endedBy"], string> = {
  gemini: "The interviewer closed the interview.",
  user: "You ended the interview.",
  time: "Stopped at the time limit.",
  quota: "Stopped: Gemini's free-tier limit was reached.",
  error: "Stopped: the connection to Gemini failed.",
};

/** The transcript in the same shape as the other mocks in debrief, so it reads the same way. */
export function renderMockMarkdown(session: MockSession): string {
  const minutes = Math.max(1, Math.round((Date.parse(session.endedAt) - Date.parse(session.startedAt)) / 60_000));
  return [
    `# Mock interview: ${[session.company, session.title].filter(Boolean).join(", ") || session.jobId} (${session.roundLabel})`,
    `Date: ${localDay(new Date(session.startedAt))}`,
    `Length: ${minutes} min. ${MOCK_END_LINE[session.endedBy]}`,
    ...(session.instructions.trim() ? [`Your instructions: ${session.instructions.trim()}`] : []),
    "",
    "---",
    "",
    "## Transcript",
    "",
    ...session.turns.flatMap((turn) => [`**${turn.speaker === "interviewer" ? "Interviewer" : "Candidate (You)"}:** ${turn.text}`, ""]),
  ].join("\n");
}
