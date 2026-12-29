// A made-up Agy home in Agy's own layout: one SQLite file per conversation, a search index, and the last-used record.
import { mkdir, mkdtemp, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const varint = (value: number): number[] => value < 128 ? [value] : [(value & 0x7f) | 0x80, ...varint(value >>> 7)];
export const field = (number: number, value: Uint8Array) => Uint8Array.from([(number << 3) | 2, ...varint(value.length), ...value]);
export const text = (value: string) => new TextEncoder().encode(value);
export const payload = (prompt: string) => Uint8Array.from([...field(1, text("c0393a55-8ad2-4438-89f8-0270e0faa9f4")), ...field(4, Uint8Array.from([...field(1, text(prompt)), ...field(2, text("execute_url(*)"))]))]);

/** `prompt`: what was asked, one or several requests. `daysOld`: when it was last touched. */
export async function agyStore(entries: Array<{ id: string; folder: string; prompt: string | string[]; daysOld?: number }>, last: Record<string, string> = {}) {
  const root = await mkdtemp(join(tmpdir(), "agy-conv-"));
  const cli = join(root, ".gemini", "antigravity-cli");
  await mkdir(join(cli, "conversations"), { recursive: true });
  await mkdir(join(cli, "cache"), { recursive: true });
  const index = new DatabaseSync(join(cli, "conversation_summaries.db"));
  index.exec("CREATE TABLE conversation_summaries (conversation_id text PRIMARY KEY, preview text)");
  for (const entry of entries) {
    const path = join(cli, "conversations", `${entry.id}.db`);
    const prompts = [entry.prompt].flat();
    const db = new DatabaseSync(path);
    db.exec("CREATE TABLE steps (idx integer PRIMARY KEY, step_type integer, step_payload blob); CREATE TABLE trajectory_metadata_blob (id text PRIMARY KEY, data blob);");
    prompts.forEach((prompt, at) => db.prepare("INSERT INTO steps VALUES (?, 14, ?)").run(at, payload(prompt)));
    db.prepare("INSERT INTO trajectory_metadata_blob VALUES ('main', ?)").run(Uint8Array.from([...field(1, text(`file://${entry.folder}`))]));
    db.close();
    const at = new Date(Date.now() - (entry.daysOld ?? 0) * 86_400_000);
    await utimes(path, at, at);
    await mkdir(join(cli, "brain", entry.id), { recursive: true });
    index.prepare("INSERT INTO conversation_summaries VALUES (?, ?)").run(entry.id, prompts[0]!);
  }
  index.close();
  await writeFile(join(cli, "cache", "last_conversations.json"), JSON.stringify(last));
  return { root, cli };
}

/** The ids left in the search index. */
export function indexed(cli: string): string[] {
  const index = new DatabaseSync(join(cli, "conversation_summaries.db"), { readOnly: true });
  try { return (index.prepare("SELECT conversation_id FROM conversation_summaries").all() as Array<{ conversation_id: string }>).map((row) => row.conversation_id).sort(); } finally { index.close(); }
}
