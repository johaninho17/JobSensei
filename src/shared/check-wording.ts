// The application check's findings in the user's words (#581): what is wrong, and what to do. The messages and hints the
// check itself writes (electron/application-validation.ts, application-artifacts.ts) are for Agy and stay as they are.
import { listed } from "./job-lines";
import { theirWords } from "./whose";

type Finding = { code: string; message: string; repairHint: string; severity: "error" | "warning"; explanation?: { sentence?: string | null } | null };
export type FindingWords = { what: string; todo: string };

const DRAFT_AGAIN = "Draft this job again.";
const READ_LINE = "Read the line. Keep it if it is true and you can explain it in an interview; reword it if not.";

/** Lines the check rates past what the evidence shows. */
const PAST_EVIDENCE = /^LINES_BEYOND_EVIDENCE|^LINE_PAST_FRAMING/;
/** For a finding whose line wasn't kept: "Read the line" would point at nothing. */
const READ_ALL = "The check didn't note which line. Read it through, and reword anything you can't back up.";

/** Every name and number a finding lists as shown nowhere: "Names terms the cited rows don't mention: A, B. The public metrics `40%`, `12` do not …". */
const unproven = (message: string) => [
  ...(message.match(/^(?:Names terms the cited rows don't mention|Skills not found in any eligible evidence row or the base resume): (.+?)\.(?: The public|$)/)?.[1]?.split(", ") ?? []),
  ...[...message.matchAll(/`([^`]+)`(?=,| do)/g)].map((match) => match[1]!),
];

/** Findings about one line and its evidence, told apart by the message. */
const LINE_WORDS: Array<[RegExp, string | ((message: string) => string)]> = [
  [/ongoing evidence/i, "This says you do it now, but your career files show it only as past work."],
  [/upgrades ownership/i, (message) => { const work = message.match(/evidence: ([\s\S]+)\.$/)?.[1]; return `This claims a bigger part in ${work ? `“${work}”` : "the work"} than your career files show.`; }],
  [/job title no record shows/i, (message) => `Your career files don't show the job title ${message.match(/shows: (.+)\.$/)?.[1] ?? "in this line"}.`],
  [/as the start of the career/i, (message) => `This tells later work as the start of your career: ${listed(message.match(/career: (.+)\.$/)?.[1]?.split(", ") ?? [])}.`],
  [/history with the company/i, "This says you already knew or followed this company, and your career files don't say so."],
  [/work was shipped/i, "This says you shipped it, but your career files only show that you tried or tested it."],
  [/public metrics? `/i, (message) => `Your career files don't show ${listed(unproven(message))}.`],
  [/only studied/i, "This names something you only studied as if you used it at work."],
  [/^names terms the cited|^skills not found/i, (message) => { const names = unproven(message); return names.length ? `Your career files don't show ${listed(names)}.` : "This names something your career files don't mention."; }],
  [/^names terms/i, "This names something your career files don't mention."],
  [/share no wording|substantively overlap/i, "Your career files don't clearly show this."],
  [/more lines have/i, "More lines have the same problem."],
  [/denylist|violates/i, "This says something you asked to keep out of applications."],
];

/** The part of a message between curly quotes: the user's own line, or the posting's words. */
const quoted = (message: string) => message.match(/“(.+)”/s)?.[1]?.trim() ?? "";
const withQuote = (what: string) => (message: string) => quoted(message) ? `${what}: “${quoted(message)}”` : `${what}.`;
const skillsAsked = (message: string) => { const skills = message.match(/asks for (.+?)(?:, which|\.(?: |$))/)?.[1]; return `Your career files show ${skills ?? "skills the posting asks for"}, but the resume doesn't say so.`; };

const WORDS: Array<[RegExp, { what: string | ((message: string) => string); todo: string }]> = [
  [/^EVIDENCE_MAP_INCOMPLETE/, { what: "The app couldn't compare the lines with your career files.", todo: "Read the drafts closely before you send them, or draft this job again." }],
  [/^MANIFEST_STALE|^CANONICAL_BASELINE_STALE/, { what: "Your resume or career files changed after this was drafted.", todo: `${DRAFT_AGAIN.slice(0, -1)} to use them.` }],
  [/^CANONICAL_BASELINE_MISSING/, { what: "Your base resume couldn't be read.", todo: theirWords("Choose your base resume again, then draft this job again.") }],
  [/^VALIDATION_BUDGET/, { what: "Agy already used its one check on this draft.", todo: "Press Run check to check it yourself." }],
  [/^(?:RUN_|SNAPSHOT_|CANONICAL_BASELINE|EVIDENCE_MAP_MISMATCH|JOB_ID_|INPUT_)/, { what: "This draft's records don't belong together.", todo: DRAFT_AGAIN }],
  [/^FIT_SCORING_UNVERIFIED/, { what: "This evaluation is in an older form, so its score couldn't be checked.", todo: "Nothing is required." }],
  [/^FIT_SCORING/, { what: "Part of the fit score couldn't be checked, so the score may be a little off.", todo: "Nothing is required. Draft this job again for a new score." }],
  [/^EVALUATION_MISSING/, { what: "The evaluation is missing.", todo: DRAFT_AGAIN }],
  [/^RESUME_MISSING/, { what: "The tailored resume is missing.", todo: DRAFT_AGAIN }],
  [/^COVER_LETTER_MISSING/, { what: "The cover letter is missing.", todo: DRAFT_AGAIN }],
  [/^RESUME_CONTENT_INVALID/, { what: "The resume's sections, jobs or dates don't match your base resume.", todo: "Compare it with your base resume, or draft this job again." }],
  // The user's own edit only waits for a look; the same difference from anywhere else has to be fixed (#718).
  [/^(?:RESUME|COVER_LETTER)_EDITED_BY_USER/, { what: (message) => `You changed ${message.match(/^The user changed (.+) after the draft\.$/s)?.[1] ?? "a part"} after the draft.`, todo: "Keep it if it is right. Drafting again would replace your change." }],
  [/^(?:HEADER|CONTACT|SECTION_STRUCTURE|EMPLOYMENT_[A-Z]+|EDUCATION)_DRIFT/, { what: (message) => { const [, document, part] = message.match(/^Protected (resume|letter) content changed: (.+)\.$/s) ?? []; return part ? `${part[0]!.toUpperCase()}${part.slice(1)} on the ${document} ${/^the (?:dates|contact|sections)/.test(part) ? "don't" : "doesn't"} match your base resume.` : "A part of the document doesn't match your base resume."; }, todo: "Put it back as on your base resume, or keep it if you changed it yourself." }],
  [/^COVER_LETTER_INVALID/, { what: (message) => { const [, words, limit] = message.match(/has (\d+) words; the hard limit is (\d+)/) ?? []; return words ? `The cover letter is too long: ${words} words, and the limit is ${limit}.` : "The cover letter isn't in a form that can be sent."; }, todo: "Read and edit it, or draft this job again." }],
  [/^RESUME_(?:EXPERIENCE_)?DENSITY_LOW/, { what: "The resume is shorter than your base resume.", todo: "Nothing is required unless the page looks empty." }],
  [/^RESUME_(?:EXPERIENCE_)?DENSITY_HIGH/, { what: "The resume is longer than your base resume.", todo: "Check that the PDF has the same number of pages as your base resume." }],
  [/^COVER_LETTER_CONCISE/, { what: "The cover letter is short.", todo: "Nothing is required if it says what you want." }],
  [/^COVER_LETTER_STRUCTURE/, { what: "The cover letter has fewer or more paragraphs than usual.", todo: "Nothing is required if it reads well." }],
  [/^CONFIDENTIAL_NAME/, { what: (message) => { const names = message.match(/partner: (.+)\.$/)?.[1]; return `This names a client or partner you keep private${names ? `: ${names}` : ""}.`; }, todo: "Say what kind of company it is instead, for example a global services firm." }],
  [/^FIT_CLASSIFICATION_INFLATED/, { what: "Agy rated a requirement higher than your career files show, so the app lowered it.", todo: "Nothing is required. The score already counts the lower rating." }],
  [/^FIT_EVIDENCE_REMAPPED/, { what: "The app matched a requirement to a better line in your career files.", todo: "Nothing is required." }],
  [/^RESUME_KEYWORDS_MISSING|^RESUME_SKILL_MISSING/, { what: skillsAsked, todo: "Add it to a skills line where it is true and fits. Leaving it out is fine." }],
  [/^RESUME_KEYWORD_REWORDED/, { what: "Agy matched these skills to other words in your career files.", todo: "Take a skill off the resume if its line doesn't show the same work. Otherwise nothing is required." }],
  [/^RESUME_SINGLE_INSTANCE/, { what: (message) => { const line = message.match(/bullet "(.+?)" is about/s)?.[1]; return line ? `This line tells about one time, not work you do regularly: “${line}”` : "A line tells about one time, not work you do regularly."; }, todo: "Reword it as your regular work, without the detail of that one time." }],
  [/^RESUME_(?:BULLET|EMPLOYER)_PLAN_MISMATCH/, { what: "The resume has more or fewer lines about your jobs than your base resume.", todo: "Check that no line you need is missing. Otherwise nothing is required." }],
  [/^RESUME_TAILORING_TOO_SIMILAR/, { what: "The resume is almost the same as your base resume.", todo: "Nothing is required if your base resume already fits this job." }],
  [/^COVER_LETTER_INTRO_IMPERSONAL/, { what: "The letter's opening doesn't say who you are and which job you want.", todo: "Add a first sentence with the job, the company and who you are." }],
  [/^COVER_LETTER_OPENING_ABOUT_EMPLOYER/, { what: withQuote("The letter opens with the company instead of you"), todo: "Start with why you are applying and who you are." }],
  [/^COVER_LETTER_RESTATES_REQUIREMENT/, { what: withQuote("This sentence repeats what the posting asks for instead of telling your work"), todo: "Replace it with something you did, or cut it." }],
  [/^COVER_LETTER_ECHOES_JD/, { what: withQuote("The letter copies the posting's words"), todo: "Say it in your own words." }],
  [/^COVER_LETTER_BOILERPLATE/, { what: withQuote("The letter uses a stock phrase"), todo: "Say it in your own words, or cut it." }],
  [/^COVER_LETTER_TECHNICAL/, { what: "The letter lists tools that are already on your resume.", todo: "Cut the tools, and say what you did and why." }],
  [/^COVER_LETTER_DENSE_PARAGRAPH/, { what: "A paragraph in the letter is long.", todo: "Split it or cut it down to one idea." }],
  [/^COVER_LETTER_SCENARIO_HEAVY/, { what: "The letter tells single events instead of your career story.", todo: "Keep one event at most. Tell where you started, why you moved and what you do now." }],
  [/^COVER_COMPANY_LINE_MISSING/, { what: "The letter doesn't say why you want this company.", todo: "Add one sentence about what the company does and why that matters to you." }],
  [/^COVER_COMPANY_LINE_PRODUCT/, { what: "The letter's opening names the company's tools or products.", todo: "Say what the company is trying to do and who it helps instead." }],
  [/^COVER_OPENING_REWRITTEN/, { what: "The letter's opening changed more than one line of your base letter.", todo: "Read it. Put your own opening back if you prefer it." }],
  [/^OLD_CONTACT_DETAILS/, { what: (message) => oldContactWords([{ message }]), todo: "Change it in the document before you send it." }],
  [/^ATS_PDF_STALE/, { what: "The PDF is older than the resume.", todo: "Make the PDF again." }],
  [/^ATS_PDF/, { what: "The text of the PDF couldn't be read in full, so an employer's system may miss parts.", todo: "Make the PDF again, then run the check again." }],
];

/** "The resume and letter still show your old phone.": what OLD_CONTACT_DETAILS found, in one sentence when it is the same in both. */
export function oldContactWords(findings: Array<Pick<Finding, "message">>): string {
  return theirWords(oldContactSentence(findings));
}

function oldContactSentence(findings: Array<Pick<Finding, "message">>): string {
  const found = findings.map(({ message }) => message.match(/^The (resume|letter) still shows the old (.+)\.$/)).filter((match) => match !== null);
  if (!found.length) return "This still shows an old contact detail.";
  if (found.length > 1 && found.every((match) => match[2] === found[0]![2])) return `The ${found.map((match) => match[1]).join(" and ")} still show your old ${found[0]![2]}.`;
  return found.map((match) => `The ${match[1]} still shows your old ${match[2]}.`).join(" ");
}

/** Words only a builder knows; a message with one of them is never shown to the user. */
export const BUILDER_WORDS = /\b(?:JSON|audit|schema|snapshot|manifest|canonical|baseline|machine|evidence (?:row|map|ID)s?|cited rows?|pinned|provenance|classified|repair loop|explicit run|evidenceIds)\b/i;

/** Whether a code has its own words. The check may give no code without them (tests/check-wording.test.ts). */
export const hasOwnWords = (code: string): boolean => /GROUNDING/.test(code) || PAST_EVIDENCE.test(code) || WORDS.some(([pattern]) => pattern.test(code));

export function findingWords(finding: Finding): FindingWords {
  const { what, todo } = applicantWords(finding);
  return { what: theirWords(what), todo: theirWords(todo) };
}

function applicantWords({ code, message, repairHint, severity, explanation }: Finding): FindingWords {
  const coded = WORDS.find(([pattern]) => pattern.test(code))?.[1];
  if (coded) return { what: typeof coded.what === "string" ? coded.what : coded.what(message), todo: coded.todo };
  if (PAST_EVIDENCE.test(code)) {
    // Several lines in one finding: name each one the check named.
    const several = message.match(/ past the evidence, as your framing setting allows: "([\s\S]+)"\.$/)?.[1]?.split('"; "');
    if (several) return { what: `${several.length === 1 ? "This goes" : "These go"} further than your career files show: ${several.map((line) => `“${line}”`).join(", ")}`, todo: several.length === 1 ? READ_LINE : "Read each one. Keep it if it is true and you can explain it in an interview; reword it if not." };
    // The check puts the line first, in quotes, cut at 120 characters; the notes beside a line pass the reason alone.
    const quoted = message.match(/^"([\s\S]+)" reaches further/)?.[1];
    const line = quoted && quoted.length >= 120 ? `${quoted}…` : quoted;
    return { what: `This goes further than your career files show${line ? `: “${line}”` : "."}`, todo: line || !/^LINES_/.test(code) ? READ_LINE : READ_ALL };
  }
  if (/GROUNDING/.test(code)) {
    if (/documented transition|career[- ](?:arc|stage)/i.test(message)) return { what: "The letter doesn't clearly tell how your earlier work led to what you do now.", todo: "Add a sentence that says it, or leave the letter if you think it already does." };
    const words = LINE_WORDS.find(([pattern]) => pattern.test(message))?.[1];
    const what = (typeof words === "function" ? words(message) : words) ?? "The app couldn't match this to your career files.";
    if (explanation?.sentence) return { what, todo: READ_LINE };
    const line = message.match(/`([^`]{12,})`/)?.[1];
    if (line) return { what: `${what.replace(/\.$/, "")}: “${line}”`, todo: READ_LINE };
    return { what: what.replace(/^This /, "A line here ").replace("match this", "match a line here").replace("clearly show this", "clearly show a line here").replace("have the same problem", "have a problem like it"), todo: READ_ALL };
  }
  return {
    what: BUILDER_WORDS.test(message) ? "Something here needs a look." : message,
    todo: repairHint && !BUILDER_WORDS.test(repairHint) ? repairHint : severity === "error" ? DRAFT_AGAIN : "Read this part before you send it.",
  };
}
