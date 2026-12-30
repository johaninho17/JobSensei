// Agy's keyword list goes through a whole finalize (#574, decision R15). Fictional candidate (Alex Morgan).
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { workspace } from "./fixtures/sample-workspace";
import { createEvidenceSnapshot } from "../electron/evidence-snapshot";
import { finalizeApplication, finalizeOutput, leftOutKeywords } from "../electron/application-finalize";
import { postingKeywordSchema } from "../src/shared/schemas";

const evaluation = { requirements: [{ id: "req:1", category: "core", classification: "direct", evidenceId: null, blocker: false }, { id: "req:2", category: "technical", classification: "gap", evidenceId: null, blocker: false }], topStrength: null, mainGap: null, recommendation: null };

async function finalize(extra: Record<string, unknown>, skills = "TypeScript", again = false) {
  const root = await workspace();
  await createEvidenceSnapshot(root, "sample-role");
  const state = join(root, "jobs", "sample-role", ".sensei");
  await writeFile(join(state, "application_bundle.json"), JSON.stringify({
    schemaVersion: 1, ...extra, evaluation,
    resume: { skillsLines: [{ text: `**Engineering:** ${skills}`, evidenceIds: [] }], employers: [{ name: "Northstar Labs", bullets: Array.from({ length: 10 }, (_, index) => ({ text: `Configured and tested workflow ${index + 1}.`, evidenceIds: ["context:work:api"] })) }] },
    coverLetter: { date: "November 10, 2026", recipientLines: ["Hiring Manager", "Sample"], salutation: "Dear Hiring Manager,", bodyParagraphs: [{ sentences: [{ text: "I configured and tested API integrations for customer workflows.", evidenceIds: ["context:work:api"] }, { text: "I wrote the setup guides customers used for those integrations.", evidenceIds: ["context:work:docs"] }] }, { sentences: [{ text: "Thank you for your consideration.", evidenceIds: [] }] }], closing: "Sincerely," },
  }));
  if (again) await expect(finalizeApplication(root, "sample-role")).rejects.toThrow(/^Fix the draft and run finalize once more:.*API integration/);
  const report = await finalizeApplication(root, "sample-role", again);
  const evidence = JSON.parse(await readFile(join(state, "application_evidence.json"), "utf8"));
  const posting = await readFile(join(root, "jobs", "sample-role", "original_jd.txt"), "utf8");
  const page = await readFile(join(root, "jobs", "sample-role", "evaluation.md"), "utf8");
  return { report, evidence, posting, evaluation: page };
}

const backed = { keywords: [{ term: "API integration", status: "backed", evidenceIds: ["context:work:api"] }] };

describe("a resume that comes back as the base resume (#834)", () => {
  it("is sent back once with the backed keywords it leaves out, and the next draft is kept as it is", async () => {
    const { report } = await finalize(backed, "TypeScript", true);
    expect(report.status).toBe("passed");
    expect(report.issues.map((issue) => issue.code)).toContain("RESUME_KEYWORDS_MISSING");
  });

  it("asks only for backed keywords the resume doesn't say, and never when the skills were changed", () => {
    const snapshot = { canonicalResume: { originalSkillsLines: ["**Engineering:** TypeScript, SQL"] } } as never;
    const draft = (text: string, status: string) => ({ keywords: [{ term: "React", status, evidenceIds: ["a"], inEvidence: null }], resume: { skillsLines: [{ text, evidenceIds: [] }], employers: [] } }) as never;
    const base = "**Engineering:** TypeScript, SQL";
    expect(leftOutKeywords(draft(base, "backed"), snapshot, base)).toEqual(["React"]);
    expect(leftOutKeywords(draft(base, "not_backed"), snapshot, base)).toEqual([]);
    expect(leftOutKeywords(draft(base, "backed"), snapshot, `${base}\nBuilt screens in React.`)).toEqual([]);
    expect(leftOutKeywords(draft("**Engineering:** TypeScript, Node.js", "backed"), snapshot, base)).toEqual([]);
  });
});

