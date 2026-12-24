// The start of every file's name, made from a person's name ("Alex_Morgan"). One owner for what it may hold and how a
// name becomes one, for both editions. Letters of every alphabet are kept; only accents on Latin letters are dropped.

const LETTER = "\\p{L}\\p{N}";
/** A valid prefix, as regular-expression text (use the "u" flag). */
export const FILE_PREFIX = `[${LETTER}][${LETTER}\\p{M}_-]*`;
export const FILE_PREFIX_PATTERN = new RegExp(`^${FILE_PREFIX}$`, "u");

// Latin letters that are not a plain letter plus an accent, so Unicode has no simpler form for them.
const PLAIN: Record<string, string> = { ł: "l", ø: "o", đ: "d", ð: "d", ħ: "h", ŧ: "t", ı: "i", ß: "ss", æ: "ae", œ: "oe", þ: "th", ŋ: "ng", ə: "e" };
const plainLetter = (letter: string): string => {
  const plain = PLAIN[letter.toLowerCase()];
  if (!plain) return letter;
  return letter === letter.toLowerCase() ? plain : plain.charAt(0).toUpperCase() + plain.slice(1);
};

/** The prefix for a name, or an empty string when the name has no letters or digits. */
export function filePrefixFrom(name: string): string {
  return name.normalize("NFKD").replace(/(\p{Script=Latin})\p{M}+/gu, "$1").normalize("NFC")
    .replace(/[łøđðħŧıßæœþŋə]/giu, plainLetter)
    .replace(/['’ʼ]/g, "")
    .replace(new RegExp(`[^${LETTER}\\p{M}]+`, "gu"), "_")
    .replace(/^[_\p{M}]+|_+$/gu, "");
}
