// The interview bank (#357): built by the app from role memory, reviews, the voice file, and the story bank; saved
// only when it changes. Fictional candidate (Alex Morgan).
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { bankRound, buildInterviewBank, INTERVIEW_BANK_PATH, memoryQuestions, sameBank, type BankReview } from "../src/shared/interview-bank";
import { readInterviewBank, refreshInterviewBank } from "../electron/interview-bank";

const MEMORY = `# Customer-facing technical roles

## Recruiter screen
- Why are you looking to leave your current role? (5 of 8)
- Walk me through your background. (4 of 8). Lesson: lead with the move to customer work.
- Logistics: they ask about start date?
- Why the change, and what do you want next? (Northstar, Brightline) Brightline paired it with why us.
- Interviewers often spend the second half selling the team.

## Hiring manager
- Tell me about a time you calmed an upset customer? (3 of 8)
`;

const answer = (question: string, score: number, extra: Partial<BankReview["answers"][number]> = {}) => ({
  question, scores: { structure: score, specifics: score, relevance: score }, worked: "", improve: "", didntSay: [], missedKeywords: [], bestStory: null, ...extra,
});

describe("interview bank builder", () => {
  it("reads rounds from headings, labels, and file names", () => {
    expect(bankRound("Recruiter screen")).toBe("recruiter");
    expect(bankRound("northstar-hiring-manager.md")).toBe("hiring-manager");
    expect(bankRound("Technical case")).toBe("practical");
    expect(bankRound("Final round with the founder")).toBe("final");
    expect(bankRound("notes.md")).toBe("other");
  });

  it("reads role memory's questions and counts, leaving out logistics and lessons", () => {
    expect(memoryQuestions(MEMORY)).toEqual([
      { question: "Why are you looking to leave your current role?", round: "recruiter", times: 5 },
      { question: "Walk me through your background.", round: "recruiter", times: 4 },
      { question: "Why the change, and what do you want next?", round: "recruiter", times: 1 },
      { question: "Tell me about a time you calmed an upset customer?", round: "hiring-manager", times: 3 },
    ]);
  });

  it("merges the same question asked again and keeps the latest score and story", () => {
    const reviews: BankReview[] = [
      { source: "mock", reviewedAt: "2026-11-01T10:00:00Z", roundHint: "Recruiter screen", role: "Solutions Engineer", answers: [answer("Why are you looking to leave your current role?", 2)], topFixes: ["Shorter answers"], progress: [] },
      { source: "interview", reviewedAt: "2026-11-20T10:00:00Z", roundHint: "northstar-recruiter.md", role: null, answers: [answer("Why are you leaving your current role?", 4, { bestStory: "S2", worked: "Named the move to customer work early", didntSay: ["Onboarding results"] })], topFixes: ["Shorter answers"], progress: [] },
      { source: "mock", reviewedAt: "2026-11-25T10:00:00Z", roundHint: "Recruiter screen", role: "Solutions Engineer", answers: [answer("What drew you to onboarding work?", 3, { didntSay: ["Onboarding results"] })], topFixes: [], progress: [{ item: "Shorter answers", status: "improved" }] },
    ];
    const bank = buildInterviewBank({ memories: [{ family: "customer-facing-technical", markdown: MEMORY }], reviews, voice: { phrases: ["“I like being the bridge”"], deliveryFixes: ["Pause before the result"] }, stories: [{ id: "S2", title: "The onboarding rebuild" }] }, new Date("2026-12-01T00:00:00Z"));

    const leave = bank.questions.find((q) => q.question.startsWith("Why are you looking"))!;
    expect(leave).toMatchObject({ round: "recruiter", times: 7, lastAsked: "2026-11-20T10:00:00Z", lastScore: 4, bestStory: "S2" });
    expect(leave.sources).toEqual(["memory", "mock", "interview"]);
    expect(leave.roles).toEqual(["customer-facing-technical", "Solutions Engineer"]);
    expect(bank.questions[0]!.round).toBe("recruiter");

    expect(bank.keepSaying.map((p) => p.text)).toEqual(["Named the move to customer work early", "I like being the bridge"]);
    expect(bank.startMentioning[0]).toMatchObject({ text: "Onboarding results", times: 2 });
    expect(bank.workOn.find((p) => p.text === "Shorter answers")).toMatchObject({ times: 2, status: "improved" });
    expect(bank.workOn.map((p) => p.text)).toContain("Pause before the result");
    expect(bank.stories).toEqual([{ id: "S2", title: "The onboarding rebuild", questions: [leave.question] }]);
  });

  it("treats banks that differ only in build time as the same", () => {
    const input = { memories: [], reviews: [], voice: { phrases: [], deliveryFixes: [] }, stories: [] };
    expect(sameBank(buildInterviewBank(input, new Date(1)), buildInterviewBank(input, new Date(2)))).toBe(true);
    expect(sameBank(null, buildInterviewBank(input))).toBe(false);
  });
});

