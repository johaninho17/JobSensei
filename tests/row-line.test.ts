import { describe, expect, it } from "vitest";
import { withLine } from "../src/renderer/JobRowDetail";

// A line taken out or reworded from the list changes that line of the document and nothing else (U229).
describe("changing one line of a document from the Jobs list", () => {
  const resume = "**SKILLS**\n\n**Tools:** Node.js, Redis.\n\n- Built a retry pipeline, cutting missed updates by 35%.\n- Ran the on-call week.\n";
  it("rewords a bullet and keeps its dash", () => {
    expect(withLine(resume, "Built a retry pipeline, cutting missed updates by 35%.", "Built a retry pipeline.")).toBe(resume.replace(", cutting missed updates by 35%", ""));
  });
  it("takes a bullet out, whole", () => {
    expect(withLine(resume, "Ran the on-call week.", null)).toBe(resume.replace("- Ran the on-call week.\n", ""));
  });
  it("keeps the bold start of a line of skills", () => {
    expect(withLine(resume, "**Tools:** Node.js, Redis.", "Tools: Node.js.")).toContain("\n**Tools:** Node.js.\n");
  });
  it("changes one sentence inside a paragraph of a letter", () => {
    expect(withLine("I like the work. I led ten teams. Thank you.", "I led ten teams.", null)).toBe("I like the work. Thank you.");
  });
  it("says so when the line is gone", () => expect(withLine(resume, "Something else entirely.", "x")).toBeNull());
});
