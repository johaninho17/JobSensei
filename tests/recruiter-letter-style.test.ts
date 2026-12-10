// Recruiter Edition (#441): a candidate's cover letter style is chosen on Profile → Settings and reaches the brief.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createCandidateProfile } from "../electron/candidate-profile";
import { buildCoverLetterBrief } from "../electron/evidence-snapshot";
import { SettingsStore } from "../electron/settings";

describe("a candidate's letter style", () => {
  it("is offered on the candidate's Settings tab and saved as their letter focus", async () => {
    const source = await readFile("src/renderer/CandidateProfile.tsx", "utf8");
    const start = source.indexOf("export function CandidateSettingsTab");
    const tab = source.slice(start, source.indexOf("\nexport function", start + 10));
    expect(tab).toContain("LETTER_STYLES.map");
    expect(tab).toContain("focus: letterStyle");
  });

  it("the style chosen reaches the letter brief", async () => {
    const folder = await mkdtemp(join(tmpdir(), "letter-style-"));
    try {
      const created = await createCandidateProfile(folder, { fullName: "Sam Rivera", artifactPrefix: "Sam_Rivera" }, await new SettingsStore(join(folder, ".sensei", "app")).get());
      const profile = { ...created, preferences: { ...created.preferences, coverLetter: { ...created.preferences.coverLetter, enabled: true, focus: "technical" as const } } };
      const brief = buildCoverLetterBrief("Build integrations.", { title: "Support Engineer", company: "Northstar Labs" }, profile)!;
      expect(brief.focus).toBe("technical");
      expect(brief.structure.join(" ")).toContain("How they solve technical problems");
    } finally { await rm(folder, { recursive: true, force: true }); }
  });
});
