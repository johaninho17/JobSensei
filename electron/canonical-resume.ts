import { createHash } from "node:crypto";
import { RESUME_FORMAT_HELP, RESUME_PROBLEM, type ResumeProblemCode } from "../src/shared/readiness";
import { readFile, stat } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import mammoth from "mammoth";
import { pdfResumeMarkdown } from "./pdf-resume";
import {
  canonicalResumeBaselineSchema,
  type ApplicationDraft,
  type CanonicalResumeBaseline,
  type CanonicalResumeEmployer,
  type ResumeFootprint,
} from "../src/shared/schemas";
import type { ComparedSection } from "../src/shared/resume-changes";
import { profileBaseResume } from "./resume-footprint";
import { readResumeAdditions, withTypedSections, type ResumeAdditions } from "./resume-additions";
import { headingDates, jobBlocks, jobHeadingParts, type OtherPart } from "./resume-heading";
import { displayText, mammothHtmlToMarkdown, resumeSections, type ResumeSection } from "./resume-sections";
import { assertInsideWorkspace } from "./workspace";

export type CanonicalDriftCode =
  | "HEADER_DRIFT"
  | "CONTACT_DRIFT"
  | "SECTION_STRUCTURE_DRIFT"
  | "EMPLOYMENT_TITLE_DRIFT"
  | "EMPLOYMENT_DATE_DRIFT"
  | "EMPLOYMENT_LOCATION_DRIFT"
  | "EMPLOYMENT_METADATA_DRIFT"
  | "EDUCATION_DRIFT";

export interface CanonicalDrift {
  code: CanonicalDriftCode;
  field: string;
  expected: string;
  actual: string;
  /** The document couldn't be read the base resume's way, so nothing else about it is known. */
  unreadable?: true;
}

/** The one thing that stops a base resume from being used (#579), with what was read, so setup can show the rest. */
export class BaseResumeProblem extends Error {
  constructor(readonly code: ResumeProblemCode, readonly read: { headerLines: string[]; employers: CanonicalResumeEmployer[]; skillsLines: string[]; educationLines: string[]; otherParts: OtherPart[] } | null = null) {
    super(RESUME_PROBLEM[code]);
    this.name = "BaseResumeProblem";
  }
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}


function normalized(value: string): string {
  return displayText(value).replace(/[–—]/g, "-").toLowerCase();
}


function sanitizeHeaderLines(lines: string[]): string[] {
  const result = [...lines];
  if (result.length >= 2) {
    const first = result[0] ?? "";
    const second = result[1] ?? "";
    if (first.startsWith("**") && !first.endsWith("**") && second.startsWith("**")) {
      result[0] = `${first}**`;
      result[1] = second.replace(/^\*\*\s*/, "").trim();
    }
  }
  return result;
}


function isHeading(line: string, label: RegExp): boolean {
  return label.test(displayText(line));
}

function firstStrongText(line: string): string | null {
  const match = /\*\*([^*]+)\*\*|__([^_]+)__/.exec(line);
  return displayText(match?.[1] ?? match?.[2] ?? "") || null;
}

function dateRange(value: string): string | null {
  const match = /(?:\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+|\b\d{1,2}\/)?\d{4}\s*(?:-|–|—|\\-)\s*(?:Present|(?:\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+|\d{1,2}\/)?\d{4})/i.exec(displayText(value));
  return match?.[0] ?? null;
}

function employerMetadata(lines: string[], name: string): Pick<CanonicalResumeEmployer, "title" | "dateRange" | "location"> {
  const text = displayText(lines.join(" "));
  const dates = dateRange(text);
  const dateIndex = dates ? text.toLowerCase().indexOf(dates.toLowerCase()) : -1;
  const afterName = text.slice(Math.max(0, text.toLowerCase().indexOf(name.toLowerCase()) + name.length)).trim();
  const titlePart = (dateIndex >= 0 ? text.slice(0, dateIndex) : afterName)
    .replace(name, "")
    .replace(/^[\s|,—-]+|[\s|,—-]+$/g, "")
    .trim();
  const afterDate = dateIndex >= 0 ? text.slice(dateIndex + (dates?.length ?? 0)) : "";
  const location = afterDate.replace(/^[\s|,—-]+/, "").trim() || null;
  return { title: titlePart || null, dateRange: dates, location };
}

