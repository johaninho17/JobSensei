// What the user's content holds that the app hasn't read or the user hasn't accepted yet (#424), counted in one place
// so Profile and Interviews say the same number. Recordings aren't counted: the app reads them on its own (U203).
import { readNewFiles } from "./data-analysis";
import { readReviews } from "./mock-review";
import type { ContentWaiting } from "../src/shared/content-waiting";

export async function contentWaiting(workspace: string): Promise<ContentWaiting> {
  const [files, mocks] = await Promise.all([
    readNewFiles(workspace, Number.POSITIVE_INFINITY).catch(() => []),
    readReviews(workspace).catch(() => []),
  ]);
  const findings = mocks.reduce((sum, review) => sum + review.evidence.filter((item) => item.status === "open").length, 0);
  return { careerFiles: files.length, findings };
}
