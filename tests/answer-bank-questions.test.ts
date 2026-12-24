import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readAnswerBank, saveToAnswerBank } from "../electron/answer-bank";
import { standsAlone, type SavedAnswer } from "../src/shared/answer-bank";

const JUNK = ["Option A — First 30 Days", "Option D: Operating Under Constraints", "Part 2", "What was the problem?", "What did you specifically do?", "What measurable outcome did it produce?", "If you were removed from that system today, what would materially degrade?"];
const REAL = ["Why do you want to work here?", "Why us?", "Pronouns", "Salary expectations?", "Recent technical work", "Describe a system you built. What would break if that system stopped?", "What did you build, and what effect did it have?", "Describe a time you handled a hard customer. What did you do?", "What was your biggest achievement last year?", "Part of this role is on call. Is that fine?", "Provide any evidence of exceptional ability"];
const entry = (question: string): SavedAnswer => ({ id: question, question, answer: "An answer.", kind: "other", company: null, jobId: "job-1", evidenceIds: [], storyIds: [], savedAt: "2026-01-01T00:00:00.000Z" });

// #568: form option labels and sub-prompts were saved as questions.
describe("only real questions are saved", () => {
  let workspace = "";
  beforeEach(async () => { workspace = await mkdtemp(join(tmpdir(), "sensei-bank-")); await mkdir(join(workspace, "profile")); });
  afterEach(() => rm(workspace, { recursive: true, force: true }));

  it.each(JUNK)("leaves out %s", (question) => expect(standsAlone(question)).toBe(false));
  it.each(REAL)("keeps %s", (question) => expect(standsAlone(question)).toBe(true));

  it("never saves one, and drops the ones saved before", async () => {
    await writeFile(join(workspace, "profile", "answer_bank.json"), JSON.stringify({ schemaVersion: 1, answers: [...JUNK, REAL[0]!].map(entry) }));
    expect((await readAnswerBank(workspace)).answers.map((saved) => saved.question)).toEqual([REAL[0]]);
    expect(JSON.parse(await readFile(join(workspace, "profile", "answer_bank.json"), "utf8")).answers).toHaveLength(1);
    expect((await saveToAnswerBank(workspace, [entry(JUNK[0]!), entry(REAL[3]!)])).answers.map((saved) => saved.question)).toEqual([REAL[3], REAL[0]]);
  });
});
