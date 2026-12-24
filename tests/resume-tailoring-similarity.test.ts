import { readFileSync } from "node:fs";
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
