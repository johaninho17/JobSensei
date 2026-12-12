/**
 * What Agy said and did in the panel's conversation, read from its own store (#488), so the chat shows Agy's real reply
 * and a short list of its steps instead of text scraped off the terminal screen. Sending is unchanged: the panel still
 * types into Agy. Each conversation is one SQLite file; a user step (type 14) holds the prompt at field 19.2, and a
 * model step (type 15) holds the reply at 20.1, private reasoning at 20.3 (never shown), and each tool call's
 * arguments at 20.7.3 (Agy's own `toolSummary` names the step).
 */
import { basename, join } from "node:path";
import { listConversations } from "./agy-conversations";

export type AgyTurn = { prompt: string; steps: string[]; reply: string | null };

type Field = { path: string; bytes: Uint8Array };

/** Length-delimited fields of a protobuf message with their field-number paths ("20.1"), nested messages opened. */
export function protobufFields(bytes: Uint8Array, prefix = "", depth = 0, out: Field[] = []): Field[] | null {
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
    if (key === null) return null;
    const wire = key % 8;
    const field = Math.floor(key / 8);
    if (wire === 0) { if (varint() === null) return null; continue; }
    if (wire === 1) { at += 8; continue; }
    if (wire === 5) { at += 4; continue; }
    if (wire !== 2) return null;
    const length = varint();
    if (length === null || at + length > bytes.length) return null;
    const value = bytes.subarray(at, at + length);
    at += length;
    const path = prefix ? `${prefix}.${field}` : String(field);
    out.push({ path, bytes: value });
    if (depth < 8 && length > 1) {
      const nested: Field[] = [];
      if (protobufFields(value, path, depth + 1, nested)) out.push(...nested);
    }
  }
  return out;
}

const text = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: false }).decode(bytes);
const readable = (value: string) => /^[\p{L}\p{N}\p{P}\p{S}\p{Zs}\n\t]+$/u.test(value);

/** A step's name from its tool arguments: Agy's own summary, else what it ran, read, or wrote. */
export function stepLabel(argsJson: string): string | null {
  let args: Record<string, unknown>;
  try { args = JSON.parse(argsJson) as Record<string, unknown>; } catch { return null; }
  const summary = typeof args.toolSummary === "string" ? args.toolSummary.trim() : "";
  if (summary) return summary.charAt(0).toUpperCase() + summary.slice(1);
  if (typeof args.CommandLine === "string") { const command = args.CommandLine.replace(/\s+/g, " ").trim(); return `Ran ${command.length > 60 ? `${command.slice(0, 59)}…` : command}`; }
  const file = [args.TargetFile, args.Path, args.AbsolutePath].find((value): value is string => typeof value === "string");
  if (file) return `${typeof args.Content === "string" || typeof args.CodeContent === "string" ? "Wrote" : "Read"} ${basename(file)}`;
  return null;
}

/** The conversation's turns: each prompt with the steps Agy took and its last reply. */
export function turnsFrom(steps: Array<{ type: number; payload: Uint8Array }>): AgyTurn[] {
  const turns: AgyTurn[] = [];
  for (const step of steps) {
    const fields = protobufFields(step.payload) ?? [];
    if (step.type === 14) {
      const prompt = fields.find((field) => field.path === "19.2");
      if (prompt) turns.push({ prompt: text(prompt.bytes).trim(), steps: [], reply: null });
      continue;
    }
    const turn = turns.at(-1);
    if (!turn || step.type !== 15) continue;
    for (const field of fields) {
      if (field.path === "20.1") { const reply = text(field.bytes).trim(); if (reply && readable(reply)) turn.reply = reply; }
      if (field.path === "20.7.3") { const label = stepLabel(text(field.bytes)); if (label && turn.steps.at(-1) !== label) turn.steps.push(label); }
    }
  }
  return turns;
}

/** The latest turn of the panel's conversation in this workspace (the newest one the app did not start in the background). */
export async function latestPanelTurn(agyHome: string, workspacePath: string): Promise<AgyTurn | null> {
  const current = (await listConversations(agyHome, workspacePath)).find((entry) => !entry.background);
  if (!current) return null;
  const { DatabaseSync } = await import("node:sqlite");
  try {
    const db = new DatabaseSync(join(agyHome, ".gemini", "antigravity-cli", "conversations", `${current.id}.db`), { readOnly: true });
    try {
      const rows = db.prepare("SELECT step_type, step_payload FROM steps ORDER BY idx").all() as Array<{ step_type: number; step_payload: Uint8Array }>;
      return turnsFrom(rows.map((row) => ({ type: row.step_type, payload: row.step_payload }))).at(-1) ?? null;
    } finally { db.close(); }
  } catch { return null; }
}
