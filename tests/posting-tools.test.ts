import { describe, expect, it } from "vitest";
import { postingRecordFor } from "../electron/posting-record";

const toolsFor = (requirement: string) => postingRecordFor(`# Front Desk Receptionist\n\n## Requirements\n- ${requirement}\n`).tools.map((tool) => tool.name);

// Capitalized words that are no tool, in non-technical postings (#596).
describe("tools listed on a posting", () => {
  it.each([
    "Cover the Float Pool and work a Flex schedule",
    "Greet each Member and support the Practice Coordinator",
    "At least 1 year as an SDR or BDR",
    "Carried a 500K quota and grew ARR",
    "Licensed to work in Arizona with an active CPA",
    "Experience as a Member Services Representative",
  ])("finds none in %j", (requirement) => {
    expect(toolsFor(requirement)).toEqual([]);
  });

  it("still finds real tools", () => {
    expect(toolsFor("Daily use of Salesforce, Excel and an EHR")).toEqual(["Salesforce", "Excel", "EHR"]);
  });
});
