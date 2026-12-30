// What changed (#351): a job's tailored resume against the base resume its draft started from. The baseline is the
// snapshot's canonical resume (the same one the canonical check uses); src/shared/resume-changes.ts owns the comparison.
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { compareResume, wordDiff, type ResumeChanges } from "../src/shared/resume-changes";
import { canonicalResumeBaselineSchema, type CanonicalResumeBaseline } from "../src/shared/schemas";
import { resumeFileIn } from "./application-validation";
import { readBaseCoverLetter } from "./base-cover-letter";
import { baseLetterParagraphs } from "../src/shared/base-cover-letter";
import { readCandidateProfile } from "./candidate-profile";
import { baselineMarkdown, resumeBulletSections } from "./canonical-resume";
import { assertInsideWorkspace } from "./layout";
import { protectedDrifts } from "./document-state";
import { readTextFile } from "./persistence";
import { readContactChanges } from "./resume-additions";

// Snapshots are saved gzipped (persistence.ts); reading them as plain text found nothing to compare (#550).
const readJson = (path: string) => readTextFile(path).then((raw) => JSON.parse(raw) as unknown).catch(() => null);

/** The base resume the job's draft started from; null without a snapshot of it. */
async function baselineOf(folder: string): Promise<CanonicalResumeBaseline | null> {
  const raw = await readJson(join(folder, ".sensei", "evidence_snapshot.json")) ?? await readJson(join(folder, "evidence_snapshot.json"));
  // Only the baseline is read, so an older snapshot with other fields out of date still compares.
  const parsed = canonicalResumeBaselineSchema.safeParse((raw as { canonicalResume?: unknown } | null)?.canonicalResume);
  return parsed.success ? parsed.data : null;
}

/** The base resume or letter a job's document is compared with, as Markdown; null when there is none (#839). */
export async function baseMarkdownFor(workspacePath: string, jobId: string, type: "resume" | "cover-letter"): Promise<string | null> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(jobId)) throw new Error("The job ID is invalid.");
  if (type === "cover-letter") return (await readBaseCoverLetter(workspacePath, await readCandidateProfile(workspacePath)))?.text ?? null;
  const baseline = await baselineOf(assertInsideWorkspace(workspacePath, join(resolve(workspacePath), "jobs", jobId)));
  return baseline && baselineMarkdown(baseline);
}

/** Null when the job has no resume or no snapshot of the base resume to compare with. */
export async function resumeChangesFor(workspacePath: string, jobId: string): Promise<ResumeChanges | null> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(jobId)) throw new Error("The job ID is invalid.");
  const folder = assertInsideWorkspace(workspacePath, join(resolve(workspacePath), "jobs", jobId));
  const baseline = await baselineOf(folder);
  if (!baseline) return null;
  const name = resumeFileIn(await readdir(folder).catch(() => []), (await readCandidateProfile(workspacePath))?.identity.artifactPrefix);
  if (!name) return null;
  const markdown = await readFile(join(folder, name), "utf8");
  try {
    const { sections, changed } = compareResume(resumeBulletSections(baseline), resumeBulletSections(baseline, markdown));
    // Headings, jobs, dates and schools too (#718): the list names every changed line, as the check does.
    const other = protectedDrifts("resume", markdown, baseline, await readContactChanges(workspacePath))
      .map((drift) => ({ state: "reworded" as const, text: drift.actual, before: drift.expected, words: wordDiff(drift.expected, drift.actual) }));
    return { sections: [...(other.length ? [{ name: "Headings, jobs and contact details", changes: other }] : []), ...sections], changed: changed + other.length };
  } catch {
    // A resume whose sections can't be read the base resume's way has no line-by-line comparison; Checks says why.
    return null;
  }
}

/**
 * Compare with base for the letter (#550): the job's cover letter against the base letter in cover-letters/, paragraph
 * by paragraph (greeting, sign-off, dates and short lines left out, as the drafting brief reads the base). Null when there
 * is no base letter or no tailored letter.
 */
export async function letterChangesFor(workspacePath: string, jobId: string): Promise<ResumeChanges | null> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(jobId)) throw new Error("The job ID is invalid.");
  const folder = assertInsideWorkspace(workspacePath, join(resolve(workspacePath), "jobs", jobId));
  const base = await readBaseCoverLetter(workspacePath, await readCandidateProfile(workspacePath));
  if (!base) return null;
  const name = (await readdir(folder).catch(() => [] as string[])).find((file) => /(?:^|_)cover_?letter\.md$/i.test(file));
  if (!name) return null;
  const tailored = baseLetterParagraphs(await readFile(join(folder, name), "utf8"));
  if (!tailored.length) return null;
  return compareResume([{ name: "Letter", lines: base.paragraphs }], [{ name: "Letter", lines: tailored }]);
}
