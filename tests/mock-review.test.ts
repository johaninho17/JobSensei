import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { saveMock } from "../electron/mock-interview";
import { decideEvidence, reviewMock } from "../electron/mock-review";
import { fileAnswers } from "../electron/answer-filing";
import { readAnswerInbox } from "../electron/answer-filing";
import { checkEvidence, mockScore, namedTerms, pacingFacts, previousFocus, weakQuestions } from "../src/shared/mock-review";
import type { MockSession } from "../src/shared/mock-interview";

// #258: Agy's mock review, progress across mocks, and evidence only after approval (fictional candidate only).
const HEADER = "| Evidence ID | Year | Project | Explicit claim | Scope note | Source locator | Confidence | Public use |\n| --- | --- | --- | --- | --- | --- | --- | --- |";
async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "sensei-review-"));
  const job = join(root, "jobs", "northwind-se");
  await mkdir(join(job, ".sensei"), { recursive: true });
  await writeFile(join(job, ".sensei", "job.json"), JSON.stringify({ id: "northwind-se", company: "Northwind", title: "Solutions Engineer" }));
  await writeFile(join(job, "original_jd.md"), "# Solutions Engineer\n\n**Company:** Northwind\n\n## Requirements\n- SQL\n- Customer discovery\n");
  await mkdir(join(root, "context", "structured"), { recursive: true });
  await writeFile(join(root, "context/structured/northwind.md"), `# Evidence: Northwind\n\n${HEADER}\n| context:northwind:reports | 2021 | Support | Built weekly support reports in Looker | Internal | notes | high | eligible |\n`);
  return root;
}
const session = (turns: MockSession["turns"]): MockSession => ({
  schemaVersion: 1, jobId: "northwind-se", company: "Northwind", title: "Solutions Engineer", roundId: "02-hiring-manager", roundLabel: "Hiring manager",
  model: "gemini-3.8-live", instructions: "", startedAt: "2026-11-28T15:00:00.000Z", endedAt: "2026-11-28T15:08:00.000Z", endedBy: "gemini", message: null, turns,
});
const turn = (speaker: "interviewer" | "candidate", text: string, from: number, to: number) => ({ speaker, text, startedAt: new Date(Date.UTC(2026, 10, 28, 15, 0, from)).toISOString(), endedAt: new Date(Date.UTC(2026, 10, 28, 15, 0, to)).toISOString() });
const SAID = "Um, at Northwind I wrote SQL queries to find failed webhook retries, and I cut the backlog in half for the support team.";

describe("review checks", () => {
  it("counts pacing and fillers in code", () => {
    const [pace] = pacingFacts(session([turn("candidate", "Um, I like, you know, wrote the report.", 0, 6)]));
    expect(pace).toMatchObject({ answer: 1, seconds: 6, words: 8, wordsPerMinute: 80 });
    expect(pace!.fillers).toEqual({ um: 1, like: 1, "you know": 1 });
  });

  it("keeps a proposal only when it's the candidate's own words, names nothing new, and isn't already a record", () => {
    const input = { candidateText: SAID, recordRows: ["context:northwind:reports | 2021 | Support | Built weekly support reports in Looker"], declined: new Set<string>() };
    const { kept, dropped } = checkEvidence([
      { id: "ev-1", kind: "tool", fact: "Wrote SQL queries at Northwind to find failed webhook retries.", quote: "at Northwind I wrote SQL queries to find failed webhook retries" },
      { id: "ev-2", kind: "outcome", fact: "Cut the support backlog by 50% with Python.", quote: "I cut the backlog in half for the support team" },
      { id: "ev-3", kind: "tool", fact: "Built weekly support reports in Looker.", quote: "wrote SQL queries" },
      { id: "ev-4", kind: "skill", fact: "Led a team of engineers.", quote: "I led the whole engineering team" },
    ], input);
    expect(kept.map((item) => item.id)).toEqual(["ev-1"]);
    expect(dropped).toEqual([
      { id: "ev-2", reason: '"50%" isn\'t in the quote' },
      { id: "ev-3", reason: '"looker" isn\'t in the quote' },
      { id: "ev-4", reason: "quote isn't in the candidate's own words" },
    ]);
    expect(namedTerms("Wrote SQL at Northwind in 2021.")).toEqual(["sql", "northwind", "2021"]);
    expect(namedTerms("Uses SQL\u2014mostly selects and joins.")).toEqual(["sql"]);
  });

  it("drops a fact the records already hold, and one declined before", () => {
    const quote = "built weekly support reports in Looker";
    const base = { candidateText: `I ${quote} for the team`, recordRows: ["Built weekly support reports in Looker"], declined: new Set<string>() };
    expect(checkEvidence([{ id: "ev-1", kind: "tool", fact: "Built weekly support reports in Looker.", quote }], base).dropped[0]?.reason).toMatch(/already have/);
  });

  it("carries earlier top fixes and repeated notes into the next review, never transcripts", () => {
    const review = (at: string, fixes: string[], improve: string[]) => ({ reviewedAt: at, overall: { verdict: "borderline" as const, verdictReason: "r", topFixes: fixes, etiquette: [] }, answers: improve.map((item) => ({ question: "q", scores: { structure: 3, specifics: 3, relevance: 3 }, worked: "w", improve: item, didntSay: [], nextTime: "n", bestStory: null, missedKeywords: [], delivery: "d" })) });
    expect(previousFocus([review("2026-11-01", ["Lead with the result"], ["Say your own part", "Say your own part"]), review("2026-11-02", ["Shorter answers"], [])]))
      .toEqual(["Shorter answers", "Lead with the result", "Say your own part"]);
  });
});

