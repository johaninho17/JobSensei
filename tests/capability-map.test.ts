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
