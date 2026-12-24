import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fileAnswers, queueAnswer, readAnswerInbox } from "../electron/answer-filing";
import { reviewMock } from "../electron/mock-review";
import { saveMock } from "../electron/mock-interview";
import { readGetBetter } from "../electron/get-better-read";
import { draftRunning } from "../electron/run-status";

// #278: background filing never edits career records while a draft is running (it would stop the draft at finalize).
describe("filing waits for a running draft", () => {
  async function workspace(timing: Record<string, unknown>) {
    const root = await mkdtemp(join(tmpdir(), "sensei-filing-"));
    await mkdir(join(root, "jobs", "northwind-se", ".sensei"), { recursive: true });
    await writeFile(join(root, "jobs/northwind-se/.sensei/run_timing.json"), JSON.stringify(timing));
    await writeFile(join(root, "jobs/northwind-se/.sensei/job.json"), JSON.stringify({ company: "Northwind", title: "Solutions Engineer" }));
    return root;
  }
  const now = Date.parse("2026-12-01T12:00:00Z");

  it("sees a started, unfinished draft as running, and a finished or stale one as not", async () => {
    expect(await draftRunning(await workspace({ startedAt: "2026-12-01T11:58:00Z" }), now)).toBe(true);
    expect(await draftRunning(await workspace({ startedAt: "2026-12-01T11:58:00Z", finalizedAt: "2026-12-01T11:59:30Z" }), now)).toBe(false);
    expect(await draftRunning(await workspace({ startedAt: "2026-12-01T10:00:00Z" }), now)).toBe(false);
  });

  it("the filing run checks for a running draft before it writes", () => {
    const ipc = readFileSync("electron/profile-questions-ipc.ts", "utf8");
    expect(ipc.indexOf("if (await draftRunning(workspace)) { fileSoon(); return; }")).toBeGreaterThan(-1);
    expect(ipc.indexOf("await draftRunning(workspace)")).toBeLessThan(ipc.indexOf("fileAnswers(workspace"));
  });

  it("an interview prep run started after the draft doesn't hide the running draft", async () => {
    const root = await workspace({ startedAt: "2026-12-01T11:58:00Z" });
    await new Promise((resolve) => setTimeout(resolve, 15));
    await mkdir(join(root, "jobs/northwind-se/interviews/.sensei"), { recursive: true });
    await writeFile(join(root, "jobs/northwind-se/interviews/.sensei/run_timing_01-recruiter.json"), JSON.stringify({ startedAt: "2026-12-01T11:59:00Z" }));
    expect(await draftRunning(root, now)).toBe(true);
  });
});

