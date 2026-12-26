import { describe, expect, it } from "vitest";
import { lineInView } from "../src/renderer/agy-line";

describe("the box for one line in the Agy panel", () => {
  const about = { jobId: "one", document: "resume" as const, line: "Ran reports." };
  it("shows only while its own job is on screen, and is back when the person is", () => {
    expect(lineInView(about, "one")).toBe(about);
    expect(lineInView(about, "two")).toBeNull();
    expect(lineInView(about, null)).toBeNull();
    expect(lineInView(null, "one")).toBeNull();
  });
});
