import { describe, expect, it } from "vitest";
import { addedNames } from "../electron/asked-names";

const FILES = ["Moved billing to Amazon Web Services and wrote customer success guides", "Kept the SAP reports; excelled at C# and Node.js"];
const names = (line: string, before = "Ran weekly reports for the team.", words = "add detail") => addedNames(line, [before, words], FILES);

describe("names Agy added to a line changed on request", () => {
  it("finds a name that looks like an ordinary word, wherever it stands but first", () => {
    expect(names("Ran weekly Salesforce reports for the team.")).toEqual(["Salesforce"]);
    expect(names("Tools: Oracle, Tableau and SAP.")).toEqual(["Oracle", "Tableau"]);
    expect(names("Ran weekly reports for Bright Harbor Foods, the team.")).toEqual(["Bright Harbor Foods"]);
    expect(names("Ran Salesforce's weekly reports, Looker-based.")).toEqual(["Salesforce", "Looker"]);
    // Shaped like a tool, so also as the first word.
    expect(names("HubSpot reports for the team.")).toEqual(["HubSpot"]);
    expect(names("Ran weekly Excel reports.", "Ran excellent weekly reports.")).toEqual(["Excel"]);
    // One word of it stands in the files; the name does not.
    expect(names("Ran weekly reports with Amazon Redshift.")).toEqual(["Amazon Redshift"]);
  });
  it("says nothing about the first word, a new capital, or the same name written another way", () => {
    expect(names("Prepared weekly reports. Presented them to the team.")).toEqual([]);
    expect(names("Ran weekly Reports for the Customer Success Team.")).toEqual([]);
    expect(names("Ran weekly AWS reports with Node.js, C# and SAP. I also wrote guides.")).toEqual([]);
    expect(names("Ran weekly reports in Salesforce.", undefined, "I did it in sales force")).toEqual([]);
    expect(addedNames("Ran reports on Google Cloud Platform.", ["Ran reports on GCP."], [])).toEqual([]);
  });
});
