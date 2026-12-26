// The Work setup field says remote, hybrid or on site, never the posting's sentence (#718).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseWorkSetup } from "../electron/posting-record";
import { workSetupWord } from "../src/shared/posting-fields";

describe("the Work setup shown", () => {
  it("is one of the three setups, or nothing", () => {
    expect(workSetupWord(parseWorkSetup("This is a full time, day shift job, on site, three twelve-hour days a week.")?.mode)).toBe("On-site");
    expect(workSetupWord(parseWorkSetup("We meet the team in our office 3 days per week.")?.mode)).toBeNull();
    expect(workSetupWord("hybrid")).toBe("Hybrid");
    expect(workSetupWord(null)).toBeNull();
  });

  it("is what the Add job panel and a search match show", () => {
    for (const path of ["electron/main.ts", "electron/job-search.ts"]) expect(readFileSync(path, "utf8"), path).not.toMatch(/workSetup: record\.workSetup\?\.text/);
  });
});
