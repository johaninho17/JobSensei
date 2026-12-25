import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { provenLinesFor } from "../electron/proven-lines";
import { companyResearchFor } from "../electron/interviews/interview-context";
import { likeInterviewed, searchLearning } from "../electron/job-search";
import { rankInbox } from "../src/shared/job-search";
import type { JobFolderSummary } from "../src/shared/schemas";

const NOW = new Date("2026-11-10T12:00:00Z");
const job = (id: string, patch: Partial<JobFolderSummary> = {}): JobFolderSummary => ({
  id, relativePath: `jobs/${id}`, name: id, title: "Solutions Engineer", company: "Northstar Labs", createdAt: "2026-10-01T10:00:00Z", modifiedAt: "2026-10-01T10:00:00Z",
  artifactCount: 3, applicationStage: null, rating: 3.6, ratingDecision: null, ratingConfidence: null, ratingHighlights: [], ratingGaps: [], mustHaves: [], requirementGaps: [],
  stretch: null, location: null, interviewRoundLabel: null, interviewRoundCount: 0, role: null, hasApplicationMaterials: true, tracker: null, health: null, gapTerms: [], ...patch,
}) as JobFolderSummary;
const tracker = (patch: Record<string, unknown>) => ({ schemaVersion: 1, status: "applied", appliedAt: "2026-10-01", nextFollowUpAt: null, notes: "", history: [], interviews: [], outcome: null, updatedAt: null, ...patch }) as never;

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "sensei-learning-"));
  await mkdir(join(root, ".sensei"), { recursive: true });
  return root;
}

describe("the candidate's bullet bank reaches drafts and interview prep (#404)", () => {
  it("offers saved bullets first, only when all their evidence is routed, and never twice", async () => {
    const root = await workspace();
    await mkdir(join(root, "profile"), { recursive: true });
    const bullet = (id: string, text: string, evidenceIds: string[]) => ({ id, employerName: "Northstar Labs", text, evidenceIds, metrics: [], tags: [], updatedAt: "2026-11-01" });
    await writeFile(join(root, "profile/bullet_bank.json"), JSON.stringify({ schemaVersion: 1, themes: [], updatedAt: "2026-11-01", bullets: [
      bullet("b1", "Guided enterprise customers through onboarding.", ["context:a:1"]),
      bullet("b2", "Ran a partner program.", ["context:z:9"]),
      bullet("b3", "A bullet with no evidence.", []),
    ] }));
    const lines = await provenLinesFor(root, new Set(["context:a:1"]), () => null);
    expect(lines).toEqual([{ text: "Guided enterprise customers through onboarding.", evidenceIds: ["context:a:1"], employer: "Northstar Labs", from: "bullet-bank", capabilities: expect.any(Array) }]);
  });

  it("tells the interview run to reuse proven lines (context behaviour: interview-check.test.ts)", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync(".agents/skills/jobsensei-interview-pipeline/SKILL.md", "utf8")).toMatch(/`provenLines` in the context file/);
  });
});

