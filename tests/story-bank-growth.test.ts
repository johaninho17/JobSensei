// U174 (#462): stories told in interviews join the story bank; Agy picks from all of it. Fictional candidates only.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { decideAllDebrief, decideDebriefStory, notYetReviewed, readDebriefReview, reviewDebrief, undoDebriefStory } from "../electron/debrief-review";
import { buildQuestionPrompt } from "../electron/question-agent";
import { storyUsage } from "../electron/story-usage";
import { checkStories, storyProposalSchema } from "../src/shared/mock-review";
import { formatStory, nextStoryId, parseStoryBank, storyUsageLine } from "../src/shared/story-bank";

const made: string[] = [];
afterEach(async () => { await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });

const NINE = Array.from({ length: 9 }, (_, index) => `## S${index + 1} · Story ${index + 1}\n- Themes: ownership\n- Evidence: context:work:s${index + 1}\n- Cues: cue ${index + 1}\n- Framing limit: as told\n`).join("\n");
// A fictional nurse telling a story in a recorded interview.
const SAID = ["The night shift kept missing allergy notes at handover.", "I made a one-page handover sheet and walked every nurse through it.", "After that we had no missed allergy notes for three months."];
const TRANSCRIPT = `Interviewer:\nTell me about a process you improved.\nMe:\n${SAID.join(" ")}\nInterviewer:\nThanks.`;
const proposal = {
  id: "st-1", title: "Handover sheet for allergy notes", when: "2024", situation: "The night shift kept missing allergy notes at handover.",
  did: "I made a one-page handover sheet and walked every nurse through it.", result: "No missed allergy notes for three months.",
  shows: "I fix the cause, then make it easy for everyone to follow.", themes: ["ownership", "across teams"], quotes: SAID,
};
const overall = { verdict: "borderline", verdictReason: "Clear.", topFixes: ["State the result"], etiquette: [] };

async function workspace(bank = NINE) {
  const root = await mkdtemp(join(tmpdir(), "sensei-stories-")); made.push(root);
  const write = async (path: string, content: string) => { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), content); };
  await write("debrief/riverside-ward-manager.md", TRANSCRIPT);
  await write("profile/story_bank.md", `# Story Bank\n\n${bank}`);
  return { root, write };
}
const runner = (reply: unknown, prompts: string[] = []) => async (prompt: string) => { prompts.push(prompt); return { response: JSON.stringify(reply) } as never; };

describe("the story bank format", () => {
  it("parses any S number, with When and Shows", () => {
    const stories = parseStoryBank("## S10 · Ten\n- When: spring 2025\n- Themes: a\n- Evidence: context:a:b\n- Cues: x\n- Shows: I ask first\n- Framing limit: l\n\n## S120 · Big\n- Themes: b\n- Evidence: context:c:d\n- Cues: y\n- Framing limit: l\n");
    expect(stories.map((story) => story.id)).toEqual(["S10", "S120"]);
    expect(stories[0]).toMatchObject({ when: "spring 2025", shows: "I ask first" });
    expect(nextStoryId(stories)).toBe("S121");
    expect(nextStoryId([])).toBe("S1");
  });

  it("formatStory round-trips through parseStoryBank", () => {
    const story = { id: "S12", title: "Handover sheet", when: "2024", themes: ["ownership", "across teams"], evidenceIds: ["context:interview-stories:handover"], cues: ["Night shift missed notes; often", "I made a sheet · trained everyone", "No misses"], shows: "I fix the cause", framingLimit: "As told; keep to what was said." };
    const [parsed] = parseStoryBank(formatStory(story));
    expect(parsed).toEqual({ ...story, cues: ["Night shift missed notes, often", "I made a sheet, trained everyone", "No misses"] });
  });

  it("says which stories recent applications used, without ranking", () => {
    expect(storyUsageLine(new Map([["S4", 1], ["S1", 6]]), 10)).toBe("Used in your last 10 applications: S1 ×6, S4 ×1.");
    expect(storyUsageLine(new Map(), 3)).toBeNull();
  });
});

describe("story proposals", () => {
  const stories = parseStoryBank(NINE);
  it("keeps a new story told word for word", () => {
    expect(checkStories([storyProposalSchema.parse(proposal)], { candidateText: TRANSCRIPT, stories, declined: new Set() }).kept).toHaveLength(1);
  });

  it("drops one whose quote isn't in the file, one that names what the quotes don't, and a duplicate of a story the bank has", () => {
    const { kept, dropped } = checkStories([
      storyProposalSchema.parse({ ...proposal, id: "st-1", quotes: ["I rebuilt the whole ward roster."] }),
      storyProposalSchema.parse({ ...proposal, id: "st-2", did: "I made a sheet in Epic and walked every nurse through it." }),
      storyProposalSchema.parse({ ...proposal, id: "st-3" }),
    ], { candidateText: TRANSCRIPT, stories: [...stories, { title: "Handover sheet for allergy notes", cues: ["night shift missed allergy notes"] }], declined: new Set() });
    expect(kept).toEqual([]);
    expect(dropped.map((item) => item.reason)).toEqual(["a quote isn't in the file word for word", "\"epic\" isn't in the quotes", "your story bank already has this story"]);
  });
});

