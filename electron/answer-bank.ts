// Reads and writes the answer bank (`profile/answer_bank.json`, #162). The rules live in src/shared/answer-bank.ts.
import { ANSWER_BANK_FILE, emptyAnswerBank, keepAnswer, type AnswerBank, type SavedAnswer } from "../src/shared/answer-bank";
import { readJson, writeJsonAtomic } from "./persistence";
import { workspaceFile } from "./workspace";

export async function readAnswerBank(workspace: string): Promise<AnswerBank> {
  const stored = await readJson<AnswerBank>(workspaceFile(workspace, ANSWER_BANK_FILE)).catch(() => null);
  return stored?.schemaVersion === 1 && Array.isArray(stored.answers) ? stored : emptyAnswerBank();
}

/** Saves these answers (each replaces a saved answer to the same question); returns the bank. */
export async function saveToAnswerBank(workspace: string, entries: SavedAnswer[]): Promise<AnswerBank> {
  const before = await readAnswerBank(workspace);
  const bank = entries.reduce(keepAnswer, before);
  if (bank !== before) await writeJsonAtomic(workspaceFile(workspace, ANSWER_BANK_FILE), bank);
  return bank;
}

export async function deleteSavedAnswer(workspace: string, id: string): Promise<AnswerBank> {
  const bank = await readAnswerBank(workspace);
  const next = { ...bank, answers: bank.answers.filter((saved) => saved.id !== id) };
  await writeJsonAtomic(workspaceFile(workspace, ANSWER_BANK_FILE), next);
  return next;
}
