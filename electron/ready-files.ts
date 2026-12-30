// The files a person sends without an application in the app (#835, #836): the base resume and base cover letter, and
// the versions tailored to a kind of job. The PDFs the app makes for them live in `ready-to-send/`: `base/` and one
// folder per job type. Nothing here touches a job, so nothing here ever marks one applied.
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { featuresFor } from "../src/shared/edition";
import type { BaseFile } from "../src/shared/schemas";
import { readBaseCoverLetter } from "./base-cover-letter";
import { readCandidateProfile } from "./candidate-profile";
import { currentEdition } from "./edition";
import { getBaseResume } from "./files";
import { freshnessState, pdfOutputName } from "./pdf-freshness";

export const READY_DIR = "ready-to-send";
/** Made by the app: `ready-to-send/<base or a job type>/<name>.pdf`. */
export const READY_PDF = /^ready-to-send\/[a-z0-9][a-z0-9-]{0,80}\/[^/\\]+\.pdf$/i;

const modified = (path: string) => stat(path).then((info) => info.isFile() ? info.mtimeMs : null, () => null);

/** The base cover letter's PDF, named for whoever receives it. */
export const baseLetterPdf = (prefix: string | null | undefined) => `${READY_DIR}/base/${prefix || "Candidate"}_Cover_Letter.pdf`;

/** A tailored document's PDF, beside it. */
export const readyPdfName = (source: string, type: string, prefix?: string) => type === "cover-letter" ? `${prefix || "Candidate"}_Cover_Letter.pdf` : pdfOutputName(source, type, prefix);

/**
 * The base resume and base letter, each with the file to send: a PDF or Word file is sent as it is (the PDF beside a
 * Word file first, when it is at least as new); a Markdown one needs its PDF made.
 */
export async function baseFiles(workspace: string, configuredResume: string | null): Promise<BaseFile[]> {
  const profile = await readCandidateProfile(workspace).catch(() => null);
  const resume = await getBaseResume(workspace, configuredResume);
  const letter = featuresFor(currentEdition()).coverLetters ? (await readBaseCoverLetter(workspace, profile).catch(() => null))?.path ?? null : null;
  const file = async (kind: BaseFile["kind"], source: string | null): Promise<BaseFile> => {
    if (!source) return { kind, source: null, send: null, state: "none", canMake: false };
    if (/\.pdf$/i.test(source)) return { kind, source, send: source, state: "current", canMake: false };
    const markdown = /\.md$/i.test(source);
    const pdf = kind === "cover-letter" && markdown ? baseLetterPdf(profile?.identity.artifactPrefix) : source.replace(/\.[^.]+$/, ".pdf");
    const [sourceAt, pdfAt] = await Promise.all([modified(join(workspace, source)), modified(join(workspace, pdf))]);
    const state = freshnessState(sourceAt ?? 0, pdfAt);
    if (markdown) return { kind, source, send: state === "none" ? null : pdf, state, canMake: true };
    return state === "current" ? { kind, source, send: pdf, state, canMake: false } : { kind, source, send: source, state: "current", canMake: false };
  };
  const files = [await file("resume", resume)];
  if (featuresFor(currentEdition()).coverLetters) files.push(await file("cover-letter", letter));
  return files;
}