describe("learning from interviews", () => {
  it("offers lines from resumes that got interviews only when all their evidence is routed to the new job", async () => {
    const root = await workspace();
    await mkdir(join(root, "jobs/won/.sensei"), { recursive: true });
    await writeFile(join(root, "jobs/won/.sensei/tracker.json"), JSON.stringify({ interviews: [{ round: "recruiter" }] }));
    await writeFile(join(root, "jobs/won/.sensei/application_evidence.json"), JSON.stringify({ resume: { claimMappings: [
      { publicText: "Led onboarding for enterprise customers.", claimType: "candidate", evidenceIds: ["context:a:1"] },
      { publicText: "Built dashboards in Looker.", claimType: "framed", evidenceIds: ["context:a:2", "context:b:9"] },
      { publicText: "Unchanged base bullet.", claimType: "baseline", evidenceIds: [] },
    ] } }));
    const lines = await provenLinesFor(root, new Set(["context:a:1", "context:a:2"]), () => "Northstar Labs");
    expect(lines).toEqual([{ text: "Led onboarding for enterprise customers.", evidenceIds: ["context:a:1"], employer: "Northstar Labs", from: "won", capabilities: expect.any(Array) }]);
  });

  it("banks a job's lines once when it moves to Interviewing, and lists them on matching requirements (#355)", async () => {
    const { bankProvenLines, provenForRequirement, PROVEN_LINES_FILE } = await import("../electron/proven-lines");
    const { readFile } = await import("node:fs/promises");
    const root = await workspace();
    await mkdir(join(root, "jobs/screened/.sensei"), { recursive: true });
    await writeFile(join(root, "jobs/screened/.sensei/application_evidence.json"), JSON.stringify({ resume: { claimMappings: [
      { publicText: "Led onboarding for enterprise customers, from kickoff to go-live.", claimType: "candidate", evidenceIds: ["context:a:1"] },
      { publicText: "Owned the quarterly revenue forecast.", claimType: "framed", evidenceIds: ["context:a:3"] },
    ] } }));
    // Still applied: nothing is banked.
    await writeFile(join(root, "jobs/screened/.sensei/tracker.json"), JSON.stringify(tracker({ status: "applied" })));
    expect(await bankProvenLines(root, "screened")).toBe(0);
    await writeFile(join(root, "jobs/screened/.sensei/tracker.json"), JSON.stringify(tracker({ status: "interviewing" })));
    expect(await bankProvenLines(root, "screened")).toBe(2);
    expect(await bankProvenLines(root, "screened")).toBe(0);
    const saved = JSON.parse(await readFile(join(root, PROVEN_LINES_FILE), "utf8"));
    expect(saved.jobs).toEqual(["screened"]);
    expect(saved.lines[0].capabilities).toContain("implementation-onboarding");

    const lines = await provenLinesFor(root, new Set(["context:a:1", "context:a:3"]), () => "Northstar Labs");
    expect(provenForRequirement("Experience onboarding enterprise customers", lines)).toEqual(["Led onboarding for enterprise customers, from kickoff to go-live."]);
    expect(provenForRequirement("Own budgeting and forecasting", lines)).toEqual(["Owned the quarterly revenue forecast."]);
    expect(provenForRequirement("Weekend availability", lines)).toEqual([]);
  });

  it("the draft's context keeps proven lines instead of dropping them", async () => {
    const { applicationContextSchema } = await import("../src/shared/schemas");
    const shape = (applicationContextSchema.options[1] as unknown as { shape: Record<string, unknown> }).shape;
    expect(Object.keys(shape)).toContain("provenLines");
  });

  it("reuses recent company research from another job at the same company", async () => {
    const root = await workspace();
    for (const id of ["northstar-se", "northstar-pm"]) {
      await mkdir(join(root, `jobs/${id}/.sensei`), { recursive: true });
      await writeFile(join(root, `jobs/${id}/.sensei/job.json`), JSON.stringify({ company: "Northstar Labs, Inc." }));
    }
    await mkdir(join(root, "jobs/northstar-se/interviews"), { recursive: true });
    await writeFile(join(root, "jobs/northstar-se/interviews/company_research.md"), "# Research");
    expect(await companyResearchFor(root, "northstar-pm", "Northstar Labs", NOW)).toMatchObject({ path: null, reuseFrom: "jobs/northstar-se/interviews/company_research.md" });
    expect(await companyResearchFor(root, "northstar-pm", "Northstar Labs", new Date(Date.now() + 90 * 86_400_000))).toMatchObject({ reuseFrom: null });
    expect(await companyResearchFor(root, "northstar-se", "Northstar Labs", NOW)).toMatchObject({ path: "jobs/northstar-se/interviews/company_research.md" });
  });

  it("ranks matches like jobs that got interviews a little higher", () => {
    const learned = searchLearning([job("won", { title: "Technical Implementation Specialist", company: "Northstar Labs", tracker: tracker({ interviews: [{ round: "recruiter", date: "2026-11-01", note: "", source: "user" }] }) })]);
    expect(likeInterviewed("Implementation Specialist, Technical", learned)).toBe("Like your Northstar Labs interview");
    expect(likeInterviewed("Account Executive", learned)).toBeNull();
    const item = (id: string, score: number, like: string | null) => ({ id, fit: { score, why: "", covered: 0, total: 0, gaps: [], blockers: [], flags: [] }, agyFit: null, likeInterviewed: like, foundAt: NOW.toISOString(), postedAt: null }) as never;
    expect(rankInbox([item("plain", 3.8, null), item("like", 3.6, "Like your interview")]).map((entry: { id: string }) => entry.id)).toEqual(["like", "plain"]);
  });
});
