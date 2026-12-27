import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LETTER_LIMITS, identityProblems, letterLengthProblem, type Words } from "../src/renderer/settings-check";
import { coverLetterLengthSchema } from "../src/shared/schemas";

describe("what Settings can't save (#785)", () => {
  const says = (letterMin: Words, letterMax: Words) => letterLengthProblem({ letterMin, letterMax });
  it("refuses the lengths the profile refuses, in a sentence and never as code", () => {
    for (const min of [LETTER_LIMITS.min[0] - 1, 80, 200, 300.5, 400, 800, 801]) for (const max of [99, 100, 200, 419, 420, 900, 901, 5000]) {
      expect(says(min, max) === null, `${min} to ${max}`).toBe(coverLetterLengthSchema.safeParse({ min, max }).success);
    }
    expect(says(400, 200)).toBe("Longest must be at least 20 words more than Shortest.");
    expect(says(200, 5000)).toBe("Longest is a whole number from 100 to 900.");
    expect(says("", 280)).toBe("Shortest is a whole number from 80 to 800.");
  });
  it("leaves the typed lengths as they are", () => {
    const settings = readFileSync("src/renderer/SettingsView.tsx", "utf8");
    expect(settings).toContain("length: { min: Number(draft.letterMin), max: Number(draft.letterMax) }");
    expect(settings).not.toMatch(/Number\(event\.target\.value\) \|\|/);
  });
  const saved = { fullName: "Rosa Delgado", artifactPrefix: "Rosa_Delgado", email: "rosa@example.com", phone: "(555) 010-0100", location: "Denver, CO" };
  it("refuses an empty name, and an email or phone that is none", () => {
    expect(identityProblems({ ...saved, fullName: " " }, saved)).toHaveProperty("fullName");
    expect(identityProblems({ ...saved, email: "not-an-email", phone: "abcdef" }, saved)).toEqual({ email: "This isn't an email address.", phone: "This isn't a phone number." });
    expect(identityProblems({ ...saved, email: "", phone: "+44 20 7946 0000 ext. 12" }, saved)).toEqual({});
    expect(identityProblems({ ...saved, phone: "٠٥٠١٢٣٤٥٦٧" }, saved)).toEqual({});
  });
  it("lets another setting be saved when an old detail is odd", () => {
    const odd = { ...saved, email: "ask me" };
    expect(identityProblems(odd, odd)).toEqual({});
  });
});
