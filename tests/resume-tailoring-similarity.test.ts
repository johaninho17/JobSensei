import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

// How much of a resume changes is owned by the snapshot instructions (#574, decision R15).
describe("tailoring amount has one owner", () => {
  it("AGENTS.md and Agy's skills point to the snapshot's Skills and Bullets lines and hold no quota of their own", () => {
    const skills = "../.agents/skills/";
    for (const file of ["../AGENTS.md", `${skills}jobsensei-resume-tailor/SKILL.md`, `${skills}jobsensei-application-pipeline/SKILL.md`, `${skills}jobsensei-application-pipeline/references/workflow-contract.md`]) {
      const text = readFileSync(new URL(file, import.meta.url), "utf8");
      expect(text, file).toMatch(/`Skills` and `Bullets` lines/);
      expect(text, file).not.toMatch(/skillsToAdd|3[–-]4 (?:target )?bullets|three substantive|Surgical, not maximal|Reorder before|one or two (?:exact|accurate)|12-18 rows|earlier (?:roles|employers) (?:stay|entirely)/i);
    }
  });
});

// Two wordings of one rule make Agy follow the wrong one (#572). These fail when an old copy comes back.
describe("each writing rule Agy reads has one owner", () => {
  const root = new URL("../", import.meta.url);
  const read = (path: string) => readFileSync(new URL(path, root), "utf8");
  const files = ["AGENTS.md", ...readdirSync(new URL(".agents/", root), { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".md")).map((path) => `.agents/${path.replaceAll("\\", "/")}`)];
  const pipeline = ".agents/skills/jobsensei-application-pipeline/";
  const holding = (pattern: RegExp) => files.filter((path) => pattern.test(read(path)));

  it("only the pipeline skill says how often finalize may run", () => {
    expect(read(`${pipeline}SKILL.md`)).toContain("This is the owner of the retry rule.");
    expect(holding(/without editing or rerunning|one `application:finalize` command|application:finalize[^.\n]*`,? once/i)).toEqual([]);
    for (const path of [`${pipeline}references/workflow-contract.md`, ".agents/skills/jobsensei-application-writer/SKILL.md", ".agents/skills/jobsensei-resume-tailor/SKILL.md"]) {
      expect(read(path), path).toMatch(/step 6[^.\n]*retry/);
    }
  });

  it("no file names a fit gate number, because the candidate sets it", () => {
    expect(holding(/\d\.\d(?:\/5)?`? gate|gate (?:is|of) `?\d|<\s?\d\.\d/i)).toEqual([]);
    expect(read(`${pipeline}references/rating-rubric.md`)).toContain("`fitGate`");
  });

  it("no application skill sets its own bullet length", () => {
    const skills = files.filter((path) => /application-|resume-tailor|anti-slop|AGENTS/.test(path));
    expect(skills.filter((path) => /\d+\s?(?:[–-]|to)\s?\d+[- ]words?\b|\d+% of (?:total )?baseline/i.test(read(path)))).toEqual([]);
  });

  it("the wording guide fits any field and its examples hold no numbers", () => {
    const guide = read(".agents/skills/jobsensei-anti-slop/SKILL.md");
    expect(guide).not.toMatch(/engineer|developer|backend|\bAPIs?\b|SQL|latency/i);
    const examples = guide.split("\n").filter((line) => /[❌✅]/u.test(line));
    expect(examples.length).toBeGreaterThan(5);
    for (const line of examples) expect(line).not.toMatch(/\d|%|\b(?:two|three|four|five|six|seven|eight|nine|ten|dozens?|hundreds?|thousands?|half|twice|doubled)\b/i);
  });

  it("AGENTS.md alone holds the three truth rules, once each", () => {
    for (const rule of [/only tried or tested/gi, /history with the company/gi, /later work as the start/gi]) {
      expect(holding(new RegExp(rule.source, "i")), rule.source).toEqual(["AGENTS.md"]);
      expect(read("AGENTS.md").match(rule), rule.source).toHaveLength(1);
    }
  });
});
