// The base resume says the one thing that is missing, and reads a one-line job heading once (#579). Fictional resumes.
import { mammothHtmlToMarkdown, resumeSections } from "../electron/resume-sections";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { canonicalResumeDrifts, composeCanonicalResume, loadCanonicalResumeBaseline } from "../electron/canonical-resume";
import { saveResumeAddition } from "../electron/resume-additions";
import { experienceBulletLines, jobBlocks, jobHeadingParts, jobReadBack } from "../electron/resume-heading";
import { copyIntoResumes } from "../electron/resume-files";
import { pdfLinesToMarkdown } from "../electron/pdf-resume";
import { checkBaseResume } from "../electron/setup-readiness";
import { RESUME_PROBLEM, resumeJobsNote } from "../src/shared/readiness";

const HEADER = "**Rosa Delgado**\nTucson, AZ | rosa@example.com\n\n";
const JOBS = "**WORK EXPERIENCE**\n\nShift Supervisor, Northside Freight, Columbus OH, 2019 - present\n\n- Ran a crew of nine.\n- Cut late loads by a third.\n\nDock Worker, Bluefin Storage, Dayton OH, 2016 to 2019\n\n- Loaded trucks.\n\n";
const SKILLS = "**SKILLS**\n\nForklift, scheduling, Spanish\n\n";
const EDUCATION = "**EDUCATION**\n\nHigh School Diploma, Eastfield High, 2015\n";
const FILE = "resumes/Rosa.md";

let root = "";
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), "resume-read-")); await mkdir(join(root, "resumes")); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });
const write = (text: string) => writeFile(join(root, FILE), text);
const check = async (text: string) => { await write(text); return checkBaseResume(root, FILE); };

describe("a resume that can't be used says the one thing to fix", () => {
  it.each([
    ["nothing in it", " \n\n", "empty", "This file is empty"],
    ["no Skills", HEADER + JOBS + EDUCATION, "skills", "Skills"],
    ["no Education", HEADER + SKILLS + JOBS, "education", "Education"],
    ["no jobs", HEADER + SKILLS + EDUCATION, "jobs", "Work Experience"],
    ["no contact line", "**Rosa Delgado**\n\n" + SKILLS + JOBS + EDUCATION, "header", "name and a contact line"],
  ] as const)("%s", async (_name, text, code, heading) => {
    const result = await check(text);
    expect(result).toMatchObject({ ok: false, message: RESUME_PROBLEM[code] });
    const message = (result as { message: string }).message;
    expect(message).toContain(heading);
    for (const other of ["Skills", "Education", "Work Experience"].filter((name) => name !== heading)) expect(message).not.toContain(other);
  });

  it("still shows the rest of what it read when only Skills is missing", async () => {
    expect((await check(HEADER + JOBS + EDUCATION)).read).toMatchObject({ name: "Rosa Delgado", missing: "skills", jobs: [{ title: "Shift Supervisor" }, { title: "Dock Worker" }], education: "High School Diploma, Eastfield High, 2015" });
  });

  it("leaves the name empty when the resume starts with an address", async () => {
    expect((await check("14 Palm Street, Tucson\nrosa@example.com\n\n" + SKILLS + JOBS + EDUCATION)).read?.name).toBe("");
  });
});

describe("skills typed in setup", () => {
  it("make the resume usable, headed like the jobs, without changing the file", async () => {
    const text = HEADER + JOBS + EDUCATION;
    await write(text);
    expect((await checkBaseResume(root, FILE)).ok).toBe(false);
    await saveResumeAddition(root, FILE, "skills", "food safety\n- ordering\n**Spanish**\n");
    const read = await checkBaseResume(root, FILE);
    expect(read).toMatchObject({ ok: true, read: { skills: "food safety, ordering, Spanish", missing: null } });
    expect(await readFile(join(root, FILE), "utf8")).toBe(text);
    const baseline = await loadCanonicalResumeBaseline(root, FILE);
    const resume = composeCanonicalResume(baseline, { skillsLines: baseline.originalSkillsLines, employers: baseline.employers.map(({ name, originalBullets }) => ({ name, bullets: originalBullets })) });
    expect(resume).toContain("**SKILLS**\n\nfood safety, ordering, Spanish\n\n**WORK EXPERIENCE**");
    expect(canonicalResumeDrifts(resume, baseline)).toEqual([]);
  });

  it("never read as a heading, and never replace a Skills section the file has", async () => {
    await write(HEADER + JOBS + EDUCATION);
    await saveResumeAddition(root, FILE, "skills", "LEADERSHIP\nCPR");
    expect((await checkBaseResume(root, FILE)).read).toMatchObject({ skills: "LEADERSHIP, CPR." });
    await saveResumeAddition(root, FILE, "skills", "Expertise");
    expect((await checkBaseResume(root, FILE)).ok).toBe(true);
    expect((await check(HEADER + SKILLS + JOBS + EDUCATION)).read?.skills).toBe("Forklift, scheduling, Spanish");
  });

  it("can be edited: setup gets the saved words, and saving again replaces them (#598)", async () => {
    const text = HEADER + JOBS + EDUCATION;
    await write(text);
    await saveResumeAddition(root, FILE, "skills", "food safty, ordering");
    expect((await checkBaseResume(root, FILE)).read?.typed).toEqual({ skills: "food safty, ordering" });
    await saveResumeAddition(root, FILE, "skills", "food safety, ordering");
    expect((await checkBaseResume(root, FILE)).read).toMatchObject({ skills: "food safety, ordering", typed: { skills: "food safety, ordering" } });
    expect((await loadCanonicalResumeBaseline(root, FILE)).originalSkillsLines).toEqual(["food safety, ordering"]);
    expect(await readFile(join(root, FILE), "utf8")).toBe(text);
    // Once the file has its own Skills section, there is nothing of the user's to edit here.
    expect((await check(HEADER + SKILLS + JOBS + EDUCATION)).read?.typed.skills).toBeUndefined();
  });

  it("asks for one section at a time, and refuses an empty answer", async () => {
    await write(HEADER + JOBS);
    await expect(saveResumeAddition(root, FILE, "skills", " \n- ")).rejects.toThrow("Type at least one skill.");
    await saveResumeAddition(root, FILE, "skills", "Forklift");
    expect((await checkBaseResume(root, FILE)).read?.missing).toBe("education");
    await saveResumeAddition(root, FILE, "education", "High School Diploma, 2015");
    expect(await checkBaseResume(root, FILE)).toMatchObject({ ok: true, read: { skills: "Forklift", education: "High School Diploma, 2015" } });
  });
});

