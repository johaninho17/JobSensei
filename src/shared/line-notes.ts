// What the last check found, placed on the resume and the letter (U208): which document a finding is about, the line it
// names, and which block of the page holds that line. The words themselves are check-wording.ts.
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

/** Findings still open: one about a line the user has since kept or put back is done. `framing` is null until it is read. */
export function openFindings(findings: Finding[], framing: FramingLine[] | null): Finding[] {
  if (!framing) return findings;
  const open = framing.filter((line) => !line.kept).map((line) => lineText(line.text));
  return findings.filter((finding) => {
    if (!/PAST_FRAMING/.test(finding.code)) return true;
    const sentence = findingSentence(finding);
    return !sentence || open.some((line) => line.startsWith(lineText(sentence)));
  });
}

/** Beside its own line a reason doesn't repeat the line or say "Read the line": the reader is looking at it. */
const beside = ({ what, todo }: { what: string; todo: string }) => ({ what: what.replace(/^((?:This|The letter opens) [^“]*): “[\s\S]*”$/, "$1."), todo: /^Read the line/.test(todo) ? "" : todo });

export function documentNotes(findings: Finding[], framing: FramingLine[], document: NoteDocument): LineNote[] {
  const open = framing.filter((line) => !line.kept && (line.artifact === "resume" ? "resume" : "letter") === document);
  const past = open.map((line): LineNote => ({
    sentence: line.text, mustFix: false, says: null,
    ...beside(findingWords({ code: "LINE_PAST_FRAMING", message: line.reason, repairHint: "", severity: "warning" })),
    framing: { text: line.text, canRevert: Boolean(line.revertTo) },
  }));
  const rest = findings.filter((finding) => findingDocument(finding) === document && !(open.length && FRAMING_CODE.test(finding.code))).map((finding): LineNote => ({
    sentence: findingSentence(finding), mustFix: finding.severity === "error", ...beside(findingWords(finding)),
    says: /GROUNDING/.test(finding.code) ? finding.explanation?.sources[0]?.claim ?? null : null, framing: null,
  }));
  return [...rest.filter((note) => note.mustFix), ...past, ...rest.filter((note) => !note.mustFix)];
}

/** For each note, the block (a bullet or a paragraph, as text) that holds its line, or -1. */
export function placeNotes(blocks: string[], notes: LineNote[]): number[] {
  const texts = blocks.map(lineText);
  return notes.map((note) => note.sentence ? texts.findIndex((text) => text.includes(lineText(note.sentence!))) : -1);
}

/** Notes about the whole document, one per reason. */
export function wholeNotes(notes: LineNote[]): Array<LineNote & { count: number }> {
  const out = new Map<string, LineNote & { count: number }>();
  for (const note of notes) { const same = out.get(note.what); if (same) same.count += 1; else out.set(note.what, { ...note, count: 1 }); }
  return [...out.values()];
}
