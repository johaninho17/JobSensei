// What one line of the resume or letter says about itself, and what can be done with it (U229). line-marks.ts draws it.
import type { LineChoice } from "../shared/job-lines";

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
  /** Agy's words, when the person put an earlier line in their place. */
  agysLine?: string | null;
  /** Why the check flags it, in the words of check-wording.ts; null when it doesn't, or once the person kept it. */
  check?: string | null;
  /** The requests of the posting this line answers. */
  asks?: string[];
  /** What the person's files say, and the text of the line it was found for. */
  source?: { says: string; of: string } | null;
};
export type { LineChoice };
/** Said when Agy wrote the line on request and the check has nothing of its own to name. */
export const AGY_WROTE = "Agy wrote this from what you asked for. Keep it only if it is true and you can explain it in an interview.";
/** Ends Agy's work on this one line. */
export const STOP_ASKING = "Stop this request";

/** The choices, in one order; none is the main one. Without the old line there is nothing to put back. */
export function lineChoices(line: CardLine): LineChoice[] {
  return [
    ...(line.check || line.beforeAgy ? ["keep" as const] : []),
    ...(line.beforeAgy ? ["undoAgy" as const] : line.kind === "changed" && line.before ? ["back" as const] : line.kind === "new" ? ["takeOut" as const] : []),
    ...(line.agysLine ? ["useAgy" as const] : []),
    "reword",
  ];
}