/**
 * A job written on one line ("Shift Supervisor, Northside Freight, Columbus OH, 2019 - present"): the plain split runs
 * the employer's name on into the dates, so the parts are read by meaning (#579). When they can't be told apart, the
 * heading without its dates is both name and title, and every screen shows it once. Null for any other heading.
 */
function oneLineHeading(lines: string[], name: string): Pick<CanonicalResumeEmployer, "name" | "title" | "dateRange" | "location"> | null {
  const first = displayText(lines[0] ?? "");
  const dates = headingDates(first);
  if (!dates || first.indexOf(name) + name.length <= first.indexOf(dates)) return null;
  const parts = jobHeadingParts(lines);
  const written = first.replace(dates, "").replace(/\(\s*\)/g, "").replace(/^[\s|,–—-]+|[\s|,–—-]+$/g, "").trim() || first;
  return { name: parts?.employer ?? written, title: parts?.title ?? written, dateRange: dates, location: parts?.place ?? null };
}

/** The jobs under Experience: each heading's lines kept as written, its parts named, and its bullets. */
function readEmployers(professionalLines: string[]): CanonicalResumeEmployer[] {
  return jobBlocks(professionalLines).filter((block) => block.heading.length).map(({ heading, bullets }) => {
    const first = displayText(heading[0]!);
    const name = firstStrongText(heading[0]!) ?? first.split(/\s+[|—-]\s+/)[0]?.trim();
    if (!name) throw new Error("A base-resume employer heading could not be parsed.");
    return {
      name,
      protectedLines: heading,
      ...(oneLineHeading(heading, name) ?? employerMetadata(heading, name)),
      originalBulletCount: bullets.length,
      originalBullets: bullets,
    };
  });
}