describe("a job written on one line", () => {
  it("names each part once and keeps the line as written on the resume", async () => {
    const result = await check(HEADER + SKILLS + JOBS + EDUCATION);
    expect(result.read?.jobs).toEqual([
      { title: "Shift Supervisor", detail: "Northside Freight, Columbus OH · 2019 - present" },
      { title: "Dock Worker", detail: "Bluefin Storage, Dayton OH · 2016 to 2019" },
    ]);
    expect((result as { lines: string[] }).lines[0]).toBe("Shift Supervisor · Northside Freight, Columbus OH · 2019 - present (2 bullets)");
    const baseline = await loadCanonicalResumeBaseline(root, FILE);
    expect(baseline.employers[0]).toMatchObject({ name: "Northside Freight", title: "Shift Supervisor", dateRange: "2019 - present", location: "Columbus OH", protectedLines: ["Shift Supervisor, Northside Freight, Columbus OH, 2019 - present"] });
    expect(composeCanonicalResume(baseline, { skillsLines: ["Forklift"], employers: baseline.employers.map(({ name, originalBullets }) => ({ name, bullets: originalBullets })) })).toContain("\nShift Supervisor, Northside Freight, Columbus OH, 2019 - present\n- Ran a crew");
  });

  it.each([
    [["**Larkfield Home Goods** — Shift Lead | Aug 2022 – Present"], "Shift Lead", "Larkfield Home Goods · Aug 2022 – Present"],
    [["**Registered Nurse**, Mercy Clinic, Dayton, OH\tMar 2020 - Jun 2022"], "Registered Nurse", "Mercy Clinic, Dayton, OH · Mar 2020 - Jun 2022"],
    [["Acme Tools, Inc., Remote", "Sales Manager, 2018 – 2020"], "Sales Manager", "Acme Tools, Inc., Remote · 2018 – 2020"],
    [["Director of Nursing | Harbor Hospital | 01/2019 - 02/2021"], "Director of Nursing", "Harbor Hospital · 01/2019 - 02/2021"],
  ])("reads %s", (lines, title, detail) => { expect(jobReadBack(lines)).toEqual({ title, detail }); });

  it("shows the line once, as written, when the parts can't be told apart", async () => {
    for (const line of ["Wonder Weaver, Moon Loft, 2019 - 2021", "Manager, Sales, Acme Tools, 2019 - 2021", "Store Manager, Home Depot Manager, 2019 - 2021"]) {
      expect(jobHeadingParts([line]), line).toBeNull();
      expect(jobReadBack([line])).toEqual({ title: line, detail: null });
    }
    await write(HEADER + SKILLS + "**Experience**\n\nWonder Weaver, Moon Loft, 2019 - 2021\n\n- Wove.\n\n" + EDUCATION);
    expect((await loadCanonicalResumeBaseline(root, FILE)).employers[0]).toMatchObject({ name: "Wonder Weaver, Moon Loft", dateRange: "2019 - 2021" });
  });
});

describe("bullets typed as a character in a Word file", () => {
  it("are read as bullets, so the next job is still a job", () => {
    const markdown = mammothHtmlToMarkdown("<p><strong>Experience</strong></p><p>Line Cook, Harbor Grill, 2021 - 2024</p><p>\t•\tCooked 120 covers a night.</p><p>Prep Cook, Juniper Cafe, 2019 - 2021</p><p>• Prepared sauces.</p>");
    expect(experienceBulletLines(markdown)).toEqual({ all: ["Cooked 120 covers a night.", "Prepared sauces."], firstEmployer: ["Cooked 120 covers a night."] });
  });
});

