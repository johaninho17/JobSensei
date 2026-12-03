// Empty states are one line and their action (#324): no dashed box, no big centered heading, no nested form shown
// before it's asked for.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const source = (name: string) => readFileSync(join(__dirname, "..", "src", "renderer", name), "utf8");

describe("one-line empty states", () => {
  it("the job Interview tab shows one line; the mock form opens on demand", () => {
    const view = source("InterviewView.tsx");
    expect(view).toContain('<div className="empty-line"><span>No interview rounds yet.</span>');
    expect(view).toContain("mockOpen && <MockInterviewView");
  });

  it("Job Search with no matches is one line", () => {
    expect(source("JobSearchView.tsx")).not.toMatch(/dashboard-empty"><h2>\{running/);
  });

  it("Your data is one line until there are findings", () => {
    expect(source("DataAnalysis.tsx")).toContain('className="empty-line data-analysis-line"');
  });

  it("empty states have no dashed box", () => {
    const rule = source("layout.css").match(/^\.iv-empty-state \{[^}]*\}/m)?.[0] ?? "";
    expect(rule).not.toMatch(/dashed|padding/);
  });
});
