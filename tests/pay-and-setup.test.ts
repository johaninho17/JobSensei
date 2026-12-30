// Issue #172: the pay period comes from the pay sentence itself, and a work setup the board or posting states beats
// sentence guesses. Fictional postings only.
import { describe, expect, it } from "vitest";
import { parsePay, parseWorkSetup } from "../electron/posting-record";
import { normalPayText } from "../src/shared/pay";
import { leverCompany, leverWorkplace, postingFromBoard } from "../electron/jd-fetch";

describe("pay period", () => {
  it("ignores period words in the benefits that follow the range", () => {
    const pay = parsePay("The United States base range for this position is $91,000-$128,000 plus equity. The benefits include six month paid parental leave and a monthly wellness allowance.");
    expect(pay).toMatchObject({ min: 91_000, max: 128_000, period: "year", text: "$91,000–$128,000/year" });
  });
  it("reads amounts written with a currency code instead of a sign", () => {
    expect(parsePay("Your base salary will depend on location and experience.\n140,000 USD – 210,000 USD for Level 3; and 170,000 USD – 250,000 USD for Level 4.")).toMatchObject({ min: 140_000, max: 210_000, currency: "USD", period: "year", line: "140,000 USD – 210,000 USD for Level 3; and 170,000 USD – 250,000 USD for Level 4." });
    expect(parsePay("Salary: GBP 55,000 - 70,000 per year")).toMatchObject({ min: 55_000, max: 70_000, currency: "GBP" });
  });
  it("still reads a period stated with the amount", () => {
    expect(parsePay("Compensation: $6,000 - $7,500 per month, paid twice a month.")?.period).toBe("month");
    expect(parsePay("The hourly rate for this role is $32 to $40. Benefits start after one month.")?.period).toBe("hour");
  });
});

describe("work setup", () => {
  it("reads some in-person time plus working from home as hybrid", () => {
    expect(parseWorkSetup("We offer you the flexibility to work where you work best! There will be some in person meetings, but still allows for flexibility to work from home.")?.mode).toBe("hybrid");
  });
  it("lets a stated work setup beat a sentence that says otherwise", () => {
    expect(parseWorkSetup("**Work setup:** Hybrid\n\nYou will join our on-site team events every quarter.")?.mode).toBe("hybrid");
  });
  it("keeps fully remote roles remote", () => {
    expect(parseWorkSetup("This role is fully remote; you can work from home anywhere in the US, with an in-person offsite once a year.")?.mode).toBe("remote");
  });
});

describe("Lever's own fields", () => {
  it("maps workplaceType and finds the company in the page title", () => {
    expect(["hybrid", "remote", "onsite", "unspecified", undefined].map(leverWorkplace)).toEqual(["hybrid", "remote", "onsite", null, null]);
    expect(leverCompany("Northwind - Account Executive, Commercial", "Account Executive, Commercial", "northwind")).toBe("Northwind");
    expect(leverCompany(null, "Account Executive", "blue-harbor")).toBe("Blue Harbor");
  });
  it("puts the board's work setup in the saved posting", () => {
    const { extracted } = postingFromBoard({ url: "https://jobs.lever.co/northwind/00000000-0000-0000-0000-000000000000", title: "Account Executive", company: "Northwind", location: "New York, NY", html: "<p>Sell to growing companies. You'll meet customers on-site.</p>", workSetup: "hybrid" });
    expect(extracted.markdown).toMatch(/\*\*Work setup:\*\* Hybrid/);
  });
});

describe("thousands in a pay (#832)", () => {
  it("reads a K written for the range or for one end", () => {
    expect(parsePay("Salary: $140-$180K")).toMatchObject({ min: 140_000, max: 180_000, period: "year", text: "$140K–$180K/year" });
    expect(normalPayText("$140 - $180K")).toBe("$140,000 – $180,000 a year");
  });
  it("reads a three-digit yearly range in thousands: nobody is paid $140 a year", () => {
    expect(parsePay("Pay: $140–$180/year")).toMatchObject({ min: 140_000, max: 180_000, period: "year", text: "$140K–$180K/year" });
    expect(normalPayText("$140–$180 per year plus bonus")).toBe("$140,000 – $180,000 a year");
  });
  it("adds none to two digits a page calls yearly", () => {
    expect(parsePay("Pay: $40–$80/year")).toMatchObject({ min: 40, max: 80, period: null, text: "$40–$80" });
    expect(normalPayText("$40–$80 per year plus bonus")).toBe("$40 – $80");
  });
  it("leaves hourly, daily, and monthly pay as written", () => {
    expect(parsePay("Pay: $120-$150 per hour")).toMatchObject({ min: 120, max: 150, period: "hour" });
    expect(parsePay("Pay: $200-$300")).toMatchObject({ min: 200, max: 300 });
    expect(normalPayText("$200–$400 annual stipend")).not.toContain("000");
    expect(parsePay("Compensation: $22 - $25")).toMatchObject({ min: 22, max: 25, period: null });
    expect(normalPayText("Pay: $400–$600 per day")).toBe("$400 – $600 per day");
    expect(normalPayText("$500–$800 a month")).toBe("$500 – $800 a month");
    expect(normalPayText("$120–$150/hour")).toBe("$120 – $150 an hour");
  });
});