const twoJobs = (bullet: string) => `<p><strong>Experience</strong></p><p>Foreman, Harbor Works, 2021 - 2024</p><p>${bullet}Ran a crew of nine</p><p>${bullet}Cut late loads by a third</p><p>Dock Worker, Bluefin Storage, 2016 - 2019</p><p>${bullet}Loaded trucks</p>`;

describe("bullets typed as any other character (tester round 8)", () => {
  it.each(["➢ ", "✓\t", "◆", "– ", "o\t", "o ", "\uF0D8 ", "\uF0A7", "§\t", "Ø ", "ü\t", "v\t", "<strong>➢</strong> ", "<strong>o</strong>\t"])("%j keeps both jobs, in Word and Markdown", async (bullet) => {
    const markdown = mammothHtmlToMarkdown(twoJobs(bullet));
    const result = await check(HEADER + SKILLS + markdown + "\n\n" + EDUCATION);
    expect(result.read?.jobs.map((job) => job.title)).toEqual(["Foreman", "Dock Worker"]);
    expect(result.read?.note).toBeNull();
    expect((await loadCanonicalResumeBaseline(root, FILE)).employers.map((job) => job.originalBullets)).toEqual([["Ran a crew of nine", "Cut late loads by a third"], ["Loaded trucks"]]);
  });

  it("keeps bold words in a bullet, and lines that only look like one", async () => {
    await check(HEADER + SKILLS + "**Experience**\n\nOverlook Works\nForeman\n– 2019 to 2021\n\n➢ **Safety:** no accidents\n\n" + EDUCATION);
    expect((await loadCanonicalResumeBaseline(root, FILE)).employers).toMatchObject([{ protectedLines: ["Overlook Works", "Foreman", "– 2019 to 2021"], originalBullets: ["**Safety:** no accidents"] }]);
  });

  it("are read from a PDF too", () => {
    const line = (text: string, x: number) => ({ segments: [{ text, bold: false }], x, size: 10, page: 1 });
    for (const glyph of ["◆ ", "o ", "\uF0D8 ", "➢ "]) {
      expect(pdfLinesToMarkdown([line("Foreman, Harbor Works, 2021 - 2024", 50), line(`${glyph}Ran a crew`, 60), line("Dock Worker, Bluefin, 2016 - 2019", 50), line(`${glyph}Loaded trucks`, 60)]))
        .toBe("Foreman, Harbor Works, 2021 - 2024\n- Ran a crew\nDock Worker, Bluefin, 2016 - 2019\n- Loaded trucks");
    }
  });
});

describe("a job that can't be read is said, not left out in silence", () => {
  const read = async (jobs: string) => (await check(HEADER + SKILLS + "**Experience**\n\n" + jobs + "\n\n" + EDUCATION));
  it.each([
    ["an unknown bullet mark", "Foreman, Harbor Works, 2021 - 2024\n»» Ran a crew\n»» Cut late loads\nDock Worker, Bluefin Storage, 2016 - 2019\n»» Loaded trucks"],
    ["plain sentences between two jobs", "Foreman, Harbor Works, 2021 - 2024\nRan a crew of nine.\nCut late loads by a third.\nDock Worker, Bluefin Storage, 2016 - 2019\n- Loaded trucks"],
    ["one job with plain sentences", "Foreman, Harbor Works, 2021 - 2024\nRan a crew of nine and cut late loads by a third."],
  ])("%s", async (_name, jobs) => {
    const result = await read(jobs);
    expect(result.read?.note).toContain("A job or its bullets may be missing. The lines under “Foreman” don't");
    expect((result as { lines: string[] }).lines.some((line) => line.startsWith("Note: A job or its bullets may be missing."))).toBe(true);
  });
  it.each([
    ["dates of the employer above the role's", "**Acme Tools, Inc.** 2015 – 2022\nColumbus, OH\nManager, 2019 – 2022\n- Led a team."],
    ["a company line under the heading", "**Acme Tools** | 2015 – 2022\nA regional maker of hand tools with nine shops in three states.\n- Led a team."],
    ["a job without bullets", "Foreman, Harbor Works, 2021 - 2024\n- Ran a crew.\n\nDock Worker, Bluefin Storage, 2016 - 2019"],
  ])("is not said for %s", async (_name, jobs) => { expect((await read(jobs)).read?.note).toBeNull(); });
});

