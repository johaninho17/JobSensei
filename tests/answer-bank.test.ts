import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { QuestionAgent, type AgyRunner } from "../electron/question-agent";
import { readAnswerBank } from "../electron/answer-bank";
import { emptyAnswerBank, findSaved, isWhyUs, keepAnswer, questionSimilarity, tooClose, type SavedAnswer } from "../src/shared/answer-bank";

// #162: answers the candidate used are saved once and reused on later jobs; why-us answers are rewritten, never pasted.
const ROWS = [{ evidenceId: "context:work:imports", claim: "Fixed a stalled customer data import by finding a bad date column and writing the fix guide.", scope: "One customer.", employer: "Northstar Labs", timeline: "2024", eligibility: "eligible" }];
const EXPERIENCE = "A customer's data import kept failing, so I traced it to a bad date column, fixed it with them, and wrote a guide so support could repeat it.";
const WHY = "Northstar helps small clinics keep their records clean, and I like work where fixing data means a clinic can trust what it sees.";

async function job(root: string, jobId: string, company: string) {
  const write = async (path: string, content: string) => { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), content); };
  await write(`jobs/${jobId}/original_jd.md`, `# Support Analyst\n\n## About us\n${company} serves clinics.\n`);
  await write(`jobs/${jobId}/.sensei/application_context.json`, JSON.stringify({ job: { company, title: "Support Analyst" }, evidenceRows: ROWS, styleRules: [] }));
  await write(`jobs/${jobId}/.sensei/evidence_snapshot.json`, JSON.stringify({ jobId, evidenceRows: ROWS }));
}

const saved = (question: string, answer: string, extra: Partial<SavedAnswer> = {}): SavedAnswer => ({ id: "answer-1", question, answer, kind: "experience", company: "Northstar Labs", jobId: "a", evidenceIds: [], storyIds: [], savedAt: "2026-12-01T00:00:00.000Z", ...extra });

describe("answer bank matching", () => {
  it("treats the same question at another company, and close rewordings, as a match", () => {
    expect(questionSimilarity("Why do you want to work at Northstar Labs?", "Why do you want to work at Riverbend Health?", "Northstar Labs", "Riverbend Health")).toBe(1);
    expect(questionSimilarity("Tell us about a time you handled a difficult customer.", "Describe a time you dealt with a difficult customer (150 words max)")).toBeGreaterThanOrEqual(0.7);
    expect(questionSimilarity("Describe your experience with SQL.", "Describe your experience with Python.")).toBeLessThan(0.7);
  });

  it("finds the closest saved answer only when it is close enough", () => {
    const bank = { ...emptyAnswerBank(), answers: [saved("Tell us about a time you handled a difficult customer.", EXPERIENCE)] };
    expect(findSaved(bank, "Describe a time you dealt with a difficult customer.", "Riverbend Health")?.saved.answer).toBe(EXPERIENCE);
    expect(findSaved(bank, "What is your favourite programming language?", "Riverbend Health")).toBeNull();
  });

  it("knows a why-us question by its words or by the saved answer's kind", () => {
    expect(isWhyUs("What about Riverbend Health's mission makes you want to work here?", "Riverbend Health")).toBe(true);
    expect(isWhyUs("Why are you interested in this role?", null)).toBe(true);
    expect(isWhyUs("Tell us about a difficult customer.", null)).toBe(false);
    expect(isWhyUs("Anything else?", null, saved("Anything else?", WHY, { kind: "motivation" }))).toBe(true);
  });

  it("replaces a saved answer to the same question and keeps the bank when nothing changed", () => {
    const first = keepAnswer(emptyAnswerBank(), saved("Why do you want to work at Northstar Labs?", WHY));
    expect(keepAnswer(first, saved("Why do you want to work at Northstar Labs?", WHY, { id: "answer-2" }))).toBe(first);
    const next = keepAnswer(first, saved("Why do you want to work at Northstar Labs?", "A newer answer.", { id: "answer-2" }));
    expect(next.answers).toHaveLength(1);
    expect(next.answers[0]).toMatchObject({ id: "answer-1", answer: "A newer answer." });
  });

  it("flags a rewrite that repeats the saved answer", () => {
    expect(tooClose(WHY, WHY.replace("Northstar", "Riverbend"))).toBe(true);
    expect(tooClose("Riverbend's focus on rural clinics matches the work I want: making data something a small team can trust.", WHY)).toBe(false);
  });
});

