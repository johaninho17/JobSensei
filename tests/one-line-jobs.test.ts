// What ordinary resumes need from first setup (#610): jobs written on one line without bullets, no education to list,
// an old Word file, and advice that fits the file. Fictional people and employers only.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { finalizeApplication } from "../electron/application-finalize";
import { canonicalResumeDrifts, composeCanonicalResume, loadCanonicalResumeBaseline } from "../electron/canonical-resume";
import { buildContextManifest } from "../electron/context";
import { bulletPlanLine, createEvidenceSnapshot } from "../electron/evidence-snapshot";
import { saveResumeAddition } from "../electron/resume-additions";
import { copyIntoResumes } from "../electron/resume-files";
import { jobReadBack } from "../electron/resume-heading";
import { mammothHtmlToMarkdown } from "../electron/resume-sections";
import { checkBaseResume } from "../electron/setup-readiness";
import { FirstSetup } from "../src/renderer/FirstSetup";
import { messageOf } from "../src/renderer/app-shared";
import { OLD_WORD_FILE, readinessSchema } from "../src/shared/readiness";

const HEADER = "**Marek Sample**\nmarek@example.com | 555-010-0100\n\n";
const SKILLS = "**Skills**\n\nForklift, scheduling\n\n";
const EDUCATION = "\n\n**Education**\n\nHigh School Diploma, Eastfield High, 2004\n";
const FILE = "resumes/Marek.md";

let root = "";
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), "one-line-")); await mkdir(join(root, "resumes")); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });
const check = async (text: string) => { await writeFile(join(root, FILE), text); return checkBaseResume(root, FILE); };
const compose = (baseline: Awaited<ReturnType<typeof loadCanonicalResumeBaseline>>) => composeCanonicalResume(baseline, { skillsLines: baseline.originalSkillsLines, employers: baseline.employers.map(({ name, originalBullets }) => ({ name, bullets: originalBullets })) });

describe("jobs written on one line, without bullets", () => {
  it.each([["spaces", "   "], ["tabs", "\t"], ["non-breaking spaces", "\u00A0\u00A0 "]])("are each kept from a Word file (%s)", async (_name, gap) => {
    const line = (...parts: string[]) => `<p>${parts.join(gap)}</p>`;
    const word = mammothHtmlToMarkdown(`<p><strong>Work Experience</strong></p>${line("Warehouse Lead", "Prairie Distribution", "2015 to now")}<p>I run the evening shift and train new people on the dock.</p>${line("Forklift Operator", "Bluefin Storage", "2008 to 2015")}${line("Packer", "Juniper Foods", "2004 to 2008")}`);
    const result = await check(HEADER + SKILLS + word + EDUCATION);
    expect(result.read?.jobs.slice(1)).toEqual([
      { title: "Forklift Operator", detail: "Bluefin Storage · 2008 to 2015" },
      { title: "Packer", detail: "Juniper Foods · 2004 to 2008" },
    ]);
    expect(result.read?.jobs[0]!.title).toContain("Warehouse Lead");
    const baseline = await loadCanonicalResumeBaseline(root, FILE);
    expect(baseline.employers.slice(1).map((job) => [job.name, job.title, job.dateRange])).toEqual([["Bluefin Storage", "Forklift Operator", "2008 to 2015"], ["Juniper Foods", "Packer", "2004 to 2008"]]);
    // Every line stays on the resume, as written, and the draft matches its base.
    const resume = compose(baseline);
    expect(resume).toContain("I run the evening shift and train new people on the dock.");
    expect(canonicalResumeDrifts(resume, baseline)).toEqual([]);
  });

  it("say nothing is missing when each line is a job", async () => {
    const result = await check(`${HEADER}${SKILLS}**Experience**\n\nWarehouse Lead, Prairie Distribution, 2015 to now\nPacker, Juniper Foods, 2004 to 2008${EDUCATION}`);
    expect(result.read?.jobs.map((job) => job.title)).toEqual(["Warehouse Lead", "Packer"]);
    expect(result.read?.note).toBeNull();
  });

  it.each([
    ["a line whose title isn't known", "Warehouse Lead, Prairie Distribution, 2015 to now\nMoon Weaver, Juniper Foods, 2004 to 2008"],
    ["a promotion told as a line", "Warehouse Lead, Prairie Distribution, 2015 to now\nPromoted to manager, night shift, 2018 to 2020"],
  ])("are not guessed: %s keeps the warning", async (_name, jobs) => {
    const result = await check(`${HEADER}${SKILLS}**Experience**\n\n${jobs}${EDUCATION}`);
    expect(result.read?.jobs).toHaveLength(1);
    expect(result.read?.note).toContain("A job or its bullets may be missing.");
  });

  it("keep the warning when untyped bullets sit between two jobs", async () => {
    const result = await check(`${HEADER}${SKILLS}**Experience**\n\nForeman, Harbor Works, 2021 - 2024\n»» Loaded trucks\nDock Worker, Bluefin Storage, 2016 - 2019\n- Swept.${EDUCATION}`);
    expect(result.read?.jobs).toHaveLength(2);
    expect(result.read?.note).toContain("“Foreman");
  });

  it("don't split one job whose employer line holds dates of its own", async () => {
    await check(`${HEADER}${SKILLS}**Experience**\n\n**Acme Tools** | Columbus, OH | 2015 – 2022\nManager, Retail Sales, 2019 – 2022\n- Led a team.${EDUCATION}`);
    expect((await loadCanonicalResumeBaseline(root, FILE)).employers).toHaveLength(1);
  });
});

