// The person asks Agy to change one line of the resume or letter (U229). Agy gets that line, their words and their own
// facts, and answers with one line; the app writes it in the line's place and it waits for a choice. One at a time: the
// others wait their turn. What was asked is kept in the job's document-state.json, so closing the app loses no words.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { changeDocumentState } from "./document-state";
import { lineForAgy, writeAgyLine } from "./job-lines";
import type { AgyRunner } from "./headless-agy";
import { lineKey } from "./stretch-score";
import type { NoteDocument } from "../src/shared/line-notes";
import { plainLine } from "../src/shared/job-lines";

export const LINE_SCHEMA = JSON.stringify({ type: "object", properties: { line: { type: ["string", "null"] }, reason: { type: "string" } }, required: ["line", "reason"] });
const replySchema = z.object({ line: z.string().nullable().default(null), reason: z.string().default("") });
const MAX_WORDS = 1000;

export function linePrompt(input: { document: NoteDocument; line: string; words: string; around: string[]; facts: string[] }): string {
  return [
    `Rewrite ONE line of a candidate's ${input.document === "resume" ? "resume" : "cover letter"} as they ask. Read no files and run no commands; everything you need is here.`,
    "", "The line:", input.line, "", "What the candidate asks:", input.words, "",
    "Lines around it, for tone only (do not repeat them):", ...input.around.map((line) => `- ${line}`), "",
    "Facts from the candidate's own files:", ...input.facts.map((fact) => `- ${fact}`), "",
    "Rules:",
    "- Change only what they ask. Keep the rest of the line, its length and its style.",
    "- State only what the line, their request or the facts say. Never add a number, a tool, a company or a result of your own.",
    "- One line of plain text: no bullet mark, no Markdown, no quotes around it.",
    "- When the line can't be changed that way truthfully, or needs no change, answer with \"line\": null and say why in \"reason\", in one short plain sentence to the candidate.",
    "", "Answer with JSON only: {\"line\": \"…\" or null, \"reason\": \"…\"}",
  ].join("\n");
}

/** Agy's answer; an unreadable one throws, so the person is told there was no answer. */
export function parseLineReply(response: string): { line: string | null; reason: string } {
  const json = /\{[\s\S]*\}/.exec(response)?.[0];
  if (!json) throw new Error("Agy gave no answer.");
  const reply = replySchema.parse(JSON.parse(json));
  return { line: reply.line?.replace(/\s+/g, " ").trim().replace(/^[-*•]\s+/, "") || null, reason: reply.reason.replace(/\s+/g, " ").trim().slice(0, 300) };
}

export class LineWriter {
  private tail: Promise<void> = Promise.resolve();
  /** Requests waiting or being worked on now. One stopped is taken out and its run is ended. */
  readonly running = new Set<string>();
  private readonly stops = new Map<string, AbortController>();

  constructor(private readonly runnerFor: (workspace: string) => Promise<AgyRunner>, private readonly changed: (jobId: string) => void) {}

  /** Puts the request in line and returns at once. */
  async ask(workspace: string, jobId: string, document: NoteDocument, line: string, words: string): Promise<string> {
    const asked = words.trim().slice(0, MAX_WORDS);
    if (!asked) throw new Error("Write what should change first.");
    await lineForAgy(workspace, jobId, document, line);
    const id = randomUUID();
    this.running.add(id);
    let replaced: string[] = [];
    await changeDocumentState(workspace, jobId, (state) => {
      // A line has one request at a time; Agy's change that still waits for a choice stays until this one is answered.
      const same = state.agy.filter((ask) => ask.state !== "changed" && ask.document === document && lineKey(ask.line) === lineKey(line));
      replaced = same.map((ask) => ask.id);
      state.agy = [...state.agy.filter((ask) => !same.includes(ask)), { id, document, line, words: asked, state: "waiting", reason: null, before: null, check: null }];
    });
    replaced.forEach((other) => this.release(other));
    this.changed(jobId);
    this.tail = this.tail.then(() => this.work(workspace, jobId, id)).catch(() => undefined);
    return id;
  }

  /** Takes the request back and ends its own Agy run, no other: the line stays as it is, whatever Agy still answers. Returns the words, so they can be sent again. */
  async stop(workspace: string, jobId: string, id: string): Promise<string | null> {
    this.release(id);
    let words: string | null = null;
    await changeDocumentState(workspace, jobId, (state) => {
      const ask = state.agy.find((candidate) => candidate.id === id && candidate.state !== "changed");
      words = ask?.words ?? null;
      if (ask) state.agy = state.agy.filter((candidate) => candidate !== ask);
    });
    this.changed(jobId);
    return words;
  }

  /** Everything asked so far is answered (tests). */
  async idle(): Promise<void> { await this.tail; }

  private release(id: string): void { this.running.delete(id); this.stops.get(id)?.abort(); }

  private async work(workspace: string, jobId: string, id: string): Promise<void> {
    if (!this.running.has(id)) return;
    const set = (state: "working" | "same" | "failed", reason: string | null = null) => changeDocumentState(workspace, jobId, (next) => {
      next.agy = next.agy.map((ask) => ask.id === id ? { ...ask, state, reason } : ask);
    }).then((next) => { this.changed(jobId); return next.agy.find((ask) => ask.id === id); });
    const stop = new AbortController();
    this.stops.set(id, stop);
    const stopped = new Promise<null>((resolve) => stop.signal.addEventListener("abort", () => resolve(null), { once: true }));
    try {
      const ask = await set("working");
      if (!ask) return;
      const { raw, around, facts } = await lineForAgy(workspace, jobId, ask.document, ask.line);
      const line = plainLine(raw);
      const run = await this.runnerFor(workspace);
      if (stop.signal.aborted) return;
      const answer = await Promise.race([run(linePrompt({ document: ask.document, line, words: ask.words, around, facts }), { conversationId: null, signal: stop.signal }), stopped]);
      if (!answer || !this.running.has(id)) return;
      const reply = parseLineReply(answer.response);
      if (!reply.line || lineKey(plainLine(reply.line)) === lineKey(line)) await set("same", reply.reason || null);
      else if (!await writeAgyLine(workspace, jobId, id, plainLine(reply.line))) await set("same", "The line changed while Agy was working, so it was left alone.");
    } catch {
      if (this.running.has(id)) await set("failed").catch(() => undefined);
    } finally {
      this.running.delete(id);
      this.stops.delete(id);
      this.changed(jobId);
    }
  }
}
