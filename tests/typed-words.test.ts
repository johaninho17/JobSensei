import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lineWordsUnsaved } from "../src/renderer/line-card";
import { toolWordsUnsaved } from "../src/renderer/ToolNotes";

const read = (path: string) => readFileSync(path, "utf8");

describe("typed words are not left behind without asking (#761)", () => {
  it("a changed line holds its words only while they differ", () => {
    expect(lineWordsUnsaved(null, "")).toBe(false);
    expect(lineWordsUnsaved("Ran the depot.", "")).toBe(false);
    expect(lineWordsUnsaved("Ran the depot.", "Ran the depot.")).toBe(false);
    expect(lineWordsUnsaved("Ran the depot.", "Ran two depots.")).toBe(true);
  });

  it("the tool box asks only for words that were typed", () => {
    expect(toolWordsUnsaved(false, "At the depot.", "")).toBe(false);
    expect(toolWordsUnsaved(true, "  ", "")).toBe(false);
    expect(toolWordsUnsaved(true, "At the depot.", "At the depot.")).toBe(false);
    expect(toolWordsUnsaved(true, "At the depot.", "")).toBe(true);
  });

  it("both boxes report to the one owner of unsaved edits", () => {
    expect(read("src/renderer/LineCard.tsx")).toContain("useUnsavedEdits(lineWordsUnsaved(from, draft), ");
    expect(read("src/renderer/ToolNotes.tsx")).toContain("useUnsavedEdits(toolWordsUnsaved(saidYes, where, ");
  });
});
