import { describe, expect, it } from "vitest";
import { askedOnce, type EvaluationView } from "../src/shared/evaluation";

const rated = (requirement: string) => ({ requirement, category: "core", weight: 10, classification: "direct", hasEvidence: true }) as unknown as EvaluationView["requirements"][number];
const must = (requirement: string, status: string, note = "") => ({ requirement, status, note }) as unknown as EvaluationView["mustHaves"][number];

describe("the Evaluation page names each asked thing once (#829)", () => {
  it("joins a must-have to its rated row, whatever its last point or bold marks", () => {
    const { rated: rows, unrated } = askedOnce({ requirements: [rated("Lead a ward team."), rated("Plan the shifts.")], mustHaves: [must("**Lead a ward team**", "learnable", "Two years asked")] });
    expect(rows.map((row) => row.must?.note ?? null)).toEqual(["Two years asked", null]);
    expect(unrated).toEqual([]);
  });
  it("keeps a must-have that nothing rated", () => {
    const { unrated } = askedOnce({ requirements: [rated("Plan the shifts.")], mustHaves: [must("A nursing license", "blocker")] });
    expect(unrated.map((row) => row.requirement)).toEqual(["A nursing license"]);
  });
});
