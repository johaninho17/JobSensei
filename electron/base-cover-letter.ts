// Finds and reads the candidate's base cover letter (#383); the rules live in src/shared/base-cover-letter.ts.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { COVER_LETTERS_DIR, baseLetterParagraphs, isLetterFile, letterBody, pickBaseLetter } from "../src/shared/base-cover-letter";
import type { CandidateProfile } from "../src/shared/schemas";
import { documentText } from "./document-text";
import { assertInsideWorkspace } from "./workspace";

/** Letter files in cover-letters/, as workspace paths. */
export async function listLetterFiles(workspace: string): Promise<string[]> {
  const entries = await readdir(assertInsideWorkspace(workspace, join(workspace, COVER_LETTERS_DIR)), { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isFile() && isLetterFile(entry.name)).map((entry) => `${COVER_LETTERS_DIR}/${entry.name}`).sort();
}

export async function readBaseCoverLetter(workspace: string, profile: CandidateProfile | null): Promise<{ path: string; paragraphs: string[]; /** With its short paragraphs, to compare a letter with on screen. */ body: string[]; /** The whole file as text. */ text: string } | null> {
  if (profile?.preferences.coverLetter.baseLetter === "none") return null;
  const path = pickBaseLetter(profile?.preferences.coverLetter.baseLetter, await listLetterFiles(workspace));
  if (!path) return null;
  const file = assertInsideWorkspace(workspace, join(workspace, path));
  const text = await readFile(file).then((content) => documentText(file, content), () => undefined);
  const paragraphs = text ? baseLetterParagraphs(text) : [];
  return paragraphs.length ? { path, paragraphs, body: letterBody(text!), text: text! } : null;
}
