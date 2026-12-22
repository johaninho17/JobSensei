// Questions for new users (#120): up to 10 at the start, chosen by what's missing, fewer as the sources fill,
// "Ask me more" for another batch, never one twice; answers go to answer filing. Fictional candidate data only.
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readAnswerInbox } from "../electron/answer-filing";
import { candidateProfileSchema } from "../src/shared/schemas";
import { answerQuestion, askMoreQuestions, refreshQuestions, removeQuestion } from "../electron/profile-questions";
import { agyInputs } from "../src/shared/agy-inputs";
import { STARTER_QUESTIONS, pickStarterQuestions, starterCount, starterCoverage } from "../src/shared/starter-questions";

const empty = () => mkdtemp(join(tmpdir(), "sensei-starter-"));

describe("starter questions (#120)", () => {
  it("a new user gets 10, in the mix, and no Ask me more while they're open", async () => {
    const root = await empty();
    const view = await refreshQuestions(root, { jobs: [], profile: null });
    const starter = view.questions.filter((question) => question.kind === "starter");
    expect(starter).toHaveLength(10);
    expect(starter.filter((question) => question.id.startsWith("starter:stories:"))).toHaveLength(3);
    expect(starter.filter((question) => question.id.startsWith("starter:goals:"))).toHaveLength(2);
    expect(view.askMore).toBe(0);
  });

  it("asks fewer as coverage fills, and none when it's full", () => {
    expect(starterCount(starterCoverage(agyInputs({}), 0))).toBe(10);
    const some = agyInputs({ storyBank: { path: null, count: 6 }, careerContext: { path: null, count: 5 }, voiceProfile: { path: null, count: 1 } });
    expect(starterCount(starterCoverage(some, 2))).toBe(4);
    const full = agyInputs({ storyBank: { path: null, count: 8 }, careerContext: { path: null, count: 9 }, voiceProfile: { path: null, count: 1 }, outsideWork: { path: null, count: 1 }, getBetter: { path: null, count: 4 } });
    expect(starterCount(starterCoverage(full, 4))).toBe(0);
  });

  it("answers are queued for filing, skips keep their reason, and Ask me more never repeats a question", async () => {
    const root = await empty();
    const first = (await refreshQuestions(root, { jobs: [], profile: null })).questions.filter((question) => question.kind === "starter");
    expect(await answerQuestion(root, first[0]!.id, "I spend most of my week helping customers set things up.")).toEqual({ queued: true });
    expect((await readAnswerInbox(root)).map((answer) => answer.status)).toEqual(["pending"]);
    for (const question of first.slice(1)) await removeQuestion(root, question.id, "Doesn't apply to me");
    const after = await refreshQuestions(root, { jobs: [], profile: null });
    expect(after.askMore).toBe(10);
    expect(await askMoreQuestions(root, null)).toBe(10);
    const second = (await refreshQuestions(root, { jobs: [], profile: null })).questions.filter((question) => question.kind === "starter");
    expect(second.some((question) => first.some((earlier) => earlier.id === question.id))).toBe(false);
  });

  it("still asks a user whose old Settings choice was \"never\" (#567: that choice has no control left to undo it)", async () => {
    const root = await empty();
    const demo = candidateProfileSchema.parse(JSON.parse(await readFile("examples/demo-workspace/profile/candidate.json", "utf8")));
    const profile = { ...demo, preferences: { ...demo.preferences, voice: { ...demo.preferences.voice, interactiveQuestions: "never" as const } } };
    const view = await refreshQuestions(root, { jobs: [], profile });
    expect(view.questions.length).toBeGreaterThan(0);
  });

  it("the bank works for any field and a full story bank asks one story", () => {
    expect(STARTER_QUESTIONS.length).toBeGreaterThanOrEqual(45);
    expect(STARTER_QUESTIONS.map((question) => question.text).join(" ")).not.toMatch(/\[|\bSaaS\b|\bAPI\b/);
    expect(pickStarterQuestions(new Set(), 10, true).filter((question) => question.category === "stories")).toHaveLength(1);
  });
});
