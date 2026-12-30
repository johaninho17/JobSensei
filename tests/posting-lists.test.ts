import { describe, expect, it } from "vitest";
import { nameUnrated } from "../electron/fit-scoring";
import { buildPostingRecord } from "../electron/posting-record";

// Postings from many fields whose headings the app doesn't know, read by what their lines say (#829). All made up.
const page = (facts: string[], ...body: string[]) => `# Shift Lead\n\n${facts.map((fact) => `**${fact.split(": ")[0]}:** ${fact.split(": ").slice(1).join(": ")}  `).join("\n")}\n\n${body.join("\n")}\n`;
const NORTHWIND = ["Company: Northwind", "Location: Boise, ID"];
const read = (...body: string[]) => buildPostingRecord(page(NORTHWIND, ...body));

describe("a list under an unknown heading is read by its lines", () => {
  it("reads duties under \"Who we are\" and asks under a heading of the employer's own", () => {
    const record = read("## Who we are", "- Greet guests at the front desk", "- Prepare rooms before each arrival", "- Handle payments and refunds", "## Your suitcase", "- 2 years in a hotel", "- Knowledge of booking software", "- Diploma in tourism");
    expect(record.responsibilities).toEqual(["Greet guests at the front desk", "Prepare rooms before each arrival", "Handle payments and refunds"]);
    expect(record.requiredItems).toEqual(["2 years in a hotel", "Knowledge of booking software", "Diploma in tourism"]);
  });

  it("reads goals for the first months as duties, never as musts", () => {
    const record = read("## Requirements", "- 3 years in a warehouse", "## In your first 90 days, you will have", "- Mapped the night shift's routes", "- Trained two new pickers");
    expect(record.requiredItems).toEqual(["3 years in a warehouse"]);
    expect(record.responsibilities).toEqual(["Mapped the night shift's routes", "Trained two new pickers"]);
  });

  it("keeps the lists of sub-headings under a job description", () => {
    const record = read("## Job Description", "**In the classroom**", "- Plan daily lessons", "- Grade homework each week", "**With families**", "- Meet parents every term", "- Write progress reports");
    expect(record.responsibilities).toHaveLength(4);
  });

  it("takes neither benefits, the hiring process nor page facts for duties or asks", () => {
    const record = read("## Responsibilities", "- Clean the fryers", "- Job ID: 4411", "- Date posted: 03/02/2026", "## Good to know", "- Dental insurance", "- Paid vacation", "- Free meals", "## Next steps", "- Submit your resume online", "- Shortlisted candidates will be contacted", "## Requirements", "- Food handler card");
    expect(record.responsibilities).toEqual(["Clean the fryers"]);
    expect(record.requiredItems).toEqual(["Food handler card"]);
  });

  it("takes what stands under one ask for its detail", () => {
    const record = read("## Requirements", "Current nursing licence", "Life support card required from one of these programs:", "- Red Lantern Association", "- Harbor Rescue School");
    expect(record.requiredItems).toEqual(["Current nursing licence", "Life support card required from one of these programs"]);
  });

  it("reads German, French and Spanish lists", () => {
    const german = read("## Unternehmensbeschreibung", "Wir sind eine kleine Spedition mit vierzig Fahrzeugen und liefern im ganzen Norden der Region aus.", "## Das erwartet dich", "- Du belädst die Fahrzeuge", "- Du prüfst die Lieferscheine", "## Das bringst du mit", "- Führerschein Klasse B", "- Gute Deutschkenntnisse", "## Wir bieten", "- 30 Tage Urlaub");
    expect(german.responsibilities).toEqual(["Du belädst die Fahrzeuge", "Du prüfst die Lieferscheine"]);
    expect(german.requiredItems).toEqual(["Führerschein Klasse B", "Gute Deutschkenntnisse"]);
    const french = read("## Tes futures missions", "- Accueillir les clients", "- Préparer les commandes de la boutique", "## Ton profil", "- Tu as une expérience de deux ans en vente", "- Anglais courant");
    expect(french.responsibilities).toEqual(["Accueillir les clients", "Préparer les commandes de la boutique"]);
    expect(french.requiredItems).toEqual(["Tu as une expérience de deux ans en vente", "Anglais courant"]);
    const spanish = read("## ¿Cómo nos ayudarás?", "- Atendiendo a los pacientes de la clínica", "- Preparando las salas para la consulta", "## Lo que estamos buscando", "- Experiencia previa en una clínica", "- **Deseable:** inglés");
    expect(spanish.responsibilities).toEqual(["Atendiendo a los pacientes de la clínica", "Preparando las salas para la consulta"]);
    expect(spanish.requiredItems).toEqual(["Experiencia previa en una clínica"]);
    expect(spanish.preferred).toEqual(["Deseable: inglés"]);
  });
});

describe("a must whose tail names a plus", () => {
  it("stays a must without the tail, and the tail is the plus", () => {
    const record = read("## Requirements", "- 5+ years of payroll work; hospital payroll is a plus", "- Clean driving licence (trailer class preferred)", "- Spanish preferred");
    expect(record.requiredItems).toEqual(["5+ years of payroll work", "Clean driving licence"]);
    expect(record.preferred).toEqual(["hospital payroll is a plus", "trailer class preferred", "Spanish preferred"]);
  });
});

