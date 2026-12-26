// Names Agy added to a line it changed on the person's request (U229, the truth promise T1): every capitalised or
// tool-shaped word that stands neither in the line before, nor in what they asked, nor in their files or base resume.
// Only for such lines: here every word was either there, asked for, or Agy's own. The general checker keeps its rules
// (application-artifacts.ts), which leave an ordinary word with a capital alone.
import type { EvidenceSnapshot } from "../src/shared/schemas";
import { plainLine } from "../src/shared/job-lines";

const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const stem = (word: string) => word.replace(/['’]s$/, "").replace(/(?<=[a-z]{3})(?<!s)s$/, "");
/** The words of a text as they are compared: lower case, without a plural s; "AI-driven" is also "ai" and "driven". */
const wordsOf = (text: string) => fold(text).split(/[^\p{L}\p{N}+#.'’]+/u).map((word) => stem(word.replace(/^[.'’]+|[.'’]+$/g, ""))).filter(Boolean);
/** GraphQL, SAP, C#, iOS: a name wherever it stands. */
const isToolShaped = (word: string) => /\p{Ll}\p{Lu}|^\p{Lu}[\p{Lu}\p{N}]+s?$|^\p{Lu}[+#]+$/u.test(word);
const initials = (words: string[]) => words.map((word) => fold(word)[0]).join("");

type Word = { text: string; capital: boolean; /** The capital says nothing: every sentence starts with one. */ starts: boolean; /** Nothing but a space stands before it. */ joined: boolean };

function wordsIn(line: string): Word[] {
  const words: Word[] = [];
  let starts = true;
  let joined = false;
  for (const raw of line.split(/\s+/)) {
    for (const part of raw.split(/[-/–—&]/)) {
      const text = part.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}+#]+$/gu, "").replace(/['’]s$/, "");
      if (!text) { joined = false; continue; }
      words.push({ text, capital: /^\p{Lu}/u.test(text) || isToolShaped(text), starts, joined: joined && /^[\p{L}\p{N}]/u.test(part) });
      starts = false;
      joined = !/[^\p{L}\p{N}+#]$/u.test(part);
    }
    if (/[.!?]["”')]*$/.test(raw)) starts = true;
  }
  return words;
}

export function addedNames(line: string, known: string[], files: string[]): string[] {
  const said = known.join(" \n ");
  const seen = new Set(wordsOf([said, ...files].join(" \n ")));
  // "sales force" in what they typed is Salesforce; two whole words, so "excellent" never shows Excel.
  const typed = fold(said).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  typed.slice(1).forEach((word, index) => seen.add(stem(typed[index]! + word)));
  const text = ` ${wordsOf(files.join(" \n ")).join(" ")} ${wordsOf(said).join(" ")} `;
  const isSeen = (word: string) => {
    const key = stem(fold(word));
    if (seen.has(key)) return true;
    // AWS, where the files say Amazon Web Services.
    return /^\p{Lu}{2,6}$/u.test(word) && new RegExp(` ${[...fold(word)].map((letter) => `${letter}[^ ]*`).join(" ")} `).test(text);
  };
  const names: string[] = [];
  const words = wordsIn(plainLine(line));
  for (let at = 0; at < words.length; at += 1) {
    if (!words[at]!.capital || (words[at]!.starts && !isToolShaped(words[at]!.text))) continue;
    let end = at + 1;
    while (end < words.length && words[end]!.capital && words[end]!.joined) end += 1;
    const name = words.slice(at, end).map((word) => word.text);
    at = end - 1;
    const pronoun = (word: string) => /^I(?:$|['’])/.test(word);
    if (name.every((word) => pronoun(word) || isSeen(word))) continue;
    // Amazon Web Services, where the files say AWS.
    if (name.length > 1 && seen.has(initials(name))) continue;
    names.push(name.filter((word) => !pronoun(word)).join(" "));
  }
  return [...new Set(names)];
}

/** Everything of the person's that may show a name: their records and the whole base resume; never the posting. */
export function filesText(snapshot: EvidenceSnapshot): string[] {
  const { sourcePath: _path, sourceSha256: _hash, baselineId: _id, ...base } = snapshot.canonicalResume ?? { sourcePath: "", sourceSha256: "", baselineId: "" };
  const strings = (value: unknown): string[] => typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(strings) : [];
  return [...snapshot.evidenceRows.filter((row) => row.evidenceId !== `job:${snapshot.jobId}:original-jd`).map((row) => [row.claim, row.scope, row.project, row.employer ?? ""].join(" ")), ...strings(base)];
}