describe("brackets in a heading", () => {
  it("stay whole, and the pair around dates still goes", () => {
    expect(jobReadBack(["Controller, Hollis Parts (a $240M manufacturer), 2011 - 2018"])).toEqual({ title: "Controller", detail: "Hollis Parts (a $240M manufacturer) · 2011 - 2018" });
    expect(jobReadBack(["Controller, Hollis Parts (2011 - 2018)"])).toEqual({ title: "Controller", detail: "Hollis Parts · 2011 - 2018" });
  });
});

describe("no education to list", () => {
  const JOBS = "**Experience**\n\nWarehouse Lead, Prairie Distribution, 2015 to now\n\n- Ran the evening shift.\n- Trained new people.\n\nPacker, Juniper Foods, 2004 to 2008\n";
  const text = HEADER + SKILLS + JOBS;

  it("is an answer: the resume is ready and has no Education section", async () => {
    expect((await check(text)).read?.missing).toBe("education");
    await saveResumeAddition(root, FILE, "education", null);
    const result = await checkBaseResume(root, FILE);
    expect(result).toMatchObject({ ok: true, read: { missing: null, education: "", typed: { education: null } } });
    expect((result as { lines: string[] }).lines).toContain("Skills: 1 line · Education: none");
    const baseline = await loadCanonicalResumeBaseline(root, FILE);
    const resume = compose(baseline);
    expect(resume).not.toMatch(/education/i);
    expect(canonicalResumeDrifts(resume, baseline)).toEqual([]);
    // One that turns up in a draft is still caught.
    expect(canonicalResumeDrifts(`${resume}\n**Education**\n\nInvented College\n`, baseline).length).toBeGreaterThan(0);
    expect(await readFile(join(root, FILE), "utf8")).toBe(text);
  });

  it("can be changed later, never applies to skills, and gives way to the file's own section", async () => {
    await check(text);
    await saveResumeAddition(root, FILE, "education", null);
    await saveResumeAddition(root, FILE, "education", "Forklift course, 2010");
    expect((await checkBaseResume(root, FILE)).read).toMatchObject({ education: "Forklift course, 2010", typed: { education: "Forklift course, 2010" } });
    await expect(saveResumeAddition(root, FILE, "skills", null)).rejects.toThrow("Type at least one skill.");
    await saveResumeAddition(root, FILE, "education", null);
    const own = await check(text + EDUCATION);
    expect(own.read?.education).toContain("Eastfield High");
    expect(own.read?.typed.education).toBeUndefined();
  });

  it.each([
    ["bullets under the first job only", JOBS],
    ["no bullets under the current job", "**Experience**\n\nWarehouse Lead, Prairie Distribution, 2015 to now\n\nPacker, Juniper Foods, 2004 to 2008\n\n- Packed orders.\n- Kept the line clean.\n"],
    ["no bullets at all", "**Experience**\n\nWarehouse Lead, Prairie Distribution, 2015 to now\nPacker, Juniper Foods, 2004 to 2008\n"],
  ])("passes the draft's own check: %s", async (_name, jobs) => {
    for (const dir of [".sensei", "context/structured", "jobs/sample-role/.sensei", "profile"]) await mkdir(join(root, dir), { recursive: true });
    await check(HEADER + SKILLS + jobs);
    await saveResumeAddition(root, FILE, "education", null);
    await writeFile(join(root, "context", "denylist.md"), "# Career Claim Denylist\n");
    await writeFile(join(root, "profile", "candidate.json"), JSON.stringify({ schemaVersion: 1, identity: { fullName: "Marek Sample", artifactPrefix: "Marek_Sample" }, sources: { baseResumePath: FILE }, career: {}, preferences: { resume: {}, coverLetter: { enabled: false } }, truth: {}, updatedAt: "2026-11-04T00:00:00.000Z" }));
    await writeFile(join(root, "jobs", "sample-role", "job.json"), JSON.stringify({ company: "Sample", title: "Coordinator" }));
    await writeFile(join(root, "jobs", "sample-role", "original_jd.txt"), "Sample needs a coordinator.\n\nRequirements\n- Scheduling\n");
    await buildContextManifest(root, { structuredPaths: [], broadPaths: [], careerPaths: [], jobPaths: [], jobIds: [] }, { baseResumePath: FILE, secondaryResumePaths: [], linkedinProfilePath: null });
    const baseline = (await createEvidenceSnapshot(root, "sample-role")).canonicalResume!;
    await writeFile(join(root, "jobs", "sample-role", ".sensei", "application_bundle.json"), JSON.stringify({
      schemaVersion: 1,
      evaluation: { requirements: [{ id: "req:1", category: "core", classification: "gap", evidenceId: null, blocker: false }], topStrength: null, mainGap: null, recommendation: null },
      keywords: [],
      resume: { skillsLines: baseline.originalSkillsLines.map((line) => ({ text: line, evidenceIds: [] })), employers: [] },
    }));
    const report = await finalizeApplication(root, "sample-role", true);
    expect(report.issues.filter((issue) => issue.severity === "error").map((issue) => `${issue.code}: ${issue.message}`)).toEqual([]);
    expect(report.status).toBe("passed");
    expect(report.issues.map((issue) => issue.code)).not.toContain("RESUME_EMPLOYER_PLAN_MISMATCH");
  });

  const page = (resume: object) => {
    const readiness = readinessSchema.parse({ ready: false, blocker: null, done: 0, total: 2, items: [{ id: "resume", level: "required", state: "done", action: "resume", path: null, title: "", detail: "", improves: "" }], resume: { name: "Marek Sample", jobs: [], skills: "Forklift", education: "", ...resume } });
    return renderToStaticMarkup(createElement(FirstSetup, { profile: null, readiness, hasJobs: false, signingIn: false, onSigningIn: () => {}, onChooseResume: async () => {}, onProfile: async () => {}, onRefresh: async () => null, onAddJob: () => {} }));
  };
  it("is one tick box in the same step, for Education only, and stays there to change", () => {
    expect(page({ missing: "education" })).toMatch(/<input type="checkbox"\/>I have no education to list/);
    expect(page({ missing: "skills" })).not.toContain("no education to list");
    expect(page({ missing: null, typed: { education: null } })).toMatch(/<input type="checkbox" checked=""\/>I have no education to list/);
  });
});

