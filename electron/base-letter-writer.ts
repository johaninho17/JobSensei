// A base cover letter for a candidate who has none (#469): Agy writes it once, from the candidate's voice and career
// story, with nothing about any company or job; the app checks it, saves it in cover-letters/, and selects it. Every
// later letter starts from it (electron/evidence-snapshot.ts owns how). Agy never rewrites it: only the candidate does.
import { promptOpening } from "../src/shared/agy-prompts";
import { constants } from "node:fs";
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { COVER_LETTERS_DIR, baseLetterParagraphs, isLetterFile } from "../src/shared/base-cover-letter";
import { coverLetterPlanFor } from "../src/shared/cover-letter-policy";
import { featuresFor } from "../src/shared/edition";
import { currentEdition } from "./edition";
import { LETTER_STYLE_LABELS, letterStyleSetup } from "../src/shared/letter-styles";
import { DEFAULT_COVER_LETTER_LENGTH, type CandidateProfile } from "../src/shared/schemas";
import { parseStoryBank } from "../src/shared/story-bank";
import { spokenPhrases } from "../src/shared/get-better";
import { readGetBetter } from "./get-better-read";
import { documentText } from "./document-text";
import { readBaseCoverLetter } from "./base-cover-letter";
import { readCandidateProfile, updateCandidateProfilePreferences } from "./candidate-profile";
import type { AgyRunner } from "./headless-agy";
import { assertInsideWorkspace } from "./workspace";

export const BASE_LETTER_PATH = `${COVER_LETTERS_DIR}/base_cover_letter.md`;
const APPLICATION_VOICE = "context/application_voice_profile.md";

export const BASE_LETTER_SCHEMA = JSON.stringify({
  type: "object",
  properties: { paragraphs: { type: "array", items: { type: "string" } } },
  required: ["paragraphs"],
});

export type BaseLetterStatus = "present" | "off" | "needed";

/** Whether the candidate needs a base letter written: letters are on, they have none, and they didn't choose None. */
export async function baseLetterStatus(workspace: string, profile?: CandidateProfile | null): Promise<BaseLetterStatus> {
  const current = profile === undefined ? await readCandidateProfile(workspace).catch(() => null) : profile;
  if (!current) return "off";
  const letters = coverLetterPlanFor(current, { lettersInEdition: featuresFor(currentEdition()).coverLetters }).write;
  if (!letters || current.preferences.coverLetter.baseLetter === "none") return "off";
  return (await readBaseCoverLetter(workspace, current)) ? "present" : "needed";
}

export type BaseLetterInput = {
  name: string;
  transitionSummary: string;
  pillars: string[];
  voiceGuidance: string[];
  voiceProfile: string;
  phrases: string[];
  stories: Array<{ title: string; cues: string[] }>;
  style: string;
  styleRules: string[];
  words: { min: number; max: number };
  neverName: string[];
};

/** The prompt: the candidate's own words and story only; nothing about a company, a role, or a posting. */
export function buildBaseLetterPrompt(input: BaseLetterInput): string {
  const list = (lines: string[]) => lines.filter(Boolean).map((line) => `- ${line}`).join("\n") || "- (none)";
  return [
    `${promptOpening("letter", input.name)} {"paragraphs": ["…", "…"]}, the body paragraphs only (no greeting, date, address, closing, or signature).`,
    "",
    "## Rules",
    `- ${input.words.min}–${input.words.max} words in 3 or 4 paragraphs. First person, warm, plain-spoken, confident without hype, in the candidate's voice below.`,
    "- About the candidate as a person: their career story, their key moves (with a reason only where their own words give one), and how they work. Write it so it fits any company in the fields they're aiming for.",
    "- Name no company they'd apply to, no role title, no posting, and no placeholder like [Company] or [Role]. The first sentence says they're applying for this role on your team, in their own words.",
    "- Only what the sources below say. Never invent numbers, clients, results, or experiences. No tool lists.",
    `- Never name: ${input.neverName.length ? input.neverName.join(", ") : "(no one listed)"}; describe clients and partners by industry.`,
    `- Style: ${input.style}. ${input.styleRules.join(" ")}`,
    "",
    "## Career story",
    input.transitionSummary || "(not written yet)",
    list(input.pillars),
    "",
    "## Voice",
    list(input.voiceGuidance),
    input.voiceProfile.trim().slice(0, 4000),
    "",
    "## Phrases the candidate says",
    list(input.phrases.slice(0, 12)),
    "",
    "## The candidate's stories (pick at most one, told in a sentence or two)",
    list(input.stories.slice(0, 10).map((story) => `${story.title}${story.cues.length ? `: ${story.cues.join(" · ")}` : ""}`)),
  ].join("\n");
}

/** The paragraphs Agy returned, checked; throws with the reason when they can't be the candidate's base letter. */
export function checkBaseLetter(paragraphs: unknown, input: Pick<BaseLetterInput, "words" | "neverName">, companies: string[]): string[] {
  if (!Array.isArray(paragraphs)) throw new Error("The base letter came back without paragraphs.");
  const body = baseLetterParagraphs(paragraphs.map((paragraph) => String(paragraph).trim()).join("\n\n"));
  if (body.length < 2 || body.length > 5) throw new Error(`The base letter has ${body.length} paragraphs; it needs 3 or 4.`);
  const text = body.join(" ");
  const words = text.split(/\s+/).length;
  if (words < input.words.min * 0.7 || words > input.words.max * 1.3) throw new Error(`The base letter is ${words} words; it needs about ${input.words.min}–${input.words.max}.`);
  if (/[[\]{}]|\b(?:company name|role title|hiring manager name)\b/i.test(text)) throw new Error("The base letter has a placeholder.");
  const lower = ` ${text.toLowerCase()} `;
  const named = [...input.neverName, ...companies].filter((name) => name.trim().length > 2 && lower.includes(` ${name.toLowerCase().trim()}`));
  if (named.length) throw new Error(`The base letter names ${named.join(", ")}; it must fit any company.`);
  return body;
}

