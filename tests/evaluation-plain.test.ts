import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluationView, normalizeEvaluationScore, parseFitRequirements, parseMustHaves, plainRequirement } from "../electron/fit-scoring";
import { DEFAULT_FIT_SETTINGS } from "../electron/fit-scoring";
import { evaluationMarkdownFromAgy } from "../src/shared/evaluation";

// #329: the evaluation reads as plain text everywhere. IDs live in the tables' ID column; requirements keep the
// posting's full wording; the reading lines never show an ID or an evidence key.
const LONG = "Clear enough written communication to explain a root cause to a skeptical senior engineer and earn their trust over a long investigation";
const requirements = [
  { id: "req:1", text: LONG, kind: "required" as const },
  { id: "req:2", text: "Experience with REST APIs and webhooks", kind: "required" as const },
  { id: "req:3", text: "Own partner onboarding end to end", kind: "responsibility" as const },
];
const agy = evaluationMarkdownFromAgy({
  requirements: [
    { id: "req:1", category: "core", classification: "strong_transferable", evidenceId: "context:northstar:2023:root-cause", blocker: false },
    { id: "req:2", category: "technical", classification: "direct", evidenceId: "context:northstar:2022:webhooks", blocker: false },
    { id: "req:3", category: "scope", classification: "gap", evidenceId: null, blocker: false },
  ],
  mustHaves: [], topStrength: null, mainGap: null, recommendation: null,
});
const written = normalizeEvaluationScore(agy, undefined, [LONG, "Experience with REST APIs and webhooks"], requirements);
const reading = written.split("\n").filter((line) => !line.trim().startsWith("|")).join("\n");

describe("evaluation reads as plain text (#329)", () => {
  it("keeps IDs in the ID column and still scores by them", () => {
    expect(written).toMatch(/\| ID \| Requirement \| Category/);
    expect(written).toMatch(/\| req:1 \| Clear enough/);
    expect(parseFitRequirements(written)!.map((row) => row.classification)).toEqual(["strong_transferable", "direct", "gap"]);
  });
  it("never cuts a requirement and shows no ID in reading lines", () => {
    expect(written).not.toMatch(/\.\.\.|…/);
    expect(parseMustHaves(written).map((row) => plainRequirement(row.requirement))).toContain(LONG);
    expect(reading).not.toMatch(/\b(?:req|must):\d+/);
    expect(reading).not.toMatch(/context:[a-z0-9-]+:/);
    expect(reading).toContain("Own partner onboarding end to end:** gap (no evidence on file).");
  });
  it("draws plain requirements on the job page, for old files too", () => {
    const old = written.replace(/\| req:(\d+) \| /g, "| req:$1 ").replace("| ID | Requirement |", "| Requirement |").replace("| --- | --- | --- | ---: |", "| --- | --- | ---: |");
    for (const markdown of [written, old]) {
      const view = evaluationView(markdown, DEFAULT_FIT_SETTINGS)!;
      expect(view.requirements.map((row) => row.requirement)).toEqual([LONG, "Experience with REST APIs and webhooks", "Own partner onboarding end to end"]);
    }
    expect(evaluationView(old, DEFAULT_FIT_SETTINGS)!.score).toBe(evaluationView(written, DEFAULT_FIT_SETTINGS)!.score);
  });
  it("is in the Application menu, the fit ring opens it, and the Jobs page opens it in the app", () => {
    const page = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    // Evaluation (#550, #823): the evaluation is the Score section of one page with the checks.
    expect(page).toContain('{ id: "checks", label: "Evaluation"');
    expect(page).toContain('<section id="job-fit" className="checks-fit" aria-label="Score">');
    expect(page).toMatch(/<button className="job-head-fit"[^\n]*openAppView\("evaluation"\)/);
    expect(readFileSync("src/renderer/App.tsx", "utf8")).not.toContain("selectFile(`jobs/${jobId}/evaluation.md`)");
  });
});
