// Builds the list of Agy's sources (#381). The shape and labels are owned by src/shared/agy-inputs.ts.
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { agyInputs, type AgyInputKey, type AgyInputs } from "../src/shared/agy-inputs";
import type { CandidateProfile } from "../src/shared/schemas";
import { readAnswerBank } from "./answer-bank";
import { readBulletBank } from "./bullet-bank";
import { interviewBankSchema, INTERVIEW_BANK_PATH } from "../src/shared/interview-bank";
import { readJson } from "./persistence";
import { parseInterviewVoice, parseStoryBank } from "../src/shared/story-bank";
import { assertInsideWorkspace, workspaceFile } from "./workspace";
import { readBaseCoverLetter } from "./base-cover-letter";

const READABLE = /\.(md|txt|json|pdf|docx)$/i;

async function text(workspace: string, path: string | null): Promise<string> {
  if (!path) return "";
  try {
    return await readFile(assertInsideWorkspace(workspace, join(workspace, path)), "utf8");
  } catch {
    return "";
  }
}
async function exists(workspace: string, path: string | null): Promise<boolean> {
  if (!path) return false;
  try {
    return (await stat(assertInsideWorkspace(workspace, join(workspace, path)))).isFile();
  } catch {
    return false;
  }
}
async function countFiles(workspace: string, root: string): Promise<number> {
  try {
    const entries = await readdir(assertInsideWorkspace(workspace, join(workspace, root)), { withFileTypes: true, recursive: true });
    return entries.filter((entry) => entry.isFile() && READABLE.test(entry.name) && !/^README\.md$/i.test(entry.name)).length;
  } catch {
    return 0;
  }
}

export async function buildAgyInputs(workspace: string, profile: CandidateProfile | null): Promise<AgyInputs> {
  const sources = profile?.sources;
  const base = sources?.baseResumePath ?? null;
  const linkedin = sources?.linkedinProfilePath ?? null;
  const voice = sources?.applicationVoicePath ?? "context/application_voice_profile.md";
  const denylist = sources?.denylistPath ?? "context/denylist.md";
  const roots = [...(sources?.structuredContextRoots ?? ["context/structured"]), ...(sources?.broadContextRoots ?? ["context/broad"])];
  const otherResumes = await Promise.all((sources?.secondaryResumePaths ?? []).map((path) => exists(workspace, path)));
  const [storyText, voiceText, interviewVoiceText, denylistText, bank, answers, bullets, contextCounts] = await Promise.all([
    text(workspace, "profile/story_bank.md"), text(workspace, voice), text(workspace, "profile/interview_voice.md"), text(workspace, denylist),
    readJson<unknown>(workspaceFile(workspace, INTERVIEW_BANK_PATH)).then((raw) => interviewBankSchema.safeParse(raw).data ?? null, () => null), readAnswerBank(workspace).catch(() => null), readBulletBank(workspace).catch(() => null),
    Promise.all(roots.map((root) => countFiles(workspace, root))),
  ]);
  const interviewVoice = parseInterviewVoice(interviewVoiceText);
  const found: Partial<Record<AgyInputKey, { path: string | null; count: number }>> = {
    baseResume: { path: base, count: Number(await exists(workspace, base)) },
    otherResumes: { path: null, count: otherResumes.filter(Boolean).length },
    linkedin: { path: linkedin, count: Number(await exists(workspace, linkedin)) },
    careerContext: { path: roots.join(", "), count: contextCounts.reduce((sum, count) => sum + count, 0) },
    baseCoverLetter: await readBaseCoverLetter(workspace, profile).then((letter) => ({ path: letter?.path ?? null, count: letter?.paragraphs.length ?? 0 })),
    voiceProfile: { path: voice, count: Number(Boolean(voiceText.trim())) },
    denylist: { path: denylist, count: denylistText.split("\n").filter((line) => /^\s*[-*]\s+\S/.test(line)).length },
    outsideWork: { path: null, count: Number(Boolean(profile?.preferences.coverLetter.narrativePillars?.interests?.trim())) },
    storyBank: { path: "profile/story_bank.md", count: parseStoryBank(storyText).length },
    interviewVoice: { path: "profile/interview_voice.md", count: interviewVoice.phrases.length + interviewVoice.deliveryFixes.length + interviewVoice.structure.length },
    interviewBank: { path: "profile/interview_bank.json", count: bank?.questions.length ?? 0 },
    answerBank: { path: "profile/answer_bank.json", count: answers?.answers.length ?? 0 },
    bulletBank: { path: "profile/bullet_bank.json", count: bullets?.bullets.length ?? 0 },
  };
  return agyInputs(found);
}