describe("setup says when it may have missed a job (#698)", () => {
  const DRIVER = "**Driver**\nValley Cabs, 2020 - present\n- Drove.\n\n";
  const read = async (jobs: string, after = "") => (await check(HEADER + SKILLS + "## Experience\n\n" + jobs + "\n\n" + EDUCATION.replace("**EDUCATION**", "## Education") + after)).read!;

  it.each([
    ["a career break run into the next job", DRIVER + "Career Break, 2018 - 2020\n\n**Clerk**\nFern Dental, 2014 - 2018\n- Filed.", "", "Career Break, 2018 - 2020"],
    ["two jobs without bullets", "Cook\nJuniper Cafe, 2019 - 2021\nServer\nElm Grill, 2018 - 2019\n- Served.", "", "Cook"],
    ["seasons without bullets", "**Harvest Hand**\nQuail Vineyards, Summer 2019\n**Ski Instructor**\nBogus Peak, Winter 2018", "", "Harvest Hand"],
    ["a job typed as a bullet", DRIVER + "- Packer, Dune Supply, 2014 - 2016\n- Packed.", "", "Driver"],
    ["earlier jobs on one line", DRIVER + "Previously: Cook at Elm Grill (2016 - 2018), Server at Juniper Cafe (2014 - 2016)", "", "Previously: Cook at Elm Grill (2016 - 2018), Server at Juniper Cafe (2014 - 2016)"],
    ["numbered bullets", "Office Manager at Dune Supply, 2019 - present\n1. Ordered supplies\n2. Ran payroll\nReceptionist at Fern Dental, 2015 - 2019\n1. Answered phones", "", "Office Manager at Dune Supply, 2019 - present"],
    ["an earlier job named on the same line", "Auto Technician, Precision Motors, Madison WI (2020–present); previously Lube Tech at QuickLane, Madison WI (2018–2020)\n- Diagnosed faults.", "", "Auto Technician, Precision Motors, Madison WI (2020–present); previously Lube Tech at QuickLane, Madison WI (2018–2020)"],
    ["a job told in one paragraph each", "Project Manager at Stonebridge Builders from 2020 to the present. I run residential builds.\nSite Foreman at Ridgeline Homes from 2016 to 2020. I led framing crews.", "", "Project Manager at Stonebridge Builders from 2020 to the present. I run residential builds."],
    ["earlier work below volunteer work", DRIVER + "## Volunteer\nBlood Drive Lead, Red Cross, 2018 - 2020\n\n## Earlier Work\nHome Health Aide, Comfort Keepers, 2012 - 2014\n- Visited clients.", "", "Home Health Aide, Comfort Keepers, 2012 - 2014"],
    ["the end of a bullet read as a job", DRIVER + "Coordinated discharge plans\n- Trained staff\n\n**Clerk**\nFern Dental, 2014 - 2018\n- Filed.", "", "Coordinated discharge plans"],
    ["a plain section name read as a job", DRIVER + "Certifications\nACLS Instructor, 2020\n\nLicensed Practical Nurse\n2015 - 2019\nSunrise Home\n- Gave meds.", "", "Certifications"],
    ["an employer whose name sounds like a section", DRIVER + "**Training Solutions Inc**\nMedical Assistant, 2017 - 2020\n- Took vitals.", "", "Medical Assistant, 2017 - 2020"],
    ["a title that sounds like a section, without dates", DRIVER + "**Training Manager**\nDune Supply\n- Trained staff.", "", "Training Manager"],
    ["a job below volunteer work among the jobs", DRIVER + "**VOLUNTEER WORK**\nPantry helper, 2019\n\n**Packer**\nDune Supply, 2014 - 2016\n- Packed.", "", "Dune Supply, 2014 - 2016"],
    ["jobs continued below another section", DRIVER + "## Volunteer Work\nPantry helper, 2019\n\n## EXPERIENCE (cont.)\nPacker, Dune Supply, 2014 - 2016\n- Packed.", "", "Packer, Dune Supply, 2014 - 2016"],
    ["more jobs below Education", DRIVER, "\n## Additional Experience\n**Packer**\nDune Supply, 2014 - 2016\n- Packed.\n", "Dune Supply, 2014 - 2016"],
    ["military service in a section of its own", DRIVER, "\n## Military Service\nSupply Specialist, US Army, 2012 - 2016\n", "Supply Specialist, US Army, 2012 - 2016"],
  ])("%s", async (_name, jobs, after, heading) => {
    const { note } = await read(jobs, after);
    expect(note).toContain(`“${heading}”`);
  });

  it.each([
    ["promotions below one employer's dates", "**Mercy Hospital** | Dayton, OH | 2015 – Present\nCharge Nurse, 2019 – Present\nRegistered Nurse, 2015 – 2019\n- Led a unit.", 1],
    ["roles listed below one employer", "Harbor Hotel, Boise, ID\nFront Desk Manager, 2020 - present\nFront Desk Lead, 2018 - 2020\nFront Desk Agent, 2016 - 2018\n- Welcomed guests.", 1],
    ["two date ranges for one job", "**Server**\nElm Grill, 2016 - 2018, 2020 - 2021\n- Served.", 1],
    ["short years and seasons", "Teacher, Maple Elementary, Reno NV, 2019-20\n- Taught.\n\nLifeguard, City Pool, May – August 2018\n- Watched.\n\nSki Instructor, Bogus Peak, Winter 2016\n- Taught.", 3],
    ["an employer's line that ends in initials", DRIVER + "Smith & Sons, L.L.C.\nStock Clerk\n2014 - 2016\n- Stocked.", 2],
    ["other sections with titles and dates", DRIVER + "## Trade Certifications\nCertified Welder, AWS, 2019 - 2025\n\n## Volunteer Experience\n**Coach**\nYouth League, 2018 - 2020\n- Ran practices.\n\n**Event Coordinator**\nFood Bank, 2015 - 2018\n- Planned.\n\n## Projects\nLead Developer, Garden Map, 2020 - 2021", 1],
  ])("and says nothing for %s", async (_name, jobs, count) => {
    const result = await read(jobs);
    expect(result.note).toBeNull();
    expect(result.jobs).toHaveLength(count);
  });

  it("every role under one employer is shown, and every note says first that a job may be missing", async () => {
    expect((await read("Harbor Hotel, Boise, ID\nDesk Manager, 2020 - present\nDesk Lead, 2018 - 2020\nDesk Agent, 2016 - 2018\n- Welcomed guests.")).jobs).toEqual([{ title: "Harbor Hotel, Boise, ID · Desk Manager, 2020 - present · Desk Lead, 2018 - 2020 · Desk Agent, 2016 - 2018", detail: null }]);
    for (const doubt of ["bullets", "heading", "outside"] as const) expect(resumeJobsNote("X", false, doubt)).toMatch(/^A job (?:or its bullets )?may be missing\. /);
  });

  it("nor for training listed under Education", async () => {
    expect((await read(DRIVER, "Certified Nursing Assistant, Dayton Tech, 2016 - 2017\nTeaching Assistant, Ohio State University, 2014 - 2016\n")).note).toBeNull();
  });

  it("jobs told in sentences are each a job, on one line or two, and setup still asks for bullets", async () => {
    const jobs = await read("Foreman, Harbor Works, 2021 - 2024\nRan a crew of nine and kept the yard safe.\nDock Worker, Bluefin Storage, 2016 - 2019\nLoaded trucks all night.\n\n**Shift Lead**\nBasalt Foods, 2014 - 2016\nLed the night shift and wrote notes.");
    expect(jobs.jobs.map((job) => job.title)).toEqual(["Foreman", "Dock Worker", "Shift Lead"]);
    expect(jobs.note).toContain("“Foreman”");
    // A company's description between its dates and the role's never makes two jobs.
    expect((await read("**Acme Tools** | 2015 – 2022\nA regional maker of hand tools with nine shops in three states.\nManager, Retail, 2019 – 2022\n- Led a team."))).toMatchObject({ note: null, jobs: [expect.anything()] });
  });

  it("jobs that are list items themselves are read", async () => {
    expect(await read("- Foreman, Harbor Works, 2021 - 2024\n  - Ran a crew.\n- Dock Worker, Bluefin Storage, 2016 - 2019\n  - Loaded trucks.")).toMatchObject({ note: null, jobs: [{ title: "Foreman" }, { title: "Dock Worker" }] });
  });

  it("a job right below a Skills line is listed as a job, with nothing to warn about", async () => {
    const { jobs, note } = (await check(HEADER + "## Experience\n\nTutor, Kumon, 2019 - present\n- Taught math\nSkills: grading, planning\nTeacher: Lincoln School, 2015 - 2019\n\n## Education\nState College, 2012\n")).read!;
    expect(jobs).toHaveLength(2);
    expect(jobs[1]!.title).toContain("Teacher: Lincoln School");
    expect(note).toBeNull();
  });
});

