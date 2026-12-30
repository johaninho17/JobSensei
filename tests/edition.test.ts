// Recruiter plan R0: each edition contains only its features (src/shared/edition.ts owns the lists).
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { EDITION_INFO, FEATURE_AGENT_ENTRIES, FEATURE_COMMANDS, FEATURE_MODULES, agentsMdFor, featuresFor, folderMismatchMessage, includedCommand } from "../src/shared/edition";
import { folderEdition, prepareEditionFolder } from "../electron/edition";
import { pipelineScripts } from "../electron/agy-home";
import { syncWorkspaceAgentFiles } from "../electron/workspace-init";
import { computeReadiness } from "../electron/setup-readiness";

const repo = join(__dirname, "..");
const solo = featuresFor("solo");
const recruiter = featuresFor("recruiter");
const temps: string[] = [];
async function temp(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

describe("edition features", () => {
  it("leaves every single-user area out of the recruiter edition and keeps all of them in solo", () => {
    expect(recruiter).toEqual({ interviews: false, applicationQuestions: false, contentRefresh: false, learnings: false, interviewProfile: false, newFilesNotice: false, jobSearch: false, candidates: true, candidateFilesEligible: true, coverLetters: false, profileQuestions: false, dataAnalysis: false, mockInterview: false, pdfsMarkApplied: false, agyPage: false, tailor: false, overview: false });
    expect(Object.entries(solo).filter(([name, on]) => name !== "candidates" && name !== "candidateFilesEligible" && !on)).toEqual([]);
  });

  it("names the recruiter edition so users can tell the builds apart", () => {
    expect(EDITION_INFO.recruiter).toMatchObject({ subtitle: "Recruiter Edition", badge: "RE", appId: "com.jobsensei.recruiter" });
    expect(EDITION_INFO.solo).toMatchObject({ productName: "JobSensei", appId: "com.jobsensei.desktop", subtitle: null, badge: null });
    expect(EDITION_INFO.recruiter.defaultFolder).not.toBe(EDITION_INFO.solo.defaultFolder);
  });
});

describe("Agy runtime per edition", () => {
  it("gives recruiter Agy only the application commands", () => {
    const all = Object.keys(pipelineScripts(JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as { scripts: Record<string, string> }));
    expect(all.filter((name) => includedCommand(recruiter, name)).sort()).toEqual(["application:finalize", "application:validate", "context:snapshot", "jd:fetch"]);
    expect(all.filter((name) => includedCommand(solo, name))).toEqual(all);
    for (const name of Object.keys(FEATURE_COMMANDS)) expect(all).toContain(name); // the list names real commands
  });

  it("names only Agy files that exist, so the left-out list can't go stale", () => {
    for (const entry of Object.keys(FEATURE_AGENT_ENTRIES)) expect(existsSync(join(repo, ".agents", entry)), entry).toBe(true);
  });

  it("removes the interview section from AGENTS.md for recruiter and keeps solo's text as it was", () => {
    const text = readFileSync(join(repo, "AGENTS.md"), "utf8");
    const recruiterText = agentsMdFor(recruiter, text);
    expect(recruiterText).not.toMatch(/## Interview flow|interview-pipeline|interview-coach|technical-challenge|interview:/);
    expect(recruiterText).toContain("## New job flow");
    expect(recruiterText).not.toContain("<!--");
    const soloText = agentsMdFor(solo, text);
    expect(soloText).toContain("## Interview flow");
    expect(soloText).toBe(text.replace(/<!-- \/?feature(?::\w+)? -->\n/g, ""));
  });

  it("seeds a recruiter workspace without interview skills and removes older copies", async () => {
    const workspace = await temp("sensei-re-ws-");
    await mkdir(join(workspace, ".agents", "skills", "jobsensei-interview-pipeline"), { recursive: true });
    await writeFile(join(workspace, ".agents", "skills", "jobsensei-interview-pipeline", "SKILL.md"), "old copy");
    await syncWorkspaceAgentFiles(workspace, { sourceRoots: [repo], features: recruiter });
    const skills = await readdir(join(workspace, ".agents", "skills"));
    const workflows = await readdir(join(workspace, ".agents", "workflows"));
    for (const entry of Object.keys(FEATURE_AGENT_ENTRIES)) expect([...skills.map((name) => `skills/${name}`), ...workflows.map((name) => `workflows/${name}`)]).not.toContain(entry);
    expect(skills).toContain("jobsensei-application-pipeline");
    expect(skills).toContain("jobsensei-resume-tailor");
    expect(await readFile(join(workspace, "AGENTS.md"), "utf8")).not.toMatch(/## Interview flow|interview-pipeline/);
  });
});

describe("main process loads feature modules only on demand", () => {
  const main = readFileSync(join(repo, "electron", "main.ts"), "utf8");

  it("never imports a feature-only module statically, so the recruiter build can leave them out", () => {
    for (const name of Object.keys(FEATURE_MODULES)) {
      expect(existsSync(join(repo, "electron", `${name}.ts`)), name).toBe(true);
      expect(main, name).not.toMatch(new RegExp(`^import [^;]*from "\\./${name}(?:\\.js)?";`, "m"));
    }
  });

  it("lists every file of the interview folder, so the recruiter package holds none (#704)", async () => {
    const files = (await readdir(join(repo, "electron", "interviews"))).map((file) => `interviews/${file.replace(/\.ts$/, "")}`);
    expect(files.filter((name) => FEATURE_MODULES[name] !== "interviews")).toEqual([]);
  });

  it("registers no interview, question, or content channels itself", () => {
    expect(main).not.toMatch(/ipcMain\.handle\("(?:interviews|questions|content):/);
  });

  it("no always-loaded module imports a feature-only one", async () => {
    const offModules = new Set(Object.keys(FEATURE_MODULES));
    for (const file of await readdir(join(repo, "electron"), { recursive: true })) {
      const name = file.replace(/\\/g, "/").replace(/\.ts$/, "");
      if (!file.endsWith(".ts") || offModules.has(name)) continue;
      const text = readFileSync(join(repo, "electron", file), "utf8");
      for (const off of offModules) expect(text, `${file} imports ${off}`).not.toMatch(new RegExp(`from "\\./${off}(?:\\.js)?"`));
    }
  });
});

describe("folders belong to one edition", () => {
  it("keeps the recruiter edition out of a solo workspace and stamps new folders", async () => {
    const soloFolder = await temp("sensei-solo-");
    await mkdir(join(soloFolder, "jobs"), { recursive: true });
    expect(await folderEdition(soloFolder)).toBe("solo");
    const fallback = join(await temp("sensei-re-"), "JobSensei Recruiter");
    expect(await prepareEditionFolder(soloFolder, "recruiter", fallback)).toBe(fallback);
    expect(await stat(join(soloFolder, ".sensei", "edition.json")).then(() => true, () => false)).toBe(false);
    expect(await folderEdition(fallback)).toBe("recruiter");
    expect(await prepareEditionFolder(soloFolder, "solo", fallback)).toBe(soloFolder);
    expect(await folderEdition(soloFolder)).toBe("solo");
  });

  it("refuses another edition's folder instead of falling back when no fallback is allowed (#546)", async () => {
    const soloFolder = await temp("sensei-solo-");
    await mkdir(join(soloFolder, "jobs"), { recursive: true });
    await expect(prepareEditionFolder(soloFolder, "recruiter", null)).rejects.toThrow("not opening another folder");
    expect(await stat(join(soloFolder, ".sensei", "edition.json")).then(() => true, () => false)).toBe(false);
    expect(await prepareEditionFolder(soloFolder, "solo", null)).toBe(soloFolder);
  });

  it("treats an empty folder as free for either edition", async () => {
    expect(await folderEdition(await temp("sensei-empty-"))).toBeNull();
    expect(folderMismatchMessage("recruiter", "solo")).toBe("This folder belongs to JobSensei. Open it there, or choose another folder.");
    expect(folderMismatchMessage("solo", "solo")).toBeNull();
  });
});

describe("setup per edition", () => {
  it("lists no interview steps in the recruiter edition", async () => {
    const workspace = await temp("sensei-re-setup-");
    const input = { workspacePath: workspace, profile: null, settings: null, manifest: null, contextFileCount: 0, agy: { installed: true, signedIn: true } };
    const ids = (await computeReadiness({ ...input, features: recruiter })).items.map((item) => item.id);
    expect(ids).not.toContain("logistics");
    expect(ids).not.toContain("story-bank");
    const soloIds = (await computeReadiness({ ...input, features: solo })).items.map((item) => item.id);
    expect(soloIds).toEqual(expect.arrayContaining(["logistics", "story-bank"]));
  });
});

describe("privacy and terms per edition (recruiter plan R6)", () => {
  it("names everyone the app contacts (#723)", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { featureText, featuresFor } = await import("../src/shared/edition");
    const page = (edition: "solo" | "recruiter") => featureText(featuresFor(edition), readFileSync(new URL("../PRIVACY.md", import.meta.url), "utf8"));
    // Each address in the code, with the words of the page that cover it. A new address fails here until the page names it.
    const posting = "the job site's public address for that posting";
    const covered: Array<[RegExp, string]> = [
      [/greenhouse\.io$/, "Greenhouse"], [/ashbyhq\.com$/, "Ashby"], [/lever\.co$/, "Lever"], [/bamboohr\.com$/, "BambooHR"], [/breezy\.hr$/, "Breezy"],
      [/personio\./, "Personio"], [/rippling\.com$/, "Rippling"], [/recruitee\.com$|myworkdayjobs\.com$|workable\.com$|smartrecruiters\.com$|amazon\.jobs$/, posting],
      [/^api\.github\.com$|^github\.com$/, "asks GitHub"], [/^antigravity\.google$/, "Google's own installer"], [/^www\.google\.com$/, "whether the computer is online"],
    ];
    const root = new URL("../electron/", import.meta.url);
    const sources = readdirSync(root, { recursive: true }).map(String).filter((name) => /\.ts$/.test(name))
      .map((name) => readFileSync(new URL(name.replaceAll("\\", "/"), root), "utf8").replace(/^\s*(\/\/|\*|\/\*).*$/gm, ""));
    // `${slug}.breezy.hr` is Breezy; an address that is only a variable is the posting's own, which the page covers.
    const hosts = new Set(sources.flatMap((text) => [...text.matchAll(/https:\/\/((?:\$\{[^}]*\}|[\w.-])+)/g)].map((match) => match[1]!.replace(/\$\{[^}]*\}/g, "x").toLowerCase())));
    const named = [...hosts].filter((host) => /[a-z]{2,}\.[a-z]{2,}$|personio\./.test(host) && !/(^|\.)example(\.|$)|example\.com$/.test(host));
    expect(named.length).toBeGreaterThan(10);
    expect(named.filter((host) => !covered.some(([address, words]) => address.test(host) && page("solo").includes(words)))).toEqual([]);
    expect(sources.some((text) => text.includes("@google/genai"))).toBe(true);
    expect(page("solo")).toContain("your voice goes live to Google's Gemini");
    expect(page("recruiter")).not.toMatch(/mock interview|Gemini/i);
    // The light rating sends a card made from the resume and the career records (job-search.ts, profileCard).
    expect(page("solo")).toContain("short card about you");
    expect(page("solo")).not.toContain("never your resume");
  });
  it("shows each edition only what it does, with no markers left", async () => {
    const { readFileSync } = await import("node:fs");
    const { featureText, featuresFor } = await import("../src/shared/edition");
    const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
    const solo = featureText(featuresFor("solo"), read("PRIVACY.md"));
    const recruiter = featureText(featuresFor("recruiter"), read("PRIVACY.md"));
    expect(solo).toContain("Job Search");
    expect(solo).not.toMatch(/candidate/i);
    expect(recruiter).toContain("Delete a candidate");
    expect(recruiter).toContain("permission");
    expect(recruiter).not.toContain("Job Search");
    expect(recruiter).not.toContain("Application questions");
    for (const text of [solo, recruiter, featureText(featuresFor("recruiter"), read("TERMS.md")), featureText(featuresFor("solo"), read("TERMS.md"))]) expect(text).not.toContain("<!--");
    expect(featureText(featuresFor("recruiter"), read("TERMS.md"))).toContain("Your candidates");
    expect(featureText(featuresFor("solo"), read("TERMS.md"))).not.toContain("Your candidates");
  });
});