describe("reviewing a saved mock", () => {
  it("saves a checked review, files accepted evidence through answer filing, and remembers a decline", async () => {
    const root = await workspace();
    const file = await saveMock(root, session([turn("interviewer", "Tell me about a hard support problem.", 0, 3), turn("candidate", SAID, 4, 30)]));
    const reply = {
      answers: [{ question: "A hard support problem", scores: { structure: 4, specifics: 3, relevance: 5 }, worked: "Clear problem and fix.", improve: "Say the result first.", didntSay: ["The runbook cut repeat tickets"], nextTime: "Lead with the fix and the result", bestStory: "S2", missedKeywords: ["customer discovery"], delivery: "About 60 words per minute; one filler." }],
      overall: { verdict: "borderline", verdictReason: "Solid example, thin on results.", topFixes: ["Lead with the result"], etiquette: ["Ask a question at the end."] },
      progress: [{ item: "ignored on a first mock", status: "same", quote: "" }],
      evidenceProposals: [
        { id: "ev-1", kind: "tool", fact: "Wrote SQL queries at Northwind to find failed webhook retries.", quote: "at Northwind I wrote SQL queries to find failed webhook retries" },
        { id: "ev-2", kind: "outcome", fact: "Cut the support team's backlog in half.", quote: "I cut the backlog in half for the support team" },
      ],
    };
    let prompt = "";
    const review = await reviewMock(root, file, async (text) => { prompt = text; return { response: JSON.stringify(reply), conversationId: null }; });
    expect(prompt).toContain(".agents/workflows/jobsensei-mock-review.md");
    expect(prompt).toContain('"wordsPerMinute"');
    expect(review.progress).toEqual([]);
    expect(review.score).toBe(4);
    expect(review.overall.verdict).toBe("borderline");
    expect(review.evidence.map((item) => item.id)).toEqual(["ev-1", "ev-2"]);
    expect(JSON.parse(await readFile(join(root, "debrief/mocks", file.replace(".json", "-review.json")), "utf8")).overall.topFixes).toEqual(["Lead with the result"]);

    await decideEvidence(root, file, "ev-1", true);
    expect((await readAnswerInbox(root)).map((answer) => answer.answer)).toEqual(["Wrote SQL queries at Northwind to find failed webhook retries."]);
    await decideEvidence(root, file, "ev-2", false);
    await expect(decideEvidence(root, file, "ev-2", true)).rejects.toThrow(/already decided/);

    // A second mock: progress against the first review, and the declined fact never comes back.
    const second = await saveMock(root, session([turn("interviewer", "Another one?", 0, 2), turn("candidate", SAID, 3, 20)]));
    let secondPrompt = "";
    const next = await reviewMock(root, second, async (text) => { secondPrompt = text; return { response: JSON.stringify({ ...reply, progress: [{ item: "Lead with the result", status: "improved", quote: "I cut the backlog in half" }] }), conversationId: null }; });
    expect(secondPrompt).toContain("Lead with the result");
    expect(next.progress).toEqual([{ item: "Lead with the result", status: "improved", quote: "I cut the backlog in half" }]);
    expect(next.dropped.find((item) => item.id === "ev-2")?.reason).toBe("declined before");
  });

  it("rejects a reply that isn't in the review shape", async () => {
    const root = await workspace();
    const file = await saveMock(root, session([turn("candidate", SAID, 0, 10)]));
    await expect(reviewMock(root, file, async () => ({ response: JSON.stringify({ answers: "nope" }), conversationId: null }))).rejects.toThrow();
  });
});

