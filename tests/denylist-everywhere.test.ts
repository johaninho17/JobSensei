import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { denylistHits, denylistPromptLines } from "../src/shared/denylist";
import { buildQuestionPrompt, checkAnswers } from "../electron/question-agent";
import type { EvidenceSnapshot } from "../src/shared/schemas";

// The candidate's never-say rules reach every text the app sends out (#403). Fictional candidate only.
const rules = [{ ruleId: "D1", blockedClaim: "led the Northstar migration", safeHandling: "Say you supported the migration." }];

describe("never-say rules everywhere (#403)", () => {
  it("matches blocked wording regardless of case and markdown, and skips very short entries", () => {
    expect(denylistHits("I **Led the Northstar   migration** last year.", rules).map((rule) => rule.ruleId)).toEqual(["D1"]);
    expect(denylistHits("Northstar", [{ ruleId: "D2", blockedClaim: "Acme", safeHandling: "x" }])).toEqual([]);
    expect(denylistPromptLines(rules)[0]).toMatch(/Never say "led the Northstar migration"\. Say you supported/);
  });

  it("puts the rules in the answer prompt and flags an answer that breaks one", () => {
    const question = { id: "q1", label: "Tell us about a project you led.", wordLimit: null, sentenceLimit: null } as never;
    const prompt = buildQuestionPrompt({ company: "Acme", title: "Solutions Engineer", questions: [question], evidenceRows: [], styleRules: [], stories: [], phrases: [], denylist: rules });
    expect(prompt).toContain('Never say "led the Northstar migration"');
    const snapshot = { evidenceRows: [], denylistRules: rules } as unknown as EvidenceSnapshot;
    const [checked] = checkAnswers([question], [{ id: "q1", decision: "answer", kind: "motivation", reason: null, text: "I led the Northstar migration for a year.", notes: [], evidenceIds: [], storyIds: [] }], { evidenceIds: new Set(), stories: [], snapshot });
    expect(checked!.issues.join(" ")).toMatch(/never-say rule D1/);
  });

  it("tells the interview run to follow the rules (behaviour is tested in interview-check.test.ts)", () => {
    expect(readFileSync(".agents/skills/jobsensei-interview-pipeline/SKILL.md", "utf8")).toMatch(/rules\.denylist/);
  });
  it("gives motivation answers the candidate's base cover letter (#405)", () => {
    const question = { id: "q1", label: "Why this role?", wordLimit: null, sentenceLimit: null } as never;
    const prompt = buildQuestionPrompt({ company: "Acme", title: "Solutions Engineer", questions: [question], evidenceRows: [], styleRules: [], stories: [], phrases: [], baseLetter: ["I moved from code to customers because I like seeing people succeed."] });
    expect(prompt).toMatch(/## The candidate's own base cover letter[\s\S]*I moved from code to customers/);
  });
});
