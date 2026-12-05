import { createHash } from "node:crypto";
import { RESUME_FORMAT_HELP } from "../src/shared/readiness";
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import mammoth from "mammoth";
import { pdfResumeMarkdown } from "./pdf-resume";
import {
  canonicalResumeBaselineSchema,
  type ApplicationDraft,
  type CanonicalResumeBaseline,
  type CanonicalResumeEmployer,
  type ResumeFootprint,
} from "../src/shared/schemas";
import { profileBaseResume } from "./resume-footprint";
import { displayText, mammothHtmlToMarkdown, resumeSections } from "./resume-sections";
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

function parseCanonicalMarkdown(
  markdown: string,
  sourcePath: string,
  sourceSha256: string,
  structureSource: "markdown" | "docx" | "pdf",
  footprint: ResumeFootprint,
  warnings: string[],
): CanonicalResumeBaseline {
  // Sections in the resume's own order (resume-sections.ts owns how they are found).
  const { headerLines: rawHeader, sections } = resumeSections(markdown);
  const section = (key: string) => sections.find((entry) => entry.key === key);
  const skills = section("skills");
  const professional = section("experience");
  const education = section("education");
  if (!skills || !professional || !education) {
    throw new Error("The configured base resume does not expose the required Skills, Experience, and Education sections.");
  }
  const summary = section("summary");
  // Summary is the candidate's own text: kept verbatim unless the user turns on summary tailoring in Settings.
  const summaryHeadingLine = summary?.headingLine;
  const originalSummaryLines = summary ? summary.lines.map((line) => line.trim()).filter(Boolean) : undefined;
  const headerLines = sanitizeHeaderLines(rawHeader.map((line) => line.trim()).filter(Boolean));
  const originalSkillsLines = skills.lines.map((line) => line.trim()).filter(Boolean);
  const professionalLines = professional.lines;
  let extraCount = 0;
  const sectionOrder = sections.map((entry) => entry.key === "extra" ? `extra:${extraCount++}` : entry.key);
  const extraSections = sections.filter((entry) => entry.key === "extra").map((entry) => ({ headingLine: entry.headingLine, lines: entry.lines.map((line) => line.trim()).filter(Boolean) }));
  const employers: CanonicalResumeEmployer[] = [];
  let protectedLines: string[] = [];
  let originalBullets: string[] = [];
  const finishEmployer = () => {
    if (!protectedLines.length) return;
    const name = firstStrongText(protectedLines[0] ?? "") ?? displayText(protectedLines[0] ?? "").split(/\s+[|—-]\s+/)[0]?.trim();
    if (!name) throw new Error("A base-resume employer heading could not be parsed.");
    employers.push({
      name,
      protectedLines,
      ...employerMetadata(protectedLines, name),
      originalBulletCount: originalBullets.length,
      originalBullets,
    });
    protectedLines = [];
    originalBullets = [];
  };

  for (const rawLine of professionalLines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^[-*+]\s+/.test(line)) {
      originalBullets.push(line.replace(/^[-*+]\s+/, "").trim());
      continue;
    }
    if (originalBullets.length > 0) finishEmployer();
    protectedLines.push(line);
  }
  finishEmployer();
  if (!employers.length) throw new Error("No employer blocks were found in the configured base resume.");

  const educationLines = education.lines.map((line) => line.trim()).filter(Boolean);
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
    educationHeadingLine: education.headingLine,
    educationLines,
    sectionOrder,
    ...(extraSections.length ? { extraSections } : {}),
    originalSkillsLines,
    footprint,
    warnings,
  };
  return canonicalResumeBaselineSchema.parse({ ...core, baselineId: sha256(JSON.stringify(core)) });
}

