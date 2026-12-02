import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGY_AUTO_COMPACT, agyCompactEnv } from "../electron/agy-home";

// #310: every Agy the app starts compacts its conversation at one owner value, for every model.
describe("Agy auto-compact", () => {
  it("has one value, in a form Agy accepts", () => {
    expect(AGY_AUTO_COMPACT).toMatch(/^(\d+%|\d+(\.\d+)?[KM]?)$/);
    expect(agyCompactEnv()).toEqual({ AGY_CLI_AUTO_COMPACT_OVERRIDE: AGY_AUTO_COMPACT });
  });
  it("is passed by the panel terminal and by background runs", () => {
    expect(readFileSync("electron/terminal.ts", "utf8")).toContain("...(agy ? agyCompactEnv() : {})");
    expect(readFileSync("electron/question-agent.ts", "utf8")).toContain("...agyCompactEnv()");
  });
});
