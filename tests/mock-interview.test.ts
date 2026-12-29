import { mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildMockBrief, deleteMock, listMocks, mockPrep, mockRounds, saveMock } from "../electron/mock-interview";
import { buildSystemInstruction, mockFileBase, mockRoleFor, renderMockMarkdown, type MockSession } from "../src/shared/mock-interview";

// #257: the interviewer's brief and the saved sessions (fictional candidate only).
async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "sensei-mock-"));
  const job = join(root, "jobs", "northwind-se");
  await mkdir(join(job, ".sensei"), { recursive: true });
  await mkdir(join(job, "interviews", "02-hiring-manager"), { recursive: true });
  await writeFile(join(job, ".sensei", "job.json"), JSON.stringify({ id: "northwind-se", company: "Northwind", title: "Solutions Engineer" }));
  await writeFile(join(job, "original_jd.md"), "# Solutions Engineer\n\n**Company:** Northwind\n\n## Requirements\n- 3+ years in customer-facing technical roles\n- SQL\n\n## Responsibilities\n- Run technical discovery with customers\n");
  await writeFile(join(job, "Alex_Morgan_Northwind_Resume.md"), "# Alex Morgan\n\n- Ran onboarding for enterprise customers.\n");
  await writeFile(join(job, "interviews", "02-hiring-manager", "question_bank.json"), JSON.stringify({
    schemaVersion: 1,
    primary: [{ question: "Walk me through a hard integration you fixed", whyTheyAsk: "They need someone who can debug with customers", say: ["SECRET-PREP-POINT"], proof: { text: "SECRET-PROOF", ids: [] }, followUp: { question: "What would you do differently?", cue: "SECRET-CUE" }, landOn: "SECRET-LANDING" }],
    gaps: [], questionsToAsk: [],
  }));
  await writeFile(join(job, "interviews", "interview.json"), JSON.stringify({ schemaVersion: 2, rounds: [{ id: "02-hiring-manager", stage: "hiring_manager", label: "Hiring manager", status: "prepared" }] }));
  return root;
}

const session = (patch: Partial<MockSession> = {}): MockSession => ({
  schemaVersion: 1, jobId: "northwind-se", company: "Northwind", title: "Solutions Engineer", roundId: "02-hiring-manager", roundLabel: "Hiring manager",
  model: "gemini-3.8-live", instructions: "", startedAt: "2026-11-28T15:00:00.000Z", endedAt: "2026-11-28T15:08:00.000Z", endedBy: "gemini", message: null,
  turns: [{ speaker: "interviewer", text: "Tell me about a hard integration.", startedAt: "2026-11-28T15:00:05.000Z", endedAt: "2026-11-28T15:00:08.000Z" }, { speaker: "candidate", text: "I traced a webhook signature mismatch.", startedAt: "2026-11-28T15:00:09.000Z", endedAt: "2026-11-28T15:00:30.000Z" }],
  ...patch,
});

describe("the interviewer's brief", () => {
  it("has the job, the questions, and the resume, but never the candidate's prepared answers", async () => {
    const root = await workspace();
    const brief = await buildMockBrief(root, "northwind-se", "02-hiring-manager");
    expect(brief.company).toBe("Northwind");
    expect(brief.roundLabel).toBe("Hiring manager");
    expect(brief.questions).toEqual([{ question: "Walk me through a hard integration you fixed", whyTheyAsk: "They need someone who can debug with customers", followUp: "What would you do differently?" }]);
    expect(brief.resume).toContain("Ran onboarding");
    const instruction = buildSystemInstruction(brief, "Push me on SQL.");
    expect(instruction).not.toMatch(/SECRET/);
    expect(instruction).toContain("call end_interview");
    expect(instruction).toContain("5 to 8 questions");
    expect(instruction.trim().endsWith("Push me on SQL.")).toBe(true);
  });

  it("never writes the prep run's context files", async () => {
    const root = await workspace();
    await buildMockBrief(root, "northwind-se", "02-hiring-manager");
    expect(await stat(join(root, "jobs/northwind-se/interviews/.sensei/interview_context.json")).catch(() => null)).toBeNull();
  });

  it("gives each round its own interviewer, and unknown rounds a generic one", () => {
    expect(mockRoleFor("01-recruiter-screen").title).toBe("Recruiter");
    expect(mockRoleFor("03-practical-evaluation").title).toBe("Practical evaluator");
    expect(mockRoleFor("09-something").title).toBe("Interviewer");
  });
});

