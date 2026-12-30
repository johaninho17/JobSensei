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

describe("the overview", () => {
  const tail = ["## What you'll do", "- Fit and test heat pumps", "- Record each visit", "## Requirements", "- 2 years fitting boilers"];
  const intro = "Demand for home heating has doubled in our valley, so this new post will plan and fit heat pumps in older houses.";
  it("is why the role exists, never a statement on fairness or data", () => {
    const record = read("## Why this role exists", intro, ...tail, "## Our promise", "Northwind is dedicated to fostering an inclusive workplace where every colleague is treated fairly and with respect.", "Northwind processes your data to manage your application and decide whether you suit the position you want.");
    expect(record.summary).toEqual([intro]);
  });
  it("is the introduction under a job description, in French and German too, and never a duty", () => {
    const french = read("## Description du poste", "Afin de mieux accueillir nos patients, nous recrutons un secrétaire médical pour renforcer l'équipe du cabinet.", "**VOTRE QUOTIDIEN**", "- Vous accueillez les patients", "- Vous gérez les rendez-vous", "**PROFIL**", "- Vous avez 2 ans d'expérience en cabinet");
    expect(french.summary[0]).toMatch(/^Afin de mieux/);
    expect(french.responsibilities).toHaveLength(2);
    const german = read("## Unternehmensbeschreibung", "Als Konditor (m/w/d) übernehmen Sie die Herstellung der Torten für unsere drei Filialen in der Altstadt.", "## Stellenbeschreibung", "**Ihre Aufgaben:**", "- Herstellung von Torten", "- Planung der Bestellungen", "**Ihr Profil:**", "- Abgeschlossene Ausbildung als Konditor");
    expect(german.summary[0]).toMatch(/^Als Konditor/);
    expect(german.responsibilities).toHaveLength(2);
  });
});

describe("asks and work, whatever stands above them", () => {
  it("keeps the ways to meet one ask together", () => {
    const record = read("## Qualifications", "- 1 year caring for older people", "- **Education and/or Experience**", "A completed nursing assistant course from a recognised school; **OR**", "Four years of paid home care under a registered nurse; **OR**", "A first aid instructor certificate and two years on a ward", "**Shift pattern:**", "Days only");
    expect(record.requiredItems).toHaveLength(2);
    expect(record.requiredItems[1]).toBe("Education and/or Experience: A completed nursing assistant course from a recognised school OR Four years of paid home care under a registered nurse OR A first aid instructor certificate and two years on a ward");
  });
  it("reads third-person work as duties and a bullet that is a heading as one", () => {
    const record = read("## Skills for success", "- Contractor shall inspect each lift monthly", "- Contractor shall replace worn cables", "- Contractor will log every fault", "- Qualifications:", "- Requires a lift mechanic licence", "- Two years of maintenance experience is required", "- Work setup: On-site");
    expect(record.responsibilities).toHaveLength(3);
    expect(record.requiredItems).toEqual(["Requires a lift mechanic licence", "Two years of maintenance experience is required"]);
  });
  it("moves third-person work out of a list of requirements", () => {
    const record = read("## Requirements", "- 2 years in a kitchen", "- The employee will prepare 80 lunches a day", "- The ideal candidate will have a food hygiene certificate");
    expect(record.responsibilities).toEqual(["The employee will prepare 80 lunches a day"]);
    expect(record.requiredItems).toHaveLength(2);
  });
});

describe("papers and permits", () => {
  const asks = ["2 years in a bakery", "Experience with sourdough", "Knowledge of dough mixers", "Experience baking for 200 guests", "Knowledge of food costing", "Experience training apprentices", "Knowledge of allergens", "Experience with wood ovens", "Knowledge of stock rotation", "Experience at markets", "Knowledge of cake decoration", "Experience with night baking", "Minimum 3 years of experience as a head baker", "Must have 1 year of experience with laminated dough"];
  const posting = (extra: string[]) => `# Head Baker\n\n**Company:** Northwind  \n**Source:** https://example.test/1\n\n## Requirements\n${[...asks, ...extra].map((ask) => `- ${ask}`).join("\n")}\n`;
  it("checks every way of naming the right to work against the profile", () => {
    for (const line of ["Authorization to work in the United States", "Must have the right to work in Ireland", "Eligible to work in Canada", "Legally authorized to work in the US", "Arbeitserlaubnis für Deutschland"]) expect(isAuthorizationLine(line), line).toBe(true);
    const line = "Authorization to work in the United States";
    expect(jobRequirements(posting([line])).some((row) => row.text === line)).toBe(false);
    expect(unratedRequired(posting([line]))).not.toContain(line);
    expect(logisticsStatus(line, { areas: [], workAuthorization: "Needs visa sponsorship: require sponsorship", postingLocation: null })).toBe("blocker");
  });
  it("always rates a required permit or certificate", () => {
    const papers = ["Food handler permit", "Certified pastry chef"];
    expect(jobRequirements(posting(papers)).map((row) => row.text)).toEqual(expect.arrayContaining(papers));
    expect(jobRequirements(posting(papers)).filter((row) => row.kind === "required")).toHaveLength(12);
  });
  it("writes the same evaluation when it is finalized twice", () => {
    const text = posting(["Food handler permit"]);
    const rows = jobRequirements(text);
    const table = ["| ID | Requirement | Category | Weight | Material | Classification | Evidence | Blocker |", "| --- | --- | --- | ---: | --- | --- | --- | --- |", ...rows.map((row) => `| ${row.id} | ${row.text} | core | 5% | yes | direct | context:a:1 |  |`)].join("\n");
    const finalize = (markdown: string) => nameUnrated(normalizeEvaluationScore(markdown, undefined, rows.filter((row) => row.kind === "required").map((row) => row.text), rows), unratedRequired(text));
    const once = finalize(`# Application Evaluation\n\n### Requirement Scoring\n${table}\n\n## Notes\n- **Top strength:** baking\n`);
    expect(finalize(once)).toBe(once);
  });
});