describe("what Agy is told about a current job without bullets", () => {
  const plan = (rewriteUpTo: number) => ({ customerFacingRole: false, targetCurrentEmployerCustomerBullets: 0, customerFacingEvidenceIds: [], employerTargets: [{ employer: "Prairie Distribution", baseBullets: 0, maxBullets: 0, rewriteUpTo: 0 }, { employer: "Juniper Foods", baseBullets: 2, maxBullets: 2, rewriteUpTo }] });
  it("is to leave it out, never to list its bullets", () => {
    expect(bulletPlanLine(plan(0))).toContain("leave every role out of the bundle");
    expect(bulletPlanLine(plan(0))).not.toContain("baseline");
    expect(bulletPlanLine(plan(2))).toContain("Prairie Distribution has no bullets on the base resume: leave it out of the bundle.");
  });
});

describe("the file chosen", () => {
  it("an old Word file says in one line what to save it as", async () => {
    const old = join(root, "Marek.doc");
    await writeFile(old, "old");
    await expect(copyIntoResumes(join(root, "resumes"), old)).rejects.toThrow("This is an old Word file (.doc). Open it in Word, save it as .docx or PDF, and choose that file.");
    expect(messageOf(new Error(`Error invoking remote method 'settings:choose-resume': Error: ${OLD_WORD_FILE}`), "")).toBe(OLD_WORD_FILE);
  });
});
