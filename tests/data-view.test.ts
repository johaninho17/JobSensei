import { describe, expect, it } from "vitest";
import { dataViewOf, fieldLabel, valueText } from "../src/shared/data-view";

describe("JSON files are shown readable, never raw (#486)", () => {
  it("labels fields in words and writes values for people", () => {
    expect(fieldLabel("startedAt")).toBe("Started at");
    expect(fieldLabel("posting_url")).toBe("Posting URL");
    expect(valueText(true)).toBe("Yes");
    expect(valueText(3.14159)).toBe("3.14");
    expect(valueText("2026-10-25")).toMatch(/2026/);
  });

  it("turns records into titled cards and hides internal IDs", () => {
    const nodes = dataViewOf(JSON.stringify({ updatedAt: "2026-10-25T12:00:00Z", runId: "run-9", questions: [{ id: "q1", question: "Why Northstar Labs?", round: "recruiter", roles: ["support engineer"] }] }))!;
    const text = JSON.stringify(nodes);
    expect(text).toContain("Why Northstar Labs?");
    expect(text).toContain('"label":"Round"');
    expect(text).not.toContain("run-9");
    expect(text).not.toContain('"q1"');
  });

  it("is null for text that isn't JSON", () => expect(dataViewOf("# Notes")).toBeNull());
});
