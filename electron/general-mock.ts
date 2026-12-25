// A mock with no company (#359): the role the candidate names, any round, and the questions interviews ask them most
// (the Get better list, U204). No company facts, posting, or gaps, because there are none to know.
import type { MockBrief } from "../src/shared/mock-interview";
import { readCandidateProfile } from "./candidate-profile";
import { getBetter } from "./get-better-read";
import { INTERVIEW_STAGES } from "./interviews/interview-context";

/** The rounds a mock with no company can practice; `prepared` says whether there are asked questions to draw from. */
export async function generalMockRounds(workspace: string): Promise<Array<{ id: string; label: string; prepared: boolean }>> {
  const prepared = (await getBetter(workspace)).questions.length > 0;
  return Object.values(INTERVIEW_STAGES).map((stage) => ({ id: stage.roundId, label: stage.label, prepared }));
}

/** Roles to suggest for a mock with no company: the role families in the candidate's profile. */
export async function generalMockRoles(workspace: string): Promise<string[]> {
  const profile = await readCandidateProfile(workspace).catch(() => null);
  const seen = new Set<string>();
  return (profile?.career.preferredRoleFamilies ?? []).map((name) => name.trim()).filter((name) => name && !seen.has(name.toLowerCase()) && Boolean(seen.add(name.toLowerCase())))
    .map((name) => name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 8);
}

export async function buildGeneralMockBrief(workspace: string, roundId: string, role: string): Promise<MockBrief> {
  const stage = Object.values(INTERVIEW_STAGES).find((candidate) => candidate.roundId === roundId);
  const questions = (await getBetter(workspace)).questions.slice(0, 16);
  return {
    company: null, title: role.trim().slice(0, 120) || null, roundId, roundLabel: stage?.label ?? "Recruiter screen",
    companyNotes: [], requiredItems: [], responsibilities: [], gaps: [], resume: null,
    questions: questions.map((question) => ({ question: question.question, whyTheyAsk: question.times > 1 ? `asked in ${question.times} interviews` : "", followUp: null })),
  };
}