export async function loadCanonicalResumeBaseline(workspacePath: string, relativePath: string): Promise<CanonicalResumeBaseline> {
  const sourcePath = assertInsideWorkspace(workspacePath, resolve(workspacePath, relativePath));
  const source = await readFile(sourcePath);
  const extension = extname(relativePath).toLowerCase();
  const footprint = await profileBaseResume(workspacePath, relativePath);
  if (extension === ".md") {
    return parseCanonicalMarkdown(source.toString("utf8"), relativePath, sha256(source), "markdown", footprint, []);
  }
  if (extension === ".docx") {
    const converted = await mammoth.convertToHtml({ buffer: source });
    return parseCanonicalMarkdown(
      mammothHtmlToMarkdown(converted.value),
      relativePath,
      sha256(source),
      "docx",
      footprint,
      converted.messages.map((message) => message.message),
    );
  }
  if (extension === ".pdf") {
    const stripped = relativePath.slice(0, -extname(relativePath).length);
    const directory = dirname(relativePath);
    const candidates: string[] = [
      stripped,
      ...[".docx", ".md"].map((altExt) => stripped + altExt),
    ];
    try {
      const dirAbsolute = assertInsideWorkspace(workspacePath, resolve(workspacePath, directory));
      const entries = await readdir(dirAbsolute).catch(() => []);
      const siblings = entries
        .filter((name) => name.endsWith(".md") || name.endsWith(".docx"))
        .sort((a, b) => {
          const aBase = /base/i.test(a);
          const bBase = /base/i.test(b);
          if (aBase && !bBase) return -1;
          if (!aBase && bBase) return 1;
          const aResume = /resume/i.test(a);
          const bResume = /resume/i.test(b);
          if (aResume && !bResume) return -1;
          if (!aResume && bResume) return 1;
          return a.localeCompare(b);
        });
      for (const sibling of siblings) {
        candidates.push(join(directory, sibling).replaceAll("\\", "/"));
      }
    } catch {}

    for (const companionRelative of [...new Set(candidates)]) {
      if (!companionRelative.endsWith(".docx") && !companionRelative.endsWith(".md")) {
        continue;
      }
      try {
        const companionPath = assertInsideWorkspace(workspacePath, resolve(workspacePath, companionRelative));
        const info = await stat(companionPath).catch(() => null);
        if (info?.isFile()) {
          const companionBaseline = await loadCanonicalResumeBaseline(workspacePath, companionRelative);
          const { baselineId: _ignored, ...coreWithoutId } = {
            ...companionBaseline,
            sourcePath: relativePath,
            sourceSha256: sha256(source),
            footprint,
            warnings: [
              ...companionBaseline.warnings,
              `Linked PDF baseline to companion structure from ${companionRelative}.`,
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
    return parseCanonicalMarkdown(markdown, relativePath, sha256(source), "pdf", footprint, warnings);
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
        return `${employer.protectedLines.join("\n")}\n${selected.bullets.map((bullet) => `- ${bullet.replace(/^[-*+]\s+/, "").trim()}`).join("\n")}`;
      }),
    ],
    education: [baseline.educationHeadingLine, baseline.educationLines.join("\n")],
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
  if (name && name === name.toUpperCase() && /[A-Z]/.test(name)) {
    return name.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_match, lead: string, letter: string) => `${lead}${letter.toUpperCase()}`);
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
    drafted = parseCanonicalMarkdown(markdown, baseline.sourcePath, baseline.sourceSha256, baseline.structureSource, baseline.footprint, []);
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

/** A resume's sections as bullet lists, read the way the baseline is (summary, skills, then each role); for What changed (#351). */
export function resumeBulletSections(baseline: CanonicalResumeBaseline, markdown?: string): Array<{ name: string; lines: string[] }> {
  const read = markdown === undefined ? baseline : parseCanonicalMarkdown(markdown, baseline.sourcePath, baseline.sourceSha256, baseline.structureSource, baseline.footprint, []);
  return [
    ...(read.originalSummaryLines?.length ? [{ name: "Summary", lines: read.originalSummaryLines }] : []),
    { name: "Skills", lines: read.originalSkillsLines },
    ...read.employers.map((employer) => ({ name: [employer.name, employer.title].filter(Boolean).join(", "), lines: employer.originalBullets })),
  ];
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
    );
  } catch (error) {
    return [{
      code: "SECTION_STRUCTURE_DRIFT",
      field: "sections",
      expected: "Skills, Experience, and Education in the base resume's order",
      actual: error instanceof Error ? error.message : String(error),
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
    || displayText(baseline.educationHeadingLine) !== displayText(candidate.educationHeadingLine)
    || (baseline.sectionOrder && JSON.stringify(baseline.sectionOrder) !== JSON.stringify(candidate.sectionOrder))
    || JSON.stringify((baseline.extraSections ?? []).map((extra) => [displayText(extra.headingLine), ...extra.lines.map(displayText)])) !== JSON.stringify((candidate.extraSections ?? []).map((extra) => [displayText(extra.headingLine), ...extra.lines.map(displayText)]))
    || baseline.employers.length !== candidate.employers.length) {
    drifts.push({ code: "SECTION_STRUCTURE_DRIFT", field: "sections", expected: "Canonical section and employer order", actual: "Changed section or employer structure" });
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
  return [{ code: "CONTACT_DRIFT", field: "coverLetter.contact", expected: expected.join(" | "), actual: actual.join(" | ") }];
}
