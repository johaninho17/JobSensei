// Which stories recent applications used (U174): a fact the answer prompt and interview prep show beside the whole
// story bank, so Agy can vary its picks. Counts only; the app never ranks or filters stories.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { storyUsageLine } from "../src/shared/story-bank";
import { readJson } from "./persistence";
import { workspaceFile } from "./workspace";

/** How many recent applications the line counts. */
export const USAGE_APPLICATIONS = 10;

type Stored = { finishedAt?: string | null; startedAt?: string | null; answers?: Array<{ storyIds?: string[]; decision?: string }> };

/** "Used in your last 10 applications: S1 ×6, S4 ×1." counted from each job's answered questions; null when none used a story. */
export async function storyUsage(workspace: string, limit = USAGE_APPLICATIONS): Promise<string | null> {
  const jobs = await readdir(workspaceFile(workspace, "jobs"), { withFileTypes: true }).catch(() => []);
  const answered: Array<{ at: string; ids: Set<string> }> = [];
  for (const entry of jobs.filter((candidate) => candidate.isDirectory())) {
    const state = await readJson<Stored>(join(workspaceFile(workspace, "jobs"), entry.name, ".sensei", "application_questions.json")).catch(() => null);
    const answers = (state?.answers ?? []).filter((answer) => answer.decision === "answer");
    if (!answers.length) continue;
    answered.push({ at: state?.finishedAt ?? state?.startedAt ?? "", ids: new Set(answers.flatMap((answer) => answer.storyIds ?? [])) });
  }
  const recent = answered.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
  const counts = new Map<string, number>();
  for (const application of recent) for (const id of application.ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return storyUsageLine(counts, recent.length);
}
