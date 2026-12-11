// What the user's content holds that the app hasn't read or the user hasn't accepted yet (#424), counted in one place
// so Profile, Interviews, and the sidebar say the same number. Nothing here reads content in: it only counts.
import { scanRecordings } from "./content-refresh";
import { readNewFiles } from "./data-analysis";
import { allDebriefReviews } from "./debrief-review";
import { readReviews } from "./mock-review";
import { splitWaiting } from "../src/shared/recordings";
import type { ContentWaiting } from "../src/shared/content-waiting";

export async function contentWaiting(workspace: string, jobIds: string[] = []): Promise<ContentWaiting> {
  const [recordings, files, debriefs, mocks] = await Promise.all([
    scanRecordings(workspace, jobIds).then((all) => splitWaiting(all).worth).catch(() => []),
    readNewFiles(workspace, Number.POSITIVE_INFINITY).catch(() => []),
    allDebriefReviews(workspace).catch(() => []),
    readReviews(workspace).catch(() => []),
  ]);
  const findings = [...debriefs, ...mocks].reduce((sum, review) => sum + review.evidence.filter((item) => item.status === "open").length, 0)
    + debriefs.reduce((sum, review) => sum + review.stories.filter((item) => item.status === "open").length, 0);
  const oldest = recordings.map((recording) => recording.addedAt).sort()[0] ?? null;
  return { recordings: recordings.length, careerFiles: files.length, findings, oldestRecording: oldest };
}
