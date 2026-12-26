// What the last check found, placed on the resume and the letter (U208): which document a finding is about, the line it
// names. The words themselves are check-wording.ts.
import type { ApplicationValidationReport } from "./schemas";
import { findingWords } from "./check-wording";

type Finding = ApplicationValidationReport["issues"][number];
export type NoteDocument = "resume" | "letter";
export type LineNote = {
  /** The application is sent, so nothing is left to do about it. */
  sent?: boolean;
  /** The line the finding names; null when it is about the whole document. */
  sentence: string | null;
  /** True for an error: it must be fixed before sending. */
  mustFix: boolean;
  what: string;
  todo: string;
  /** What the candidate's own record says instead, when the check has it. */
  says: string | null;
};

/** One line as it is compared: no Markdown marks, plain quotes, single spaces, lower case, no cut-off dots. */
export const lineText = (text: string) => text.replace(/\*\*|__|`/g, "").replace(/[“”]/g, "\"").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().replace(/(?:…|\.{3})$/, "").toLowerCase();

/** The document a finding is about, or null for the evaluation and the draft's own records. */
export function findingDocument(finding: Pick<Finding, "code" | "artifact">): NoteDocument | null {
  if (/^COVER/.test(finding.code) || /cover/i.test(finding.artifact)) return "letter";
  if (/^(?:RESUME|ATS)/.test(finding.code) || /resume/i.test(finding.artifact)) return "resume";
  return null;
}

/** The line a finding names: the checked sentence, or the first long quote in its message. */
export function findingSentence(finding: Pick<Finding, "message" | "explanation">): string | null {
  return finding.explanation?.sentence ?? /["“]([^"”]{12,})["”]/.exec(finding.message)?.[1] ?? null;
}

/** Beside its own line a reason doesn't repeat the line or say "Read the line": the reader is looking at it. */
const beside = ({ what, todo }: { what: string; todo: string }) => ({ what: what.replace(/^((?:This|The letter opens) [^“]*): “[\s\S]*”$/, "$1."), todo: /^Read the line/.test(todo) ? "" : todo });

export function documentNotes(findings: Finding[], document: NoteDocument): LineNote[] {
  const notes = findings.filter((finding) => findingDocument(finding) === document).map((finding): LineNote => ({
    sentence: findingSentence(finding), mustFix: finding.severity === "error", ...beside(findingWords(finding)),
    says: /GROUNDING/.test(finding.code) ? finding.explanation?.sources[0]?.claim ?? null : null,
  }));
  return [...notes.filter((note) => note.mustFix), ...notes.filter((note) => !note.mustFix)];
}