describe("saved mocks", () => {
  it("saves JSON and a transcript in the other mocks' shape to debrief/mocks, and lists them", async () => {
    const root = await workspace();
    expect(await saveMock(root, session())).toBe("mock-northwind-hiring-manager-2026-11-28.json");
    expect(await saveMock(root, session())).toBe("mock-northwind-hiring-manager-2026-11-28-2.json");
    const md = await readFile(join(root, "debrief/mocks/mock-northwind-hiring-manager-2026-11-28.md"), "utf8");
    expect(md).toContain("## Transcript");
    expect(md).toContain("**Interviewer:** Tell me about a hard integration.");
    expect(md).toContain("**Candidate (You):** I traced a webhook signature mismatch.");
    expect((await listMocks(root)).map((mock) => mock.file)).toHaveLength(2);
  });

  it("says how it ended, and names files by company, round, and date", () => {
    expect(renderMockMarkdown(session({ endedBy: "quota" }))).toContain("free-tier limit");
    expect(mockFileBase(null, "01-recruiter-screen", "2026-11-28T10:00:00Z")).toBe("mock-interview-recruiter-screen-2026-11-28");
  });

  it("the page is in the Interviews sidebar group and every ending saves", () => {
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    expect(app).toMatch(/<SideGroup id="interviews"[\s\S]{0,700}label: "Mock Interview"/);
    expect(app).toContain("Mock Interview");
    expect(readFileSync("src/renderer/MockInterviewView.tsx", "utf8")).toContain("useEffect(() => () => call.current?.end(), [])");
  });
});

describe("mock interview, after the first live test (#263)", () => {
  it("pushes on vague answers, reacts like a real interviewer, and doesn't close before the candidate is done asking", async () => {
    const root = await workspace();
    const instruction = buildSystemInstruction(await buildMockBrief(root, "northwind-se", "02-hiring-manager"), "");
    expect(instruction).toMatch(/Push on vague answers/);
    expect(instruction).toMatch(/say when an answer is a good one, or ask for more/);
    expect(instruction).toMatch(/ask if there's anything else\. Close only when they say they're done/);
    expect(instruction).not.toMatch(/praise-grade/);
  });

  it("offers every stage, marks which have a question bank, and uses the job's own prepared round", async () => {
    const root = await workspace();
    expect(await mockRounds(root, "northwind-se")).toEqual([
      { id: "01-recruiter-screen", label: "Recruiter screen", prepared: false },
      { id: "02-hiring-manager", label: "Hiring manager", prepared: true },
      { id: "03-practical-evaluation", label: "Practical evaluation", prepared: false },
      { id: "04-final-panel", label: "Final panel", prepared: false },
    ]);
  });

  it("reads the round's prep for the side panel and moves a mock with its review to the Trash", async () => {
    const root = await workspace();
    await writeFile(join(root, "jobs/northwind-se/interviews/company_research.md"), "# Research\n- Northwind sells support tools.");
    const prep = await mockPrep(root, "northwind-se", "02-hiring-manager");
    expect(prep.research).toContain("Northwind sells support tools");
    expect(prep.prep).toBeNull();
    const file = await saveMock(root, session());
    await writeFile(join(root, "debrief/mocks", file.replace(".json", "-review.json")), "{}");
    const trashed: string[] = [];
    await deleteMock(root, file, async (path) => { trashed.push(basename(path)); });
    expect(trashed).toEqual([file, file.replace(".json", ".md"), file.replace(".json", "-review.json")]);
    await expect(deleteMock(root, "../profile/candidate.json", async () => undefined)).rejects.toThrow(/Not a mock/);
  });

  it("lists only current interviews (interviewing, not archived), with live captions and a prep panel", () => {
    expect(readFileSync("src/renderer/App.tsx", "utf8")).toContain('jobs.filter((job) => effectiveStatus(job) === "interviewing" && !isArchived(job))');
    const view = readFileSync("src/renderer/MockInterviewView.tsx", "utf8");
    expect(view).toContain("onDraft: setDraft");
    expect(view).toContain("MockPrepPanel");
    expect(readFileSync("src/renderer/mock/live-call.ts", "utf8")).toContain("interimInputTranscription");
  });
});

describe("mock rounds by name (#279)", () => {
  it("a job's own round goes to the stage its name says, not its number", async () => {
    const root = await workspace();
    await writeFile(join(root, "jobs/northwind-se/interviews/interview.json"), JSON.stringify({ schemaVersion: 2, rounds: [{ id: "01-recruiter-screen", stage: "recruiter_screen", label: "Recruiter screen", status: "prepared" }, { id: "02-technical-challenge", stage: "practical_evaluation", label: "Technical challenge", status: "planned" }] }));
    expect((await mockRounds(root, "northwind-se")).map((round) => round.label)).toEqual(["Recruiter screen", "Hiring manager", "Technical challenge", "Final panel"]);
  });
});

describe("the mock page's job list (#279)", () => {
  it("picks a job once the list arrives, not only when the page opens", async () => {
    const { readFileSync } = await import("node:fs");
    const view = readFileSync("src/renderer/MockInterviewView.tsx", "utf8");
    expect(view).toContain('if (jobId === GENERAL_JOB_ID ? !pickedGeneral.current && jobs.length > 0 : !jobs.some((candidate) => candidate.id === jobId)) setJobId(fixed?.jobId ?? jobs[0]?.id ?? GENERAL_JOB_ID)');
  });
});
