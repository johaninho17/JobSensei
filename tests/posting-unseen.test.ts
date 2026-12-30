import { describe, expect, it } from "vitest";
import { isAuthorizationLine, jobRequirements, logisticsStatus, nameUnrated, normalizeEvaluationScore, unratedRequired } from "../electron/fit-scoring";
import { cleanPosting } from "../electron/posting-clean";
import { buildPostingRecord, parsePay, parseWorkSetup } from "../electron/posting-record";

// What 20 postings nobody had tuned the reader on got wrong (#829), each shown in another field. All made up.
const read = (...body: string[]) => buildPostingRecord(`# Shift Lead\n\n**Company:** Northwind  \n**Location:** Boise, ID  \n**Source:** https://example.test/jobs/1\n\n${body.join("\n")}\n`);
const plain = (...body: string[]) => buildPostingRecord(`${body.join("\n")}\n`);

describe("a heading that only sounds like benefits", () => {
  const asks = ["## Requirements", "- 2 years in a garden centre", "- Pesticide applicator licence"];
  it("opens the duties when verbs finish its sentence", () => {
    const record = read("## In this role, you can expect to", "- Plan the planting beds", "- Advise customers on planting", "- Order and unpack new stock", ...asks);
    expect(record.responsibilities).toHaveLength(3);
    expect(record.benefits).toEqual([]);
  });
  it("opens the duties when its lines are work, and the benefits when they are not", () => {
    expect(read("## What you can expect", "- Plan the planting beds", "- Advise customers on planting", "- Order and unpack new stock", ...asks).responsibilities).toHaveLength(3);
    const offers = read("## What you can expect", "- Paid holidays", "- A staff discount", "- Health insurance", ...asks);
    expect(offers.responsibilities).toEqual([]);
    expect(offers.benefits).toHaveLength(3);
  });
});

describe("must, plus or hiring process", () => {
  it("never takes the rules for applying for musts", () => {
    const record = read("## Requirements", "- 3 years as a pastry cook", "- Candidates may submit up to five applications in a year", "- Applicants may not reapply within 60 days");
    expect(record.requiredItems).toEqual(["3 years as a pastry cook"]);
  });
  it("keeps a plus a plus when the line adds what is not required", () => {
    const record = read("## Requirements", "- 3 years as a pastry cook", "- Sugar work is a plus; a diploma is not required");
    expect(record.requiredItems).toEqual(["3 years as a pastry cook"]);
    expect(record.preferred.join(" ")).toContain("Sugar work is a plus");
  });
});

describe("\"Apply for this job\" near the top of a page", () => {
  const page = ["Harbour Vet Clinic", "## Kennel Assistant", "Apply for this job", "## Job summary", "Help us look after the animals staying overnight at our clinic by the harbour.", "## Main duties", "- Feed and walk the dogs", "- Clean the kennels each morning", "## Requirements", "- 1 year with animals in care", "- Driving licence"];
  const form = ["Apply for this job", "First name *", "Email *", "Why do you want this job?"];
  const header = { title: "Kennel Assistant", company: "Harbour Vet Clinic", location: null, source: "pasted" };
  it("is a button: the posting below it stays, and the form at the end is still split off", () => {
    const { markdown, form: split } = cleanPosting([...page, ...form].join("\n"), header);
    expect(buildPostingRecord(markdown).responsibilities).toHaveLength(2);
    expect(buildPostingRecord(markdown).requiredItems).toHaveLength(2);
    expect(markdown).not.toContain("First name");
    expect(split).toContain("Why do you want this job?");
  });
});
