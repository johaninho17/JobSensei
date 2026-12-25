// Puts a dated interview round in the user's calendar (#626): writes the file in the system's temp folder, never the
// workspace, and hands it to the computer's calendar app.
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { calendarFile } from "../src/shared/calendar-file";
import { roundDay } from "../src/shared/interview-progress";
import { getInterviewOverview } from "./interviews/interviews";
import { listJobFolders } from "./job-folders";

/** `open` is Electron's `shell.openPath`, which answers with an error message, or "" when the file opened. */
export async function openRoundInCalendar(workspacePath: string, jobId: string, roundId: string, open: (path: string) => Promise<string>, { tempRoot = tmpdir(), now = new Date() } = {}): Promise<void> {
  const job = (await listJobFolders(workspacePath)).find((candidate) => candidate.id === jobId);
  if (!job) throw new Error("This job no longer exists.");
  const round = (await getInterviewOverview(workspacePath, jobId))?.rounds.find((candidate) => candidate.id === roundId);
  const day = roundDay(round?.scheduledDate ?? null);
  if (!round || !day) throw new Error("Add the interview date first.");
  const folder = join(tempRoot, "jobsensei-calendar");
  await mkdir(folder, { recursive: true });
  const path = join(folder, `${`${jobId}-${roundId}`.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 100)}.ics`);
  await writeFile(path, calendarFile({ jobId, roundId, roundLabel: round.label, company: job.company, role: job.title, day, time: round.scheduledTime }, now), "utf8");
  const failure = await open(path);
  if (failure) throw new Error(`The calendar file didn't open: ${failure}`);
}
