// What the app says when Agy can't work yet (#827). Fictional data.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NO_ANSWER, QUOTA_WAIT, SIGN_IN_WAIT, agyProblem } from "../src/shared/agy-waits";
import { queuePlace, queueWord } from "../src/shared/job-queue";
import type { JobQueue } from "../src/shared/schemas";

const queue = (status: string) => ({ autoRun: true, items: [{ id: "1", jobId: "northstar-se", status, manual: true }] }) as unknown as JobQueue;

describe("why a request to Agy came to nothing", () => {
  it("says what it waits for, in the words of a waiting draft", () => {
    expect(agyProblem("Agy exited with code 0.", true)).toEqual({ waits: "signIn", text: SIGN_IN_WAIT });
    expect(queuePlace(queue("queued"), "northstar-se", true)?.text).toBe(SIGN_IN_WAIT);
    expect(agyProblem("Gemini quota reached. Resets in 3h", false)).toEqual({ waits: "quota", text: `${QUOTA_WAIT}.` });
  });
  it("never shows an exit code, also one an earlier version saved", () => {
    for (const message of ["Agy exited with code 0.", "Agy exited with code null.", "Agy finished with ERROR.", null]) expect(agyProblem(message, false)).toEqual({ waits: null, text: NO_ANSWER });
    expect(agyProblem("The answers couldn't be read.", false).text).toBe("The answers couldn't be read.");
    expect(readFileSync("electron/headless-agy.ts", "utf8")).not.toContain("exited with code");
  });
  it("the job page offers Sign in there, and asks again once that is done", () => {
    const page = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(page).toContain('{problemNow.text} <button className="btn-quiet" onClick={onSignIn}>Sign in</button>');
    expect(page).toContain("waited.current = false; if (problemNow) retry();");
  });
});

it("a job in Agy's line says so in its row, where the date stands", () => {
  expect(["queued", "running", "needs_attention", "done"].map((status) => queueWord(queue(status), "northstar-se"))).toEqual(["Waiting for Agy", "Drafting", null, null]);
  expect(queueWord(queue("queued"), "other")).toBeNull();
  const rows = readFileSync("src/renderer/JobsHome.tsx", "utf8");
  expect(rows).toContain('job-cell-date">{inLine(job) ?? (byApplied');
  expect(rows).toContain("{!fields.added && inLine(job)}");
});
