// Which old conversations the app removes by itself (#559). Only its own background ones, never one the person could miss.
// A conversation goes only when all of this holds; any doubt keeps it:
// - it ran in this workspace, and every request in it starts with the first line of a background prompt of the app
//   (src/shared/agy-prompts.ts), so nobody wrote in it; opening it in the Agy panel also makes it the person's for good
// - no file of a job or of the workspace's state names it, and Agy wouldn't continue it next
// - it was last touched more than 14 days ago and isn't among the newest 20
// - it is in the app's record; ones from before the record only after the person said yes, once per workspace
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { changeRecord, conversationBytes, deleteConversations, lastConversations, listConversations, readRecord, type AgyConversation } from "./agy-conversations";

type Limits = { olderThanDays?: number; keep?: number; now?: Date };
const DAYS = 14;

/** The ids some state file of the workspace or of one of its jobs names. A file that can't be read stops the clean-up. */
async function stillUsed(workspace: string, ids: string[]): Promise<Set<string>> {
  const missing = (error: unknown) => { if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return []; throw error; };
  const jobs = await readdir(join(workspace, "jobs")).catch(missing);
  const used = new Set<string>();
  for (const folder of [join(workspace, ".sensei"), ...jobs.flatMap((job) => [join(workspace, "jobs", job, ".sensei"), join(workspace, "jobs", job, "interviews", ".sensei")])]) {
    for (const entry of await readdir(folder, { withFileTypes: true }).catch(missing)) {
      if (!entry.isFile() || !/\.jsonl?$/.test(entry.name)) continue;
      const text = await readFile(join(folder, entry.name), "utf8");
      for (const id of ids) if (text.includes(id)) used.add(id);
    }
  }
  return used;
}

/** The workspace's old background conversations nobody needs, newest first, in the app's record or not. */
async function oldOnes(agyHome: string, workspace: string, { olderThanDays = DAYS, now = new Date() }: Limits): Promise<AgyConversation[]> {
  const cutoff = now.getTime() - olderThanDays * 86_400_000;
  const record = await readRecord(agyHome);
  const lastUsed = (entry: AgyConversation) => Math.max(Date.parse(entry.lastUsedAt), Date.parse(record.conversations[entry.id] ?? "") || 0);
  const old = (await listConversations(agyHome, workspace)).filter((entry) => entry.onlyApp && lastUsed(entry) < cutoff);
  if (!old.length) return [];
  const used = await stillUsed(workspace, old.map((entry) => entry.id));
  for (const id of await lastConversations(agyHome)) used.add(id);
  return old.filter((entry) => !used.has(entry.id));
}

/** Removes the old ones: the recorded ones beyond the app's newest `keep`, and with a yes also those from before the record. */
export async function pruneHeadlessConversations(agyHome: string, workspace: string, options: Limits = {}): Promise<string[]> {
  const { keep = 20 } = options;
  const older = (await readRecord(agyHome)).older[workspace];
  const newest = new Set((await listConversations(agyHome, workspace)).filter((entry) => entry.background).slice(0, keep).map((entry) => entry.id));
  const old = (await oldOnes(agyHome, workspace, options)).filter((entry) => !newest.has(entry.id) && (entry.recorded || older === "delete"));
  return deleteConversations(agyHome, old.map((entry) => entry.id));
}

/** Old background conversations from before the record, for the one question; null when there are none or it was answered. */
export async function olderConversations(agyHome: string, workspace: string, options: Limits = {}): Promise<{ count: number; bytes: number } | null> {
  if ((await readRecord(agyHome)).older[workspace]) return null;
  const found = (await oldOnes(agyHome, workspace, options)).filter((entry) => !entry.recorded);
  if (!found.length) return null;
  return { count: found.length, bytes: (await Promise.all(found.map((entry) => conversationBytes(agyHome, entry.id)))).reduce((sum, bytes) => sum + bytes, 0) };
}

/** The person's answer, kept for this workspace. A yes deletes the ones the question counted. */
export async function answerOlder(agyHome: string, workspace: string, answer: "delete" | "keep", options: Limits = {}): Promise<string[]> {
  const removed = answer === "delete" ? await deleteConversations(agyHome, (await oldOnes(agyHome, workspace, options)).filter((entry) => !entry.recorded).map((entry) => entry.id)) : [];
  await changeRecord(agyHome, (record) => { record.older[workspace] = answer; });
  return removed;
}
