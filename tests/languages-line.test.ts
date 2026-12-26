import { describe, expect, it } from "vitest";
import { composeCanonicalResume } from "../electron/canonical-resume";
import { keepBaseLanguages, mendBundleSkills, pruneBundleSkills, putBackSkillOrder } from "../electron/application-finalize";
import { spokenItem } from "../electron/spoken-languages";
import type { CanonicalResumeBaseline, EvidenceSnapshot } from "../src/shared/schemas";

// A made-up analyst (#738): the draft's "Languages: Python, SQL" was thrown away as if Python were spoken.
const SPOKEN = "**Languages:** English (Native), Portuguese (Basic)";
const baseline = (skills: string[], extra: CanonicalResumeBaseline["extraSections"] = []) => ({
  headerLines: ["Robin Vale", "robin@example.com"], skillsHeadingLine: "## Skills", originalSkillsLines: skills, professionalHeadingLine: "## Experience",
  employers: [{ name: "Northstar Labs", protectedLines: ["**Northstar Labs**, Analyst, 2020 - Present"], originalBulletCount: 1, originalBullets: ["Built weekly reports."] }],
  educationHeadingLine: "## Education", educationLines: ["B.S. Statistics"], extraSections: extra,
}) as unknown as CanonicalResumeBaseline;
const skillsOf = (base: CanonicalResumeBaseline, drafted: string[]) =>
  composeCanonicalResume(base, { skillsLines: drafted, employers: [{ name: "Northstar Labs", bullets: ["Built weekly reports."] }] }).split("## Skills\n\n")[1]!.split("\n\n")[0]!.split("\n");

/** The finalizer's steps on a draft: the resume's skills lines, what Checks is told, and the lines the evidence map names. */
const finalize = (base: CanonicalResumeBaseline, drafted: string[], evidence = "Wrote Python, SQL and R for weekly reports.") => {
  const row = (evidenceId: string, claim: string) => ({ evidenceId, year: "2025", recencyBand: "current", project: "Northstar", employer: "Northstar Labs", claim, scope: "Own work.", sourcePath: "context/structured/work.md", eligibility: "eligible", classification: "verified", confidence: "high" });
  const snapshot = { jobId: "x", canonicalResume: base, evidenceRows: [row("context:a", evidence), ...base.originalSkillsLines.map((line, at) => row(`base:skills:${at + 1}`, line.replaceAll("*", "")))] } as unknown as EvidenceSnapshot;
  const bundle = { warnings: [], keywords: [], resume: { skillsLines: drafted.map((text) => ({ text, evidenceIds: ["context:a"] })), employers: [{ name: "Northstar Labs", bullets: [{ text: "Built weekly reports.", evidenceIds: [] }] }] } };
  const done = putBackSkillOrder(mendBundleSkills(pruneBundleSkills(keepBaseLanguages(bundle as never, snapshot), snapshot), snapshot), snapshot);
  const claims = done.resume.skillsLines;
  const lines = skillsOf(base, claims.map((line) => line.text));
  // Nothing the evidence map or a warning names is missing from the resume, and nothing is on it without a claim.
  expect([...lines].sort()).toEqual(claims.map((line) => line.text).sort());
  return { lines, notes: done.warnings, claims };
};

