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
cna: `Now Hiring: Certified Nursing Assistant (CNA)
Willowmere Senior Living | Dayton, OH 45402
$19 - $23 an hour - Full-time, Part-time, PRN

Why Willowmere?
- Daily pay
- Free meals

As a CNA you will:
- Help residents with bathing and dressing
- Record vital signs

To qualify:
- State CNA certificate
- Able to lift 50 lbs`,
electric: `Journeyman Electrician
Company Name: Brightwell Electric
Job Location: Reno, NV
Compensation: $42.00/hour DOE

Job Duties
Install and repair wiring in commercial buildings
Read blueprints

Skills/Experience Required
Journeyman license (NV)
4+ years commercial work
Own hand tools`,
indeed: `Dental Office Receptionist
Larch Street Dental
4.2 out of 5 stars
Salem, OR 97301
$20 - $24 an hour - Full-time
Apply now

Job details
Pay
$20 - $24 an hour
Job type
Full-time
Shift and schedule
Monday to Friday
Benefits
Dental insurance
Paid time off

Full job description
We are a family dental office looking for a friendly receptionist.
Responsibilities:
Greet patients and check them in
Schedule appointments in Dentrix
Requirements:
1 year of front desk experience
Spanish a plus`,
linkedin: `Property Manager
Alder & Finch Properties · Tucson, AZ · 3 days ago · Over 100 applicants
$58K/yr - $66K/yr  On-site  Full-time
Easy Apply
Save

About the job
Alder & Finch Properties manages 40 apartment buildings.

You will:
Collect rent and handle repairs
Show units to new tenants

You have:
Arizona property management experience (2 years)
Yardi or AppFolio`,
usajobs: `Park Ranger (Interpretation)
DEPARTMENT OF THE INTERIOR
National Park Service
Summary
This position is located at a national park.
Pay scale & grade
GS 7
Salary
$49,025 - $63,733 per year
Location
Moab, UT
Duties
Lead walks and talks for visitors
Write exhibits
Requirements
Conditions of employment
U.S. Citizenship required
Valid driver's license
Qualifications
One year of specialized experience equal to GS-5`,
french: `Senior Data Analyst (H/F)
Company: Orvelle
Location: Lyon, France
Salary: 48 000 € - 55 000 € per year

Your missions
- Build dashboards for the sales team
- Clean customer data

Your profile
- 5 years with SQL
- French and English`,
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
  it("reads Indeed's header: stars, a ZIP code, and a Now Hiring line", () => {
    expect(read("indeed")).toMatchObject({ title: "Dental Office Receptionist", company: "Larch Street Dental", location: "Salem, OR" });
    const cna = read("cna");
    expect(cna).toMatchObject({ title: "Certified Nursing Assistant (CNA)", company: "Willowmere Senior Living", location: "Dayton, OH" });
    expect(cna.requiredItems).toEqual(["State CNA certificate", "Able to lift 50 lbs"]);
  });
  it("reads both ends of LinkedIn's pay", () => {
    expect(read("linkedin")).toMatchObject({ company: "Alder & Finch Properties", pay: { text: "$58K–$66K/year", min: 58_000, max: 66_000 } });
  });
  it("reads Company Name and Job Location, and only the town of an address", () => {
    expect(read("electric")).toMatchObject({ company: "Brightwell Electric", location: "Reno, NV" });
    expect(buildPostingRecord("Plumber\nJob Location: 41 Mill Rd, Reno, NV 89501.").location).toBe("Reno, NV");
  });
  it("reads a federal posting and euros with the sign last", () => {
    expect(read("usajobs")).toMatchObject({ location: "Moab, UT", responsibilities: ["Lead walks and talks for visitors", "Write exhibits"] });
    expect(read("french")).toMatchObject({ company: "Orvelle", pay: { text: "€48,000–€55,000/year" }, requiredItems: ["5 years with SQL", "French and English"] });
  });
});