/** Companies of the candidate's saved jobs, so the base letter is never written for one of them. */
async function jobCompanies(workspace: string): Promise<string[]> {
  const jobs = await readdir(join(workspace, "jobs"), { withFileTypes: true }).catch(() => []);
  const names = await Promise.all(jobs.filter((entry) => entry.isDirectory()).map(async (entry) => {
    try { return String((JSON.parse(await readFile(join(workspace, "jobs", entry.name, "job.json"), "utf8")) as { company?: unknown }).company ?? ""); } catch { return ""; }
  }));
  return [...new Set(names.filter(Boolean))];
}

export async function baseLetterInput(workspace: string, profile: CandidateProfile): Promise<BaseLetterInput> {
  const read = (path: string) => readFile(assertInsideWorkspace(workspace, join(workspace, path)), "utf8").catch(() => "");
  const [voiceProfile, getBetter, storyText] = await Promise.all([
    read(profile.sources.applicationVoicePath ?? APPLICATION_VOICE), readGetBetter(workspace).catch(() => null), read("profile/story_bank.md"),
  ]);
  const letter = profile.preferences.coverLetter;
  const own = letter.narrativePillars ?? {};
  const old = profile.career.narrativePillars ?? {};
  const style = letter.focus ?? "career-story";
  return {
    name: profile.identity.fullName || "the candidate",
    transitionSummary: profile.career.transitionSummary ?? "",
    pillars: (["turningPoints", "workingStyle", "personalValues"] as const).map((key) => own[key] || old[key] || ""),
    voiceGuidance: letter.voiceGuidance ?? [],
    voiceProfile,
    phrases: spokenPhrases(getBetter),
    stories: parseStoryBank(storyText).map((story) => ({ title: story.title, cues: story.cues })),
    style: LETTER_STYLE_LABELS[style],
    styleRules: letterStyleSetup(style, letter.styleSetups).body,
    words: letter.length ?? DEFAULT_COVER_LETTER_LENGTH,
    neverName: profile.truth.confidentialNames ?? [],
  };
}

/**
 * Writes the base letter when the candidate needs one, and selects it. Never replaces a letter that exists: an
 * existing base_cover_letter.md (even one the candidate unselected) is left alone and nothing is written.
 */
export async function writeBaseLetter(workspace: string, runner: AgyRunner): Promise<{ path: string } | null> {
  const profile = await readCandidateProfile(workspace);
  if (!profile || await baseLetterStatus(workspace, profile) !== "needed") return null;
  const input = await baseLetterInput(workspace, profile);
  const reply = await runner(buildBaseLetterPrompt(input), { conversationId: null });
  const parsed = JSON.parse(reply.response.trim().replace(/^```(?:json)?\s*|\s*```$/g, "")) as { paragraphs?: unknown };
  const body = checkBaseLetter(parsed.paragraphs, input, await jobCompanies(workspace));
  const file = assertInsideWorkspace(workspace, join(workspace, BASE_LETTER_PATH));
  await mkdir(join(workspace, COVER_LETTERS_DIR), { recursive: true });
  const text = ["Dear Hiring Team,", ...body, `Sincerely,\n${input.name}`].join("\n\n") + "\n";
  try { await writeFile(file, text, { flag: "wx" }); } catch { return null; }
  await updateCandidateProfilePreferences(workspace, { ...profile.preferences, coverLetter: { ...profile.preferences.coverLetter, baseLetter: BASE_LETTER_PATH } });
  return { path: BASE_LETTER_PATH };
}

/** Makes the person's own letter the base (#835): copied into cover-letters/ under a free name, never over another file. */
export async function chooseBaseLetter(workspace: string, source: string): Promise<string> {
  const profile = await readCandidateProfile(workspace);
  if (!profile) throw new Error("Add your base resume first; your profile is made from it.");
  const folder = assertInsideWorkspace(workspace, join(workspace, COVER_LETTERS_DIR));
  await mkdir(folder, { recursive: true });
  const end = extname(source);
  const stem = basename(source, end);
  if (!isLetterFile(basename(source))) throw new Error("Choose a PDF, Word, Markdown or text file.");
  const text = await readFile(source).then((content) => documentText(source, content));
  if (!text || !baseLetterParagraphs(text).length) throw new Error("No letter text could be read from that file. Try a Word or text version.");
  let name = basename(source);
  if (dirname(resolve(source)) !== resolve(folder)) {
    for (let copy = 2; ; copy += 1) {
      try { await copyFile(source, join(folder, name), constants.COPYFILE_EXCL); break; }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST" || copy > 99) throw error; name = `${stem} ${copy}${end}`; }
    }
  }
  const path = `${COVER_LETTERS_DIR}/${name}`;
  await updateCandidateProfilePreferences(workspace, { ...profile.preferences, coverLetter: { ...profile.preferences.coverLetter, baseLetter: path } });
  return path;
}
