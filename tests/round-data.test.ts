// #307 (ledger U140): the round page draws prep, research, and questions from Agy's JSON; a file the user edited by
// hand keeps showing their Markdown; Research is a tab beside Prep; the always-on-top Live window is gone.
// Fictional candidate only.
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { interviewDocData, renderInterviewDoc } from "../electron/interviews/interview-render";
import { type PrepInput, type ResearchInput } from "../src/shared/interview-docs";
import { questionBankSchema } from "../src/shared/question-bank";
import { cardsFromBank } from "../src/renderer/interview-cards";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

const JOB = "northstar-support-analyst";
const ROUND = "01-recruiter-screen";

const PREP: PrepInput = {
  schemaVersion: 1,
  keyPoints: [
    { text: "Kept customer imports running across two data platforms", ids: ["S1"] },
    { text: "Wrote the runbooks support still uses", ids: ["S2"] },
    { text: "Explains data problems to non-technical customers", ids: [] },
  ],
  beforeYouStart: ["Answer first, then context"],
  learnBeforeInterview: ["Northstar Labs sells analytics software to retailers"],
  sections: [
    { heading: "45-second career story", points: ["started in data support", "moved to customer work"] },
    { heading: "Logistics", tables: [{ columns: ["Item", "Answer"], rows: [["Start date", "two weeks"]] }] },
  ],
  storyMap: [{ question: "a customer problem you fixed", story: "S1" }],
};

const RESEARCH: ResearchInput = {
  schemaVersion: 1,
  roleDecoded: [{ text: "Answers integration questions from retail customers", source: "original_jd.md" }],
  requirementMatch: [
    { requirement: "SQL", fit: "met", evidence: "S1", cue: "daily queries on import data" },
    { requirement: "Kubernetes", fit: "gap", cue: "Docker daily, Kubernetes next" },
  ],
  wordsToKnow: [{ term: "ETL", definition: "moving data from one system to another", link: "https://example.com/docs/etl" }],
  pay: "Not posted",
  whatTheySell: [{ text: "Analytics software for retailers", source: "https://example.com/product", accessed: "2026-11-19" }],
  recentNews: [{ date: "2026-10-01", text: "Opened a second office", source: "https://example.com/news/office", accessed: "2026-11-19" }],
  competitors: "Two larger analytics vendors",
  interviewProcess: [{ text: "Probably a recruiter call first", inferred: true }],
};

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "sensei-docs-"));
  temps.push(root);
  const write = async (path: string, content: string) => { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), content); };
  await write(`jobs/${JOB}/.sensei/job.json`, JSON.stringify({ company: "Northstar Labs", title: "Support Analyst" }));
  await write(`jobs/${JOB}/original_jd.md`, "# Support Analyst\n\n## Requirements\n- SQL.\n- Experience with Kubernetes.\n");
  return { root, write };
}


const BANK = questionBankSchema.parse({
  schemaVersion: 1,
  primary: [{ question: "Tell me about a hard customer problem", whyTheyAsk: "Judgment", say: ["what broke", "what you did"], proof: { text: "Import fix", ids: ["S1"] }, followUp: { question: "What would you change", cue: "earlier alerts" }, landOn: "Customers kept working" }],
  gaps: [{ question: "Kubernetes experience", gap: "No production Kubernetes", closestExperience: { text: "Docker daily", ids: [] }, rampPlan: "Course, then a side project", landOn: "Ready to learn" }],
  questionsToAsk: ["What does a good first month look like"],
});

async function rendered() {
  const ws = await workspace();
  await ws.write(`jobs/${JOB}/interviews/${ROUND}/prep.json`, JSON.stringify(PREP));
  await ws.write(`jobs/${JOB}/interviews/company_research.json`, JSON.stringify(RESEARCH));
  await renderInterviewDoc(ws.root, JOB, ROUND, "prep", "Recruiter screen");
  await renderInterviewDoc(ws.root, JOB, ROUND, "research", "Northstar Labs");
  return ws;
}

describe("round page draws data (#307)", () => {
  it("returns prep and research as data when their Markdown is the app's own", async () => {
    const { root } = await rendered();
    const data = await interviewDocData(root, JOB, ROUND);
    expect(data.prep?.keyPoints).toHaveLength(3);
    expect(data.research?.requirementMatch.map((row) => row.fit)).toEqual(["met", "gap"]);
    expect(data.bank).toBeNull();
  });

  it("a file edited by hand comes back null, so the page keeps the user's Markdown", async () => {
    const { root } = await rendered();
    await writeFile(join(root, "jobs", JOB, "interviews", ROUND, "prep.md"), "# My own prep\n");
    const data = await interviewDocData(root, JOB, ROUND);
    expect(data.prep).toBeNull();
    expect(data.research).not.toBeNull();
  });

  it("cards from the question bank JSON carry the same fields as the Markdown cards", () => {
    const cards = cardsFromBank(BANK);
    expect(cards.map((card) => card.kind)).toEqual(["question", "gap", "ask"]);
    expect(cards[0]).toMatchObject({ question: "Tell me about a hard customer problem?", cues: ["what broke", "what you did"], example: "Import fix (S1)", followUp: "What would you change? → earlier alerts" });
    expect(cards[1]).toMatchObject({ gap: "No production Kubernetes", closest: "Docker daily", ramp: "Course, then a side project" });
  });

  it("Research is a tab beside Prep, and the Live window is gone", () => {
    const view = readFileSync("src/renderer/InterviewView.tsx", "utf8");
    expect(view).toContain('{ id: "research" as const, label: "Research"');
    expect(view).not.toContain("Live window");
    expect(view).not.toContain("LiveWindow");
    expect(view).toContain("Start live mode");
    expect(readFileSync("electron/interviews/interview-ipc.ts", "utf8")).not.toMatch(/liveWindow|set-live-collapsed|alwaysOnTop/);
    expect(readFileSync("electron/preload.ts", "utf8")).not.toContain("setLiveCollapsed");
    expect(existsSync("src/renderer/InterviewDocs.tsx")).toBe(true);
  });

  it("the round page no longer reads research or prep sections by heading when data exists", () => {
    const view = readFileSync("src/renderer/InterviewView.tsx", "utf8");
    expect(view).toMatch(/data\.research \? .*<ResearchPanels/);
    expect(view).toContain("data.prep ? <PrepPanels");
    expect(view).toContain("data.bank ? cardsFromBank(data.bank)");
  });
});