describe("answer bank in the question agent", () => {
  it("saves a copied answer, reuses it on the next job, and sends why-us to Agy with the saved answer", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-answer-bank-"));
    await job(root, "northstar-support", "Northstar Labs");
    await job(root, "riverbend-support", "Riverbend Health");
    const prompts: string[] = [];
    let reply: unknown = { answers: [
      { id: "q:1", decision: "answer", kind: "experience", text: EXPERIENCE, notes: [], evidenceIds: ["context:work:imports"], storyIds: [] },
      { id: "q:2", decision: "answer", kind: "motivation", text: WHY, notes: [], evidenceIds: [], storyIds: [] },
    ] };
    const runner: AgyRunner = async (prompt) => { prompts.push(prompt); return { conversationId: null, response: JSON.stringify(reply) }; };
    const agent = new QuestionAgent({ workspace: () => root, runner: async () => runner, profile: async () => null });

    await agent.ask("northstar-support", "Tell us about a time you handled a difficult customer.\n\nWhy do you want to work at Northstar Labs?\n\nHow did you hear about this job?");
    expect(await agent.keep("northstar-support", "q:1")).toBe(1);
    expect(await agent.keep("northstar-support", "q:2")).toBe(1);
    // A form-fact question never goes in the bank.
    expect(await agent.keep("northstar-support", "q:3")).toBe(0);
    const bank = await readAnswerBank(root);
    expect(bank.answers.map((answer) => [answer.kind, answer.company])).toEqual([["motivation", "Northstar Labs"], ["experience", "Northstar Labs"]]);

    // Next job: the experience question is answered from the bank; only the why-us one reaches Agy, with the saved answer.
    reply = { answers: [{ id: "q:2", decision: "answer", kind: "motivation", text: WHY.replace("Northstar", "Riverbend"), notes: [], evidenceIds: [], storyIds: [] }] };
    await agent.ask("riverbend-support", "Describe a time you dealt with a difficult customer.\n\nWhy do you want to work at Riverbend Health?");
    const state = await agent.get("riverbend-support");
    expect(state!.answers.find((answer) => answer.id === "q:1")).toMatchObject({ source: "bank", bankedFrom: "Northstar Labs", text: EXPERIENCE });
    expect(prompts[1]).not.toContain("difficult customer");
    expect(prompts[1]).toContain("The candidate's earlier answer to this question, written for another company");
    expect(prompts[1]).toContain(WHY);
    // Agy pasted it back: the answer is flagged, not passed as new.
    expect(state!.answers.find((answer) => answer.id === "q:2")!.issues).toContain("Repeats your saved answer from another job almost word for word; rewrite it for this company.");

    // "Write a new one" sends the bank answer's question to Agy instead.
    reply = { answers: [{ id: "q:1", decision: "answer", kind: "experience", text: EXPERIENCE, notes: [], evidenceIds: ["context:work:imports"], storyIds: [] }] };
    await agent.answerAnyway("riverbend-support", "q:1");
    expect(prompts[2]).toContain("difficult customer");
  });

  it("sends the candidate's base cover letter with the questions (#405)", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-answer-bank-"));
    await job(root, "northstar-support", "Northstar Labs");
    await mkdir(join(root, "cover-letters"), { recursive: true });
    await writeFile(join(root, "cover-letters", "base_cover_letter.md"), "Dear team,\n\nI moved from code to customers because I like seeing the people I work with succeed every week.\n\nSincerely,\nAlex Morgan\n");
    const prompts: string[] = [];
    const runner: AgyRunner = async (prompt) => { prompts.push(prompt); return { conversationId: null, response: JSON.stringify({ answers: [{ id: "q:1", decision: "answer", kind: "motivation", text: WHY, notes: [], evidenceIds: [], storyIds: [] }] }) }; };
    const agent = new QuestionAgent({ workspace: () => root, runner: async () => runner, profile: async () => null });
    await agent.ask("northstar-support", "Why do you want to work at Northstar Labs?");
    expect(prompts[0]).toMatch(/base cover letter[\s\S]*I moved from code to customers/);
  });

  it("after the answers file is edited, saves only the answers the edit changed", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-answer-bank-"));
    await job(root, "northstar-support", "Northstar Labs");
    const runner: AgyRunner = async () => ({ conversationId: null, response: JSON.stringify({ answers: [
      { id: "q:1", decision: "answer", kind: "experience", text: EXPERIENCE, notes: [], evidenceIds: ["context:work:imports"], storyIds: [] },
      { id: "q:2", decision: "answer", kind: "approach", text: "I would start by asking what the customer needs.", notes: [], evidenceIds: ["context:work:imports"], storyIds: [] },
    ] }) });
    const agent = new QuestionAgent({ workspace: () => root, runner: async () => runner, profile: async () => null });
    await agent.ask("northstar-support", "Tell us about a time you handled a difficult customer.\n\nHow would you onboard a new customer?");
    const file = join(root, "jobs", "northstar-support", "application_answers.md");
    await writeFile(file, (await readFile(file, "utf8")).replace("I would start by asking what the customer needs.", "I start by asking what the customer needs to get done."));
    expect(await agent.keep("northstar-support")).toBe(1);
    expect((await readAnswerBank(root)).answers).toMatchObject([{ question: "How would you onboard a new customer?", answer: "I start by asking what the customer needs to get done.", kind: "approach" }]);
  });
});
