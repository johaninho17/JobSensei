// The application check's findings in the user's words (#581): what is wrong, and what to do. The messages and hints the
// check itself writes (electron/application-validation.ts, application-artifacts.ts) are for Agy and stay as they are.
type Finding = { code: string; message: string; repairHint: string; severity: "error" | "warning" };
export type FindingWords = { what: string; todo: string };

const DRAFT_AGAIN = "Draft this job again.";
const READ_LINE = "Read the line. Keep it if it is true and you can explain it in an interview; reword it if not.";

/** Findings about one line and its evidence, told apart by the message. */
const LINE_WORDS: Array<[RegExp, string]> = [
  [/ongoing evidence/i, "This says you do it now, but your career files show it only as past work."],
  [/upgrades ownership/i, "This claims a bigger part in the work than your career files show."],
  [/public metric/i, "This has a number your career files don't show."],
  [/only studied/i, "This names something you only studied as if you used it at work."],
  [/^names terms|^skills not found/i, "This names something your career files don't mention."],
  [/share no wording|substantively overlap/i, "Your career files don't clearly show this."],
  [/documented transition|career[- ](?:arc|stage)/i, "The letter doesn't clearly tell how your earlier work led to what you do now."],
  [/more lines have/i, "More lines have the same problem."],
  [/denylist|violates/i, "This says something you asked to keep out of applications."],
];

const WORDS: Array<[RegExp, FindingWords]> = [
  [/^LINES_BEYOND_EVIDENCE|^LINE_PAST_FRAMING/, { what: "This goes further than your career files show.", todo: READ_LINE }],
  [/^EVIDENCE_MAP_INCOMPLETE/, { what: "The app couldn't compare the lines with your career files.", todo: "Read the drafts closely before you send them, or draft this job again." }],
  [/^MANIFEST_STALE|^CANONICAL_BASELINE_STALE/, { what: "Your resume or career files changed after this was drafted.", todo: `${DRAFT_AGAIN.slice(0, -1)} to use them.` }],
  [/^CANONICAL_BASELINE_MISSING/, { what: "Your base resume couldn't be read.", todo: "Choose it again in Profile, then draft this job again." }],
  [/^VALIDATION_BUDGET/, { what: "Agy already used its one check on this draft.", todo: "Press Run check to check it yourself." }],
  [/^(?:RUN_|SNAPSHOT_|CANONICAL_BASELINE|EVIDENCE_MAP_MISMATCH|JOB_ID_|INPUT_)/, { what: "This draft's records don't belong together.", todo: DRAFT_AGAIN }],
  [/^FIT_SCORING_UNVERIFIED/, { what: "This evaluation is in an older form, so its score couldn't be checked.", todo: "Nothing is required." }],
  [/^FIT_SCORING/, { what: "Part of the fit score couldn't be checked, so the score may be a little off.", todo: "Nothing is required. Draft this job again for a new score." }],
  [/^EVALUATION_MISSING/, { what: "The evaluation is missing.", todo: DRAFT_AGAIN }],
  [/^RESUME_MISSING/, { what: "The tailored resume is missing.", todo: DRAFT_AGAIN }],
  [/^COVER_LETTER_MISSING/, { what: "The cover letter is missing.", todo: DRAFT_AGAIN }],
  [/^RESUME_CONTENT_INVALID/, { what: "The resume's sections, jobs or dates don't match your base resume.", todo: "Compare it with your base resume, or draft this job again." }],
  [/^COVER_LETTER_INVALID/, { what: "The cover letter isn't in a form that can be sent.", todo: "Read and edit it, or draft this job again." }],
  [/^RESUME_(?:EXPERIENCE_)?DENSITY_LOW/, { what: "The resume is shorter than your base resume.", todo: "Nothing is required unless the page looks empty." }],
  [/^RESUME_(?:EXPERIENCE_)?DENSITY_HIGH/, { what: "The resume is longer than your base resume.", todo: "Check that the PDF has the same number of pages as your base resume." }],
  [/^COVER_LETTER_CONCISE/, { what: "The cover letter is short.", todo: "Nothing is required if it says what you want." }],
  [/^COVER_LETTER_STRUCTURE/, { what: "The cover letter has fewer or more paragraphs than usual.", todo: "Nothing is required if it reads well." }],
  [/^ATS_PDF_STALE/, { what: "The PDF is older than the resume.", todo: "Make the PDF again." }],
  [/^ATS_PDF/, { what: "The text of the PDF couldn't be read in full, so an employer's system may miss parts.", todo: "Make the PDF again, then run the check again." }],
];

/** Words only a builder knows; a message with one of them is never shown to the user. */
export const BUILDER_WORDS = /\b(?:JSON|audit|schema|snapshot|manifest|canonical|baseline|machine|evidence (?:row|map|ID)s?|cited rows?|pinned|provenance|classified|repair loop|explicit run|evidenceIds)\b/i;

export function findingWords({ code, message, repairHint, severity }: Finding): FindingWords {
  const coded = WORDS.find(([pattern]) => pattern.test(code))?.[1];
  if (coded) return coded;
  if (/GROUNDING/.test(code)) return { what: LINE_WORDS.find(([pattern]) => pattern.test(message))?.[1] ?? "The app couldn't match this to your career files.", todo: READ_LINE };
  return {
    what: BUILDER_WORDS.test(message) ? "The app couldn't check this part." : message,
    todo: repairHint && !BUILDER_WORDS.test(repairHint) ? repairHint : severity === "error" ? DRAFT_AGAIN : "Read this part before you send it.",
  };
}