describe("the keyword list in the bundle", () => {
  it.each([[{}], [{ keywords: null }], [{ keywords: [] }]])("a bundle without one (%j) finalizes, and the evaluation says so", async (extra) => {
    const { report, evidence, evaluation: page } = await finalize(extra);
    expect(page).toContain("Agy gave no list of the posting's keywords");
    expect(report.status).toBe("passed");
    expect(evidence.keywords).toEqual([]);
    expect(report.issues.map((issue) => issue.code)).not.toContain("RESUME_KEYWORDS_MISSING");
  });

  it("a backed keyword the resume leaves out is suggested, and one the posting doesn't say is dropped", async () => {
    const { report, evidence, posting } = await finalize({ keywords: [
      { term: "API integration", status: "backed", evidenceIds: ["context:work:api"] },
      { term: "forklift", status: "backed", evidenceIds: ["context:work:api"] },
    ] });
    expect(posting).toMatch(/API integration/i);
    expect(evidence.keywords.map((keyword: { term: string }) => keyword.term)).toEqual(["API integration"]);
    expect(evidence.warnings.join(" ")).toContain("forklift");
    expect(report.issues.find((issue) => issue.code === "RESUME_KEYWORDS_MISSING")).toMatchObject({ severity: "warning", message: expect.stringContaining("API integration") });
    expect(report.status).toBe("passed");
  });

  it("a broken entry is reported in the evaluation and the rest of the list still counts", async () => {
    const { evaluation: page, evidence, report } = await finalize({ keywords: [{ term: "customer workflow", status: "maybe" }, { term: "API integration", status: "backed", evidenceIds: ["context:work:api"], inEvidence: null }] }, "TypeScript, EHR");
    expect(evidence.keywords).toHaveLength(1);
    expect(report.keywordNotes).toHaveLength(2);
    expect(report.putBack).toEqual([]);
    expect(page).toContain("### The Posting's Keywords");
    expect(page).not.toContain("Put Back by the App");
    expect(page).toContain("keyword list had 1 entry the app couldn't read");
    expect(page).toMatch(/don't name, or Agy marked as not backed: EHR/);
  });

  it("the evaluation names the keywords that didn't count, and why", async () => {
    const { evaluation: page, evidence } = await finalize({ keywords: ["workflow experience", "customer workflow experience"].map((term) => ({ term, status: "backed", evidenceIds: ["context:work:api"], inEvidence: "customer" })) });
    expect(evidence.keywords).toEqual([]);
    expect(page).toContain("Asked for in the posting, but not counted as yours: workflow experience, customer workflow experience. The evidence Agy pointed to doesn't use those words. If one is true, add it to your career files in the posting's words.");
  });

  it("matches on the resume are named to Agy, each with the evidence, and not to the person (#515)", async () => {
    const quote = "Configured and tested API integrations for customer workflows.";
    const match = (term: string) => ({ term, status: "reworded", evidenceIds: ["context:work:api"], inEvidence: quote });
    const { evaluation: page, report } = await finalize({ keywords: [match("customer workflow experience"), match("workflow experience"), match("experience")] }, "TypeScript, Customer workflow experience, Workflow experience");
    expect(report.issues.map((issue) => issue.code)).not.toContain("RESUME_KEYWORD_REWORDED");
    const issues = report.paperwork.filter((issue) => issue.code === "RESUME_KEYWORD_REWORDED");
    const why = "Agy matched these skills to other words in your career files. If a line doesn't show the same thing, take that skill off the resume.";
    expect(issues.map((issue) => issue.message)).toEqual([why, why, why]);
    expect(issues[0]!.explanation!.sentence).toMatch(/^customer workflow experience: "Configured and tested API integrations for customer workflows\." Scope note: ".+"$/);
    expect(report.status).toBe("passed");
    expect(page).not.toContain(why);
    // What finalize prints names each one too.
    expect(JSON.parse(finalizeOutput(report, null)).warnings.filter((warning: { message: string }) => warning.message.includes("customer workflow experience: "))).toHaveLength(1);
  });

  // An entry in the wrong shape is dropped, so the example Agy copies must be right.
  it("the pipeline skill asks for the list and shows it in the shape the app reads", async () => {
    const skill = await readFile(".agents/skills/jobsensei-application-pipeline/SKILL.md", "utf8");
    expect(skill).toContain("list the posting's keywords in `keywords`, as the `Skills` line in `instructions` (owner) says");
    const example = JSON.parse(skill.match(/^  "keywords": (\[[\s\S]*?^  \]),$/m)?.[1] ?? "[]") as unknown[];
    expect(example.map((entry) => postingKeywordSchema.parse(entry).status)).toEqual(["backed", "adjacent", "not_backed"]);
  });
});
