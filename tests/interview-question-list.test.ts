import { describe, expect, it } from "vitest";
import { stepId } from "../src/renderer/interview-cards";

// #587: one question on screen at a time; the keys move through the list and stop at its ends.
describe("moving through a round's questions", () => {
  const ids = ["q1", "q2", "q3"];
  it("goes one at a time and holds at the ends", () => {
    expect([stepId(ids, "q1", 1), stepId(ids, "q2", -1), stepId(ids, "q3", 1), stepId(ids, "q1", -1)]).toEqual(["q2", "q1", "q3", "q1"]);
  });
  it("Home and End go to the first and last", () => {
    expect([stepId(ids, "q3", -Infinity), stepId(ids, "q1", Infinity)]).toEqual(["q1", "q3"]);
  });
  it("an empty list keeps the question", () => {
    expect(stepId([], "q1", 1)).toBe("q1");
  });
});
