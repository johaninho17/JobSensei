// What one line of the resume or letter says about itself, and what can be done with it (U229). LineCard.tsx draws it.
import { lineText } from "../shared/line-notes";

export type CardLine = {
  id: string;
  text: string;
  kind: "same" | "changed" | "new";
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
export const CHOICE_WORDS: Record<LineChoice, string> = { keep: "Keep it, it is true", back: "Put the old line back", undoAgy: "Put the line from before back", takeOut: "Take it out", reword: "Change the words" };

export function lineLabel(line: CardLine): string | null {
  if (line.beforeAgy) return "Agy changed this line. Check it";
  if (line.check) return "Check this line";
  return line.kind === "changed" ? "Changed" : line.kind === "new" ? "New line" : null;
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
