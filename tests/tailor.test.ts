import { EventEmitter } from "node:events";
import { cp, mkdir, mkdtemp, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JobTypeList } from "../src/renderer/Tailor";
import { JOB_TYPES, findJobTypes, jobType, typePosting } from "../src/shared/job-types";
import { baseFiles } from "../electron/ready-files";
import { jobPdfPath } from "../electron/pdf-file-actions";
import { generalLetter, inFormat, saveTailored, tailoredSets, tailorTo } from "../electron/tailor";
import { buildPostingRecord } from "../electron/posting-record";
import type { Spawn } from "../electron/draft-run";
import { chooseBaseLetter } from "../electron/base-letter-writer";
import { knownRootEntries } from "../src/shared/workspace-layout";

const demo = async () => { const root = await mkdtemp(join(tmpdir(), "tailor-")); await cp("examples/demo-workspace", root, { recursive: true }); return root; };
const RESUME = "**SAM REED**\nsam@example.com\n\n**SUMMARY**\nHelps customers.\n\n**SKILLS**\n**Tools:** Salesforce\n\n**EXPERIENCE**\n**Northstar** Rep\n- Booked meetings by cold calling.\n\n**PROJECTS**\n- A site.\n\n**EDUCATION & CERTIFICATIONS**\nB.A.\n";

describe("the job types (#836)", () => {
  it("each have a full rubric, keywords and format, and one ID", () => {
    expect(new Set(JOB_TYPES.map((type) => type.id)).size).toBe(JOB_TYPES.length);
    for (const type of JOB_TYPES) {
      expect(type.duties.length, type.id).toBe(5);
      expect(type.needs.length, type.id).toBe(4);
      expect(type.keywords.length, type.id).toBeGreaterThan(8);
      expect(type.lead, type.id).toBeTruthy();
    }
  });
  it("are found by the names people use", () => {
    for (const [query, title] of [["sdr", "Sales Development Representative"], ["BDR", "Business Development Representative"], ["ae", "Account Executive"], ["software developer", "Software Engineer"], ["customer success engineer", "Customer Success Engineer"], ["PM", "Project Manager"]]) {
      expect(findJobTypes(query!)[0]?.title, query).toBe(title);
    }
    expect(findJobTypes("zzz")).toEqual([]);
  });
  it("read as a posting: the title, every need, and every duty", () => {
    for (const type of JOB_TYPES) {
      const record = JSON.stringify(buildPostingRecord(typePosting(type)));
      expect(record, type.id).toContain(`"title":"${type.title}"`);
      for (const line of [...type.needs, ...type.duties]) expect(record, type.id).toContain(line);
    }
  });
});

describe("a tailored version", () => {
  it("has its sections in the type's order and keeps every line", () => {
    const at = (text: string) => ["SUMMARY", "**SKILLS", "**EXPERIENCE", "**PROJECTS", "**EDUCATION"].sort((a, b) => text.indexOf(a) - text.indexOf(b));
    expect(at(inFormat(RESUME, "experience-first"))).toEqual(["SUMMARY", "**EXPERIENCE", "**PROJECTS", "**SKILLS", "**EDUCATION"]);
    expect(at(inFormat(RESUME, "credentials-first"))).toEqual(["SUMMARY", "**EDUCATION", "**EXPERIENCE", "**PROJECTS", "**SKILLS"]);
    const lines = (text: string) => text.split("\n").filter(Boolean).sort();
    for (const format of ["skills-first", "experience-first", "credentials-first"] as const) expect(lines(inFormat(RESUME, format))).toEqual(lines(RESUME));
  });
  it("never names the stand-in company in the letter", () => {
    const letter = generalLetter("Hiring Manager\nYour Company\n\nDear Your Company Hiring Team,\n\nI am applying for the role at Your Company. Your Company's work matters. I want to join Your Company.");
    expect(letter).toBe("Hiring Manager\n\nDear Hiring Team,\n\nI am applying for the role on your team. Your company's work matters. I want to join your company.".replace("\n\nDear", "\nDear"));
  });
  it("is drafted on a copy: no job appears, and the copy is gone", async () => {
    const root = await demo();
    const jobs = await readdir(join(root, "jobs"));
    let posting = "";
    const spawnFn = ((_command: string, _args: string[], options: { cwd: string }) => {
      const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => true });
      void (async () => {
        const job = join(options.cwd, "jobs", "account-executive");
        posting = await readFile(join(job, "original_jd.md"), "utf8");
        await writeFile(join(job, "Alex_Morgan_Your_Company_Resume.md"), RESUME);
        await writeFile(join(job, "cover_letter.md"), "I am applying for the role at Your Company.");
        child.stdout.emit("data", Buffer.from("{}"));
        child.emit("close", 0);
      })();
      return child;
    }) as unknown as Spawn;
    await tailorTo({ workspace: root, typeId: "account-executive", agyPath: "/nonexistent/agy", agyHome: root, spawnFn });
    expect(posting).toContain("# Account Executive");
    expect(await readdir(join(root, "jobs"))).toEqual(jobs);
    expect(await stat(join(root, ".sensei", "tailor-run")).catch(() => null)).toBeNull();
    const [set] = await tailoredSets(root);
    expect(set).toMatchObject({ typeId: "account-executive", edited: false, files: [{ kind: "resume", pdf: null }, { kind: "cover-letter" }] });
    expect(set!.named).toContain("Salesforce");
    expect(set!.unnamed).toContain("Forecasting");
    expect(await readFile(join(root, set!.files[1]!.source), "utf8")).toContain("on your team");
  });
  it("says so when Agy wrote no resume, and keeps the version made before", async () => {
    const root = await demo();
    const drafted = await mkdtemp(join(tmpdir(), "drafted-"));
    await writeFile(join(drafted, "Alex_Morgan_X_Resume.md"), RESUME);
    expect(await saveTailored(root, jobType("account-executive")!, drafted)).toBe(true);
    const spawnFn = (() => {
      const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => true });
      setTimeout(() => { child.stdout.emit("data", Buffer.from(JSON.stringify({ response: "This role is far outside your field." }))); child.emit("close", 0); }, 0);
      return child;
    }) as unknown as Spawn;
    await expect(tailorTo({ workspace: root, typeId: "account-executive", agyPath: "/nonexistent/agy", agyHome: root, spawnFn })).rejects.toThrow("far outside your field");
    expect(await tailoredSets(root)).toHaveLength(1);
  });
});

