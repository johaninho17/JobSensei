// The one reading of a resume's sections (ledger R3: each candidate's own format is kept, in any order).
// Used by the canonical parser (canonical-resume.ts) and the length measurement (resume-footprint.ts), so the two
// never disagree about where Experience starts or ends.
import { headingDates, isJobTitle, isOneLineJob } from "./resume-heading";

export function displayText(value: string): string {
  return value
    .replace(/\\([\\().,+-])/g, "$1")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/[*_`#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeHtml(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", "\"")
    .replaceAll("&#39;", "'");
}

/**
 * A bullet typed as a character instead of a real list. Read as text, it swallows the next job's heading (#579). The
 * private-use characters and the lone letters are how Wingdings and Symbol bullets arrive once their font is gone.
 */
const TYPED_BULLET = "(?:[•●▪■□▢○◦◉◆◇❖♦⬧⬥➢➣➤➔→⇒►▶▸▹▻‣⁃∙⋅·✓✔✗✘✦✧★☆\\uE000-\\uF8FF][ \\t]*|[oØü§vqnlu](?:[ \\t]+|(?=\\*))|[–—−][ \\t]+(?!(?:19|20)\\d{2}\\b))";
/** One line's typed bullet, at its very start; for the PDF reader, which has its own list of plain marks. */
export const TYPED_BULLET_START = new RegExp(`^${TYPED_BULLET}`);
const TYPED_BULLET_LINE = new RegExp(`^[ \\t]*(\\*{0,2})${TYPED_BULLET}(\\*{0,2})[ \\t]*(?=\\S)`);
/** Typed bullets as Markdown bullets; a bold mark around the character alone goes with it. */
function typedBulletsToMarkdown(line: string): string {
  return line.replace(TYPED_BULLET_LINE, (_match, open: string, close: string) => `- ${open === close ? "" : open || close}`);
}

/** Word files are read through mammoth's HTML; this turns that HTML into the Markdown the parser reads. */
export function mammothHtmlToMarkdown(html: string): string {
  return decodeHtml(html)
    .replace(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "[$2]($1)")
    .replace(/<strong>([\s\S]*?)<\/strong>/gi, "**$1**")
    .replace(/<em>([\s\S]*?)<\/em>/gi, "*$1*")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li>([\s\S]*?)<\/li>/gi, "- $1\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/?ul>|<p>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^((?:#+\s*)?\*\*[^*\n]+?)\s*\n\*\*\s*/m, "$1**\n")
    .trim();
}

export type SectionKey = "summary" | "skills" | "experience" | "education" | "extra";

/** Headings the app understands, matched against the whole heading text (any case). */
const KNOWN: Array<[Exclude<SectionKey, "extra">, RegExp]> = [
  ["summary", /^(?:summary|professional\s+summary|career\s+summary|executive\s+summary|profile|professional\s+profile|about(?:\s+me)?|objective|career\s+objective)$/i],
  // "Skills", "Skills & Languages", "Technical Skills", "Clinical Skills", "Core Competencies", "Key Competencies", "Areas of Expertise".
  ["skills", /^(?:(?:[a-z]+(?:\s*&\s*|\s+)){0,3}skills(?:\s*(?:[-–—&,]|and)\s*[a-z ]+)?|(?:core|key)\s+competencies(?:\s*[-–—&]\s*technical\s+skills)?|competencies|areas\s+of\s+expertise|expertise)$/i],
  ["experience", /^(?:(?:professional|work|relevant|clinical|industry)\s+)?experience$|^(?:employment|work|career|professional)\s+history$|^employment$/i],
  ["education", /^education(?:\s*(?:[-–—&]|and)\s*(?:languages|training|certifications?|credentials))?$|^academic\s+(?:background|history|qualifications)$|^educational\s+background$/i],
];

/**
 * "Qualifications" is where some resumes list their schooling and others a few strong points: it is Education when the
 * resume has no Education heading and names a school or diploma there, and otherwise a section kept as written.
 */
const QUALIFICATIONS = /^(?:(?:professional|key|relevant)\s+)?qualifications$/i;
const SCHOOLING = /\b(?:diploma|degree|bachelor|master'?s|master of|doctorate|ged|gcses?|a-levels?|btec|nvq|hnd|bsc|msc|mba|phd|high school|university|college|institute|academy)\b|\b(?:b\.[as]\.|m\.[as]\.|ph\.d)/i;

/** Other sections a resume may have (kept word for word): certifications, licenses, projects, volunteer work, … */
const EXTRA = /\b(?:certifications?|licen[sc]es?|projects?|volunteer(?:ing)?|awards?|honou?rs|publications?|languages|interests|activities|leadership|affiliations?|memberships?|training|references|additional\s+information|achievements|courses|coursework|military\s+service)\b/i;

/** Formatted like a heading: a Markdown heading, a fully bold line, or a line in capitals. */
function headingShaped(line: string): boolean {
  const trimmed = line.trim();
  const text = displayText(trimmed);
  if (!text || text.length > 60 || /[:.]$/.test(text) || /\d{4}/.test(text)) return false;
  return /^#{1,6}\s/.test(trimmed) || /^(?:\*\*|__)[^*_]+(?:\*\*|__)$/.test(trimmed) || (/[A-Z]/.test(text) && text === text.toUpperCase());
}

export type ResumeSection = { key: SectionKey; headingLine: string; lines: string[] };

const knownKey = (text: string) => KNOWN.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
const isBullet = (line: string) => /^\s*[-*+]\s/.test(line) || TYPED_BULLET_LINE.test(line);
/** "EXPERIENCE (cont.)", "Education, continued": a heading repeated after a page break. */
const CONTINUED = /[\s,–—-]*[([]?\s*\b(?:cont(?:inued|['’]?d)?)\b\.?\s*[)\]]?$/i;
/** "Skills: Excel, Word": the whole section on one line. */
const SKILLS_LINE = /^((?:(?:technical|key|computer|professional|core|other|clinical)\s+)?skills)\s*:\s*(\S.*)$/i;

/** "Languages: Spanish, French": a list with its own label, at home beside the skills. */
const LABELLED_LIST = /^[A-Z][A-Za-z &/]{1,30}:\s*\S/;

/** A line that starts another part of the resume, with or without a heading's look: "Volunteer Work", "## Projects". */
function startsOtherPart(line: string): boolean {
  const text = displayText(line);
  return !isBullet(line) && !/\d/.test(text) && (/^\s*#{1,6}\s/.test(line) || QUALIFICATIONS.test(text) || text.split(/\s+/).length <= 4 && EXTRA.test(text));
}

/**
 * The lines with the headings people leave out or repeat put right (#668), so every reader sees the same sections:
 * a repeated heading goes; jobs that start right under the contact line or summary get the heading Work Experience;
 * and one "Skills: …" line outside the jobs becomes the Skills section. The user's file is never changed.
 */
function withPlainHeadings(source: string[]): string[] {
  const seen = new Set<string>();
  let otherPart = false;
  let lines = source.flatMap((line) => {
    const text = displayText(line);
    const key = isBullet(line) ? null : knownKey(text);
    if (key) otherPart = false;
    else if (!isBullet(line) && headingShaped(line) && EXTRA.test(text) && !isJobTitle(text)) otherPart = true;
    if (key) { seen.add(key); return [line]; }
    const plain = text.replace(CONTINUED, "");
    const repeated = plain !== text && !isBullet(line) ? knownKey(plain) : null;
    if (!repeated) return [line];
    // Jobs above a continued Experience that can't be read would be lost without a word: the resume is refused instead.
    if (repeated === "experience" && !seen.has(repeated) && firstOpenJob(source.slice(0, source.indexOf(line))) < 0) return [line];
    // Below another part, such as Volunteer Work, this heading is all that says jobs follow: it stays, so setup can say it.
    if (repeated === "experience" && otherPart) return [line.replace(text, plain)];
    return seen.has(repeated) || repeated === "experience" ? [] : (seen.add(repeated), [line.replace(text, plain)]);
  });
  // A heading written like the resume's own ("**EDUCATION**" gives "**WORK EXPERIENCE**").
  const model = lines.find((line) => !isBullet(line) && knownKey(displayText(line))) ?? "**X**";
  const heading = (words: string) => { const text = displayText(model); return model.trim().replace(text, text === text.toUpperCase() ? words.toUpperCase() : words); };
  if (!seen.has("experience")) {
    const job = firstOpenJob(lines);
    if (job >= 0) lines = [...lines.slice(0, job), heading("Work Experience"), "", ...lines.slice(job)];
  }
  const skills = lines.flatMap((line, index) => !isBullet(line) && SKILLS_LINE.test(displayText(line)) ? [index] : []);
  if (!seen.has("skills") && skills.length === 1) {
    const at = skills[0]!;
    const under = lines.slice(0, at).reverse().find((line) => !isBullet(line) && knownKey(displayText(line)));
    const [, name, list] = SKILLS_LINE.exec(displayText(lines[at]!))!;
    // With more lines below, those would be taken for skills. Under the last job, the only such line on the resume is the
    // whole resume's (#684), when a known section or the end follows; anything else below could be another job.
    const inJobs = under !== undefined && knownKey(displayText(under)) === "experience";
    const after = lines.slice(at + 1).filter((line) => line.trim());
    const end = after.findIndex((line) => knownKey(displayText(line)) || (!inJobs && headingShaped(line)));
    const listsOnly = (end < 0 ? after : after.slice(0, end)).every((line) => LABELLED_LIST.test(displayText(line)));
    if (lines.slice(0, at).some((line) => line.trim()) && listsOnly) lines = [...lines.slice(0, at), heading(name!), "", list!, ...lines.slice(at + 1)];
  }
  return lines;
}

/** The first job above every heading but a summary: one line with a title, an employer and dates, and bullets below it. */
function firstOpenJob(lines: string[]): number {
  const text = lines.flatMap((line, index) => line.trim() ? [index] : []);
  // Never the first line with text: that is the name's place.
  const end = text.findIndex((index, position) => position > 0 && !isBullet(lines[index]!) && knownKey(displayText(lines[index]!)) !== "summary" && (knownKey(displayText(lines[index]!)) !== null || startsOtherPart(lines[index]!)));
  const open = end < 0 ? text : text.slice(0, end);
  const job = open.find((index, position) => position > 0 && open[position + 1] !== undefined && isBullet(lines[open[position + 1]!]!) && !isBullet(lines[index]!) && isOneLineJob(lines[index]!));
  if (job === undefined) return -1;
  // A date range or a loose bullet above it is a job that can't be read: it would be lost, so nothing is guessed.
  const above = open.slice(1, open.indexOf(job)).map((index) => lines[index]!);
  const summary = above.some((line) => knownKey(displayText(line)) === "summary");
  return above.some((line) => isBullet(line) ? !summary : headingDates(displayText(line)) !== null) ? -1 : job;
}

/**
 * Splits a resume into its header and sections, in the resume's own order. Skills, Experience, and Education are
 * found by name wherever they are; other headings after the first known section become extra sections.
 */
export function resumeSections(markdown: string): { headerLines: string[]; sections: ResumeSection[] } {
  const lines = withPlainHeadings(markdown.replaceAll("\r\n", "\n").split("\n"));
  const known = new Map<number, Exclude<SectionKey, "extra">>();
  const seen = new Set<string>();
  lines.forEach((line, index) => {
    const text = displayText(line);
    const match = KNOWN.find(([key, pattern]) => !seen.has(key) && pattern.test(text));
    // A known name only counts as a section when it stands alone on its line (no "Skills: …").
    if (match && !/^[-*+]\s/.test(line.trim())) { known.set(index, match[0]); seen.add(match[0]); }
  });
  if (!known.size) return { headerLines: lines, sections: [] };
  const starts = [...known.entries()].map(([index, key]) => ({ index, key: key as SectionKey }));
  // Never the first line with text: that is the name's place.
  const qualifications = lines.findIndex((line, index) => QUALIFICATIONS.test(displayText(line)) && lines.slice(0, index).some((before) => before.trim()));
  if (qualifications >= 0) {
    const next = Math.min(lines.length, ...[...known.keys()].filter((index) => index > qualifications));
    starts.push({ index: qualifications, key: !seen.has("education") && SCHOOLING.test(lines.slice(qualifications + 1, next).join("\n")) ? "education" : "extra" });
  }
  const first = Math.min(...starts.map((start) => start.index));
  lines.forEach((line, index) => {
    if (index <= first || index === qualifications || known.has(index) || /^[-*+]\s/.test(line.trim())) return;
    const text = displayText(line);
    if (isTitledJob(text, lines.slice(index + 1))) return;
    if (headingShaped(line) && text.split(/\s+/).length <= 6 && EXTRA.test(text)) starts.push({ index, key: "extra" });
  });
  starts.sort((a, b) => a.index - b.index);
  const sections = starts.map((start, position) => ({
    key: start.key,
    headingLine: lines[start.index]!.trim(),
    lines: sectionLines(start.key, lines.slice(start.index + 1, starts[position + 1]?.index ?? lines.length)),
  }));
  return { headerLines: lines.slice(0, first), sections };
}

/** "Project Manager" with dates before its first bullet is a job, not a Projects section (#692). */
function isTitledJob(text: string, below: string[]): boolean {
  const title = text.replace(/\s*\([^)]*\)\s*$/, "").split(/\s*,\s*/)[0]!;
  const filled = below.filter((line) => line.trim());
  const bullet = filled.findIndex(isBullet);
  return isJobTitle(title) && filled.slice(0, bullet < 0 ? 3 : Math.min(bullet, 3)).some((line) => headingDates(displayText(line)));
}

/** A list a job ends with, such as "Skills: scheduling, radio" or "Tools & technologies: …". */
const JOB_LIST = /^(?:[a-z]+\s+(?:(?:&|and)\s+)?){0,2}(?:skills|languages|tools|technologies|tech\s+stack|software|systems|environment|equipment|certifications?|licen[sc]es?)(?:\s+used)?\s*:\s*\S/i;

/**
 * Under Experience a typed bullet is a bullet in every format, and so is a list right below a job's bullets: it belongs
 * to that job and is never the next job's heading (#692). The other sections stay as written.
 */
function sectionLines(key: SectionKey, lines: string[]): string[] {
  if (key !== "experience") return lines;
  const read: string[] = [];
  let bulletIndent = -1;
  lines.map(typedBulletsToMarkdown).forEach((line, index) => {
    if (!line.trim()) { read.push(line); return; }
    if (bulletIndent >= 0 && !isBullet(line) && isBullet(read.at(-1)!) && wrapsBullet(lines, index, bulletIndent, read.at(-1)!)) { read.push(`${read.pop()!.trimEnd()} ${line.trim()}`); return; }
    const own = !isBullet(line) && bulletIndent >= 0 && JOB_LIST.test(displayText(line)) ? `- ${displayText(line)}` : line;
    if (!isBullet(own)) bulletIndent = -1;
    else if (isBullet(line)) bulletIndent = indentOf(lines[index]!);
    read.push(own);
  });
  return read;
}

const indentOf = (line: string) => /^\s*/.exec(line)![0].replaceAll("\t", "    ").length;

/**
 * Whether the line right below a bullet certainly carries it on. A wrong yes loses the next job without a word, a wrong
 * no shows an odd job the user can see, so only two shapes count: a line that starts small and ends a sentence, or one
 * that starts small, is set in further than its bullet, and is followed by nothing that belongs to a job's heading.
 */
function wrapsBullet(lines: string[], index: number, bulletIndent: number, bullet: string): boolean {
  const line = lines[index]!;
  const text = displayText(line);
  if (!/^\s*(?:[a-z]{2}|a\s)/.test(line) || /[.!?;:]$/.test(bullet.trim()) || JOB_LIST.test(text)) return false;
  if (/[.;]$/.test(text) && text.split(/\s+/).length > 1 && !/\b(?:inc|llc|ltd|co|corp)\.$/i.test(text)) return true;
  if (indentOf(line) <= bulletIndent || headingDates(text)) return false;
  const next = index + 1 + lines.slice(index + 1).findIndex((below) => below.trim());
  if (next === index) return true;
  const below = lines[next]!;
  return isBullet(typedBulletsToMarkdown(below)) || JOB_LIST.test(displayText(below)) || next === index + 1 && wrapsBullet(lines, next, bulletIndent, "")
    || indentOf(below) <= bulletIndent && !headingDates(displayText(below)) && (/^\s*[#*_]/.test(below) || next > index + 1);
}
