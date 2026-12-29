// Capability map (#352): fictional candidates only (Alex Morgan, Northstar Labs; a finance analyst for field coverage).
import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildCapabilityMap, closestEvidence, saveCapabilityMap, CAPABILITY_MAP_FILE } from "../electron/capability-map";
import { capabilitiesIn } from "../src/shared/capabilities";

const row = (evidenceId: string, claim: string, extra: Partial<{ employer: string | null; recencyBand: "current" | "recent" | "foundation" | "unknown"; endYear: number; eligibility: "eligible" | "corroboration_only" | "blocked" }> = {}) => ({
  evidenceId, claim, scope: "", project: "Northstar Labs", employer: "Northstar Labs", recencyBand: "current" as const, endYear: 2026, eligibility: "eligible" as const, ...extra,
});

const engineer = [
  row("context:a:eval-task", "Wrote a containerized evaluation task for AI coding agents, with a grader and a rubric"),
  row("context:a:sdk-tests", "Wrote pytest suites for a Python SDK and ran them in CI"),
  row("context:a:onboarding", "Led onboarding for enterprise customers, from kickoff to go-live"),
  row("context:a:dashboards", "Built Looker dashboards that tracked delivery for account teams"),
  row("context:a:old-java", "Built a Java desktop tool in college", { employer: null, recencyBand: "foundation", endYear: 2019 }),
];
const analyst = [
  row("context:f:forecast", "Owned the quarterly revenue forecast and budget variance reviews", { project: "Acme Retail" } as never),
  row("context:f:close", "Ran month-end close and account reconciliations"),
];

describe("capabilities", () => {
  it("names the work in a line, across fields", () => {
    expect(capabilitiesIn("Experience building evals for LLMs")).toEqual(expect.arrayContaining(["ai-evals", "ai-llm"]));
    expect(capabilitiesIn("Own FP&A forecasting and budgets")).toContain("finance-forecasting");
    expect(capabilitiesIn("Month-end close and reconciliations")).toContain("accounting");
  });
});

describe("capability map", () => {
  it("lists each capability's rows strongest first, with a level and last year", () => {
    const map = buildCapabilityMap(engineer);
    const evals = map.capabilities.find((entry) => entry.id === "ai-evals")!;
    expect(evals.evidenceIds).toEqual(["context:a:eval-task"]);
    expect(evals).toMatchObject({ level: "production", lastYear: 2026 });
    const software = map.capabilities.find((entry) => entry.id === "software-engineering")!;
    expect(software.evidenceIds.at(-1)).toBe("context:a:old-java");
    expect(map.capabilities.some((entry) => entry.id === "accounting")).toBe(false);
  });

  // #428: degrees and version control match a capability, a row about the work beats a broad story, and a row's scope
  // note never tags it.
  it("routes degree and version-control requirements, and prefers a specific row over a broad story", () => {
    const rows = [
      row("context:s:broad-story", "Ran discovery with enterprise partners, wrote integration guides, explained the platform to non-technical buyers, and built dashboards for the demo"),
      row("context:s:looker", "Built Looker dashboards and data models for account teams"),
      row("context:s:git", "Worked in GitLab with branches and merge requests for review"),
      row("context:s:degree", "Bachelor of Science in Computer Science", { employer: null, recencyBand: "foundation", endYear: 2020 }),
      { ...row("context:s:language", "Lists English and Spanish as native languages"), scope: "Language self-report." },
    ];
    expect(closestEvidence("B.S. or M.S. in Computer Science or another quantitative field", rows)[0]).toBe("context:s:degree");
    expect(closestEvidence("2+ years working with version control such as GitHub or GitLab", rows)[0]).toBe("context:s:git");
    expect(closestEvidence("Build dashboards in Tableau for leadership", rows)[0]).toBe("context:s:looker");
    expect(closestEvidence("Build dashboards in Tableau for leadership", rows)).not.toContain("context:s:language");
  });

  // #572: an accountant's month-end close was matched to invoices and tax forms, because the record said "closed the books".
  it("matches a close requirement to the row that closed the books, whatever words it uses", () => {
    const rows = [
      row("context:m:invoices", "Processed vendor invoices and weekly payment runs"),
      row("context:m:forms", "Prepared tax forms for contractors at year end"),
      row("context:m:close", "Closed the books each month within five business days"),
    ];
    expect(closestEvidence("Month-end close", rows)[0]).toBe("context:m:close");
    expect(capabilitiesIn("Closed deals with new customers")).not.toContain("accounting");
  });

  it("finds the closest rows by capability when the words differ", () => {
    // "evals" never appears in the row; the row says "evaluation task".
    expect(closestEvidence("Experience building evals for AI/LLM systems", engineer)[0]).toBe("context:a:eval-task");
    expect(closestEvidence("Own budgeting and forecasting for the business unit", analyst)[0]).toBe("context:f:forecast");
    expect(closestEvidence("Experience with Kubernetes operators", engineer).length).toBeLessThanOrEqual(3);
  });

  it("is saved with a rows hash and rewritten only when the rows change", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "capability-map-"));
    await saveCapabilityMap(workspace, engineer);
    const path = join(workspace, CAPABILITY_MAP_FILE);
    const first = JSON.parse(await readFile(path, "utf8"));
    expect(first.rowsHash).toMatch(/^[0-9a-f]{16}$/);
    const before = (await stat(path)).mtimeMs;
    await new Promise((done) => setTimeout(done, 15));
    await saveCapabilityMap(workspace, engineer);
    expect((await stat(path)).mtimeMs).toBe(before);
    await saveCapabilityMap(workspace, [...engineer, analyst[0]!]);
    expect(JSON.parse(await readFile(path, "utf8")).rowsHash).not.toBe(first.rowsHash);
  });
});

