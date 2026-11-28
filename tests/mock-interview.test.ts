import { mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildMockBrief, listMocks, saveMock } from "../electron/mock-interview";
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
    expect(app).toContain('id="side-interviews-views"');
    expect(app).toContain("Mock Interview");
    expect(readFileSync("src/renderer/MockInterviewView.tsx", "utf8")).toContain("useEffect(() => () => call.current?.end(), [])");
  });
});
