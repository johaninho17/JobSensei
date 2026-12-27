// Plain postings from outside tech, as people paste them (#781). All employers are made up.
import { describe, expect, it } from "vitest";
import { buildPostingRecord } from "../electron/posting-record";

const POSTINGS = {
nurse: `Registered Nurse (RN) - ICU
St. Brannock Medical Center
Spokane, WA
$38.50 - $54.20/hr + $5/hr night differential
Sign-on bonus: $10,000

Job Summary
Provide direct care to critically ill patients.

Essential Functions
- Assess patients and update care plans
- Give medication safely

Qualifications
- Active WA RN license
- BLS and ACLS certification
- 2 years of ICU experience preferred

Shift: Nights, 7p-7a, 36 hours per week`,
teacher: `6th Grade Math Teacher
Fernhollow Public Schools, Boise, ID
Salary: $48,300-$71,900 (10-month contract)
Start date: August 2027

Duties and Responsibilities:
1. Plan and teach five sections of math
2. Meet with families each quarter

Minimum Qualifications:
1. Bachelor's degree
2. Valid Idaho teaching certificate

Preferred:
1. Experience with English learners`,
driver: `CDL-A DRIVERS NEEDED - HOME WEEKLY
Tarrow Freight Inc.
Company: Tarrow Freight Inc.
Location: Amarillo, TX
Pay: .62 cpm, average $1,450 per week

WHAT YOU GET
Health insurance after 30 days

WHAT WE NEED FROM YOU
Class A CDL
At least 1 year of over-the-road experience
Clean MVR`,
sales: `Account Executive, Mid-Market
Quillstone · Chicago, IL (Hybrid, 3 days)
Base $75K, OTE $150K uncapped

Who we are
Quillstone makes scheduling software for clinics. We raised $40M in 2025.

What you'll own
• Full sales cycle for clinics of 20 to 200 staff
• 40 outbound touches a day

Who you are
• 2-4 years closing SaaS deals
• You know Salesforce

EEO statement: we welcome everyone.`,
chef: `Sous Chef
The Copper Ladle
Portland, Maine
$62,000/year plus tips

We're looking for someone who can run the line four nights a week. You'll order produce, train cooks and keep the walk-in spotless. You must have three years in a busy kitchen and a ServSafe card. Weekend work required.`,
admin: `Position Title: Administrative Assistant II
Department: Facilities
Employer: City of Marlow
Salary Range: $21.15 to $27.90 Hourly
Closing Date: 01/09/2027

DESCRIPTION
Supports the Facilities director.

EXAMPLES OF DUTIES
Answers phones; schedules inspections; orders supplies.

TYPICAL QUALIFICATIONS
High school diploma and two years of office work.
Typing 45 wpm.`,
uk: `Marketing Executive
Bramblecote Ltd
Leeds, UK
£28,000 - £32,000 per annum
Full time, permanent

The Role
You'll run our email and social campaigns.

Key Responsibilities
- Write two newsletters a week
- Report on campaign results

Essential Skills
- One year in a marketing role
- Mailchimp

Desirable
- Canva`,
};
const read = (name: keyof typeof POSTINGS) => buildPostingRecord(POSTINGS[name]);

describe("postings from other fields", () => {
  it("reads a hospital's Essential Functions as duties", () => {
    const record = read("nurse");
    expect(record).toMatchObject({ company: "St. Brannock Medical Center", location: "Spokane, WA", responsibilities: ["Assess patients and update care plans", "Give medication safely"] });
    expect(record.requiredItems).toEqual(["Active WA RN license", "BLS and ACLS certification"]);
  });
  it("reads a school's yearly pay beside a 10-month contract, and the school before its town", () => {
    expect(read("teacher")).toMatchObject({ title: "6th Grade Math Teacher", company: "Fernhollow Public Schools", location: "Boise, ID", pay: { text: "$48,300–$71,900/year", period: "year" } });
  });
  it("reads a civil-service title and hourly range", () => {
    expect(read("admin")).toMatchObject({ title: "Administrative Assistant II", company: "City of Marlow", pay: { text: "$21.15–$27.90/hour" } });
  });
  it("keeps UK Essential Skills out of the duties", () => {
    const record = read("uk");
    expect(record.responsibilities).toEqual(["Write two newsletters a week", "Report on campaign results"]);
    expect(record.requiredItems).toEqual(["One year in a marketing role", "Mailchimp"]);
  });
  it("reads requirements written as a sentence", () => {
    expect(read("chef").requiredItems).toEqual(["You must have three years in a busy kitchen and a ServSafe card."]);
  });
  it("still reads a driver's and a seller's posting", () => {
    expect(read("driver")).toMatchObject({ company: "Tarrow Freight", location: "Amarillo, TX" });
    expect(read("sales")).toMatchObject({ company: "Quillstone", location: "Chicago, IL", pay: { min: 75_000 } });
  });
});
