// What the last check found, placed on the resume and the letter (U208): which document a finding is about, the line it
// names. The words themselves are check-wording.ts.
import type { ApplicationValidationReport, FramingLine } from "./schemas";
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
  /** A line past the framing setting: the user keeps it or puts the base line back (U74). */
  framing: { text: string; canRevert: boolean } | null;
};

const FRAMING_CODE = /PAST_FRAMING|BEYOND_EVIDENCE/;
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

export function documentNotes(findings: Finding[], framing: FramingLine[], document: NoteDocument): LineNote[] {
  const open = framing.filter((line) => !line.kept && (line.artifact === "resume" ? "resume" : "letter") === document);
  // One warning per line: what the check found names the problem, the framing choice adds Keep and Revert to it.
  const groundingOf = (text: string) => findings.find((finding) => /GROUNDING/.test(finding.code) && findingDocument(finding) === document && lineText(findingSentence(finding) ?? "") === lineText(text));
  const grounded = (text: string) => { const finding = groundingOf(text); return finding ? { ...beside(findingWords(finding)), says: finding.explanation?.sources[0]?.claim ?? null } : {}; };
  const past = open.map((line): LineNote => ({
    sentence: line.text, mustFix: false, says: null,
    ...beside(findingWords({ code: "LINE_PAST_FRAMING", message: line.reason, repairHint: "", severity: "warning" })),
    framing: { text: line.text, canRevert: Boolean(line.revertTo) },
    ...grounded(line.text),
  }));
  const rest = findings.filter((finding) => findingDocument(finding) === document && !(open.length && FRAMING_CODE.test(finding.code)) && !open.some((line) => finding === groundingOf(line.text))).map((finding): LineNote => ({
    sentence: findingSentence(finding), mustFix: finding.severity === "error", ...beside(findingWords(finding)),
    says: /GROUNDING/.test(finding.code) ? finding.explanation?.sources[0]?.claim ?? null : null, framing: null,
  }));
  return [...rest.filter((note) => note.mustFix), ...past, ...rest.filter((note) => !note.mustFix)];
}
