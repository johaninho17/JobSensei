// Saves the interview bank (#357; builder in src/shared/interview-bank.ts) from the workspace's own files: role memory,
// mock and debrief reviews, the interview voice file, and the story bank. Rewritten only when what it says changes, so
// calling it after every review (and when the General prep tab opens) costs nothing when nothing is new.
import { buildInterviewBank, interviewBankSchema, INTERVIEW_BANK_PATH, sameBank, type BankReview, type InterviewBank } from "../src/shared/interview-bank";
import { allDebriefReviews } from "./debrief-review";
import { INTERVIEW_MEMORY_ROOT, INTERVIEW_VOICE_PATH, STORY_BANK_PATH, parseInterviewVoice, parseStoryBank } from "./interview-context";
import { listMocks } from "./mock-interview";
import { readReview } from "./mock-review";
import { assertInsideWorkspace, workspaceFile } from "./layout";
import { readJson, readTextFile, writeJsonAtomic } from "./persistence";

const text = (workspace: string, path: string) => readTextFile(assertInsideWorkspace(workspace, workspaceFile(workspace, path))).catch(() => "");

async function memories(workspace: string): Promise<Array<{ family: string; markdown: string }>> {
  const index = await readJson<{ roles?: Array<{ family?: string; path?: string }> }>(workspaceFile(workspace, `${INTERVIEW_MEMORY_ROOT}/role-index.json`)).catch(() => null);
  const roles = (index?.roles ?? []).filter((role): role is { family: string; path: string } => typeof role.family === "string" && typeof role.path === "string");
  return Promise.all(roles.map(async (role) => ({ family: role.family, markdown: await text(workspace, role.path) })));
}

async function reviews(workspace: string): Promise<BankReview[]> {
  const mocks = await Promise.all((await listMocks(workspace)).map(async ({ file, session }) => {
    const review = await readReview(workspace, file);
    return review ? [{ source: "mock" as const, reviewedAt: review.reviewedAt, roundHint: session.roundLabel, role: session.title, answers: review.answers, topFixes: review.overall.topFixes, progress: review.progress ?? [] }] : [];
  }));
  const debriefs = (await allDebriefReviews(workspace)).filter((review) => review.kind === "interview" || review.kind === "notes").map((review) => ({
    source: "interview" as const, reviewedAt: review.reviewedAt, roundHint: review.path.split("/").pop() ?? review.path, role: null,
    answers: review.answers, topFixes: review.overall?.topFixes ?? [], progress: [],
  }));
  return [...mocks.flat(), ...debriefs];
}

export async function readInterviewBank(workspace: string): Promise<InterviewBank | null> {
  const parsed = interviewBankSchema.safeParse(await readJson<unknown>(workspaceFile(workspace, INTERVIEW_BANK_PATH)).catch(() => null));
  return parsed.success ? parsed.data : null;
}

/** Builds the bank from the workspace and saves it when it changed; returns what is saved. */
export async function refreshInterviewBank(workspace: string, now = new Date()): Promise<InterviewBank> {
  const voice = parseInterviewVoice(await text(workspace, INTERVIEW_VOICE_PATH));
  const bank = buildInterviewBank({
    memories: await memories(workspace),
    reviews: await reviews(workspace),
    voice: { phrases: voice.phrases, deliveryFixes: voice.deliveryFixes },
    stories: parseStoryBank(await text(workspace, STORY_BANK_PATH)).map((story) => ({ id: story.id, title: story.title })),
  }, now);
  const saved = await readInterviewBank(workspace);
  if (sameBank(saved, bank)) return saved!;
  await writeJsonAtomic(assertInsideWorkspace(workspace, workspaceFile(workspace, INTERVIEW_BANK_PATH)), bank);
  return bank;
}
