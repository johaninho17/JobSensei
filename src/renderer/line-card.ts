// What one line of the resume or letter says about itself, and what can be done with it (U229). LineCard.tsx draws it.
import { theirWords } from "../shared/whose";
import { lineText } from "../shared/line-notes";

export type CardLine = {
  id: string;
  text: string;
  /** The words it starts with in bold. */
  bold?: string | null;
  kind: "same" | "changed" | "new";
  /** Who wrote what differs from the base document; left out or null when the app can't tell. */
  by?: "agy" | "you" | null;
  /** The line in the base document this one replaced; null for a new line. */
  before?: string | null;
  /** The words before Agy changed the line on the person's request, until they choose; the line then waits for a look. */
  beforeAgy?: string | null;
  /** Why the check flags it, in the words of check-wording.ts; null when it doesn't, or once the person kept it. */
  check?: string | null;
  /** The requests of the posting this line answers. */
  asks?: string[];
  /** What the person's files say, and the text of the line it was found for. */
  source?: { says: string; of: string } | null;
};
export type LineChoice = "keep" | "back" | "undoAgy" | "takeOut" | "reword";
/** Said when Agy wrote the line on request and the check has nothing of its own to name. */
export const AGY_WROTE = "Agy wrote this from what you asked for. Keep it only if it is true and you can explain it in an interview.";
export const CHOICE_WORDS: Record<LineChoice, string> = { keep: "Keep it, it is true", back: "Put back your earlier line", undoAgy: "Put back the line from before Agy", takeOut: "Take it out", reword: "Change the words" };

/** Ends Agy's work on this one line. */
export const STOP_ASKING = "Stop this request";

export function lineLabel(line: CardLine): string | null {
  if (line.beforeAgy) return "Agy changed this line. Check it";
  if (line.check) return "Check this line";
  if (line.kind === "same") return null;
  const changed = line.kind === "changed";
  return line.by === "agy" ? changed ? "Agy changed this" : "Agy added this" : line.by === "you" ? "You changed this" : changed ? "Changed" : "New line";
}

/** What stands over the document about who wrote it; null when no line names Agy. */
export function sourceLine(lines: CardLine[], document: { compared: boolean; name: "resume" | "letter" }): { source: "agy" | "you"; says: string } | null {
  if (!lines.some((line) => line.by === "agy")) return null;
  if (!document.compared) return { source: "agy", says: `Agy wrote this ${document.name} from your files.` };
  return lines.some((line) => line.kind === "same") ? { source: "you", says: theirWords(`A line with no mark is in your own ${document.name}, word for word.`) } : null;
}

/** Whose mark and color a line carries (U233): something to check goes before who wrote it, and a line of the base carries none. */
export function lineSource(line: CardLine): "check" | "agy" | "you" | null {
  return line.check || line.beforeAgy ? "check" : line.kind === "same" ? null : line.by ?? null;
}

/** The source belongs to the words it was found for: once the line is put back or reworded, it is no longer shown. */
export function sourceOf(line: CardLine): string | null {
  return line.source && lineText(line.source.of) === lineText(line.text) ? line.source.says : null;
}

/** The choices, in one order; none is the main one. Without the old line there is nothing to put back. */
export function lineChoices(line: CardLine): LineChoice[] {
  return [
    ...(line.check || line.beforeAgy ? ["keep" as const] : []),
    ...(line.beforeAgy ? ["undoAgy" as const] : line.kind === "changed" && line.before ? ["back" as const] : line.kind === "new" ? ["takeOut" as const] : []),
    "reword",
  ];
}

/** Where the focus rests after each step: on text, never on a button, so pressing Enter again decides nothing. */
export function focusAfter(step: "open" | LineChoice | "saved" | "cancelled"): "text" | "box" {
  return step === "reword" ? "box" : "text";
}