const DOCUMENT_TITLE = /^(?:resume|résumé|cv|curriculum\s+vitae)$/i;
const CONTACT = /\S+@\S+|\+?\(?\d[\d\s().-]{5,}\d|(?:https?:\/\/|www\.|linkedin\.com)\S*/i;

/** The person's name as the resume writes it, or empty when its first line is an address or contact line. A line that only says "Curriculum Vitae" is skipped. */
export function nameOnResume(headerLines: string[]): string {
  const line = headerLines.map(displayText).find((text) => text && !DOCUMENT_TITLE.test(text)) ?? "";
  // On a line shared with the contact details, the name is what comes before them.
  const contact = CONTACT.exec(line);
  const own = (contact ? line.slice(0, contact.index) : line).split(/\s*[|•·●▪]\s*/)[0] ?? "";
  const name = coverLetterSignatureName(own.replace(/(?:[\s,;:(–—-]|\b(?:e-?mail|phone|tel|mobile|cell)\b\.?)+$/i, "")).replace(/,?\s+(?:resume|résumé|cv|curriculum vitae)$/i, "").trim();
  return /[\d@/:]/.test(name) || DOCUMENT_TITLE.test(name) || name.split(/\s+/).length > 6 ? "" : name;
}

/** Two lines above the first heading, or one that holds both the name and a way to reach the person. */
function hasNameAndContact(headerLines: string[]): boolean {
  return headerLines.length >= 2 || (CONTACT.test(displayText(headerLines[0] ?? "")) && Boolean(nameOnResume(headerLines)));
}

/**
 * Everything outside Experience, so setup can say when a job may stand there. A Markdown heading as high as Experience's
 * starts a part of its own, also when the app doesn't know its name ("## Earlier Work" below "## Volunteer").
 */
function otherParts(headerLines: string[], sections: ResumeSection[], experienceHeading: string): OtherPart[] {
  const level = (heading: string) => /^#+(?=\s)/.exec(heading.trim())?.[0].length ?? 9;
  const top = level(experienceHeading);
  return [{ heading: "", lines: headerLines }, ...sections.filter((entry) => entry.key !== "experience").flatMap((entry) => {
    const education = entry.key === "education";
    const parts: OtherPart[] = [{ heading: entry.key === "extra" ? entry.headingLine : "", lines: [], education, amongJobs: entry.key === "extra" && level(entry.headingLine) > top }];
    for (const line of entry.lines) {
      if (level(line) < 9 && level(line) <= top) parts.push({ heading: line, lines: [], education });
      else parts.at(-1)!.lines.push(line);
    }
    return parts;
  })];
}

/** The same parts, from a base resume that was read whole. */
export function baselineOtherParts(baseline: CanonicalResumeBaseline): OtherPart[] {
  const own = (key: ResumeSection["key"], lines: string[] = []): ResumeSection => ({ key, headingLine: "", lines });
  return otherParts(baseline.headerLines, [own("summary", baseline.originalSummaryLines), own("skills", baseline.originalSkillsLines), own("education", baseline.educationLines), ...(baseline.extraSections ?? []).map((extra) => ({ key: "extra" as const, ...extra }))], baseline.professionalHeadingLine);
}

function parseCanonicalMarkdown(
  markdown: string,
  sourcePath: string,
  sourceSha256: string,
  structureSource: "markdown" | "docx" | "pdf",
  footprint: ResumeFootprint,
  warnings: string[],
  /** The candidate has no education to list (#610): a resume without that section is whole. */
  noEducation = false,
): CanonicalResumeBaseline {
  // Sections in the resume's own order (resume-sections.ts owns how they are found).
  const { headerLines: rawHeader, sections: found } = resumeSections(markdown);
  // An empty Education heading goes too when there is nothing to list under it.
  const sections = noEducation ? found.filter((entry) => entry.key !== "education" || entry.lines.some((line) => line.trim())) : found;
  const section = (key: string) => sections.find((entry) => entry.key === key);
  const skills = section("skills");
  const professional = section("experience");
  const education = section("education");
  // Only the first problem is said: one that needs the file changed comes before one the user can type in setup.
  const employers = professional ? readEmployers(professional.lines) : [];
  if (!professional || !employers.length) throw new BaseResumeProblem("jobs");
  const contentOf = (entry: typeof skills) => (entry?.lines ?? []).map((line) => line.trim()).filter(Boolean);
  const read = { headerLines: contentOf({ key: "extra", headingLine: "", lines: rawHeader }), employers, skillsLines: contentOf(skills), educationLines: contentOf(education), otherParts: otherParts(rawHeader, sections, professional.headingLine) };
  if (!hasNameAndContact(read.headerLines)) throw new BaseResumeProblem("header");
  if (!skills || !read.skillsLines.length) throw new BaseResumeProblem("skills", read);
  if (!read.educationLines.length && !noEducation) throw new BaseResumeProblem("education", read);
  const summary = section("summary");
  // Summary is the candidate's own text: kept verbatim unless the user turns on summary tailoring in Settings.
  const summaryHeadingLine = summary?.headingLine;
  const originalSummaryLines = summary ? summary.lines.map((line) => line.trim()).filter(Boolean) : undefined;
  const headerLines = sanitizeHeaderLines(rawHeader.map((line) => line.trim()).filter(Boolean));
  const originalSkillsLines = skills.lines.map((line) => line.trim()).filter(Boolean);
  let extraCount = 0;
  const sectionOrder = sections.map((entry) => entry.key === "extra" ? `extra:${extraCount++}` : entry.key);
  const extraSections = sections.filter((entry) => entry.key === "extra").map((entry) => ({ headingLine: entry.headingLine, lines: entry.lines.map((line) => line.trim()).filter(Boolean) }));
  const educationLines = read.educationLines;
  const core = {
    schemaVersion: 1 as const,
    sourcePath,
    sourceSha256,
    structureSource,
    headerLines,
    ...(summaryHeadingLine ? { summaryHeadingLine, originalSummaryLines: originalSummaryLines ?? [] } : {}),
    skillsHeadingLine: skills.headingLine,
    professionalHeadingLine: professional.headingLine,
    employers,
    ...(education ? { educationHeadingLine: education.headingLine } : {}),
    educationLines,
    sectionOrder,
    ...(extraSections.length ? { extraSections } : {}),
    originalSkillsLines,
    footprint,
    warnings,
  };
  return canonicalResumeBaselineSchema.parse({ ...core, baselineId: sha256(JSON.stringify(core)) });
}

/** `asWritten`: without the contact details the user changed since (#705). */
export async function loadCanonicalResumeBaseline(workspacePath: string, relativePath: string, asWritten = false): Promise<CanonicalResumeBaseline> {
  const sourcePath = assertInsideWorkspace(workspacePath, resolve(workspacePath, relativePath));
  const source = await readFile(sourcePath);
  const extension = extname(relativePath).toLowerCase();
  const measure = () => profileBaseResume(workspacePath, relativePath);
  const typed: ResumeAdditions = await readResumeAdditions(workspacePath, relativePath, asWritten);
  if (extension === ".md") {
    return parseCanonicalMarkdown(withTypedSections(source.toString("utf8"), typed), relativePath, sha256(source), "markdown", await measure(), [], typed.education === null);
  }
  if (extension === ".docx") {
    const converted = await mammoth.convertToHtml({ buffer: source });
    return parseCanonicalMarkdown(
      withTypedSections(mammothHtmlToMarkdown(converted.value), typed),
      relativePath,
      sha256(source),
      "docx",
      await measure(),
      converted.messages.map((message) => message.message),
      typed.education === null,
    );
  }
  if (extension === ".pdf") {
    // Only a copy with the PDF's own name (U150). Any other resume in the folder may be an older one, or someone
    // else's, and choosing the PDF would then keep showing that one.
    const stripped = relativePath.slice(0, -extname(relativePath).length);
    for (const companionRelative of [`${stripped}.docx`, `${stripped}.md`]) {
      try {
        const companionPath = assertInsideWorkspace(workspacePath, resolve(workspacePath, companionRelative));
        const info = await stat(companionPath).catch(() => null);
        if (info?.isFile()) {
          const companionBaseline = await loadCanonicalResumeBaseline(workspacePath, companionRelative, asWritten);
          const { baselineId: _ignored, ...coreWithoutId } = {
            ...companionBaseline,
            sourcePath: relativePath,
            sourceSha256: sha256(source),
            // Measured on the file that is read; the PDF itself is never opened.
            footprint: { ...companionBaseline.footprint, sourcePath: relativePath },
            warnings: [
              // First, so the user is always told which file was read (#593).
              `Read from ${basename(companionRelative)}, the file with the same name as this PDF.`,
              ...companionBaseline.warnings,
            ],
          };
          return canonicalResumeBaselineSchema.parse({
            ...coreWithoutId,
            baselineId: sha256(JSON.stringify(coreWithoutId)),
          });
        }
      } catch {
        // continue trying next companion candidate
      }
    }
    // No Word or Markdown copy beside it: read the PDF itself (#356, both editions).
    const { markdown, warnings } = await pdfResumeMarkdown(source);
    return parseCanonicalMarkdown(withTypedSections(markdown, typed), relativePath, sha256(source), "pdf", await measure(), warnings, typed.education === null);
  }
  throw new Error(RESUME_FORMAT_HELP);
}

/** Summary tailoring applies only when the base resume has a summary and the user turned it on. */
export function summaryIsEditable(
  baseline: CanonicalResumeBaseline,
  profile: { preferences: { resume: { includeSummary?: boolean | null } } } | null | undefined,
  /** The recruiter's default when the candidate hasn't chosen (Recruiter Edition); off otherwise. */
  fallback = false,
): boolean {
  return Boolean(baseline.summaryHeadingLine && (profile?.preferences.resume.includeSummary ?? fallback));
}

/**
 * Roles are named by employer, and one person can hold several roles at one employer (a promotion). A role is
 * matched by its employer name and by which occurrence of that name it is: the 2nd role at a company pairs with the
 * 2nd draft entry for that company. Single owner for every place that pairs base-resume roles with drafted ones.
 */
export function roleOccurrence<T extends { name: string }>(roles: T[], index: number, key: (name: string) => string): number {
  const name = key(roles[index]!.name);
  return roles.slice(0, index).filter((role) => key(role.name) === name).length;
}
export function nthRole<T extends { name: string }>(roles: T[], name: string, occurrence: number, key: (name: string) => string): T | undefined {
  return roles.filter((role) => key(role.name) === key(name))[occurrence];
}

export function composeCanonicalResume(
  baseline: CanonicalResumeBaseline,
  draft: ApplicationDraft["resume"],
  options: { includeSummary?: boolean } = {},
): string {
  const baselineNames = baseline.employers.map((employer) => normalized(employer.name));
  if (draft.employers.length !== baseline.employers.length || draft.employers.some((employer) => !baselineNames.includes(normalized(employer.name)))) {
    throw new Error("The resume draft must provide bullets for exactly the employers in the canonical base resume.");
  }
  const isLanguagesLine = (line: string) => /^languages\s*:/i.test(line.replace(/[*_`]/g, "").trim());
  const canonicalLanguagesLine = baseline.originalSkillsLines.find(isLanguagesLine);
  const tailoredSkillsLines = draft.skillsLines.filter((line) => !isLanguagesLine(line));
  const composedSkillsLines = canonicalLanguagesLine ? [...tailoredSkillsLines, canonicalLanguagesLine] : tailoredSkillsLines;
  const header = sanitizeHeaderLines(baseline.headerLines).join("\n");
  const summarySection = baseline.summaryHeadingLine
    ? [
      baseline.summaryHeadingLine,
      options.includeSummary && draft.summary?.trim() ? draft.summary.trim() : (baseline.originalSummaryLines ?? []).join("\n"),
    ].filter(Boolean)
    : [];
  const blocks: Record<string, string[]> = {
    summary: summarySection,
    skills: [baseline.skillsHeadingLine, composedSkillsLines.join("\n")],
    experience: [
      baseline.professionalHeadingLine,
      ...baseline.employers.map((employer, index) => {
        const selected = nthRole(draft.employers, employer.name, roleOccurrence(baseline.employers, index, normalized), normalized);
        if (!selected) throw new Error(`The resume draft is missing bullets for ${employer.name}.`);
        return [...employer.protectedLines, ...selected.bullets.map((bullet) => `- ${bullet.replace(/^[-*+]\s+/, "").trim()}`)].join("\n");
      }),
    ],
    education: baseline.educationHeadingLine ? [baseline.educationHeadingLine, baseline.educationLines.join("\n")] : [],
  };
  (baseline.extraSections ?? []).forEach((extra, index) => { blocks[`extra:${index}`] = [extra.headingLine, extra.lines.join("\n")].filter(Boolean); });
  // The base resume's own section order (older baselines without one use the original fixed order).
  const order = baseline.sectionOrder ?? ["summary", "skills", "experience", "education"];
  const sections = [header, ...order.flatMap((key) => blocks[key] ?? [])];
  return `${sections.join("\n\n")}\n`;
}

/**
 * The name a letter is signed with. Prefer the profile's full name; otherwise use the
 * resume's first header line without any headline ("NAME — TITLE" → "Name").
 */
export function coverLetterSignatureName(headerLine: string, fullName?: string | null): string {
  if (fullName?.trim()) return fullName.trim();
  const name = displayText(headerLine).split(/\s+[—–|-]\s+|\s*\|\s*/)[0]?.trim() ?? "";
  if (name && name === name.toUpperCase() && name !== name.toLowerCase()) {
    return name.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_match, lead: string, letter: string) => `${lead}${letter.toUpperCase()}`);
  }
  return name;
}

export function composeCanonicalCoverLetter(baseline: CanonicalResumeBaseline, draft: NonNullable<ApplicationDraft["coverLetter"]>, options: { fullName?: string | null } = {}): string {
  const header = sanitizeHeaderLines(baseline.headerLines);
  return `${[
    header.join("\n"),
    draft.date,
    draft.recipientLines.join("\n"),
    draft.salutation,
    ...draft.bodyParagraphs,
    `${draft.closing}\n${coverLetterSignatureName(header[0] ?? "", options.fullName)}`,
  ].join("\n\n")}\n`;
}

/**
 * The base resume's bullet in the same place (same role, same position) as a line of a drafted resume, for putting a
 * line back (#97). Null when the base resume has no bullet there, the role gained or lost bullets, the line isn't a
 * role bullet, or both say the same.
 */
export function baseBulletInPlace(markdown: string, baseline: CanonicalResumeBaseline, lineText: string, key: (value: string) => string): string | null {
  let drafted: CanonicalResumeBaseline;
  try {
    drafted = parseCanonicalMarkdown(markdown, baseline.sourcePath, baseline.sourceSha256, baseline.structureSource, baseline.footprint, [], !baseline.educationHeadingLine);
  } catch {
    return null;
  }
  const wanted = key(lineText);
  for (const [index, employer] of drafted.employers.entries()) {
    const position = employer.originalBullets.findIndex((bullet) => key(bullet) === wanted);
    if (position < 0) continue;
    const bases = baseline.employers[index]?.originalBullets ?? [];
    // Positions only line up when the role kept its bullet count; an added or removed bullet shifts them.
    const base = bases.length === employer.originalBullets.length ? bases[position] : undefined;
    return base && key(base) !== wanted ? base : null;
  }
  return null;
}

/** Every line of a resume by section, read the way the baseline is; for What changed (#351) and the review screen (#718). */
export function resumeLineSections(baseline: CanonicalResumeBaseline, markdown?: string): ComparedSection[] {
  const read = markdown === undefined ? baseline : parseCanonicalMarkdown(markdown, baseline.sourcePath, baseline.sourceSha256, baseline.structureSource, baseline.footprint, [], !baseline.educationHeadingLine);
  const exact = (lines: string[]) => lines.map((line) => displayText(line.replace(/^\s*[-+*]\s+/, "")));
  return [
    { name: "Name and contact", exact: exact(read.headerLines), lines: [] },
    ...(read.originalSummaryLines?.length ? [{ name: "Summary", lines: read.originalSummaryLines }] : []),
    { name: "Skills", lines: read.originalSkillsLines },
    ...read.employers.map((employer) => ({ name: [...new Set([employer.name, employer.title])].filter(Boolean).join(", "), exact: exact(employer.protectedLines), lines: employer.originalBullets })),
    ...(read.educationLines.length ? [{ name: "Education", exact: exact(read.educationLines), lines: [] }] : []),
    ...(read.extraSections ?? []).map((extra) => ({ name: displayText(extra.headingLine), exact: exact(extra.lines), lines: [] })),
  ];
}

/** The sections in order with the jobs, and the lines of the sections the app has no name for. */
function structureText(resume: CanonicalResumeBaseline): string {
  const headings: Record<string, string | undefined> = { summary: resume.summaryHeadingLine, skills: resume.skillsHeadingLine, experience: resume.professionalHeadingLine, education: resume.educationHeadingLine };
  const extra = (resume.extraSections ?? []).map((entry) => [entry.headingLine, ...entry.lines].map(displayText).join(" / "));
  return (resume.sectionOrder ?? ["summary", "skills", "experience", "education"]).flatMap((name) => {
    if (name.startsWith("extra:")) return [extra[Number(name.slice(6))] ?? ""];
    const heading = headings[name];
    if (!heading) return [];
    return [name === "experience" ? `${displayText(heading)} (${resume.employers.map((employer) => employer.name).join(", ")})` : displayText(heading)];
  }).join(" | ");
}

export function canonicalResumeDrifts(markdown: string, baseline: CanonicalResumeBaseline): CanonicalDrift[] {
  let candidate: CanonicalResumeBaseline;
  try {
    candidate = parseCanonicalMarkdown(
      markdown,
      baseline.sourcePath,
      baseline.sourceSha256,
      baseline.structureSource,
      baseline.footprint,
      [],
      !baseline.educationHeadingLine,
    );
  } catch (error) {
    return [{
      code: "SECTION_STRUCTURE_DRIFT",
      field: "sections",
      expected: `${baseline.educationHeadingLine ? "Skills, Experience, and Education" : "Skills and Experience"} in the base resume's order`,
      actual: error instanceof Error ? error.message : String(error),
      unreadable: true,
    }];
  }
  const drifts: CanonicalDrift[] = [];
  const expectedHeader = baseline.headerLines.map(displayText);
  const actualHeader = candidate.headerLines.map(displayText);
  if (expectedHeader[0] !== actualHeader[0]) {
    drifts.push({ code: "HEADER_DRIFT", field: "candidateName", expected: expectedHeader[0] ?? "", actual: actualHeader[0] ?? "" });
  }
  if (JSON.stringify(expectedHeader.slice(1)) !== JSON.stringify(actualHeader.slice(1))) {
    drifts.push({ code: "CONTACT_DRIFT", field: "contact", expected: expectedHeader.slice(1).join(" | "), actual: actualHeader.slice(1).join(" | ") });
  }
  if (Boolean(baseline.summaryHeadingLine) !== Boolean(candidate.summaryHeadingLine)
    || displayText(baseline.skillsHeadingLine) !== displayText(candidate.skillsHeadingLine)
    || displayText(baseline.professionalHeadingLine) !== displayText(candidate.professionalHeadingLine)
    || displayText(baseline.educationHeadingLine ?? "") !== displayText(candidate.educationHeadingLine ?? "")
    || (baseline.sectionOrder && JSON.stringify(baseline.sectionOrder) !== JSON.stringify(candidate.sectionOrder))
    || JSON.stringify((baseline.extraSections ?? []).map((extra) => [displayText(extra.headingLine), ...extra.lines.map(displayText)])) !== JSON.stringify((candidate.extraSections ?? []).map((extra) => [displayText(extra.headingLine), ...extra.lines.map(displayText)]))
    || baseline.employers.length !== candidate.employers.length) {
    drifts.push({ code: "SECTION_STRUCTURE_DRIFT", field: "sections", expected: structureText(baseline), actual: structureText(candidate) });
  }
  baseline.employers.forEach((expected, index) => {
    const actual = candidate.employers[index];
    if (!actual || normalized(expected.name) !== normalized(actual.name)) {
      drifts.push({ code: "EMPLOYMENT_METADATA_DRIFT", field: `employers[${index}]`, expected: expected.name, actual: actual?.name ?? "missing" });
      return;
    }
    for (const [field, code] of [
      ["title", "EMPLOYMENT_TITLE_DRIFT"],
      ["dateRange", "EMPLOYMENT_DATE_DRIFT"],
      ["location", "EMPLOYMENT_LOCATION_DRIFT"],
    ] as const) {
      if (normalized(expected[field] ?? "") !== normalized(actual[field] ?? "")) {
        drifts.push({ code, field: `${expected.name}.${field}`, expected: expected[field] ?? "", actual: actual[field] ?? "" });
      }
    }
    if (expected.protectedLines.map(displayText).join("\n") !== actual.protectedLines.map(displayText).join("\n")
      && !drifts.some((drift) => drift.field.startsWith(`${expected.name}.`))) {
      drifts.push({
        code: "EMPLOYMENT_METADATA_DRIFT",
        field: `${expected.name}.metadata`,
        expected: expected.protectedLines.map(displayText).join(" | "),
        actual: actual.protectedLines.map(displayText).join(" | "),
      });
    }
  });
  if (baseline.educationLines.map(displayText).join("\n") !== candidate.educationLines.map(displayText).join("\n")) {
    drifts.push({
      code: "EDUCATION_DRIFT",
      field: "education",
      expected: baseline.educationLines.map(displayText).join(" | "),
      actual: candidate.educationLines.map(displayText).join(" | "),
    });
  }
  return drifts;
}

export function canonicalCoverLetterDrifts(markdown: string, baseline: CanonicalResumeBaseline): CanonicalDrift[] {
  const greetingIndex = markdown.split(/\r?\n/).findIndex((line) => /^(?:Dear|Hello)\b/i.test(displayText(line)));
  const headerLines = markdown.split(/\r?\n/).slice(0, greetingIndex < 0 ? 0 : greetingIndex).map((line) => line.trim()).filter(Boolean);
  const expected = baseline.headerLines.map(displayText);
  const actual = headerLines.slice(0, baseline.headerLines.length).map(displayText);
  if (JSON.stringify(expected) === JSON.stringify(actual)) return [];
  return [{ code: "CONTACT_DRIFT", field: "coverLetter.contact", expected: expected.join(" | "), actual: actual.join(" | "), ...(actual.length ? {} : { unreadable: true as const }) }];
}
