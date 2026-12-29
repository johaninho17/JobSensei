// Agy's past conversations for the open workspace (Agy page → Conversations, #34, #559): list them with their
// first prompt, date, and job; the record of the ones the app started; and the one way to delete any of them.
// Which old ones go by themselves is agy-cleanup.ts. Resuming one is Agy's own `--conversation <id>` flag (terminal.ts).
// Each conversation is one SQLite file in the Agy home (`antigravity-cli/conversations/<id>.db`, read with Node's
// built-in SQLite); its first step holds the prompt, and its metadata names the folder it ran in.
import { lstat, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { backgroundPrompt, backgroundSays, type BackgroundPrompt } from "../src/shared/agy-prompts";
import { requestsToShow, type ConversationRequest } from "../src/shared/agy-conversation-words";
import type { AgyConversationSummary } from "../src/shared/schemas";
import { writeJsonAtomic } from "./persistence";

/** A conversation as the clean-up needs it: what the list shows, and whether the app may ever remove it by itself. */
export type AgyConversation = AgyConversationSummary & {
  /** In the app's record: a background run of the app started or continued it. */
  recorded: boolean;
  /** Every request in it is one the app sends in the background: nobody wrote in it, and nobody opened it in the panel. */
  onlyApp: boolean;
};

const ID = /^[A-Za-z0-9-]{8,80}$/;
const cliFolder = (agyHome: string) => join(agyHome, ".gemini", "antigravity-cli");

/** Strings in a protobuf message, in order, looking inside nested messages. */
export const protobufStrings = (bytes: Uint8Array): string[] => messageStrings(bytes, 0).strings;

/** `whole`: the bytes are a message to the end. Text that only starts like one is text, not a message. */
function messageStrings(bytes: Uint8Array, depth: number): { strings: string[]; whole: boolean } {
  const out: string[] = [];
  let at = 0;
  const varint = (): number | null => {
    let value = 0;
    let shift = 0;
    while (at < bytes.length && shift < 50) {
      const byte = bytes[at++]!;
      value += (byte & 0x7f) * 2 ** shift;
      if (!(byte & 0x80)) return value;
      shift += 7;
    }
    return null;
  };
  while (at < bytes.length) {
    const key = varint();
    if (key === null) return { strings: out, whole: false };
    const wire = key % 8;
    if (wire === 0) { if (varint() === null) return { strings: out, whole: false }; continue; }
    if (wire === 1) { at += 8; continue; }
    if (wire === 5) { at += 4; continue; }
    if (wire !== 2) return { strings: out, whole: false };
    const length = varint();
    if (length === null || length < 0 || at + length > bytes.length) return { strings: out, whole: false };
    const field = bytes.subarray(at, at + length);
    at += length;
    const inside = depth < 6 && length > 1 ? messageStrings(field, depth + 1) : null;
    const nested = inside?.whole ? inside.strings : [];
    const text = new TextDecoder("utf-8", { fatal: false }).decode(field);
    if (nested.length && !/^[\p{L}\p{N}\p{P}\p{Zs}\n\t]+$/u.test(text)) out.push(...nested);
    else if (/^[\p{L}\p{N}\p{P}\p{S}\p{Zs}\n\t]+$/u.test(text)) out.push(text);
    else if (inside) out.push(...inside.strings);
  }
  return { strings: out, whole: at === bytes.length };
}

/** The prompt among a user step's strings: the first one that reads as words, not an ID or a permission rule. */
export function promptFrom(strings: string[]): string | null {
  return strings.find((value) => /\s/.test(value.trim()) && value.trim().length > 3 && !/^[0-9a-f-]{32,36}$/i.test(value) && !/^[a-z_]+\(.*\)$/.test(value)) ?? null;
}

/**
 * The app's record, inside Agy's own folder and listed in AGY_HISTORY_ENTRIES, so in the Recruiter Edition it moves with
 * each candidate's history. `conversations`: started in the background, with when each was last used. `opened`: the ones
 * the person opened in the Agy panel, theirs from then on. `older`: their answer, per workspace, about old background
 * conversations from before the record.
 */
const recordPath = (agyHome: string) => join(cliFolder(agyHome), "jobsensei-headless.json");
type ConversationRecord = { conversations: Record<string, string>; opened: Record<string, string>; older: Record<string, "delete" | "keep"> };

export async function readRecord(agyHome: string): Promise<ConversationRecord> {
  const part = <T>(value: unknown): Record<string, T> => (value && typeof value === "object" ? value as Record<string, T> : {});
  try {
    const parsed = JSON.parse(await readFile(recordPath(agyHome), "utf8")) as Partial<ConversationRecord>;
    return { conversations: part(parsed.conversations), opened: part(parsed.opened), older: part(parsed.older) };
  } catch { return { conversations: {}, opened: {}, older: {} }; }
}

// Several background runs can end at once: changes to the record wait for each other, so none is lost.
let lastChange: Promise<unknown> = Promise.resolve();
export function changeRecord(agyHome: string, change: (record: ConversationRecord) => void): Promise<void> {
  const next = lastChange.catch(() => undefined).then(async () => {
    const record = await readRecord(agyHome);
    change(record);
    await writeJsonAtomic(recordPath(agyHome), record);
  });
  lastChange = next;
  return next;
}

/** Notes a conversation a background run used, with when it was last used (the question agent reuses one per job). */
export async function recordHeadlessConversation(agyHome: string, id: string, now = new Date()): Promise<void> {
  if (ID.test(id)) await changeRecord(agyHome, (record) => { record.conversations[id] = now.toISOString(); });
}

/** The person opens this conversation in the panel: it is theirs from now on, and no clean-up touches it. */
export async function markOpened(agyHome: string, id: string, now = new Date()): Promise<void> {
  if (ID.test(id)) await changeRecord(agyHome, (record) => { delete record.conversations[id]; record.opened[id] = now.toISOString(); });
}

/** Whether metadata names this folder (or a folder inside it), not a folder whose name only starts the same. */
export function ranIn(metadata: string, folderUrl: string): boolean {
  for (let at = metadata.indexOf(folderUrl); at >= 0; at = metadata.indexOf(folderUrl, at + 1)) {
    const next = metadata.charAt(at + folderUrl.length);
    if (next === "" || next === "/" || next < " ") return true;
  }
  return false;
}

/** The workspace's conversations, newest first. */
export async function listConversations(agyHome: string, workspacePath: string): Promise<AgyConversation[]> {
  const { DatabaseSync } = await import("node:sqlite");
  const folder = join(cliFolder(agyHome), "conversations");
  const record = await readRecord(agyHome);
  const places = [`file://${workspacePath}`, pathToFileURL(workspacePath).href].map((place) => place.replace(/\/$/, ""));
  const out: AgyConversation[] = [];
  for (const name of (await readdir(folder).catch(() => [] as string[])).filter((entry) => entry.endsWith(".db"))) {
    const id = name.slice(0, -3);
    if (!ID.test(id)) continue;
    const path = join(folder, name);
    let prompt: string | null = null;
    let inWorkspace = false;
    let kind: BackgroundPrompt | null = null;
    let onlyApp = false;
    let requests = 0;
    let shown: ConversationRequest[] = [];
    try {
      const db = new DatabaseSync(path, { readOnly: true });
      try {
        const meta = db.prepare("SELECT data FROM trajectory_metadata_blob LIMIT 1").get() as { data?: Uint8Array } | undefined;
        const where = meta?.data ? Buffer.from(meta.data).toString("utf8") : "";
        inWorkspace = places.some((place) => ranIn(where, place));
        if (inWorkspace) {
          const asked = (db.prepare("SELECT step_payload FROM steps WHERE step_type = 14 ORDER BY idx").all() as Array<{ step_payload?: Uint8Array }>).map((step) => step.step_payload ? promptFrom(protobufStrings(step.step_payload)) : null);
          prompt = asked[0] ?? null;
          kind = prompt ? backgroundPrompt(prompt) : null;
          requests = asked.length;
          shown = requestsToShow(asked.filter((request) => request !== null));
          // A request that can't be read counts as the person's.
          onlyApp = asked.length > 0 && !record.opened[id] && asked.every((request) => request !== null && backgroundPrompt(request) !== null);
        }
      } finally { db.close(); }
    } catch { continue; }
    if (!inWorkspace) continue;
    const info = await stat(path).catch(() => null);
    if (!info) continue;
    const text = (prompt ?? "").replace(/\s+/g, " ").trim();
    out.push({
      id,
      prompt: text ? (text.length > 140 ? `${text.slice(0, 139)}…` : text) : "(no prompt yet)",
      jobId: text.match(/\(job:\s*([A-Za-z0-9._-]+)\)/)?.[1] ?? null,
      requests: shown,
      startedAt: (info.birthtimeMs ? info.birthtime : info.mtime).toISOString(),
      lastUsedAt: info.mtime.toISOString(),
      // One in the record whose wording the app no longer knows is still the app's, as long as it holds that one request.
      background: onlyApp || (Boolean(record.conversations[id]) && !record.opened[id] && requests <= 1),
      says: kind ? backgroundSays(kind) : null,
      recorded: Boolean(record.conversations[id]),
      onlyApp,
    });
  }
  return out.sort((left, right) => right.lastUsedAt.localeCompare(left.lastUsedAt));
}

/** Whether a conversation with this ID exists in the home (so a resume never starts Agy on a made-up ID). */
export async function conversationExists(agyHome: string, id: string): Promise<boolean> {
  return ID.test(id) && Boolean(await stat(join(cliFolder(agyHome), "conversations", `${id}.db`)).catch(() => null));
}

/** Every file and folder Agy keeps for one conversation, except its search index and "last conversation" record. */
const conversationFiles = (agyHome: string, id: string): string[] => {
  const cli = cliFolder(agyHome);
  return [join(cli, "conversations", `${id}.db`), join(cli, "conversations", `${id}.db-shm`), join(cli, "conversations", `${id}.db-wal`), join(cli, "annotations", `${id}.pbtxt`), join(cli, "brain", id), join(cli, "implicit", `${id}.pb`)];
};

/** How much disk space a conversation takes, its own folder included. */
export async function conversationBytes(agyHome: string, id: string): Promise<number> {
  const size = async (path: string): Promise<number> => {
    const info = await lstat(path).catch(() => null);
    if (!info?.isDirectory()) return info?.size ?? 0;
    return (await Promise.all((await readdir(path).catch(() => [] as string[])).map((name) => size(join(path, name))))).reduce((sum, bytes) => sum + bytes, 0);
  };
  return (await Promise.all(conversationFiles(agyHome, id).map(size))).reduce((sum, bytes) => sum + bytes, 0);
}

/** Agy's search index keeps each conversation's title, preview, and text. Fails when another program holds it. */
async function removeFromIndex(cli: string, ids: string[]): Promise<void> {
  const path = join(cli, "conversation_summaries.db");
  if (!await stat(path).catch(() => null)) return;
  const { DatabaseSync } = await import("node:sqlite");
  try {
    const db = new DatabaseSync(path);
    try {
      db.exec("PRAGMA busy_timeout = 3000");
      for (const table of ["conversation_summaries", "conversation_parents", "conversations_fts"]) {
        for (const id of ids) {
          try { db.prepare(`DELETE FROM ${table} WHERE conversation_id = ?`).run(id); } catch (error) { if (isBusy(error)) throw error; /* else: no such table in this Agy version */ }
        }
      }
    } finally { db.close(); }
  } catch (error) { if (isBusy(error)) throw error; /* else: not an index this app can read */ }
}
const isBusy = (error: unknown) => /locked|busy/i.test(error instanceof Error ? error.message : String(error));

/** The ids Agy would continue in each folder (`--continue`). */
export async function lastConversations(agyHome: string): Promise<string[]> {
  try { return Object.values(JSON.parse(await readFile(join(cliFolder(agyHome), "cache", "last_conversations.json"), "utf8")) as Record<string, string>); } catch { return []; }
}

/**
 * The one way a conversation is deleted, chosen by hand or by the clean-up: its words in the search index, its files,
 * and every record of it. The index goes first; when it can't be changed, nothing is deleted.
 */
export async function deleteConversations(agyHome: string, ids: string[]): Promise<string[]> {
  const cli = cliFolder(agyHome);
  const removed = ids.filter((value) => ID.test(value));
  if (!removed.length) return [];
  await removeFromIndex(cli, removed);
  for (const id of removed) for (const path of conversationFiles(agyHome, id)) await rm(path, { recursive: true, force: true });
  // "Most recent conversation" per folder (used by --continue) must not point at a deleted one.
  const lastPath = join(cli, "cache", "last_conversations.json");
  try {
    const last = JSON.parse(await readFile(lastPath, "utf8")) as Record<string, string>;
    const kept = Object.fromEntries(Object.entries(last).filter(([, id]) => !removed.includes(id)));
    if (Object.keys(kept).length !== Object.keys(last).length) await writeFile(lastPath, `${JSON.stringify(kept, null, 2)}\n`);
  } catch { /* no record yet */ }
  await changeRecord(agyHome, (record) => { for (const id of removed) { delete record.conversations[id]; delete record.opened[id]; } });
  return removed;
}
