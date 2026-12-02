// Every real debrief gets a review like a mock (U134, #288). Fictional candidate and company.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { autoReviewFrom, decideDebriefEvidence, DEBRIEF_REVIEWS_DIR, readDebriefReview, reviewDebrief, reviewIsCurrent } from "../electron/debrief-review";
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
    expect(debriefReviewReplySchema.parse({ kind: "weird", kindReason: "x", answers: [], overall: { verdict: "borderline", verdictReason: "x", topFixes: [] }, evidenceProposals: [] })).toMatchObject({ kind: "notes", overall: null });
  });

  it("reviews practice, short, skipped, and mock files never", () => {
    const base = { path: "debrief/northwind-recruiter.md", kind: "interview" as const, words: 2000, state: "new" };
    expect(reviewableDebrief(base, 300)).toBe(true);
    expect(reviewableDebrief({ ...base, kind: "practice" }, 300)).toBe(false);
    expect(reviewableDebrief({ ...base, words: 120 }, 300)).toBe(false);
    expect(reviewableDebrief({ ...base, state: "skipped" }, 300)).toBe(false);
    expect(reviewableDebrief({ ...base, path: "debrief/mocks/mock-x.md" }, 300)).toBe(false);
  });
});

describe("a debrief review", () => {
  it("is saved under .sensei, scored by the app, with evidence checked against the file; a changed file needs a new review", async () => {
    const root = await workspace();
    const prompts: string[] = [];
    const review = await reviewDebrief(root, "debrief/northwind-recruiter.md", [], runner({ kind: "interview", kindReason: "Turns between two people.", answers: [answer], overall, evidenceProposals: [
      { id: "ev-1", kind: "skill", fact: "Wrote SQL queries to find failed webhook retries.", quote: "wrote SQL queries to find failed webhook retries" },
      { id: "ev-2", kind: "tool", fact: "Used Kafka daily.", quote: "used Kafka daily" },
    ] }, prompts), new Date("2026-12-01T10:00:00Z"));
    expect(prompts[0]).toContain(".agents/workflows/jobsensei-debrief-review.md");
    expect(prompts[0]).toContain(SAID);
    expect(review).toMatchObject({ kind: "interview", score: 4, evidence: [{ id: "ev-1", status: "open" }], dropped: [{ id: "ev-2" }] });
    expect(JSON.parse(await readFile(join(root, DEBRIEF_REVIEWS_DIR, "northwind-recruiter.md.json"), "utf8")).path).toBe("debrief/northwind-recruiter.md");
    expect(await reviewIsCurrent(root, "debrief/northwind-recruiter.md")).toBe(true);
    await writeFile(join(root, "debrief", "northwind-recruiter.md"), `${TRANSCRIPT}\nYou:\nOne more thing.`);
    expect(await reviewIsCurrent(root, "debrief/northwind-recruiter.md")).toBe(false);
    await expect(reviewDebrief(root, "../outside.md", [], runner({}))).rejects.toThrow("Not a recording.");
  });

  it("declining evidence is remembered; automatic reviews start from the first time they're asked about", async () => {
    const root = await workspace();
    await reviewDebrief(root, "debrief/northwind-recruiter.md", [], runner({ kind: "notes", kindReason: "One block.", answers: [answer], overall, evidenceProposals: [{ id: "ev-1", kind: "skill", fact: "Wrote SQL queries to find failed webhook retries.", quote: "wrote SQL queries to find failed webhook retries" }] }));
    expect((await readDebriefReview(root, "debrief/northwind-recruiter.md"))!.answers).toEqual([]);
    await decideDebriefEvidence(root, "debrief/northwind-recruiter.md", "ev-1", false);
    expect((await readDebriefReview(root, "debrief/northwind-recruiter.md"))!.evidence[0]!.status).toBe("declined");
    await expect(decideDebriefEvidence(root, "debrief/northwind-recruiter.md", "ev-1", true)).rejects.toThrow("already decided");
    const first = await autoReviewFrom(root, new Date("2026-12-01T09:00:00Z"));
    expect(await autoReviewFrom(root, new Date("2026-12-05T09:00:00Z"))).toBe(first);
  });

  it("ships with the content-refresh feature", () => {
    expect(includedAgentEntry(featuresFor("solo"), "workflows/jobsensei-debrief-review.md")).toBe(true);
    expect(includedAgentEntry({ ...featuresFor("solo"), contentRefresh: false }, "workflows/jobsensei-debrief-review.md")).toBe(false);
  });
});
