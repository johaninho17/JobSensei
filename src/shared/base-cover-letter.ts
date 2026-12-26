// The candidate's base cover letter (#383): when they have one, every letter starts from it and changes surgically,
// the way the resume starts from the base resume. This file owns how a base letter is found and read; the brief in
// electron/evidence-snapshot.ts owns what Agy does with it.
export const COVER_LETTERS_DIR = "cover-letters";
const READABLE = /\.(md|txt|pdf|docx)$/i;
/** A file named like a base cover letter, used when the candidate picked none (text formats first). */
const BASE_NAME = /base[\s_-]*(cover[\s_-]*)?letter/i;

export function isLetterFile(name: string): boolean {
  return READABLE.test(name);
}

/** The candidate's pick, else the first file in cover-letters/ named like a base letter (text before PDF/Word). */
export function pickBaseLetter(chosen: string | null | undefined, files: string[]): string | null {
  if (chosen) return files.includes(chosen) ? chosen : null;
  const named = files.filter((path) => BASE_NAME.test(path.split("/").pop() ?? "") && isLetterFile(path));
  return named.find((path) => /\.(md|txt)$/i.test(path)) ?? named[0] ?? null;
}

const HEADER_LINE = /^(dear\b|to whom|hello\b|hi\b|sincerely|best regards|regards|kind regards|thank you,?$|warmly|respectfully|yours\b)/i;
const DATE_LINE = /^(?:[A-Z][a-z]+ \d{1,2}, \d{4}|\d{1,2}\/\d{1,2}\/\d{2,4}|\[date\])$/i;

/**
 * The letter's body paragraphs: salutation, date, address block, closing, and signature left out. A body paragraph
 * is a block with at least one full sentence and more than a dozen words.
 */
export function baseLetterParagraphs(text: string): string[] {
  return blocksOf(text).filter(isBodyBlock);
}

const GREETING = /^(dear\b|to whom|hello\b|hi\b)/i;
/** A sign-off stands alone ("Best regards,", with or without the name under it), so a sentence such as "Regards to the team are due." isn't one. */
const SIGN_OFF = /^(sincerely|best regards|regards|kind regards|warm regards|best|thank you|warmly|respectfully|yours( \w+)?)(,|$)(?!.*[.!?]$)/i;

/**
 * Every paragraph between the greeting and the sign-off, however short: a paragraph someone cut to a few words stays
 * one they can change. A letter without both is read as `baseLetterParagraphs` does.
 */
export function letterBody(text: string): string[] {
  const blocks = blocksOf(text);
  const from = blocks.findIndex((block) => GREETING.test(block));
  const to = blocks.map((block) => SIGN_OFF.test(block)).lastIndexOf(true);
  return from >= 0 && to > from ? blocks.slice(from + 1, to) : blocks.filter(isBodyBlock);
}

function blocksOf(text: string): string[] {
  return text.replaceAll("\r\n", "\n").split(/\n\s*\n/)
    .map((block) => block.split("\n").map((line) => line.replace(/^#+\s*/, "").replace(/[*_]{1,2}/g, "").trim()).filter(Boolean).join(" ").trim())
    .filter(Boolean);
}

const isBodyBlock = (block: string) => !HEADER_LINE.test(block) && !DATE_LINE.test(block)
  && /[.!?]["”’)]?$/.test(block) && block.split(/\s+/).length > 12;