describe("the base files to send (#835)", () => {
  it("are the person's own files, and only those and the app's PDFs may leave", async () => {
    const root = await demo();
    await mkdir(join(root, "cover-letters"), { recursive: true });
    await writeFile(join(root, "resumes", "Mine.docx"), "word");
    const letter = join(await mkdtemp(join(tmpdir(), "letter-")), "My base letter.md");
    await writeFile(letter, "Dear Hiring Manager,\n\nI build things that help customers get their work done, and I have done so for years in several places.\n\nSincerely,\nAlex");
    expect(await chooseBaseLetter(root, letter)).toBe("cover-letters/My base letter.md");
    expect(await chooseBaseLetter(root, letter)).toBe("cover-letters/My base letter 2.md");
    const files = await baseFiles(root, "resumes/Mine.docx");
    expect(files).toEqual([
      { kind: "resume", source: "resumes/Mine.docx", send: "resumes/Mine.docx", state: "current", canMake: false },
      { kind: "cover-letter", source: "cover-letters/My base letter 2.md", send: null, state: "none", canMake: true },
    ]);
    const own = async () => ["resumes/Mine.docx"];
    await expect(jobPdfPath(root, "resumes/Mine.docx", own)).resolves.toContain("Mine.docx");
    await expect(jobPdfPath(root, "profile/candidate_profile.json", own)).rejects.toThrow();
    await writeFile(join(root, "resumes", "Mine.pdf"), "pdf");
    expect((await baseFiles(root, "resumes/Mine.docx"))[0]!.send).toBe("resumes/Mine.pdf");
  });
  it("have a folder the app knows", () => { for (const version of [1, 2] as const) expect(knownRootEntries(version).has("ready-to-send")).toBe(true); });
});

describe("the job type list (#839)", () => {
  const list = (props: Partial<Parameters<typeof JobTypeList>[0]>) => renderToStaticMarkup(createElement(JobTypeList, { types: JOB_TYPES, searching: false, value: "account-executive", made: [], onPick: () => undefined, ...props }));
  it("shows every field and only the open field's jobs", () => {
    const html = list({});
    for (const field of new Set(JOB_TYPES.map((type) => type.group))) expect(html).toContain(field.replace(/&/g, "&amp;"));
    expect(html.match(/class="job-type"/g)).toHaveLength(JOB_TYPES.filter((type) => type.group === jobType("account-executive")!.group).length);
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(1);
  });
  it("shows a search's finds without folds", () => {
    const found = findJobTypes("nurse");
    const html = list({ types: found, searching: true });
    expect(html.match(/class="job-type"/g)).toHaveLength(found.length);
    expect(html).not.toContain("job-field");
  });
});