describe("headings that are sections, not jobs", () => {
  const jobsOf = (result: Awaited<ReturnType<typeof check>>) => result.read?.jobs.map((job) => job.title);
  it("Academic Background is Education, and Key Competencies is Skills", async () => {
    const result = await check(HEADER + SKILLS.replace("SKILLS", "KEY COMPETENCIES") + JOBS + EDUCATION.replace("EDUCATION", "ACADEMIC BACKGROUND"));
    expect(result).toMatchObject({ ok: true, read: { skills: "Forklift, scheduling, Spanish", education: "High School Diploma, Eastfield High, 2015" } });
    expect(jobsOf(result)).toEqual(["Shift Supervisor", "Dock Worker"]);
  });
  it("Qualifications is Education when it names the schooling and nothing else does", async () => {
    const result = await check(HEADER + SKILLS + JOBS + EDUCATION.replace("EDUCATION", "QUALIFICATIONS"));
    expect(result).toMatchObject({ ok: true, read: { education: "High School Diploma, Eastfield High, 2015" } });
    expect(jobsOf(result)).toEqual(["Shift Supervisor", "Dock Worker"]);
  });
  it("Qualifications is otherwise a section kept as written, wherever it is", async () => {
    const own = "**QUALIFICATIONS**\n\nCalm under pressure; MS Office\n\n";
    for (const text of [HEADER + SKILLS + JOBS + own + EDUCATION, HEADER + own + SKILLS + JOBS + EDUCATION]) {
      expect(jobsOf(await check(text))).toEqual(["Shift Supervisor", "Dock Worker"]);
      const baseline = await loadCanonicalResumeBaseline(root, FILE);
      expect(baseline.headerLines).toHaveLength(2);
      expect(baseline.extraSections).toEqual([{ headingLine: "**QUALIFICATIONS**", lines: ["Calm under pressure; MS Office"] }]);
      const resume = composeCanonicalResume(baseline, { skillsLines: baseline.originalSkillsLines, employers: baseline.employers.map(({ name, originalBullets }) => ({ name, bullets: originalBullets })) });
      expect(resume).toContain("**QUALIFICATIONS**\n\nCalm under pressure; MS Office");
      expect(canonicalResumeDrifts(resume, baseline)).toEqual([]);
    }
  });
});

