import { describe, expect, it } from "vitest";
import { missingSkills, postingSkillPhrases, skillsToAdd } from "../electron/skills-inventory";

// Fictional candidates (#454): skills the posting asks for come from all of the candidate's evidence.
const posting = (fields: { tools?: string[]; requiredItems?: string[]; responsibilities?: string[]; preferred?: string[] }) => ({
  tools: (fields.tools ?? []).map((name) => ({ name, requirementIds: [] })),
  requiredItems: fields.requiredItems ?? [],
  responsibilities: fields.responsibilities ?? [],
  preferred: fields.preferred ?? [],
});

describe("skills from all evidence", () => {
  const engineer = posting({
    tools: ["SQL", "Build", "Model"],
    responsibilities: ["You write production code: Python and SQL daily, plus APIs, webhooks, authentication and data pipelines."],
    requiredItems: ["Build and improve the platform with customers, partners, and the team."],
  });
  const rows = [
    { evidenceId: "context:projects:hris-demo", claim: "Built a Node.js demo that connects over OAuth 2.0 and handles payroll webhooks.", recencyBand: "recent" },
    { evidenceId: "context:northstar:auth", claim: "Fixed authentication failures for partner API keys.", recencyBand: "current" },
    { evidenceId: "base:northstar:1", claim: "Handled webhooks and data pipelines." },
    { evidenceId: "context:northstar:build", claim: "Ran the build and release process.", recencyBand: "current" },
  ];

  it("reads skill lists and named tools, not prose or vague words", () => {
    const phrases = postingSkillPhrases(engineer);
    expect(phrases).toEqual(expect.arrayContaining(["SQL", "APIs", "webhooks", "authentication", "data pipelines"]));
    expect(phrases).not.toContain("Build");
    expect(phrases).not.toContain("improve the platform");
  });

  it("adds what the evidence shows and the base skills don't list, with its rows", () => {
    const found = skillsToAdd(engineer, rows, ["**Engineering:** Python, SQL, REST APIs"]);
    expect(found).toEqual([
      { skill: "Webhooks", evidenceIds: ["context:projects:hris-demo"] },
      { skill: "Authentication", evidenceIds: ["context:northstar:auth"] },
    ]);
  });

  it("works outside tech: a nursing posting's list", () => {
    const nursing = posting({ requiredItems: ["Skilled in wound care, IV therapy, patient education, and Epic charting."] });
    const nurseRows = [
      { evidenceId: "context:clinic:wounds", claim: "Provided wound care and IV therapy on a 30-bed surgical unit.", recencyBand: "current" },
      { evidenceId: "context:clinic:charting", claim: "Documented care in Epic charting for every shift.", recencyBand: "current" },
    ];
    const found = skillsToAdd(nursing, nurseRows, ["**Clinical:** Patient Assessment, Medication Administration"]);
    expect(found.map((skill) => skill.skill)).toEqual(["Wound Care", "IV therapy", "Epic charting"]);
  });

  it("finds a skill the skills lines left out", () => {
    const asked = [{ skill: "Webhooks", evidenceIds: ["x"] }, { skill: "Data Pipelines", evidenceIds: ["y"] }];
    expect(missingSkills(["**Engineering:** Python, SQL, Webhooks"], asked)).toEqual(["Data Pipelines"]);
    expect(missingSkills(["**Engineering:** Python, Webhooks, Data Pipelines"], asked)).toEqual([]);
  });
});