describe("review v2 and mock evidence in the records (#264)", () => {
  it("scores each answer and the mock, and picks the weakest questions for the next mock", () => {
    const answer = (question: string, structure: number, specifics: number, relevance: number) => ({ question, scores: { structure, specifics, relevance } });
    expect(mockScore([answer("a", 5, 4, 3), answer("b", 2, 2, 2)])).toBe(3);
    expect(weakQuestions([{ answers: [answer("Tell me about yourself", 4, 4, 4), answer("A conflict", 2, 3, 2), answer("Why us", 3, 3, 3)] as never }])).toEqual(["A conflict", "Why us"]);
  });

  it("files accepted mock evidence as a row in the record's own format, with the mock as its source", async () => {
    const root = await workspace();
    const file = await saveMock(root, session([turn("interviewer", "Tell me about a hard support problem.", 0, 3), turn("candidate", SAID, 4, 30)]));
    const reply = { answers: [], overall: { verdict: "not-yet", verdictReason: "Short.", topFixes: ["More detail"], etiquette: [] }, progress: [], evidenceProposals: [{ id: "ev-1", kind: "tool", fact: "Wrote SQL queries at Northwind to find failed webhook retries.", quote: "at Northwind I wrote SQL queries to find failed webhook retries" }] };
    await reviewMock(root, file, async () => ({ response: JSON.stringify(reply), conversationId: null }));
    await decideEvidence(root, file, "ev-1", true);
    // Agy's filing reply (fixed FILING_SCHEMA JSON): add a row to the Northwind record.
    const [pending] = await readAnswerInbox(root);
    await fileAnswers(root, async () => ({ response: JSON.stringify({ filings: [{ answerId: pending!.id, action: "add", file: "context/structured/northwind.md", evidenceId: "context:northwind:sql-webhook-retries", year: "2021", project: "Support", claim: "Wrote SQL queries to find failed webhook retries", scope: "Support data checks", publicUse: "eligible" }], skipped: [] }), conversationId: null }));
    const text = await readFile(join(root, "context/structured/northwind.md"), "utf8");
    const header = text.split("\n").find((line) => line.startsWith("| Evidence ID"))!;
    const row = text.split("\n").find((line) => line.startsWith("| context:northwind:sql-webhook-retries"))!;
    expect(row.split("|").length).toBe(header.split("|").length);
    expect(row).toContain(`Mock interview ${new Date().toISOString().slice(0, 10)} (debrief/mocks/${file.replace(".json", ".md")})`);
  });
});

describe("review v2 screens (#264)", () => {
  it("shows the summary first, one folded line per answer, practice-again, and the weak-answer option (U137)", async () => {
    const { readFileSync } = await import("node:fs");
    const view = readFileSync("src/renderer/MockInterviewView.tsx", "utf8");
    for (const text of ["How to pass this round", "review-summary", "review-meters", "<details className=\"review-answer\">", "Missed", "Next time", "Practice this again", "weakest answer", "mock-trend"]) expect(view).toContain(text);
  });
});

describe("question cards learn from mocks (#269)", () => {
  it("gives a card the newest review's score for the most alike question, and nothing for questions no mock asked", async () => {
    const { cardScores, questionSimilarity } = await import("../src/shared/mock-review");
    const answer = (question: string, value: number) => ({ question, scores: { structure: value, specifics: value, relevance: value } });
    const reviews = [
      { reviewedAt: "2026-11-20", answers: [answer("Tell me about a hard integration you fixed", 2)] },
      { reviewedAt: "2026-11-27", answers: [answer("A hard integration you fixed", 4), answer("Why this company", 3)] },
    ] as never;
    expect(cardScores(["Walk me through a hard integration you fixed.", "What salary are you looking for?"], reviews)).toEqual([{ score: 4, reviewedAt: "2026-11-27" }, null]);
    expect(questionSimilarity("Why Plaid?", "Why do you want to work at Plaid?")).toBeGreaterThan(0.2);
  });

  it("cards show the score and a one-question mock", async () => {
    const { readFileSync } = await import("node:fs");
    const view = readFileSync("src/renderer/InterviewView.tsx", "utf8");
    expect(view).toContain("Practice this one (mock)");
    expect(view).toContain("Weak first");
    expect(readFileSync("src/renderer/MockInterviewView.tsx", "utf8")).toContain("instructions: practiceInstructions(practice)");
  });
});

