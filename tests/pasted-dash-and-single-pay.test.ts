import { describe, expect, it } from "vitest";
import { parseJobDescriptionMetadata } from "../electron/job-description";
import { parsePay } from "../electron/posting-record";

const read = (first: string, body = "", second = "Remote (US) | Part-time, 25 hrs/week | $38/hr") => parseJobDescriptionMetadata(`${first}\n${second}\n\n${body}\n\nResponsibilities:\n* Close the books monthly\n`);

describe("a pasted posting with one amount and a company after a dash", () => {
  it("keeps the period of a single amount", () => {
    expect(parsePay("Remote (US) | Part-time, 25 hrs/week | $38/hr")).toMatchObject({ text: "$38/hour", min: 38, period: "hour" });
    expect(parsePay("Salary: $4,200 per month")?.text).toBe("$4,200/month");
    expect(parsePay("Salary: $85,000")?.text).toBe("$85,000/year");
  });
  it("splits the role from a firm after a dash, and reads a place that opens the second line", () => {
    expect(read("Senior Bookkeeper - Harrow & Pike LLP")).toMatchObject({ title: "Senior Bookkeeper", company: "Harrow & Pike LLP", location: "Remote (US)" });
    expect(read("Office Manager – Larkfield", "Larkfield is a family bakery.")).toMatchObject({ title: "Office Manager", company: "Larkfield" });
  });
  it("leaves a team, a place or a schedule after the dash in the title", () => {
    expect(read("Software Engineer - Payments", "Join Payments. At Payments we move fast. Payments has six people.")).toMatchObject({ title: "Software Engineer - Payments", company: null });
    expect(read("Sales Manager - Texas", "Texas is a big market. Texas is the focus.")).toMatchObject({ title: "Sales Manager - Texas", company: null });
    const stays: Array<[string, string]> = [["Sales Manager - Chicago", "Chicago is a key market for us."], ["Line Cook - Austin", "Austin is a great place to work."], ["Cashier - Weekends", "Working Weekends is a must."],
      ["Product Manager - Payments", "Payments is the heart of our business."], ["Product Manager - Platform", "Our Platform is a set of services."], ["Software Engineer - Search", "Search is a small team in our company."]];
    for (const [first, body] of stays) expect(read(first, body)).toMatchObject({ title: first, company: null });
    expect(read("Forklift Driver - Night Shift")).toMatchObject({ title: "Forklift Driver - Night Shift", company: null });
  });
});