describe("postings from other fields, second round", () => {
  const of = (posting: string) => buildPostingRecord(posting);
  it("lists unbulleted lines under Qualifications, also when one ends in \"preferred\" or \"is a plus\"", () => {
    const lines = "Responsibilities:\nWelcome visitors\nAnswer the phone\nQualifications:\nTwo years at a front desk, veterinary preferred\nComfortable with booking software\nSpanish is a plus\nTidy handwriting\nBenefits:\nPaid holidays";
    const record = of(`Clinic Receptionist\nAlder Creek Vets\nBoise, ID\n${lines}`);
    expect(record.requiredItems).toEqual(["Two years at a front desk, veterinary preferred", "Comfortable with booking software", "Tidy handwriting"]);
    expect(record.responsibilities).toEqual(["Welcome visitors", "Answer the phone"]);
  });
  it("still ends an unbulleted list at a preferred heading", () => {
    expect(of("Clerk\n\nQualifications\nTyping\nFiling\nPreferred qualifications\nShorthand\nLatin").requiredItems).toEqual(["Typing", "Filing"]);
  });
  it("reads LinkedIn's place beside the posting's age, and leaves the company's paragraph out of the duties", () => {
    const record = of("Pinemoor Freight Partners\nDispatch Coordinator\nTulsa, OK · 3 weeks ago · Over 100 applicants\n\nAbout the job\nPinemoor Freight Partners arranges flatbed shipping for steel mills across the whole Midwest and beyond.\n\nIn this role you'll book carriers, follow each load to its delivery and keep customers informed along the way.\n\nWhat you'll bring:\n- One year in dispatch");
    expect(record).toMatchObject({ title: "Dispatch Coordinator", company: "Pinemoor Freight Partners", location: "Tulsa, OK" });
    expect(record.responsibilities).toEqual(["In this role you'll book carriers, follow each load to its delivery and keep customers informed along the way."]);
  });
  it("reads \"You bring\", and every sentence under \"Your shift\"", () => {
    const record = of("Registered Nurse\n\nYour shift\nOn our 20-bed unit you will care for four adult patients each night. Check vital signs at every round. Teach families what to expect at home.\n\nYou bring\n• Active RN license\n• BLS certification");
    expect(record.requiredItems).toEqual(["Active RN license", "BLS certification"]);
    expect(record.responsibilities).toHaveLength(3);
    expect(of("Registered Nurse\n\nYour shift\nMonday to Friday, 7 a.m. to 3 p.m.\n\nYou bring\n• Active RN license").responsibilities).toEqual([]);
  });
  it("reads \"The work\" as duties, \"To be considered\" as requirements, and a range with a note beside each end", () => {
    const record = of("Third Grade Teacher\n\nThe work\nYou will plan and teach reading and math to a class of about 24 children.\n\nTo be considered\n- Valid teaching license\n- Classroom experience\n\nSalary\nDistrict schedule, $47,200 (Step 1) to $68,900 (Step 10) per year, by years of service.");
    expect(record.responsibilities).toEqual(["You will plan and teach reading and math to a class of about 24 children."]);
    expect(record.requiredItems).toEqual(["Valid teaching license", "Classroom experience"]);
    expect(record.pay).toMatchObject({ text: "$47,200–$68,900/year", min: 47_200, max: 68_900, period: "year" });
  });
  it("reads a civil-service announcement: employer, role, monthly pay, and the next capitals heading", () => {
    const record = of("CITY OF ELM HARBOR\nInvites applications for the position of\nBUDGET ANALYST II\n\nSALARY: $5,120.00 - $6,240.00 Monthly\n\nMINIMUM QUALIFICATIONS\nEducation: A bachelor's degree in finance or a closely related field.\n\nSUPPLEMENTAL INFORMATION\nThe best applicants are invited to an oral board.");
    expect(record).toMatchObject({ title: "BUDGET ANALYST II", company: "CITY OF ELM HARBOR", location: null, pay: { text: "$5,120.00–$6,240.00/month", period: "month" } });
    expect(record.requiredItems).toEqual(["Education: A bachelor's degree in finance or a closely related field."]);
    expect(of("Analyst\n\nSalary: $90,000 - $110,000, paid monthly").pay).toMatchObject({ period: "year" });
  });
  it("reads a cook's posting written as sentences", () => {
    const want = "We want someone who has at least a year on a busy line, holds a food handler card and can stand for eight hours.";
    const record = of(`Now hiring: Prep Cook!\n\nThe Brass Kettle is a small neighborhood kitchen on Pine Street in Salem, OR. Dinner five nights a week.\n\n${want} Speed matters less to us than care.`);
    expect(record).toMatchObject({ title: "Prep Cook", company: "The Brass Kettle", location: "Salem, OR" });
    expect(record.requiredItems).toEqual([want]);
  });
  it("leaves the company and place empty when the sentence does not settle them", () => {
    expect(of("Barista\n\nDenver is a university city in Denver, CO. Come and work.")).toMatchObject({ company: null, location: null });
    expect(of("Support Engineer\n\nNorthmere is a software company in Austin, TX. The team is spread out.")).toMatchObject({ company: "Northmere", location: null });
  });
  it("reads \"Where:\" only when it names a place", () => {
    expect(of("Warehouse Lead\nCompany: Rookfield\nWhere: Peoria, Illinois").location).toBe("Peoria, IL");
    expect(of("Warehouse Lead\nCompany: Rookfield\nWhere: our newest building").location).toBeNull();
  });
});

describe("facts that were left empty (#796)", () => {
  const of = (text: string) => buildPostingRecord(text);
  const hygienist = of(`Dental Hygienist - Sign-On Bonus!
Pinecrest Smiles is a three-chair family practice in Bend, OR, looking for a full-time hygienist.

What you'll do
- Clean teeth and take X-rays for eight patients a day
- Chart in Dentrix and explain home care in plain words

What we need
- Active Oregon dental hygiene license
- Two years of chairside work
- Spanish preferred

Pay is $38 to $44 per hour. We offer a 401(k) match up to 4% and a $600 uniform allowance.`);
  const librarian = of(`Youth Librarian
Harbor Point Public Library
Harbor Point, ME

Responsibilities
- Plan story times and a summer reading program
- Order picture books within a yearly budget

Requirements
- Master's degree in library science
- Experience with children in a public setting

Salary: $52,400 per year`);
  it("pay beside a benefits sentence, the practice in the first sentence, and a title without its bonus note", () => {
    expect(hygienist).toMatchObject({ title: "Dental Hygienist", company: "Pinecrest Smiles", location: "Bend, OR", pay: { min: 38, max: 44, period: "hour" } });
  });
  it("a library that stands alone under the title", () => {
    expect(librarian).toMatchObject({ title: "Youth Librarian", company: "Harbor Point Public Library", location: "Harbor Point, ME", pay: { min: 52400 } });
  });
  it("one preferred line is kept as preferred, never as a requirement", () => {
    expect(hygienist.preferred).toEqual(["Spanish preferred"]);
    expect(hygienist.requiredItems.join(" ")).not.toContain("Spanish");
  });
  it("a benefit's or the company's money is still not pay, also in a sentence after pay words", () => {
    for (const line of ["We offer great pay. We give a $600 uniform allowance.", "Competitive salary. Our 401(k) match is up to $5,000 a year.", "We raised $40,000,000 last year. Pay is competitive."]) expect(of(`Dental Hygienist\nCompany: Rookfield\n\n${line}`).pay, line).toBeNull();
  });
});