describe("headings people leave out or repeat (#668)", () => {
  const OPEN = "DANA  REYES\ndana@example.com   |  555-0142 |  Columbus, OH\n\nWard Coordinator ,  Riverside General Hospital        March 2019 - present\n•  keep the bed board up to date\n-  answer phones, direct visitors\n\nReceptionist - Elm Street Clinic    2016–2019\n* booked appointments\n";
  const REST = "EXPERIENCE (cont.)\nRetail Assistant, Parker Homewares  2012 to 2016\n\nEducation\nHigh school diploma 2009\nSkills: MS Word, Excel (basic), Epic\n";

  it("jobs right under the contact line are Experience, and the file isn't changed", async () => {
    const result = await check(OPEN + REST);
    expect(result).toMatchObject({ ok: true });
    expect(result.read).toMatchObject({ jobs: [{ title: "Ward Coordinator" }, { title: "Receptionist" }, { title: "Retail Assistant" }] });
    expect(JSON.stringify(result.read)).not.toMatch(/cont\./);
    expect(await readFile(join(root, FILE), "utf8")).toBe(OPEN + REST);
    const baseline = await loadCanonicalResumeBaseline(root, FILE);
    const resume = composeCanonicalResume(baseline, { skillsLines: baseline.originalSkillsLines, employers: baseline.employers.map(({ name, originalBullets }) => ({ name, bullets: originalBullets })) });
    expect(resume).toMatch(/Work Experience\s+Ward Coordinator[\s\S]*Education\s+High school diploma 2009\s+Skills\s+MS Word, Excel \(basic\), Epic/);
    expect(canonicalResumeDrifts(resume, baseline)).toEqual([]);
  });

  it("a repeated heading goes with a heading above it too, in the resume's own style", () => {
    const text = HEADER + JOBS + "**EXPERIENCE, CONTINUED**\n\nPacker, Bluefin Storage, 2010 - 2012\n\n- Packed.\n\n" + SKILLS + EDUCATION;
    const { sections } = resumeSections(text);
    expect(sections.map((section) => section.headingLine)).toEqual(["**WORK EXPERIENCE**", "**SKILLS**", "**EDUCATION**"]);
    expect(sections[0]!.lines.join("\n")).not.toMatch(/CONTINUED/);
    expect(resumeSections(HEADER + JOBS.replace("**WORK EXPERIENCE**\n\n", "") + SKILLS + EDUCATION).sections[0]!.headingLine).toBe("**WORK EXPERIENCE**");
  });

  it("a job above a continued Experience is never lost without a word", async () => {
    const text = HEADER + "Northside Freight - Shift Supervisor\n2019 - present\n\n- Ran a crew of nine.\n\nEXPERIENCE (cont.)\n\nDock Worker, Bluefin Storage, 2015 - 2019\n\n- Loaded trucks.\n\n" + SKILLS + EDUCATION;
    expect(await check(text)).toMatchObject({ ok: false, message: RESUME_PROBLEM.jobs });
    expect(await check(text.replace("EXPERIENCE (cont.)\n\n", ""))).toMatchObject({ ok: false, message: RESUME_PROBLEM.jobs });
  });

  it("work under another heading is never read as a job", () => {
    for (const heading of ["## Projects", "**VOLUNTEER WORK**", "Volunteer Work", "Selected Projects"]) {
      const text = HEADER + `${heading}\n\nEvent Coordinator, Garden Map Project, 2020 - 2021\n\n- Planned six events.\n\n` + SKILLS + EDUCATION;
      expect(resumeSections(text).sections.map((section) => section.key), heading).not.toContain("experience");
    }
  });

  it("a Skills line is found under the contact line, and beside a Languages line", () => {
    const top = resumeSections(HEADER + "Skills: forklift, radio\n\n" + JOBS + EDUCATION).sections;
    expect(top.map((section) => section.key)).toEqual(["skills", "experience", "education"]);
    const pair = resumeSections(HEADER + JOBS + EDUCATION + "Skills: forklift, radio\nLanguages: Spanish\n").sections;
    expect(pair.at(-1)).toMatchObject({ key: "skills", lines: expect.arrayContaining(["forklift, radio", "Languages: Spanish"]) });
  });

  it.each([
    ["bold titles", "**Shift Supervisor**\nNorthside Freight, 2019 - present", "**Project Manager**\nBluefin Storage, 2016 - 2019"],
    ["heading titles", "### Shift Supervisor\nNorthside Freight, 2019 - present", "### Dock Worker\nBluefin Storage, 2016 - 2019"],
    ["one-line jobs", "**Shift Supervisor, Northside Freight, 2019 - present**", "**Dock Worker, Bluefin Storage, 2016 - 2019**"],
  ])("a list under a job stays with that job and is never a job itself: %s (#692)", (_name, first, second) => {
    const { sections } = resumeSections(`${HEADER}${SKILLS}## Experience\n\n${first}\n- Ran a crew of nine.\nSkills: scheduling, radio\n\n**Languages:** Spanish, English\n\n${second}\n- Loaded trucks.\n\n${EDUCATION}`);
    const lines = sections.find((section) => section.key === "experience")!.lines;
    expect(lines).toContain("- Skills: scheduling, radio");
    expect(lines).toContain("- Languages: Spanish, English");
    const blocks = jobBlocks(lines);
    expect(blocks.map((block) => [block.heading.length > 0, block.bullets.length])).toEqual([[true, 3], [true, 1]]);
    expect(blocks[1]!.heading.join("\n")).toBe(second);
  });

  it.each(["Project Manager", "Training Specialist", "Volunteer Coordinator"])("a job titled %s is a job, while a section with such a name stays one (#692)", (title) => {
    const { sections } = resumeSections(`${HEADER}${SKILLS}## Experience\n\n**Shift Supervisor**\nNorthside Freight, 2019 - present\n- Ran a crew of nine.\n\n**${title}**\nBluefin Storage, 2016 - 2019\n- Planned dock moves.\n\n**Volunteer Work**\nPantry Helper, Eastfield Pantry, 2014 - 2015\n- Sorted food.\n\n${EDUCATION}`);
    expect(sections.map((section) => section.key)).toEqual(["skills", "experience", "extra", "education"]);
    expect(jobBlocks(sections[1]!.lines).map((block) => block.heading[0])).toEqual(["**Shift Supervisor**", `**${title}**`]);
  });

  it.each([
    ["dates after a gap", "**Project Manager**\n\nCedar Print, 2015 - 2018"],
    ["dates on a third line", "**Project Manager**\nCedar Print\n2015 - 2018"],
    ["an addition in brackets", "**Volunteer Coordinator (Part-time)**\nCedar Print, 2015 - 2018"],
    ["a team after the title", "**Training Specialist, Field Operations**\nCedar Print, 2015 - 2018"],
  ])("a job whose title sounds like a section is kept with %s (#692)", (_name, job) => {
    for (const jobs of [`${job}\n\n- Planned press runs.\n\n**Barista**\nBean Yard, 2014 - 2015\n- Made drinks.`, `**Barista**\nBean Yard, 2018 - 2019\n- Made drinks.\n\n${job}\n- Planned press runs.`]) {
      const { sections } = resumeSections(`${HEADER}${SKILLS}## Experience\n\n${jobs}\n\n${EDUCATION}`);
      expect(jobBlocks(sections.find((section) => section.key === "experience")!.lines)).toHaveLength(2);
    }
  });

  it.each([
    ["a lower-case company after a gap", "- Sold shoes to runners\n\nadidas\n\nStore Lead\n\n2015 - 2018\n\n- Ran the till."],
    ["a lower-case company right below", "- Sold shoes to runners\nlululemon\nStore Lead, 2015 - 2018\n- Ran the till."],
    ["a company set in further than the bullet", "- Sold shoes to runners\n  Northwind Outdoor\n  Store Lead\n  2015 - 2018\n- Ran the till."],
    ["a company without dates", "- Sold shoes to runners\n  kipp schools\n  Store Lead\n- Ran the till."],
  ])("%s starts a job and never joins the bullet above (#692)", (_name, rest) => {
    const { sections } = resumeSections(`${HEADER}${SKILLS}## Experience\n\n**Clerk**\nBean Yard, 2018 - 2019\n${rest}\n\n${EDUCATION}`);
    const blocks = jobBlocks(sections.find((section) => section.key === "experience")!.lines);
    expect(blocks.map((block) => block.bullets)).toEqual([["Sold shoes to runners"], ["Ran the till."]]);
  });

  it("jobs typed as 'Teacher: Lincoln School, 2015 - 2019' below a Skills line are never skills (#698)", () => {
    const { sections } = resumeSections(`${HEADER}Work Experience\nAcme | Teacher | 2019 - Present\n- Taught math\nSkills: grading, planning\nTeacher: Lincoln School, 2015 - 2019\nTutor: Bright Math, 2012 - 2015\n\n${EDUCATION}`);
    expect(sections.find((section) => section.key === "skills")).toBeUndefined();
    expect(sections.find((section) => section.key === "experience")!.lines.join("\n")).toContain("Tutor: Bright Math");
  });

  it("the only Skills line, right under the last job, is the resume's skills (#684)", async () => {
    const text = HEADER + JOBS.trimEnd() + "\nSkills: forklift, radio\n\n" + EDUCATION;
    const { sections } = resumeSections(text);
    expect(sections.map((section) => section.key)).toEqual(["experience", "skills", "education"]);
    expect(sections[0]!.lines.join("\n")).not.toContain("forklift");
    expect(await check(text)).toMatchObject({ ok: true, employers: 2 });
  });

  it("doesn't guess: a job's own skills, several skills lines, or text without a job stay as written", () => {
    const first = JOBS.replace("Dock Worker", "Skills: forklift, radio\n\nDock Worker");
    const perJob = HEADER + first + EDUCATION;
    expect(resumeSections(perJob).sections.map((section) => section.key)).toEqual(["experience", "education"]);
    // Bold job lines look like headings; the second job still belongs to the jobs.
    const bold = resumeSections(HEADER + first.replace(/^(Dock Worker.*)$/m, "**$1**") + EDUCATION).sections;
    expect(bold.map((section) => section.key)).toEqual(["experience", "education"]);
    // A heading of its own below the line could be the next job: it is never taken for skills.
    for (const next of ["### Dock Worker\nBluefin Storage, 2016 - 2019", "**Project Manager**\nBluefin Storage, 2016 - 2019", "Languages: Spanish\n\nVolunteer Work"]) {
      const text = HEADER + "**WORK EXPERIENCE**\n\n### Shift Supervisor\nNorthside Freight, 2019 - present\n- Ran a crew.\nSkills: radio\n\n" + next + "\n- Loaded trucks.\n\n" + EDUCATION;
      expect(resumeSections(text).sections.map((section) => section.key), next).not.toContain("skills");
    }
    const both = HEADER + first + "Skills: loading\n\n" + EDUCATION;
    expect(resumeSections(both).sections.map((section) => section.key)).toEqual(["experience", "education"]);
    const more = HEADER + JOBS + EDUCATION + "Skills: forklift\nEvening course, bookkeeping, 2017\n";
    expect(resumeSections(more).sections.map((section) => section.key)).toEqual(["experience", "education"]);
    const summary = HEADER + "Calm coordinator since 2019 - present\n\n" + SKILLS + EDUCATION;
    expect(resumeSections(summary).sections.map((section) => section.key)).toEqual(["skills", "education"]);
  });
});