// #575: the check before an Agy call isn't enough; the call takes a while, so a draft can start before it writes.
describe("background writes wait for a draft that started during the Agy call", () => {
  const RECORD = "context/structured/northwind.md";
  const TIMING = "jobs/northwind-se/.sensei/run_timing.json";
  /** The draft has started (on a busy computer that takes longer), and the write had time to go ahead wrongly. */
  const draftStarted = async (root: string) => {
    await vi.waitFor(() => readFile(join(root, TIMING), "utf8").then((text) => JSON.parse(text)), { timeout: 4_000, interval: 5 });
    await new Promise((resolve) => setTimeout(resolve, 40));
  };
  const running = () => JSON.stringify({ startedAt: new Date().toISOString() });
  const finished = () => JSON.stringify({ startedAt: new Date(Date.now() - 60_000).toISOString(), finalizedAt: new Date().toISOString() });
  async function workspace() {
    const root = await mkdtemp(join(tmpdir(), "sensei-hold-"));
    await mkdir(join(root, "jobs/northwind-se/.sensei"), { recursive: true });
    await mkdir(join(root, "context/structured"), { recursive: true });
    await writeFile(join(root, RECORD), "# Evidence: Northwind\n\n| Evidence ID | Year | Project | Explicit claim | Scope note | Source locator | Confidence | Public use |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| context:northwind:reports | 2021 | Support | Built weekly support reports. | Internal | notes | high | eligible |\n");
    return root;
  }

  it("an answer is filed only after the draft, and an answer given meanwhile is kept", async () => {
    const root = await workspace();
    const before = await readFile(join(root, RECORD), "utf8");
    const first = await queueAnswer(root, { subject: "SQL", question: "Have you used SQL?", answer: "Yes, for support reports." });
    const filing = fileAnswers(root, async () => {
      await writeFile(join(root, TIMING), running());
      return { conversationId: null, response: JSON.stringify({ skipped: [], filings: [{ answerId: first.id, action: "add", file: RECORD, evidenceId: "context:northwind:sql", year: "2021", project: "Support", claim: "Wrote SQL for support reports.", scope: "Reports.", publicUse: "eligible" }] }) };
    }, new Date(), 5);
    await draftStarted(root);
    expect(await readFile(join(root, RECORD), "utf8")).toBe(before);
    // Still pending on disk, so closing the app here loses nothing: the next start files it.
    expect((await readAnswerInbox(root))[0]!.status).toBe("pending");
    await queueAnswer(root, { subject: "Excel", question: "Have you used Excel?", answer: "Daily." });
    await writeFile(join(root, TIMING), finished());
    expect((await filing).filed.map((answer) => answer.id)).toEqual([first.id]);
    expect(await readFile(join(root, RECORD), "utf8")).toContain("Wrote SQL for support reports.");
    expect((await readAnswerInbox(root)).map((answer) => [answer.subject, answer.status])).toEqual([["SQL", "filed"], ["Excel", "pending"]]);
  });

  it("a mock review writes only after the draft", async () => {
    const root = await workspace();
    const at = (second: number) => new Date(Date.UTC(2026, 11, 1, 15, 0, second)).toISOString();
    const said = "At Northwind I wrote SQL queries to find failed webhook retries.";
    const file = await saveMock(root, { schemaVersion: 1, jobId: "northwind-se", company: "Northwind", title: "Solutions Engineer", roundId: "02-hiring-manager", roundLabel: "Hiring manager", model: "test", instructions: "", startedAt: at(0), endedAt: at(40), endedBy: "gemini", message: null, turns: [{ speaker: "interviewer", text: "Tell me about a hard problem.", startedAt: at(0), endedAt: at(3) }, { speaker: "candidate", text: said, startedAt: at(4), endedAt: at(30) }] });
    const review = reviewMock(root, file, async () => {
      await writeFile(join(root, TIMING), running());
      return { conversationId: null, response: JSON.stringify({
        answers: [{ question: "A hard problem", scores: { structure: 4, specifics: 3, relevance: 5 }, worked: "Clear.", improve: "Result first.", didntSay: [], nextTime: "Lead with the result", bestStory: null, missedKeywords: [], delivery: "Steady." }],
        overall: { verdict: "borderline", verdictReason: "Solid.", topFixes: ["Lead with the result"], etiquette: [] },
        coaching: { items: [{ id: null, better: "Lead with the result", how: "Say what changed first.", quote: "I wrote SQL queries", status: "new" }], keepDoing: [] },
        evidenceProposals: [{ id: "ev-1", kind: "tool", fact: "Wrote SQL queries at Northwind to find failed webhook retries.", quote: said }],
      }) };
    }, new Date(), 5);
    await draftStarted(root);
    expect(await readGetBetter(root)).toBeNull();
    await expect(readFile(join(root, "context/structured/interview-stories.md"), "utf8")).rejects.toThrow();
    await writeFile(join(root, TIMING), finished());
    await review;
    expect((await readGetBetter(root))!.items).toHaveLength(1);
    expect(await readFile(join(root, "context/structured/interview-stories.md"), "utf8")).toContain("failed webhook retries");
  });
});
