// #553 (ledger U140): company research may leave `requirementMatch` empty only when the posting lists no required
// items. Then the research renders and says so; with required items an empty match still fails the check, and the
// round page learns why instead of showing nothing. Fictional candidate and company only.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { checkInterviewRound } from "../electron/interviews/interview-check";
import { interviewDocData } from "../electron/interviews/interview-render";
import { ResearchPanels } from "../src/renderer/InterviewDocs";
import { NO_REQUIREMENTS_LINE, renderResearch, researchPostingProblems, researchSchema, type ResearchInput } from "../src/shared/interview-docs";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

const JOB = "lumen-field-engineer";
const ROUND = "02-hiring-manager";

const RESEARCH: ResearchInput = {
  schemaVersion: 1,
  roleDecoded: [{ text: "Owns customer rollouts from first call to production", source: "original_jd.md" }],
  requirementMatch: [],
  pay: "Not posted",
};

/** A posting with duties and no requirements section, like a short startup post. */
const NO_REQUIREMENTS_POSTING = "# Field Engineer\n\n## What you'll do\n- Own customer rollouts from first call to production.\n- Build connectors for customer systems.\n";
const WITH_REQUIREMENTS_POSTING = "# Field Engineer\n\n## Requirements\n- Python.\n- Experience deploying to customer clouds.\n";

async function workspace(posting: string) {
  const root = await mkdtemp(join(tmpdir(), "sensei-research-"));
  temps.push(root);
  const write = async (path: string, content: string) => { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), content); };
  await write(`jobs/${JOB}/.sensei/job.json`, JSON.stringify({ company: "Lumen Robotics", title: "Field Engineer" }));
  await write(`jobs/${JOB}/original_jd.md`, posting);
  await write(`jobs/${JOB}/interviews/company_research.json`, JSON.stringify(RESEARCH));
  return root;
}

describe("research when the posting lists no requirements (#553)", () => {
  it("allows an empty match only without required items", () => {
    const research = researchSchema.parse(RESEARCH);
    expect(researchPostingProblems(research, [])).toEqual([]);
    expect(researchPostingProblems(research, ["Python"])).toHaveLength(1);
    expect(researchPostingProblems(researchSchema.parse({ ...RESEARCH, requirementMatch: [{ requirement: "Python", fit: "gap", cue: "learning it now" }] }), ["Python"])).toEqual([]);
  });

  it("renders a line instead of an empty table", () => {
    const markdown = renderResearch(researchSchema.parse(RESEARCH), "Lumen Robotics");
    expect(markdown).toContain(`## Requirement match\n\n${NO_REQUIREMENTS_LINE}\n`);
    expect(markdown).not.toContain("| Requirement | Fit |");
    const html = renderToStaticMarkup(createElement(ResearchPanels, { jobId: JOB, research: researchSchema.parse(RESEARCH) }));
    expect(html).toContain(NO_REQUIREMENTS_LINE);
    expect(html).not.toContain("eval-rows");
  });

  it("passes the check and renders the research when the posting has no required items", async () => {
    const root = await workspace(NO_REQUIREMENTS_POSTING);
    const report = await checkInterviewRound(root, JOB, ROUND);
    expect(report.issues.map((issue) => issue.code)).not.toContain("RESEARCH_JSON_INVALID");
    expect(await readFile(join(root, "jobs", JOB, "interviews", "company_research.md"), "utf8")).toContain(NO_REQUIREMENTS_LINE);
    const data = await interviewDocData(root, JOB, ROUND);
    expect(data.research?.requirementMatch).toEqual([]);
    expect(data.researchProblems).toEqual([]);
  });

  it("still fails an empty match when the posting lists required items, and tells the round page why", async () => {
    const root = await workspace(WITH_REQUIREMENTS_POSTING);
    const report = await checkInterviewRound(root, JOB, ROUND);
    const issue = report.issues.find((item) => item.code === "RESEARCH_JSON_INVALID");
    expect(issue?.severity).toBe("error");
    expect(issue?.message).toContain("2 required item(s)");
    await expect(readFile(join(root, "jobs", JOB, "interviews", "company_research.md"), "utf8")).rejects.toThrow();
    const data = await interviewDocData(root, JOB, ROUND);
    expect(data.research).toBeNull();
    expect(data.researchProblems.join(" ")).toContain("requirementMatch is empty");
  });
});