describe("from a review to the story bank", () => {
  it("sends the whole story bank with no job, adds an accepted story as S10 with Shows and an evidence row, and Undo takes it out", async () => {
    const { root } = await workspace();
    const prompts: string[] = [];
    await reviewDebrief(root, "debrief/riverside-ward-manager.md", [], runner({ kind: "interview", kindReason: "Turns.", answers: [], overall, evidenceProposals: [], storyProposals: [proposal] }, prompts));
    expect(prompts[0]).toContain("\"id\": \"S9\"");
    const review = await readDebriefReview(root, "debrief/riverside-ward-manager.md");
    expect(review!.stories).toMatchObject([{ id: "st-1", status: "open", addedAs: null }]);

    expect(await decideDebriefStory(root, "debrief/riverside-ward-manager.md", "st-1", true)).toEqual({ storyId: "S10" });
    const bank = await readFile(join(root, "profile", "story_bank.md"), "utf8");
    const added = parseStoryBank(bank).find((story) => story.id === "S10");
    expect(added).toMatchObject({ title: "Handover sheet for allergy notes", when: "2024", shows: "I fix the cause, then make it easy for everyone to follow.", evidenceIds: ["context:interview-stories:handover-sheet-for-allergy-notes"] });
    expect(parseStoryBank(bank)).toHaveLength(10);
    expect(await readFile(join(root, "context", "structured", "interview-stories.md"), "utf8")).toMatch(/\| context:interview-stories:handover-sheet-for-allergy-notes \| 2024 \|/);
    expect((await readDebriefReview(root, "debrief/riverside-ward-manager.md"))!.stories[0]).toMatchObject({ status: "accepted", addedAs: "S10" });

    await undoDebriefStory(root, "debrief/riverside-ward-manager.md", "st-1");
    expect(parseStoryBank(await readFile(join(root, "profile", "story_bank.md"), "utf8"))).toHaveLength(9);
    expect(await readFile(join(root, "context", "structured", "interview-stories.md"), "utf8")).not.toContain("handover-sheet");
    expect((await readDebriefReview(root, "debrief/riverside-ward-manager.md"))!.stories[0]).toMatchObject({ status: "open", addedAs: null });

    // Decline all: the story is declined and not proposed again.
    await decideAllDebrief(root, "debrief/riverside-ward-manager.md", false);
    await writeFile(join(root, "debrief", "riverside-ward-manager.md"), `${TRANSCRIPT}\n`);
    await reviewDebrief(root, "debrief/riverside-ward-manager.md", [], runner({ kind: "interview", kindReason: "Turns.", answers: [], overall, evidenceProposals: [], storyProposals: [proposal] }));
    expect((await readDebriefReview(root, "debrief/riverside-ward-manager.md"))!.stories).toEqual([]);
  });

  it("the catch-up lists only recordings not yet reviewed, oldest first", async () => {
    const { root, write } = await workspace();
    await write("debrief/harbor-clinic-panel.md", TRANSCRIPT);
    await reviewDebrief(root, "debrief/riverside-ward-manager.md", [], runner({ kind: "interview", kindReason: "Turns.", answers: [], overall, evidenceProposals: [], storyProposals: [] }));
    const recordings = [
      { path: "debrief/riverside-ward-manager.md", kind: "interview" as const, words: 900, state: "new", addedAt: "2026-11-01" },
      { path: "debrief/harbor-clinic-panel.md", kind: "interview" as const, words: 900, state: "new", addedAt: "2026-11-02" },
      { path: "debrief/mocks/mock-1.md", kind: "practice" as const, words: 900, state: "new", addedAt: "2026-10-01" },
      { path: "debrief/short.md", kind: "interview" as const, words: 20, state: "new", addedAt: "2026-10-01" },
    ];
    expect(await notYetReviewed(root, recordings, 300)).toEqual(["debrief/harbor-clinic-panel.md"]);
  });
});

describe("Agy picks from the whole bank", () => {
  it("the answer prompt lists every story with what it shows, and which stories recent applications used", async () => {
    const { root, write } = await workspace();
    // A fictional support engineer's two earlier applications.
    await write("jobs/harbor-cloud/.sensei/application_questions.json", JSON.stringify({ finishedAt: "2026-12-01T00:00:00Z", answers: [{ decision: "answer", storyIds: ["S1"] }, { decision: "answer", storyIds: ["S1", "S4"] }] }));
    await write("jobs/tidewater/.sensei/application_questions.json", JSON.stringify({ finishedAt: "2026-12-02T00:00:00Z", answers: [{ decision: "answer", storyIds: ["S1"] }] }));
    const usage = await storyUsage(root);
    expect(usage).toBe("Used in your last 2 applications: S1 ×2, S4 ×1.");
    const stories = parseStoryBank(`${NINE}\n## S10 · Escalation runbook\n- When: 2025\n- Themes: ownership\n- Evidence: context:a:b\n- Cues: x\n- Shows: I write it down so others can repeat it\n- Framing limit: l\n`);
    const prompt = buildQuestionPrompt({ company: "Harbor Cloud", title: "Support Engineer", questions: [{ id: "q:1", label: "How do you handle escalations?", wordLimit: null, writeYourself: false, required: true }], evidenceRows: [], styleRules: [], stories, phrases: [], storyUsage: usage });
    expect(prompt).toContain("- S10 · Escalation runbook (2025): x. Themes: ownership. Shows: I write it down so others can repeat it.");
    expect(prompt).toMatch(/## Stories \(the whole bank[^\n]*\n(?:- S\d+ [^\n]*\n){10}Used in your last 2 applications: S1 ×2, S4 ×1\./);
  });
});