describe("interview bank on disk", () => {
  let workspace = "";
  afterEach(async () => { if (workspace) await rm(workspace, { recursive: true, force: true }); });

  it("builds from the workspace's files and does not rewrite an unchanged bank", async () => {
    workspace = await mkdtemp(join(tmpdir(), "jobsensei-bank-"));
    await mkdir(join(workspace, "debrief/interview-memory"), { recursive: true });
    await mkdir(join(workspace, "profile"), { recursive: true });
    await writeFile(join(workspace, "debrief/interview-memory/role-index.json"), JSON.stringify({ roles: [{ family: "customer-facing-technical", path: "debrief/interview-memory/customer-facing-technical.md" }] }));
    await writeFile(join(workspace, "debrief/interview-memory/customer-facing-technical.md"), MEMORY);
    await writeFile(join(workspace, "profile/interview_voice.md"), "## Phrases\n- I like being the bridge\n\n## Delivery fixes\n- Pause before the result\n");

    const first = await refreshInterviewBank(workspace, new Date("2026-12-01T00:00:00Z"));
    expect(first.questions).toHaveLength(4);
    expect(first.keepSaying.map((p) => p.text)).toEqual(["I like being the bridge"]);
    expect(await readInterviewBank(workspace)).toEqual(first);

    const file = join(workspace, INTERVIEW_BANK_PATH);
    const before = (await stat(file)).mtimeMs;
    const again = await refreshInterviewBank(workspace, new Date("2026-12-02T00:00:00Z"));
    expect(again.updatedAt).toBe(first.updatedAt);
    expect((await stat(file)).mtimeMs).toBe(before);
    expect(JSON.parse(await readFile(file, "utf8")).schemaVersion).toBe(1);
  });

  it("is empty, not an error, for a new workspace", async () => {
    workspace = await mkdtemp(join(tmpdir(), "jobsensei-bank-"));
    const bank = await refreshInterviewBank(workspace);
    expect(bank).toMatchObject({ questions: [], keepSaying: [], startMentioning: [], workOn: [], stories: [] });
  });
});

describe("General prep on the Mock Interview page (#358)", () => {
  const source = (name: string) => require("node:fs").readFileSync(join(__dirname, "..", "src", "renderer", name), "utf8") as string;
  it("is a tab beside Practice that draws the bank", () => {
    const mock = source("MockInterviewView.tsx");
    expect(mock).toMatch(/label: "Practice" }, { id: "general", label: "General prep" }/);
    expect(mock).toContain("<GeneralPrep");
    expect(source("GeneralPrep.tsx")).toContain("window.sensei.mock.bank()");
  });
  it("leaves What you've learned without the sections General prep owns", () => {
    const home = source("InterviewsHome.tsx");
    for (const title of ["Questions asked most", "Delivery fixes", "Stories used most in prep"]) expect(home).not.toContain(`title="${title}"`);
  });
});

describe("mock interviews without a company (#359)", () => {
  let workspace = "";
  afterEach(async () => { if (workspace) await rm(workspace, { recursive: true, force: true }); });
  const seed = async () => {
    workspace = await mkdtemp(join(tmpdir(), "jobsensei-general-"));
    await mkdir(join(workspace, "debrief/interview-memory"), { recursive: true });
    await writeFile(join(workspace, "debrief/interview-memory/role-index.json"), JSON.stringify({ roles: [{ family: "customer success manager", path: "debrief/interview-memory/csm.md" }] }));
    await writeFile(join(workspace, "debrief/interview-memory/csm.md"), MEMORY);
  };

  it("briefs the interviewer with the role and the round's most-asked questions, and no company facts", async () => {
    await seed();
    const { buildGeneralMockBrief } = await import("../electron/interview-bank");
    const { buildSystemInstruction } = await import("../src/shared/mock-interview");
    const brief = await buildGeneralMockBrief(workspace, "01-recruiter-screen", "Customer success manager");
    expect(brief).toMatchObject({ company: null, title: "Customer success manager", roundLabel: "Recruiter screen", companyNotes: [], requiredItems: [], gaps: [], resume: null });
    expect(brief.questions[0]).toMatchObject({ question: "Why are you looking to leave your current role?", whyTheyAsk: "asked in 5 interviews" });
    expect(brief.questions.map((q) => q.question)).not.toContain("Tell me about a time you calmed an upset customer?");
    const instruction = buildSystemInstruction(brief, "");
    expect(instruction).toContain("Never invent one");
    expect(instruction).not.toContain("why they want to work at this company");
  });

  it("lists the four rounds with whether the bank has questions for each, and suggests roles once each", async () => {
    await seed();
    const { generalMockRounds, generalMockRoles } = await import("../electron/interview-bank");
    expect((await generalMockRounds(workspace)).map((round) => [round.id, round.prepared])).toEqual([["01-recruiter-screen", true], ["02-hiring-manager", true], ["03-practical-evaluation", false], ["04-final-panel", false]]);
    expect(await generalMockRoles(workspace)).toEqual(["Customer success manager"]);
  });
});
