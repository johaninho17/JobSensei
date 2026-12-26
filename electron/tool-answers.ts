// The tools a job names, held against the person's files (#733, ledger U232): the line that shows one, or up to three
// questions a job, "Have you used it?". Words are compared, no AI. Only their own No is ever shown as missing.
import { readFile, stat } from "node:fs/promises";
import { extname } from "node:path";
import { plainLine } from "../src/shared/job-lines";
import type { PostingRecord } from "../src/shared/posting";
import { namesTool, spellingsOf, toolsIn, type ToolAnswer, type ToolNote } from "../src/shared/tool-names";
import { queueAnswer, readAnswerInbox, withdrawAnswer, writeRecordRow } from "./answer-filing";
import { personFiles } from "./context";
import { READABLE_EXTENSIONS, documentText } from "./document-text";
import { draftRunning } from "./run-status";
import { readToolAnswers, saveToolAnswer } from "./tool-statements";
import { workspaceFile } from "./workspace";

const MAX_QUESTIONS = 3;
/** A line of the person's files; `shown` when it reads as a sentence, not as data. */
type FileLine = { text: string; shown: boolean };

const read = new Map<string, { version: string; lines: FileLine[] }>();
async function linesOfFile(workspace: string, relative: string): Promise<FileLine[]> {
  const path = workspaceFile(workspace, relative);
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) return [];
  const version = `${info.mtimeMs}:${info.size}`;
  const known = read.get(path);
  if (known?.version === version) return known.lines;
  const text = await readFile(path).then((content) => documentText(path, content)).catch(() => undefined);
  if (text === undefined) return [];
  const data = [".json", ".csv"].includes(extname(relative).toLowerCase());
  let claimAt = -1;
  const lines = text.split("\n").flatMap((raw): FileLine[] => {
    if (!/^\s*\|/.test(raw)) { claimAt = -1; const line = plainLine(raw.replace(/^\s*(?:[-*+•]|#+|\d+[.)])\s+/, "")); return line ? [{ text: line, shown: !data }] : []; }
    // A record's table: the claim is what the person did; its other columns only say the name stands somewhere.
    const cells = raw.split("|").slice(1, -1).map(plainLine);
    if (/^Evidence ID$/i.test(cells[0] ?? "")) { claimAt = cells.findIndex((cell) => /claim/i.test(cell)); return []; }
    return cells.map((cell, index) => ({ text: cell, shown: index === claimAt })).filter(({ text: cell }) => cell && !/^[-:]+$/.test(cell));
  });
  read.set(path, { version, lines });
  return lines;
}

/** Every line of the files the person gave the app. Without a base resume the app can read, nothing can be called unseen. */
async function personLines(workspace: string): Promise<{ lines: FileLine[]; all: boolean }> {
  const { base, paths } = await personFiles(workspace);
  const files = await Promise.all(paths.filter((path) => READABLE_EXTENSIONS.includes(extname(path).toLowerCase())).map(async (path) => ({ path, lines: await linesOfFile(workspace, path) })));
  return { lines: files.flatMap(({ lines }) => lines), all: files.some(({ path, lines }) => path === base && lines.length > 0) };
}

/** What the files say about a tool: the line that names it, "maybe" when that is unsure, or nothing. */
function seenIn(lines: FileLine[], name: string): { line: string } | "maybe" | null {
  let unsure = false;
  for (const { text, shown } of lines) {
    const says = namesTool(text, name);
    if (says === "yes" && shown) return { line: text };
    unsure ||= says !== "no";
  }
  return unsure ? "maybe" : null;
}

/** The part of a long line around the name. */
function around(line: string, name: string, room = 140): string {
  if (line.length <= room) return line;
  const at = Math.max(0, ...spellingsOf(name).map((spelling) => line.toLowerCase().indexOf(spelling.toLowerCase())));
  const from = at < room - 30 ? 0 : line.lastIndexOf(" ", at - 50) + 1;
  const cut = line.slice(from, from + room);
  return `${from ? "…" : ""}${from + room < line.length ? `${cut.replace(/\s+\S*$/, "")}…` : cut}`;
}

/** The notes for one job, at most one per tool, under the first request that names it. */
export async function toolNotes(workspace: string, jobId: string, posting: Pick<PostingRecord, "requirements" | "company">, settledElsewhere: string[] = []): Promise<ToolNote[]> {
  const asked = new Map<string, string>();
  const company = (posting.company ?? "").toLowerCase();
  // What they require comes before what the work is like.
  for (const request of [...posting.requirements].sort((a, b) => Number(b.kind === "required") - Number(a.kind === "required"))) {
    for (const name of toolsIn(request.text)) if (!asked.has(name) && !company.split(/[^a-z0-9.+#]+/).includes(name.toLowerCase())) asked.set(name, request.id);
  }
  if (!asked.size) return [];
  const [answers, { lines, all }] = await Promise.all([readToolAnswers(workspace), personLines(workspace)]);
  const settled = new Set(settledElsewhere.flatMap((name) => toolsIn(name)));
  let left = MAX_QUESTIONS - answers.filter((answer) => answer.jobId === jobId).length;
  return [...asked].flatMap(([name, requestId]): ToolNote[] => {
    const given = answers.find((answer) => answer.name === name);
    if (given?.answer === "yes") return [{ requestId, name, state: "yes", where: given.where }];
    const seen = seenIn(lines, name);
    // A file that names the tool wins over an older No.
    if (seen && seen !== "maybe") return [{ requestId, name, state: "found", line: around(seen.line, name) }];
    if (given?.answer === "no") return [{ requestId, name, state: "no" }];
    if (given || seen || !all || settled.has(name) || left <= 0) return [];
    left -= 1;
    return [{ requestId, name, state: "ask" }];
  });
}

/**
 * Saves an answer, or takes it away (null: asked again). A Yes goes on to the career records in the person's own words.
 * An earlier Yes that is changed is taken back: from the queue, from the record row it made, or by asking for the
 * correction where Agy put it into a row that says more.
 */
export async function answerTool(workspace: string, jobId: string, tool: string, answer: ToolAnswer | null, where = "", now = new Date()): Promise<{ queued: boolean }> {
  const name = toolsIn(tool)[0] ?? spellingsOf(tool)[0]!;
  const words = where.replace(/\s+/g, " ").trim();
  if (answer === "yes" && !words) throw new Error(`Say in one sentence where you used ${name}.`);
  const before = (await readToolAnswers(workspace)).find((one) => one.name === name);
  if (before?.answer === answer && before?.where === words) return { queued: false };
  let queued = false;
  const queue = async (text: string) => { queued = true; return (await queueAnswer(workspace, { subject: name, question: `Have you used ${name}?`, answer: text }, now)).id; };
  if (before?.filingId && !(await withdrawAnswer(workspace, before.filingId))) {
    const filed = (await readAnswerInbox(workspace)).find((one) => one.id === before.filingId);
    if (filed?.status === "filed" && filed.filedTo && filed.evidenceId && answer !== "yes") {
      const own = filed.action === "add" && !(await draftRunning(workspace));
      if (own) await writeRecordRow(workspace, filed.filedTo, "remove", { evidenceId: filed.evidenceId, year: "", project: "", claim: "", scope: "", locator: "", publicUse: "" }, now);
      else await queue(`No, I have not used ${name}. What I said before was wrong: "${before.where}"`);
    }
  }
  const filingId = answer === "yes" ? await queue(`Yes. ${words}`) : null;
  // A changed answer keeps the job it was first asked on, so changing one never makes room for a fourth question.
  await saveToolAnswer(workspace, name, answer ? { name, answer, where: answer === "yes" ? words : "", answeredAt: now.toISOString(), jobId: before?.jobId ?? jobId, filingId } : null);
  return { queued };
}