describe("the name and contact lines", () => {
  it.each([
    ["Pat Doe | pat@example.com | 555-0100", "Pat Doe"],
    ["**Pat Doe** pat@example.com", "Pat Doe"],
    ["Pat Doe, Phone: (555) 010-0199", "Pat Doe"],
    ["ŁUKASZ WÓJCIK • lukasz@example.com", "Łukasz Wójcik"],
    ["CURRICULUM VITAE\nPat Doe\npat@example.com", "Pat Doe"],
    ["# Curriculum Vitae\n**PAT DOE** | pat@example.com", "Pat Doe"],
  ])("%j", async (header, name) => {
    const result = await check(`${header}\n\n${SKILLS}${JOBS}${EDUCATION}`);
    expect(result).toMatchObject({ ok: true, read: { name } });
    // The line stays as written on every resume.
    const baseline = await loadCanonicalResumeBaseline(root, FILE);
    expect(composeCanonicalResume(baseline, { skillsLines: ["Forklift"], employers: baseline.employers.map(({ name: employer, originalBullets }) => ({ name: employer, bullets: originalBullets })) }).startsWith(`${header}\n\n`)).toBe(true);
  });
  it("still asks when one of the two is missing", async () => {
    for (const header of ["Pat Doe", "pat@example.com | 555-010-0100"]) expect(await check(`${header}\n\n${SKILLS}${JOBS}${EDUCATION}`)).toMatchObject({ ok: false, message: RESUME_PROBLEM.header });
  });
});

describe("the name a chosen resume gets in resumes/", () => {
  it("never pairs it with another format's file, never replaces one, and keeps every letter", async () => {
    const source = join(root, "from");
    await mkdir(source);
    const add = async (name: string) => { await writeFile(join(source, name), name); return basename(await copyIntoResumes(join(root, "resumes"), join(source, name))); };
    expect(await add("alex.docx")).toBe("alex.docx");
    expect(await add("alex.PDF")).toBe("alex-2.pdf");
    expect(await add("alex.docx")).toBe("alex-3.docx");
    expect(await add("Łukasz CV.docx")).toBe("Łukasz-CV.docx");
    expect(await readFile(join(root, "resumes", "alex.docx"), "utf8")).toBe("alex.docx");
  });
});