describe("interview prep builds on mock reviews (#271)", () => {
  it("the interview context carries the job's mock focus, and the pipeline skill says to target it without replacing anything", async () => {
    const { interviewContextData } = await import("../electron/interview-context");
    const root = await workspace();
    const file = await saveMock(root, session([turn("interviewer", "Why Northwind?", 0, 2), turn("candidate", SAID, 3, 20)]));
    const answer = (question: string, value: number) => ({ question, scores: { structure: value, specifics: value, relevance: value }, worked: "w", improve: "Say the result first", didntSay: [], nextTime: "n", bestStory: null, missedKeywords: [], delivery: "d" });
    const reply = { answers: [answer("Why Northwind", 2), answer("A hard support problem", 4)], overall: { verdict: "borderline", verdictReason: "r", topFixes: ["Name why this company"], etiquette: [] }, progress: [], evidenceProposals: [] };
    await reviewMock(root, file, async () => ({ response: JSON.stringify(reply), conversationId: null }));
    const { context } = await interviewContextData(root, "northwind-se", "hiring_manager");
    expect(context.mockFocus).toEqual({ topFixes: ["Name why this company", "Say the result first"], weakQuestions: ["Why Northwind"] });
    const { readFileSync } = await import("node:fs");
    const skill = readFileSync(".agents/skills/jobsensei-interview-pipeline/SKILL.md", "utf8");
    expect(skill).toContain("When the context's `mockFocus` has items");
    expect(skill).toContain("it never replaces it");
  });
});

describe("reviews tolerate small differences in Agy's reply (#284)", () => {
  it("trims extra items, rounds scores, drops a bad story ID, and normalizes labels instead of failing", async () => {
    const { mockReviewReplySchema } = await import("../src/shared/mock-review");
    const reply = mockReviewReplySchema.parse({
      answers: [{ question: "Q", scores: { structure: 4.6, specifics: "2", relevance: 9 }, worked: "w", improve: "i", didntSay: ["a", "b", "c", "d"], nextTime: "n", bestStory: "story 3", missedKeywords: ["1", "2", "3", "4", "5", "6", "7"], delivery: "d" }],
      overall: { verdict: "Likely pass", verdictReason: "r", topFixes: ["1", "2", "3", "4"], etiquette: [] },
      progress: [{ item: "x", status: "Improved", quote: "" }],
      evidenceProposals: [{ id: "ev-1", kind: "Skill", fact: "f", quote: "q" }],
    });
    expect(reply.answers[0]!.scores).toEqual({ structure: 5, specifics: 2, relevance: 5 });
    expect(reply.answers[0]!.didntSay).toHaveLength(3);
    expect(reply.answers[0]!.missedKeywords).toHaveLength(6);
    expect(reply.answers[0]!.bestStory).toBeNull();
    expect(reply.overall.verdict).toBe("likely-pass");
    expect(reply.overall.topFixes).toHaveLength(3);
    expect(reply.progress[0]!.status).toBe("improved");
    expect(reply.evidenceProposals[0]!.kind).toBe("skill");
  });

  it("still rejects a reply with no answers shape or no fixes at all", async () => {
    const { mockReviewReplySchema } = await import("../src/shared/mock-review");
    expect(mockReviewReplySchema.safeParse({ answers: "nope" }).success).toBe(false);
    expect(mockReviewReplySchema.safeParse({ answers: [], overall: { verdict: "borderline", verdictReason: "r", topFixes: [] } }).success).toBe(false);
  });
});

describe("job check findings (U137, #299)", () => {
  it("are grouped by kind with plain titles, codes only in the tooltip", async () => {
    const { readFileSync } = await import("node:fs");
    const page = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(page).toContain("<CheckIssues issues={issues} />");
    expect(page).toContain('[/GROUNDING|BEYOND_EVIDENCE|PAST_FRAMING/, "Lines your evidence doesn\'t clearly back"]');
    expect(page).not.toContain("{issue.code} · {issue.artifact}");
    expect(page).not.toContain('className="application-issue-explanation"');
  });
});