describe("pay", () => {
  const pay = (...lines: string[]) => read("## Responsibilities", "- Teach swimming", "## Pay", ...lines).pay;
  it("is never a raise or a shift premium", () => {
    expect(pay("Night shift premium of $2.50 per hour.", "Pay: $21 - $24 per hour")).toMatchObject({ min: 21, max: 24, period: "hour" });
    expect(pay("Night shift premium of $2.50 per hour.")).toBeNull();
    expect(pay("Yearly increase of $1,500 for every teacher.")).toBeNull();
  });
  it("keeps what each amount is paid for", () => {
    expect(pay("Pay: $40 - $65 per class")).toMatchObject({ text: "$40–$65 per class", min: 40, max: 65 });
  });
  it("reads a range with the currency last, and one with the unit on both ends", () => {
    expect(pay("Salary: 61,000.00 - 84,500.00 USD")).toMatchObject({ min: 61000, max: 84500, currency: "USD", period: "year" });
    expect(pay("Pay range is $25/h - $27/h")).toMatchObject({ min: 25, max: 27, period: "hour" });
  });
  it("is read again when the header repeats a wrong reading of the text", () => {
    const record = buildPostingRecord(page([...NORTHWIND, "Pay: $40/hour", "Source: https://example.com/jobs/1"], "## Pay", "Pay: $40 - $65 per class"));
    expect(record.pay?.text).toBe("$40–$65 per class");
  });
});

describe("overview", () => {
  it("is found under the company's heading, also one with an emoji, and is never the hiring process", () => {
    const record = read("## 👋 About Northwind", "To give you the best candidate experience, we answer every application within five working days.", "We're looking for a shift lead who keeps our bakery running through the busiest hours of the night.", "## Requirements", "- 2 years in a bakery");
    expect(record.summary).toEqual(["We're looking for a shift lead who keeps our bakery running through the busiest hours of the night."]);
  });
});

describe("company and place", () => {
  const company = (named: string, url: string, text: string) => buildPostingRecord(page([`Company: ${named}`, `Source: ${url}`], text)).company;
  it("is the name the page itself uses, not the board's version or a country", () => {
    expect(company("Alderbrook External", "https://jobs.alderbrook.com/1", "We at Alderbrook are looking for a stock clerk.")).toBe("Alderbrook");
    expect(company("Alderbrook US", "https://jobs.alderbrookclinic.org/1", "Alderbrook Clinic is hiring a nurse.")).toBe("Alderbrook Clinic");
    expect(company("US", "https://alderbrook.com/careers/1", "Join Alderbrook as a driver.")).toBe("Alderbrook");
  });
  it("names a country the board writes as a code, and a place that ends the title", () => {
    expect(buildPostingRecord(page(["Company: Northwind", "Location: SGP"], "Text.")).location).toBe("Singapore");
    const record = buildPostingRecord("# Sales Clerk - Atlanta, Georgia, United States\n\n**Company:** Northwind\n\nText.\n");
    expect(record.title).toBe("Sales Clerk");
    expect(record.location).toContain("Atlanta");
  });
});

describe("work setup", () => {
  it("follows a text that plainly says on-site over a board's remote mark", () => {
    const setup = (text: string) => buildPostingRecord(page([...NORTHWIND, "Work setup: Remote"], text)).workSetup?.mode;
    expect(setup("This position is based onsite at our plant.")).toBe("onsite");
    expect(setup("You will repair pumps in small crews.")).toBe("remote");
  });
});

describe("a posting that lists more than a run rates", () => {
  const items = [...Array.from({ length: 13 }, (_, index) => `Knowledge of ledger system number ${index + 1} in daily use`), "Degree in accounting", "Valid CPA licence is required"];
  const record = read("## Requirements", ...items.map((item) => `- ${item}`));
  it("keeps every line, rates the weightiest and names the rest", () => {
    expect(record.requiredItems).toEqual(items);
    const rated = record.requirements.filter((row) => row.kind === "required").map((row) => row.text);
    expect(rated).toHaveLength(12);
    expect(rated).toEqual(expect.arrayContaining(["Degree in accounting", "Valid CPA licence is required"]));
    expect(record.unratedItems).toHaveLength(3);
    expect([...rated, ...record.unratedItems].sort()).toEqual([...items].sort());
  });
  it("names them in the evaluation, once, however often it is finalized", () => {
    const evaluation = "# Evaluation\n\n### Must-Have Requirements\n| Requirement | Status |\n|---|---|\n| A | met |\n\n## Notes\n- x\n";
    const once = nameUnrated(evaluation, record.unratedItems);
    expect(once).toContain(`### Also Asked, Not Rated\n- ${record.unratedItems[0]}`);
    expect(nameUnrated(once, record.unratedItems)).toBe(once);
    expect(nameUnrated(once, [])).not.toContain("Not Rated");
  });
});
