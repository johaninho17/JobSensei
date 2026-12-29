// Reads and writes the answer bank (`profile/answer_bank.json`, #162). The rules live in src/shared/answer-bank.ts.
import { ANSWER_BANK_FILE, emptyAnswerBank, keepAnswer, standsAlone, type AnswerBank, type SavedAnswer } from "../src/shared/answer-bank";
import { readJson, writeJsonAtomic } from "./persistence";
import { workspaceFile } from "./workspace";

export async function readAnswerBank(workspace: string): Promise<AnswerBank> {
  const stored = await readJson<AnswerBank>(workspaceFile(workspace, ANSWER_BANK_FILE)).catch(() => null);
  if (stored?.schemaVersion !== 1 || !Array.isArray(stored.answers)) return emptyAnswerBank();
  const answers = stored.answers.filter((saved) => typeof saved.question !== "string" || standsAlone(saved.question));
  if (answers.length === stored.answers.length) return stored;
  // Agy reads the file itself, so labels saved before #568 are taken out of it once. The job they came from keeps its own answers.
  const cleaned = { ...stored, answers };
  await writeJsonAtomic(workspaceFile(workspace, ANSWER_BANK_FILE), cleaned);
  return cleaned;
}

/** Saves these answers (each replaces a saved answer to the same question); returns the bank. */
export async function saveToAnswerBank(workspace: string, entries: SavedAnswer[]): Promise<AnswerBank> {
  const before = await readAnswerBank(workspace);
  const bank = entries.filter((entry) => standsAlone(entry.question)).reduce(keepAnswer, before);
  if (bank !== before) await writeJsonAtomic(workspaceFile(workspace, ANSWER_BANK_FILE), bank);
  return bank;
}

export async function deleteSavedAnswer(workspace: string, id: string): Promise<AnswerBank> {
  const bank = await readAnswerBank(workspace);
  const next = { ...bank, answers: bank.answers.filter((saved) => saved.id !== id) };
  await writeJsonAtomic(workspaceFile(workspace, ANSWER_BANK_FILE), next);
  return next;
}

/** A saved answer's text changed on the Saved answers page; everything else about it stays. */
export async function updateSavedAnswer(workspace: string, id: string, answer: string, expected: string): Promise<AnswerBank> {
  const text = answer.trim();
  if (!text) throw new Error("An answer can't be empty. Remove it instead.");
  const bank = await readAnswerBank(workspace);
  const saved = bank.answers.find((entry) => entry.id === id);
  if (!saved || saved.answer !== expected) throw new Error("This answer changed since you opened it. Nothing was saved.");
  const next = { ...bank, answers: bank.answers.map((entry) => (entry === saved ? { ...entry, answer: text } : entry)) };
  await writeJsonAtomic(workspaceFile(workspace, ANSWER_BANK_FILE), next);
  return next;
}
