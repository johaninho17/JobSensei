// "About you" questions (#385): answered only from what the candidate says they do outside work; when they haven't
// said, the question gets notes asking them, never an answer padded with work. Fictional candidate (Alex Morgan).
import { describe, expect, it } from "vitest";
import { PERSONAL_NOTES, buildQuestionPrompt, checkAnswers } from "../electron/question-agent";
import type { ApplicationQuestion } from "../electron/application-questions";
import { readStoryFields, storyUpdate } from "../src/shared/profile-fields";
import { candidateNarrativePillarsSchema } from "../src/shared/schemas";

const QUESTION: ApplicationQuestion = { id: "q:1", label: "What do you like to do outside of work?", wordLimit: 60, writeYourself: false, required: true };
const ROWS = [{ evidenceId: "context:work:imports", claim: "Fixed a stalled customer data import.", scope: "One customer.", employer: "Northstar Labs", timeline: "2024", eligibility: "eligible" }];
const context = { evidenceIds: new Set(["context:work:imports"]), stories: [], snapshot: null };
const padded = { id: "q:1", decision: "answer" as const, kind: "personal" as const, reason: null, text: "Outside work I keep fixing customer imports, which I enjoy.", notes: [], evidenceIds: ["context:work:imports"], storyIds: [] };

describe("personal questions (#385)", () => {
  it("with nothing about outside work, the answer becomes notes asking the candidate", () => {
    const [answer] = checkAnswers([QUESTION], [padded], context);
    expect(answer).toMatchObject({ decision: "notes", text: null, notes: PERSONAL_NOTES, evidenceIds: [] });
    const prompt = buildQuestionPrompt({ company: "Northstar", title: "Analyst", questions: [QUESTION], evidenceRows: ROWS, styleRules: [], stories: [], phrases: [] });
    expect(prompt).toMatch(/personal \(about the candidate as a person.*hasn't said what they do outside work, so decision "notes"/);
    expect(prompt).not.toMatch(/## Outside work/);
  });

  it("with interests, it answers from them and flags work padded in", () => {
    const interests = "I coach a youth soccer team and bake bread on weekends.";
    const prompt = buildQuestionPrompt({ company: "Northstar", title: "Analyst", questions: [QUESTION], evidenceRows: ROWS, styleRules: [], stories: [], phrases: [], interests });
    expect(prompt).toMatch(/answer only from "Outside work" below/);
    expect(prompt).toContain(`## Outside work (the candidate's own words)\n${interests}`);
    const [flagged] = checkAnswers([QUESTION], [padded], { ...context, interests });
    expect(flagged.decision).toBe("answer");
    expect(flagged.issues).toContain("Talks about work; this question asks about you outside work.");
    const [clean] = checkAnswers([QUESTION], [{ ...padded, text: "I coach a youth soccer team and bake bread on weekends.", evidenceIds: [] }], { ...context, interests });
    expect(clean.issues).toEqual([]);
  });

  it("Outside work is one profile field, saved and read in one place", () => {
    const profile = { career: {}, preferences: { coverLetter: { narrativePillars: candidateNarrativePillarsSchema.parse({}) } } } as never;
    expect(readStoryFields(profile).interests).toBe("");
    const saved = storyUpdate({ ...readStoryFields(profile), interests: "  Trail running.  " });
    expect(saved.narrativePillars.interests).toBe("Trail running.");
  });
});
