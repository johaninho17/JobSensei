// Every recording gets a review like a mock (U134, #288) and feeds Get better and the interview facts on its own (U203, U204). Fictional candidate and company.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEBRIEF_REVIEWS_DIR, readDebriefReview, reviewDebrief, reviewIsCurrent, undoRecording } from "../electron/debrief-review";
import { readGetBetter } from "../electron/get-better-read";
import { debriefReviewReplySchema, reviewableDebrief, settleDebriefReview } from "../src/shared/debrief-review";
import { includedAgentEntry, featuresFor } from "../src/shared/edition";

const made: string[] = [];
afterEach(async () => { await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });
const SAID = "At Northwind I wrote SQL queries to find failed webhook retries for the support team.";
const TRANSCRIPT = `Unknown speaker:\nTell me about a hard support problem.\nYou:\n${SAID}\nUnknown speaker:\nThanks.`;
const answer = { question: "A hard support problem?", scores: { structure: 3, specifics: 4, relevance: 5 }, worked: "Named the tool.", improve: "Add the result.", didntSay: [], nextTime: "Lead with the retries.", bestStory: "S2", missedKeywords: [], delivery: "" };
const overall = { verdict: "borderline", verdictReason: "Clear but no result.", topFixes: ["State the result"], etiquette: [] };

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "sensei-debrief-")); made.push(root);
  await mkdir(join(root, "debrief"), { recursive: true });
  await writeFile(join(root, "debrief", "northwind-recruiter.md"), TRANSCRIPT);
  return root;
}
const runner = (reply: unknown, prompts: string[] = []) => async (prompt: string) => { prompts.push(prompt); return { response: JSON.stringify(reply) } as never; };

describe("what each kind keeps", () => {
  it("only an interview keeps answer scores; an assistant log keeps no answers or evidence; not an interview keeps nothing", () => {
    const reply = (kind: string) => debriefReviewReplySchema.parse({ kind, kindReason: "Why.", answers: [answer], overall, evidenceProposals: [{ id: "ev-1", kind: "skill", fact: "Wrote SQL queries.", quote: "wrote SQL queries" }] });
    expect(settleDebriefReview(reply("interview")).answers).toHaveLength(1);
    expect(settleDebriefReview(reply("notes"))).toMatchObject({ answers: [], evidenceProposals: [{ id: "ev-1" }] });
    expect(settleDebriefReview(reply("assistant-log"))).toMatchObject({ answers: [], evidenceProposals: [] });
    expect(settleDebriefReview(reply("not-interview"))).toMatchObject({ answers: [], overall: null, evidenceProposals: [] });
    // Get better (U204): an assistant's log keeps only the interviewer's questions; not an interview keeps nothing.
    const kept = (kind: string) => settleDebriefReview(debriefReviewReplySchema.parse({ kind, kindReason: "Why.", answers: [], overall, evidenceProposals: [],
      coaching: { items: [{ id: null, better: "Lead with the result", how: "Say it first.", quote: "q", status: "new" }], keepDoing: [] },
      questions: ["Why this team and not another?"], dropFacts: ["context:interview-stories:old-fact", "context:work:not-ours"] }));
    expect(kept("assistant-log")).toMatchObject({ coaching: null, questions: ["Why this team and not another?"], dropFacts: [] });
    expect(kept("notes")).toMatchObject({ questions: ["Why this team and not another?"], dropFacts: ["context:interview-stories:old-fact"] });
    expect(kept("notes").coaching?.items).toHaveLength(1);
    expect(kept("not-interview")).toMatchObject({ coaching: null, questions: [], dropFacts: [] });
    expect(debriefReviewReplySchema.parse({ kind: "weird", kindReason: "x", answers: [], overall: { verdict: "borderline", verdictReason: "x", topFixes: [] }, evidenceProposals: [] })).toMatchObject({ kind: "notes", overall: null });
  });

  it("reads practice transcripts too (U203); short, skipped, and in-app mock files never", () => {
    const base = { path: "debrief/northwind-recruiter.md", kind: "interview" as const, words: 2000, state: "new" };
    expect(reviewableDebrief(base, 300)).toBe(true);
    expect(reviewableDebrief({ ...base, kind: "practice" }, 300)).toBe(true);
    expect(reviewableDebrief({ ...base, words: 120 }, 300)).toBe(false);
    expect(reviewableDebrief({ ...base, state: "skipped" }, 300)).toBe(false);
    expect(reviewableDebrief({ ...base, path: "debrief/mocks/mock-x.md" }, 300)).toBe(false);
  });
});

