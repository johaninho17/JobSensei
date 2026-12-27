// The two texts of a job page (U229): what the posting asks and the lines of the resume and the letter, with everything
// the app knows about each line. electron/job-lines.ts reads it from the job's files; the page draws it as it comes.
import { theirWords } from "./whose";
import { FIT_CLASSIFICATIONS } from "./evaluation";
import type { NoteDocument } from "./line-notes";

export type LineChoice = "keep" | "back" | "undoAgy" | "useAgy" | "takeOut" | "reword";

export type JobLine = {
  /** The document and the place of the line in its file. */
  id: string;
  text: string;
  /** The words the line starts with in bold, such as the name of a group of skills. */
  bold: string | null;
  kind: "same" | "changed" | "new";
  /** Who wrote the words that differ from the base document; null when the app can't tell, and then nobody is named. */
  by: "agy" | "you" | null;
  before: string | null;
  beforeAgy: string | null;
  /** Agy's words, when the person put an earlier line in their place. */
  agysLine: string | null;
  check: string | null;
  asks: string[];
  source: { says: string; of: string } | null;
  /** The person has opened this line since the draft, or decided about it. */
  opened: boolean;
};
/** A finding about the document rather than one of its lines, and what the person can do with it. */
export type DocumentNote = {
  what: string;
  todo: string;
  /** True for something to fix; false for the person's own change, which only waits for a look. */
  mustFix: boolean;
  /** An old phone, email or location, which has its own question before the PDFs. */
  contact: boolean;
  before: string | null;
  now: string | null;
  /** Names the changed part, so Keep can record it; null when there is nothing to keep. */
  keep: string | null;
};
export type JobBlock = { kind: "text"; markdown: string } | { kind: "line"; bullet: boolean; line: JobLine };
export type JobDocument = {
  path: string;
  blocks: JobBlock[];
  notes: DocumentNote[];
  /** Lines of the base document this one leaves out. */
  leftOut: string[];
  /** The base document could be read, so a line without a label is a line as it was. */
  compared: boolean;
};
export type RequestState = "met" | "close" | "missing" | "unused";
/** `kind`: what the job requires, or what the person would do there; null when the draft kept no posting (#789). */
export type JobRequest = { id: string; text: string; kind: "required" | "responsibility" | null; state: RequestState | null; lines: Record<NoteDocument, string[]> };

export type AgyAskState = "waiting" | "working" | "changed" | "same" | "failed";
/** One line the person asked Agy to change. At most one per line; a new request about the same line replaces it. */
export type AgyAsk = { id: string; document: NoteDocument; line: string; words: string; state: AgyAskState; /** Agy's reason for changing nothing. */ reason: string | null };

export type JobLines = {
  resume: JobDocument | null;
  letter: JobDocument | null;
  requests: JobRequest[];
  /** The drafts carry which record answers which request; without it nothing is said about a request. */
  paired: boolean;
  /** The application is sent, so nothing waits for a look any more. */
  sent: boolean;
  asks: AgyAsk[];
};

/** All the words of a document, in order; it changes when the file does, not when a line is opened. */
export const documentText = (document: JobDocument): string => document.blocks.map((block) => block.kind === "line" ? block.line.text : block.markdown).join("\n");
export const linesOf = (document: JobDocument | null): JobLine[] => document?.blocks.flatMap((block) => block.kind === "line" ? [block.line] : []) ?? [];
export const needsLook = (line: JobLine): boolean => Boolean(line.check || line.beforeAgy);
/** Everything in a document that waits for the person: its lines, then what is about the document. */
export const toCheck = (document: JobDocument | null): number => linesOf(document).filter(needsLook).length + (document?.notes.length ?? 0);
export const notOpened = (document: JobDocument | null): number => linesOf(document).filter((line) => line.kind !== "same" && !line.opened).length;

/** How a request stands, said only as far as the draft's own records go. */
export function requestState(row: { classification: string; evidenceId: string | null }, facts: {
  paired: boolean;
  hasLines: boolean;
  /** The request names a skill the files back and the resume leaves out. */
  unusedSkill: boolean;
  /** The request names a skill that is on the resume or in the files. */
  knownSkill: boolean;
}): RequestState | null {
  if (!facts.paired || !(FIT_CLASSIFICATIONS as readonly string[]).includes(row.classification)) return null;
  if (facts.unusedSkill) return "unused";
  if (row.classification === "gap") return row.evidenceId || facts.knownSkill ? null : "missing";
  if (row.classification === "adjacent_transferable") return facts.knownSkill ? null : "close";
  return row.classification !== "unclear" && facts.hasLines ? "met" : null;
}

const MARKS = /\[([^\]]+)\]\([^)\s]*\)|\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`|\*([^*\s][^*]*)\*/g;
const inside = (match: RegExpMatchArray | unknown[]) => (match as unknown[]).slice(1, 7).find((group) => typeof group === "string") as string ?? "";
/** A line as people read it: no Markdown marks. */
export function plainLine(raw: string): string {
  return raw.replace(MARKS, (...match: unknown[]) => inside(match)).replace(/\\([\\().,+*_-])/g, "$1").replace(/\s+/g, " ").trim();
}
/** The bold words a line starts with, as people read them. */
export const boldStart = (raw: string): string | null => { const match = /^\s*(\*\*|__)(?=\S)(.+?)\1/.exec(raw); return match ? plainLine(match[2]!) || null : null; };
/** New words in the old line's formatting: what was bold, slanted or a link stays so where its words are still there. */
export function withMarks(raw: string, words: string): string {
  let out = "";
  let rest = words;
  for (const match of raw.matchAll(MARKS)) {
    const inner = plainLine(inside(match));
    const at = inner ? rest.indexOf(inner) : -1;
    if (at < 0) continue;
    out += rest.slice(0, at) + match[0];
    rest = rest.slice(at + inner.length);
  }
  return out + rest;
}

/** "40%, 12 and Kafka" */
export const listed = (names: string[]): string => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
/** What a line says that nothing in the person's files shows. After a request, only what they didn't write themselves. */
export const unseenWords = (names: string[], asked = false): string => theirWords(asked
  ? `You didn't ask for ${listed(names)}, and your files don't show ${names.length > 1 ? "them" : "it"}.`
  : `Your files don't show ${listed(names)}.`);