describe("a skills line called Languages", () => {
  it("reaches the resume, with and without a spoken line in the base resume", () => {
    const drafted = ["**Data:** Excel", "**Languages:** Python, SQL"];
    expect(skillsOf(baseline(["**Data:** Excel"]), drafted)).toEqual(drafted);
    expect(skillsOf(baseline(["**Data:** Excel", SPOKEN]), drafted)).toEqual([...drafted, SPOKEN]);
    expect(finalize(baseline(["**Data:** Excel", SPOKEN]), drafted)).toMatchObject({ lines: [...drafted, SPOKEN], notes: [] });
  });

  it("replaces the base resume's line of programming languages, like every other skills line", () => {
    expect(skillsOf(baseline(["**Languages:** R, SQL"]), ["**Languages:** SQL, Python"])).toEqual(["**Languages:** SQL, Python"]);
    // Both kinds on the base resume: the spoken one was lost when it came second.
    expect(skillsOf(baseline(["**Languages:** R, SQL", SPOKEN]), ["**Languages:** SQL, Python"])).toEqual(["**Languages:** SQL, Python", SPOKEN]);
  });

  it("the base resume's spoken line stays as written, whatever the draft says", () => {
    const base = baseline(["**Data:** Excel", SPOKEN]);
    for (const line of [SPOKEN, "**Languages:** English, Portuguese", "**Languages:** Portuguese (Basic), English (Native)"]) {
      expect(finalize(base, ["**Data:** Excel", line])).toMatchObject({ lines: ["**Data:** Excel", SPOKEN], notes: [] });
    }
    expect(skillsOf(base, ["**Data:** Excel"])).toEqual(["**Data:** Excel", SPOKEN]);
    // Written with the closing marks after a space, as Word files come out.
    const word = "**Languages: **English (Native), Portuguese (Basic).";
    expect(finalize(baseline(["**Data:** Excel", word]), ["**Data:** Excel", "**Languages:** Python"]).lines).toEqual(["**Data:** Excel", "**Languages:** Python", word]);
    // Under another label it keeps its place.
    expect(finalize(baseline(["**Spoken Languages:** Portuguese (Basic)", "**Data:** Excel"]), ["**Spoken Languages:** Portuguese (Fluent)", "**Data:** Excel"]).lines).toEqual(["**Spoken Languages:** Portuguese (Basic)", "**Data:** Excel"]);
  });

  it("a draft can't add a spoken language or raise its level, and Checks names what was left out", () => {
    const base = baseline(["**Data:** Excel", SPOKEN]);
    const raised = finalize(base, ["**Data:** Excel", "**Languages:** English (Native), Portuguese (Fluent)"]);
    expect(raised.lines).toEqual(["**Data:** Excel", SPOKEN]);
    expect(raised.notes).toEqual(["Left out of the skills, because your base resume doesn't say it: Portuguese (Fluent)."]);
    // Also when the career files name the language, on a mixed line, and on a line with another label.
    const added = finalize(base, ["**Data:** Excel", "**Languages:** Python, German (B2)"], "Wrote Python in the German office.");
    expect(added.lines).toEqual(["**Data:** Excel", "**Languages:** Python", SPOKEN]);
    expect(added.notes).toEqual(["Left out of the skills, because your base resume doesn't say it: German (B2)."]);
    expect(finalize(base, ["**Data:** Excel", "**Languages & Teamwork:** Python, English & Portuguese (Fluent)"]).lines).toEqual(["**Data:** Excel", "**Languages & Teamwork:** Python", SPOKEN]);
    expect(finalize(baseline(["**Data:** Excel"]), ["**Data:** Excel", "**Languages:** Spanish"], "Lived in a Spanish town.").notes[0]).toContain("Spanish");
  });

  it("a mixed line loses nothing", () => {
    const drafted = ["**Languages:** Python, SQL, English (Native), Portuguese"];
    expect(finalize(baseline([SPOKEN]), drafted)).toMatchObject({ lines: ["**Languages:** Python, SQL", SPOKEN], notes: [] });
    // Mixed on the base resume too: its own words for the spoken ones, in the same line.
    const mixed = baseline(["**Languages:** R, Portuguese (Basic)"]);
    expect(finalize(mixed, ["**Languages:** Python, R, Portuguese"]).lines).toEqual(["**Languages:** Python, R, Portuguese (Basic)"]);
    expect(skillsOf(mixed, mixed.originalSkillsLines)).toEqual(mixed.originalSkillsLines);
    expect(skillsOf(mixed, ["**Data:** Excel"])).toEqual(["**Data:** Excel", "**Languages:** Portuguese (Basic)"]);
  });

  it("a language the base resume lists in a section of its own is not said twice, nor reported", () => {
    const base = baseline(["**Data:** Excel"], [{ headingLine: "## Languages", lines: ["- English (Native)", "- Portuguese: fluent"] }]);
    expect(finalize(base, ["**Data:** Excel", "**Languages:** English, Portuguese (Fluent)"])).toMatchObject({ lines: ["**Data:** Excel"], notes: [] });
  });

  it("languages the base resume states aren't repeated under another label (#741)", () => {
    const base = baseline(["**Data:** Excel", "**Languages:** English (Native), Spanish (Professional)"]);
    for (const label of ["Spoken Languages", "Language Skills", "Communication"]) {
      const drafted = ["**Data:** Excel", `**${label}:** English (Native), Spanish (Professional)`];
      expect(finalize(base, drafted)).toMatchObject({ lines: base.originalSkillsLines, notes: [] });
    }
    // The rest of such a line stays, and so does a mixed line or a section of its own in the base resume.
    expect(finalize(base, ["**Data:** Excel", "**Communication:** Python, Spanish (Professional)"]).lines).toEqual(["**Data:** Excel", "**Communication:** Python", base.originalSkillsLines[1]]);
    expect(finalize(baseline(["**Languages:** R, Spanish (Professional)"]), ["**Languages:** Python, R", "**Spoken Languages:** Spanish"]).lines).toEqual(["**Languages:** Python, R", "**Languages:** Spanish (Professional)"]);
    expect(finalize(baseline(["**Data:** Excel"], [{ headingLine: "## Languages", lines: ["- Spanish (Professional)"] }]), ["**Data:** Excel", "**Spoken Languages:** Spanish"]).lines).toEqual(["**Data:** Excel"]);
  });

  it("the base resume's own line cites its own row", () => {
    expect(finalize(baseline([SPOKEN]), ["**Languages:** Python"]).claims.at(-1)).toEqual({ text: SPOKEN, evidenceIds: ["base:skills:1"] });
  });

  it("a base label with a space inside its bold marks is a label, never pasted into another line", () => {
    const base = baseline(["**Tools: **Excel, Tableau", "**Languages: **English (Native)."]);
    const { lines } = finalize(base, ["**Reports:** Python", "**Queries:** SQL", "**Languages:** R"]);
    expect(lines.filter((line) => /\*\*.*\*\*.*\*\*/.test(line))).toEqual([]);
    expect(lines.join("\n")).toContain("Tableau");
  });

  it("names of food, places and code are left alone", () => {
    const lines = ["**Cuisines:** French, Italian", "**Databases:** Mongo, Postgres", "**Languages:** Go, Mongo, C, Swift, Basic, React Native (Advanced)"];
    expect(skillsOf(baseline(["**Kitchen:** Baking"]), lines)).toEqual(lines);
  });
});

describe("what counts as a spoken language", () => {
  it.each(["English", "French (Native speaker)", "English Native speaker", "Spanish - conversational", "German: B2", "Fluent in Korean", "Mandarin Chinese", "Brazilian Portuguese (C1)", "Tagalog", "American Sign Language", "English & French (Native)", "Cantonese, full professional proficiency", "Spanish (DELE B2)"])("%s is one", (item) => {
    expect(spokenItem(item)).not.toBeNull();
  });
  it.each(["Python", "Java", "JavaScript/TypeScript", "C++", "C#", "R", "Go", "Swift", "Scala", "Julia", "Ruby", "Rust", "Perl", "Shell", "Basic", "Pascal", "Lua", "Dart", "Kotlin (Advanced)", "Fluent Python", "React Native", "HTML", "SQL (Fluent)", "English Literature", "French pastry", "Latin American markets", "Business Writing"])("%s is not", (item) => {
    expect(spokenItem(item)).toBeNull();
  });
});
