import { join } from "node:path";
import type { BulletBank } from "../src/shared/schemas";
import { bulletBankSchema } from "../src/shared/schemas";
import { readJson, writeJsonAtomic } from "./persistence";

export const bulletBankRelativePath = "profile/bullet_bank.json";

export async function readBulletBank(workspacePath: string): Promise<BulletBank> {
  const target = join(workspacePath, bulletBankRelativePath);
  const stored = await readJson<unknown>(target);
  const parsed = bulletBankSchema.safeParse(stored);
  // A saved bank is returned as it is; nothing is added to it (#368).
  if (parsed.success) return parsed.data;

  const initialBank: BulletBank = {
    schemaVersion: 1,
    themes: [],
    bullets: [],
    updatedAt: new Date().toISOString(),
  };
  await writeJsonAtomic(target, initialBank).catch(() => undefined);
  return initialBank;
}

export async function saveBulletBank(workspacePath: string, bank: BulletBank): Promise<BulletBank> {
  const target = join(workspacePath, bulletBankRelativePath);
  const verified = bulletBankSchema.parse({
    ...bank,
    updatedAt: new Date().toISOString(),
  });
  await writeJsonAtomic(target, verified);
  return verified;
}