describe("Job Search's light rating reads the capability map (#354)", () => {
  it("picks each requirement's closest rows with the draft's function, from the saved map's rows", async () => {
    const { lightRatingEvidence, buildRatingPrompt } = await import("../electron/job-search");
    const { readCapabilityMap } = await import("../electron/capability-map");
    const workspace = await mkdtemp(join(tmpdir(), "capability-map-"));
    await saveCapabilityMap(workspace, engineer);
    const map = await readCapabilityMap(workspace);
    const requirements = ["Experience building evals for AI/LLM systems", "Run customer onboarding end to end"];
    const picked = lightRatingEvidence(requirements, map);
    // The same rows a draft routes for these requirements (evidence-snapshot.ts calls closestEvidence on the same rows).
    expect(picked.map((rows) => rows.map((row) => row.evidenceId))).toEqual(requirements.map((text) => closestEvidence(text, engineer, 2)));
    expect(picked[0]![0]!.evidenceId).toBe("context:a:eval-task");
    const prompt = buildRatingPrompt("Roles: Support Engineer", [{ id: "find-abc1", title: "Solutions Engineer", company: "Northstar Labs", level: null, requirements, closest: picked }]);
    expect(prompt).toContain("Your closest evidence for these requirements:");
    expect(prompt).toContain("context:a:eval-task: Wrote a containerized evaluation task");
    // The evidence sits after the posting's fence: it is the candidate's, not the posting's.
    expect(prompt.indexOf("Your closest evidence")).toBeGreaterThan(prompt.lastIndexOf("</posting>"));
  });

  it("rates from the card alone before any draft has saved a map", async () => {
    const { lightRatingEvidence } = await import("../electron/job-search");
    expect(lightRatingEvidence(["Anything"], null)).toEqual([[]]);
  });

  it("rewrites a map saved before it kept its rows", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "capability-map-"));
    const map = buildCapabilityMap(engineer);
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(join(workspace, ".sensei"), { recursive: true });
    await writeFile(join(workspace, CAPABILITY_MAP_FILE), JSON.stringify({ ...map, rows: undefined }));
    await saveCapabilityMap(workspace, engineer);
    expect(JSON.parse(await readFile(join(workspace, CAPABILITY_MAP_FILE), "utf8")).rows).toHaveLength(engineer.length);
  });
});