describe("a debrief review", () => {
  it("is saved under .sensei, scored by the app, with evidence checked against the file and filed with no click; a changed file needs a new review", async () => {
    const root = await workspace();
    const prompts: string[] = [];
    const review = await reviewDebrief(root, "debrief/northwind-recruiter.md", [], runner({ kind: "interview", kindReason: "Turns between two people.", answers: [answer], overall, evidenceProposals: [
      { id: "ev-1", kind: "skill", fact: "Wrote SQL queries to find failed webhook retries.", quote: "wrote SQL queries to find failed webhook retries" },
      { id: "ev-2", kind: "tool", fact: "Used Kafka daily.", quote: "used Kafka daily" },
    ] }, prompts), new Date("2026-12-01T10:00:00Z"));
    expect(prompts[0]).toContain(".agents/workflows/jobsensei-debrief-review.md");
    expect(prompts[0]).toContain(SAID);
    expect(review).toMatchObject({ kind: "interview", score: 4, evidence: [{ id: "ev-1", status: "accepted" }], dropped: [{ id: "ev-2" }], update: { summary: "Facts: 1 added", undone: false } });
    expect(await readFile(join(root, "context/structured/interview-stories.md"), "utf8")).toContain("Wrote SQL queries to find failed webhook retries.");
    expect(JSON.parse(await readFile(join(root, DEBRIEF_REVIEWS_DIR, "northwind-recruiter.md.json"), "utf8")).path).toBe("debrief/northwind-recruiter.md");
    expect(await reviewIsCurrent(root, "debrief/northwind-recruiter.md")).toBe(true);
    await writeFile(join(root, "debrief", "northwind-recruiter.md"), `${TRANSCRIPT}\nYou:\nOne more thing.`);
    expect(await reviewIsCurrent(root, "debrief/northwind-recruiter.md")).toBe(false);
    await expect(reviewDebrief(root, "../outside.md", [], runner({}))).rejects.toThrow("Not a recording.");
  });

  it("Undo takes the whole recording back; a new reading of a changed file can add it again", async () => {
    const root = await workspace();
    const reply = { kind: "notes", kindReason: "One block.", answers: [answer], overall, evidenceProposals: [{ id: "ev-1", kind: "skill", fact: "Wrote SQL queries to find failed webhook retries.", quote: "wrote SQL queries to find failed webhook retries" }],
      coaching: { items: [{ id: null, better: "State the result", how: "End on what changed.", quote: "wrote SQL queries", status: "new" }], keepDoing: [] }, questions: ["Tell me about a hard support problem."] };
    await reviewDebrief(root, "debrief/northwind-recruiter.md", [], runner(reply));
    expect((await readDebriefReview(root, "debrief/northwind-recruiter.md"))!.answers).toEqual([]);
    expect((await readGetBetter(root))!.items.map((item) => item.better)).toEqual(["State the result"]);
    await undoRecording(root, "debrief/northwind-recruiter.md");
    expect(await readGetBetter(root)).toBeNull();
    await expect(readFile(join(root, "context/structured/interview-stories.md"), "utf8")).rejects.toThrow();
    expect((await readDebriefReview(root, "debrief/northwind-recruiter.md"))!.update!.undone).toBe(true);
    await writeFile(join(root, "debrief", "northwind-recruiter.md"), `${TRANSCRIPT}\n`);
    const again = await reviewDebrief(root, "debrief/northwind-recruiter.md", [], runner(reply));
    expect(again.update?.undone).toBe(false);
    expect(await readFile(join(root, "context/structured/interview-stories.md"), "utf8")).toContain("failed webhook retries.");
  });

  it("ships with the content-refresh feature", () => {
    expect(includedAgentEntry(featuresFor("solo"), "workflows/jobsensei-debrief-review.md")).toBe(true);
    expect(includedAgentEntry({ ...featuresFor("solo"), contentRefresh: false }, "workflows/jobsensei-debrief-review.md")).toBe(false);
    expect(includedAgentEntry({ ...featuresFor("solo"), contentRefresh: false }, "workflows/jobsensei-get-better.md")).toBe(false);
  });
});
