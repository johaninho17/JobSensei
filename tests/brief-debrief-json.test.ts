// #308 (ledger U140): the last free-Markdown interview outputs become data. A round's debrief is
// `debrief_analysis.json`, checked and registered by `interview:check --debrief`; the challenge's facts live in
// `practice_labs.json` and there is no separate brief. Fictional candidate only.
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkDebrief } from "../electron/interviews/interview-check";
import { interviewDocData } from "../electron/interviews/interview-render";
import { workspaceFile } from "../electron/workspace";
import { debriefAnalysisSchema, renderDebrief, type DebriefAnalysisInput } from "../src/shared/interview-docs";
import { challengePracticeSchema } from "../src/shared/schemas";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

const JOB = "northstar-support-analyst";
const ROUND = "01-recruiter-screen";
const RECORDING = "debrief/northstar-recruiter.md";

const DEBRIEF: DebriefAnalysisInput = {
  schemaVersion: 1,
  sources: [RECORDING],
  questionsAsked: [
    { question: "Walk me through your background", inPrep: true },
    { question: "How would you explain a failed data import to a store manager?", followUps: ["What if they push back?"], inPrep: false },
  ],
  interviewerSignals: ["Said the team wants someone who writes runbooks"],
  nextSteps: null,
  reportedRounds: [{ label: "Hiring manager", interviewer: null, format: "video" }, { label: "Meet the team", interviewer: null, format: null }],
  nextRoundChanges: ["Open with the import story"],
};

async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "sensei-debrief-"));
  temps.push(root);
  await mkdir(join(root, "jobs", JOB, "interviews", ROUND), { recursive: true });
  await mkdir(join(root, "jobs", JOB, ".sensei"), { recursive: true });
  await writeFile(join(root, "jobs", JOB, ".sensei", "job.json"), JSON.stringify({ company: "Northstar Labs" }));
  const recording = workspaceFile(root, RECORDING);
  await mkdir(dirname(recording), { recursive: true });
  await writeFile(recording, "Interviewer: Walk me through your background.\nAlex: I started in data support.");
  return root;
}
const write = (root: string, value: unknown) => writeFile(join(root, "jobs", JOB, "interviews", ROUND, "debrief_analysis.json"), JSON.stringify(value));

describe("debrief analysis as data", () => {
  it("rejects filler where a line is unknown", () => {
    expect(debriefAnalysisSchema.safeParse({ ...DEBRIEF, nextSteps: "TBD" }).success).toBe(false);
    expect(debriefAnalysisSchema.safeParse({ ...DEBRIEF, nextSteps: "N/A" }).success).toBe(false);
    expect(debriefAnalysisSchema.safeParse(DEBRIEF).success).toBe(true);
  });

  it("writes the Markdown from the JSON with what the prep missed", () => {
    const markdown = renderDebrief(debriefAnalysisSchema.parse(DEBRIEF), "Recruiter screen");
    expect(markdown).toContain("store manager? (not in prep)");
    expect(markdown).toContain("  - What if they push back?");
    expect(markdown).not.toContain("null");
  });

  it("interview:check --debrief registers the round as debriefed with its recording and reported rounds", async () => {
    const root = await workspace();
    await write(root, DEBRIEF);
    const report = await checkDebrief(root, JOB, ROUND);
    expect(report.status).toBe("passed");
    const interview = JSON.parse(await readFile(join(root, "jobs", JOB, "interviews", "interview.json"), "utf8"));
    const round = interview.rounds.find((candidate: { id: string }) => candidate.id === ROUND);
    expect(round.status).toBe("debriefed");
    expect(round.debriefSourcePaths).toEqual([RECORDING]);
    expect(round.artifactPaths.debriefAnalysis).toBe(`jobs/${JOB}/interviews/${ROUND}/debrief_analysis.md`);
    expect(interview.knownProcess).toEqual([
      { stage: "hiring_manager", label: "Hiring manager", interviewer: null, format: "video", sourceType: "reported_by_interviewer" },
      { stage: "unknown", label: "Meet the team", interviewer: null, format: null, sourceType: "reported_by_interviewer" },
    ]);
    // Run twice: reported rounds aren't added again.
    await checkDebrief(root, JOB, ROUND);
    expect(JSON.parse(await readFile(join(root, "jobs", JOB, "interviews", "interview.json"), "utf8")).knownProcess).toHaveLength(2);
    // The round page gets the data.
    expect((await interviewDocData(root, JOB, ROUND)).debrief?.questionsAsked).toHaveLength(2);
  });

  it("fails a missing recording or a missing file, and registers nothing", async () => {
    const root = await workspace();
    expect((await checkDebrief(root, JOB, ROUND)).issues.map((issue) => issue.code)).toEqual(["DEBRIEF_MISSING"]);
    await write(root, { ...DEBRIEF, sources: ["debrief/not-there.md"] });
    expect((await checkDebrief(root, JOB, ROUND)).issues.map((issue) => issue.code)).toEqual(["DEBRIEF_SOURCE_MISSING"]);
    await expect(readFile(join(root, "jobs", JOB, "interviews", "interview.json"), "utf8")).rejects.toThrow();
  });
});

describe("challenge practice holds the assessment facts", () => {
  it("unknown facts stay empty", () => {
    const practice = challengePracticeSchema.parse({
      schemaVersion: 1, jobId: JOB, company: "Northstar Labs", role: "Support Analyst", title: "Practice", assessmentMode: "unknown",
      sourceBasis: "job_derived", realPromptSupplied: false,
      exercises: [{ id: "lab-1", type: "verbal", title: "Explain an import failure", difficulty: "practical", timeboxMinutes: 10, jobRelevance: "JD", prompt: "Explain it", requirements: ["clear"], hints: ["start simple"], solution: "s", explanation: "e", commonMistakes: ["jargon"], followUpProbes: ["why"], evaluationCriteria: ["clarity"], scoringRubric: [{ criterion: "clarity", points: 5, strongPerformance: "clear" }] }],
    });
    expect(practice).toMatchObject({ timeboxMinutes: null, allowedTools: [], constraints: [], unknowns: [] });
  });
});

describe("Agy's instructions", () => {
  const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
  it("the challenge writes only practice_labs.json", () => {
    for (const path of [".agents/skills/jobsensei-technical-challenge/SKILL.md", ".agents/workflows/jobsensei-challenge.md"]) {
      expect(read(path)).not.toMatch(/challenge_brief\.md|challenge\.json/);
    }
  });
  it("debrief mode writes JSON and runs the debrief check", () => {
    const text = read(".agents/skills/jobsensei-interview-pipeline/references/debrief.md");
    expect(text).toContain("debrief_analysis.json");
    expect(text).toContain("interview:check <job-id> <round-id> --debrief");
    expect(text).not.toContain("debrief_analysis.md");
  });
});
