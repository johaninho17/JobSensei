// Copies a chosen resume into the workspace's resumes/ folder. One owner for the name it gets, in both editions.
import { copyFile, mkdir, stat } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { OLD_WORD_FILE } from "../src/shared/readiness";

const RESUME_EXTENSIONS = [".docx", ".md", ".pdf"];

/** Refuses the old Word format before anything is copied or chosen. */
export function refuseOldWordFile(path: string): void {
  if (extname(path).toLowerCase() === ".doc") throw new Error(OLD_WORD_FILE);
}

/**
 * Never replaces a file, and never takes the name of a resume in another format: a PDF beside a Word file of the same
 * name is read as that Word file's copy (canonical-resume.ts), and the one just chosen may be a different resume.
 */
export async function copyIntoResumes(resumesDir: string, source: string): Promise<string> {
  refuseOldWordFile(source);
  await mkdir(resumesDir, { recursive: true });
  const extension = extname(source).toLowerCase();
  const stem = basename(source, extname(source)).normalize("NFC").replace(/[^\p{L}\p{N}\p{M}._-]+/gu, "-") || "resume";
  const taken = async (name: string) => (await Promise.all([...new Set([extension, ...RESUME_EXTENSIONS])].map((entry) => stat(join(resumesDir, `${name}${entry}`)).then(() => true, () => false)))).some(Boolean);
  let name = stem;
  for (let suffix = 2; await taken(name); suffix += 1) name = `${stem}-${suffix}`;
  const target = join(resumesDir, `${name}${extension}`);
  await copyFile(resolve(source), target);
  return target;
}
