// #801: what each Behavior setting is said to change is what the code does with it.
import { describe, expect, it } from "vitest";
import { calculateFitScore, gateStatusFor } from "../electron/fit-scoring";
import { framingIssues } from "../electron/application-validation";
import { DEFAULT_AGY_BEHAVIOR, FRAMING_STOPS, type AgyBehavior } from "../src/shared/agy-behavior";
import { BEHAVIOR_EFFECTS } from "../src/shared/behavior-effects";

const withFit = (fit: Partial<AgyBehavior["fit"]>): AgyBehavior => ({ ...DEFAULT_AGY_BEHAVIOR, fit: { ...DEFAULT_AGY_BEHAVIOR.fit, ...fit } });
const rows = [
  { requirement: "Customer onboarding", category: "core", classification: "strong_transferable", weight: 100, evidence: "", reason: "" },
] as never;

describe("what a Behavior setting changes in a draft", () => {
  it("more credit gives a higher score, and the bar moves only which side a job is on", () => {
    const score = (behavior: AgyBehavior) => calculateFitScore(rows, behavior.fit).score;
    expect(score(withFit({ strong: 0.9 }))).toBeGreaterThan(score(withFit({ strong: 0.5 })));
    expect(BEHAVIOR_EFFECTS["fit-credit"](DEFAULT_AGY_BEHAVIOR).changes).toContain("more credit, higher score");
    expect(score(withFit({ gate: 5 }))).toBe(score(withFit({ gate: 1 })));
    const result = calculateFitScore(rows, withFit({ strong: 0.5 }).fit);
    expect(gateStatusFor(result, 1)).not.toBe(gateStatusFor(result, 5));
    expect(BEHAVIOR_EFFECTS["fit-gate"](DEFAULT_AGY_BEHAVIOR).leaves).toBe("The fit score");
  });

  it("each wording stop says its own thing, and only the last one lists lines past the files", () => {
    const said = FRAMING_STOPS.map((framing) => BEHAVIOR_EFFECTS.framing({ ...DEFAULT_AGY_BEHAVIOR, framing }).changes);
    expect(new Set(said).size).toBe(FRAMING_STOPS.length);
    const past = [{ artifact: "resume", text: "Led the clinic", level: 3, reason: "No row" }] as never;
    expect(framingIssues(past, "beyond").map((issue) => issue.code)).toEqual(["LINES_BEYOND_EVIDENCE"]);
    expect(said.filter((line) => line.includes("listed for you"))).toEqual([said.at(-1)]);
  });

  it("says how many bullets at most, and none at zero", () => {
    const lines = (linesReworked: number) => BEHAVIOR_EFFECTS["lines-reworked"]({ ...DEFAULT_AGY_BEHAVIOR, linesReworked });
    expect(lines(1).changes).toBe("At most 1 bullet is reworded for the job");
    expect(lines(4).changes).toBe("At most 4 bullets are reworded for the job");
    expect(lines(0)).toEqual({ changes: "Only the skills lines are tailored", leaves: "Every bullet" });
  });
});
