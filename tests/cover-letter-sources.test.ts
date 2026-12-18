// Letters start from what the candidate already wrote and said (#383): their base letter, their story bank, and the
// phrases they use in interviews; letters stay about the person, never the tools. Fictional candidate (Alex Morgan).
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readBaseCoverLetter } from "../electron/base-cover-letter";
import { createEvidenceSnapshot, buildCoverLetterBrief } from "../electron/evidence-snapshot";
import { lettersTools } from "../electron/application-validation";
import { baseLetterParagraphs, pickBaseLetter } from "../src/shared/base-cover-letter";
import { workspace } from "./fixtures/sample-workspace";
import { buildContextManifest } from "../electron/context";

const LETTER = `December 1, 2026

Dear Hiring Manager,

I started out writing code for small teams and found that the part I loved most was the conversation with the people using it.

Over five years I moved from building features to helping customers get them working, and I have stayed close to both sides since then.

Thank you for your time; I would welcome a conversation.

Sincerely,
Alex Morgan`;

describe("the base cover letter (#383)", () => {
  it("reads only the body paragraphs", () => {
    const paragraphs = baseLetterParagraphs(LETTER);
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]).toMatch(/^I started out writing code/);
  });

  it("uses the candidate's pick, else a file named like a base letter, text first", () => {
    const files = ["cover-letters/Alex_Base_Cover_Letter.pdf", "cover-letters/base_cover_letter.md", "cover-letters/old.txt"];
    expect(pickBaseLetter(null, files)).toBe("cover-letters/base_cover_letter.md");
    expect(pickBaseLetter("cover-letters/old.txt", files)).toBe("cover-letters/old.txt");
    expect(pickBaseLetter(null, ["cover-letters/old.txt"])).toBeNull();
  });

  it("makes the base letter the template, and a candidate without one keeps the default structure", () => {
    const withBase = buildCoverLetterBrief("Build integrations.", { title: "Solutions Engineer", company: "Acme" }, null, { baseLetter: baseLetterParagraphs(LETTER) })!;
    expect(withBase.baseLetter).toHaveLength(2);
    expect(withBase.structure!.join(" ")).toMatch(/Start from baseLetter.*keep its paragraphs/);
    const without = buildCoverLetterBrief("Build integrations.", { title: "Solutions Engineer", company: "Acme" }, null)!;
    expect(without.baseLetter).toBeUndefined();
    expect(without.structure!.join(" ")).toMatch(/career story/);
  });

  it("asks for no tools and the person, never a tool as the concrete detail", () => {
    const brief = buildCoverLetterBrief("Build integrations.", { title: "Solutions Engineer", company: "Acme" }, null)!;
    expect(brief.structure!.join(" ")).not.toMatch(/a kind of customer, a tool/);
    expect(brief.requiredElements.join(" ")).toMatch(/Name no tools, products, programming languages, or platforms/);
  });

  it("flags a letter that names tools from the resume's skills", () => {
    const skills = ["**Engineering:** TypeScript, Python, REST APIs", "**Tools:** Postman, Jira"];
    expect(lettersTools("Dear Hiring Manager,\n\nI used TypeScript and Postman every day to debug customer issues for many teams.\n\nSincerely,\nAlex", skills)).toEqual(["TypeScript", "Postman"]);
    expect(lettersTools("Dear Hiring Manager,\n\nI moved from building features to helping customers get them working well.\n\nSincerely,\nAlex", skills)).toEqual([]);
  });
});

describe("letters read the candidate's story bank and interview voice (#383)", () => {
  it("every snapshot's brief carries the base letter, stories with known evidence, and spoken phrases", async () => {
    const root = await workspace();
    await mkdir(join(root, "cover-letters"), { recursive: true });
    await writeFile(join(root, "cover-letters", "base_cover_letter.md"), LETTER);
    await writeFile(join(root, "profile", "story_bank.md"), "# Story bank\n\n## S1 · The integration that kept failing\n- Themes: ownership\n- Evidence: context:work:api, context:gone:row\n- Cues: found the cause · told the customer plainly\n\n## S2 · No evidence here\n- Evidence: context:missing:row\n- Cues: nothing\n");
    await writeFile(join(root, "profile", "interview_voice.md"), "# Interview voice\n\n## Phrases I use\n- \"meet people where they are\"\n");
    expect((await readBaseCoverLetter(root, null))?.path).toBe("cover-letters/base_cover_letter.md");
    await createEvidenceSnapshot(root, "sample-role");
    const context = JSON.parse(await readFile(join(root, "jobs", "sample-role", ".sensei", "application_context.json"), "utf8"));
    const brief = context.coverLetterBrief;
    expect(brief.baseLetter).toHaveLength(2);
    // With a base letter, the one story picked for the job (#429), keeping only evidence the snapshot has.
    expect(brief.storyForThisJob).toEqual({ id: "S1", title: "The integration that kept failing", cues: ["found the cause", "told the customer plainly"], evidenceIds: ["context:work:api"] });
    // The old voice file starts the Get better list (U204); its phrases reach letters without their quote marks.
    expect(brief.spokenPhrases).toEqual(["meet people where they are"]);
    expect(context.inputs.sources.find((source: { key: string }) => source.key === "baseCoverLetter")).toMatchObject({ status: "present", count: 2 });
  });
});

describe("kept base-letter paragraphs (#397)", () => {
  it("counts a paragraph as kept when most sentences come from the base letter and it is no longer than the base paragraphs", async () => {
    const { keptFromBaseLetter } = await import("../electron/application-validation");
    const base = ["How I work is simple. I dig in. I ask when I do not know. I sort by impact. I keep notes."];
    expect(keptFromBaseLetter("How I work is simple. I dig in. I ask when I do not know. I sort by impact. I keep notes.", base)).toBe(true);
    // One sentence reworded: still the candidate's paragraph.
    expect(keptFromBaseLetter("How I work is simple. I dig in. I ask often. I sort by impact. I keep notes.", base)).toBe(true);
    // Mostly new, or longer than anything the candidate wrote: not theirs.
    expect(keptFromBaseLetter("How I work is simple. I dig in. I ask often. I test. I write docs.", base)).toBe(false);
    expect(keptFromBaseLetter("How I work is simple. I dig in. I ask when I do not know. I sort by impact. I keep notes. I also test.", base)).toBe(false);
    expect(keptFromBaseLetter("How I work is simple.", [])).toBe(false);
  });
});

describe("the letter's story brings its evidence (#466)", () => {
  it("every row the letter's story cites is in the job's evidence list, even past the row cap", async () => {
    const root = await workspace();
    await mkdir(join(root, "cover-letters"), { recursive: true });
    await writeFile(join(root, "cover-letters", "base_cover_letter.md"), LETTER);
    // Sixty rows the posting reaches fill the job's list; the story's row is about something else.
    const header = "| Evidence ID | Year | Project | Explicit claim | Scope note | Source locator | Confidence | Public use |\n| --- | --- | --- | --- | --- | --- | --- | --- |";
    const rows = Array.from({ length: 60 }, (_, index) => `| context:work:api-${index} | 2025 | Northstar Labs | Configured API integration ${index} for customer workflows. | Scope. | Notes | high | eligible |`);
    const story = "| context:work:garden | 2024 | Northstar Labs | Organized the volunteer rota for a community garden. | Scope. | Notes | high | eligible |";
    await writeFile(join(root, "context", "structured", "work.md"), `# Work\n\n- source_role: direct project notes\n- confidence: high\n\n${header}\n${[...rows, story].join("\n")}\n`);
    await buildContextManifest(root, { structuredPaths: ["context/structured/work.md"], broadPaths: [], careerPaths: [], jobPaths: [], jobIds: [] }, { baseResumePath: "resumes/base.md", secondaryResumePaths: [], linkedinProfilePath: null });
    await writeFile(join(root, "profile", "story_bank.md"), "# Story bank\n\n## S1 · The garden rota\n- Evidence: context:work:garden\n- Cues: kept everyone on time\n");
    await createEvidenceSnapshot(root, "sample-role");
    const context = JSON.parse(await readFile(join(root, "jobs", "sample-role", ".sensei", "application_context.json"), "utf8"));
    const ids = new Set(context.evidenceRows.map((row: { evidenceId: string }) => row.evidenceId));
    expect(context.coverLetterBrief.storyForThisJob?.evidenceIds).toEqual(["context:work:garden"]);
    expect(ids.has("context:work:garden")).toBe(true);
    // The grounding check reads the snapshot's routing, so the story's row is routed too.
    const raw = await readFile(join(root, "jobs", "sample-role", ".sensei", "evidence_snapshot.json"));
    const snapshot = JSON.parse((raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString("utf8"));
    expect(snapshot.applicationRouting.selectedEvidenceIds).toContain("context:work:garden");
  });
});

describe("a tailored opening keeps the candidate's and adds one company line (#468)", () => {
  const base = ["I am writing to apply for this role on your team. I do my best work where I can own a problem and see it through.", "Second paragraph about my work, long enough to count as a body paragraph here."];
  it("allows naming the role plus one sentence on the company", async () => {
    const { openingAdditions } = await import("../electron/application-validation");
    const opening = "I am writing to apply for the Support Engineer role at Northstar Labs. I do my best work where I can own a problem and see it through. Northstar is making it easier for small clinics to keep their records straight, and that matters to me.";
    expect(openingAdditions(opening, base)).toMatchObject({ extra: 0 });
    expect(openingAdditions(opening, base).added).toHaveLength(2);
  });
  it("flags an opening rewritten past that", async () => {
    const { openingAdditions } = await import("../electron/application-validation");
    const opening = "Northstar Labs caught my eye. I am applying for the Support Engineer role. I love what you build. I would bring calm troubleshooting.";
    expect(openingAdditions(opening, base).extra).toBeGreaterThan(0);
  });
  it("finds the posting's tools in the added sentences, not in the company or role name", async () => {
    const { openingProductTerms } = await import("../electron/application-validation");
    const jd = "Requirements\n- Experience with Salesforce and Zendesk.\n- Strong SQL skills.";
    expect(openingProductTerms(["Your Salesforce and Zendesk workflows excite me."], jd, ["Northstar Labs", "Support Engineer"])).toEqual(expect.arrayContaining(["salesforce", "zendesk"]));
    expect(openingProductTerms(["Northstar helps small clinics keep their records straight."], jd, ["Northstar Labs"])).toEqual([]);
  });
  it("does not count field words like AI or cloud, or an ordinary short word, as the posting's products (#492)", async () => {
    const { openingProductTerms } = await import("../electron/application-validation");
    const jd = "Requirements\n- Experience with AI, ML, LLM, cloud, SaaS, and data tools.\n- Experience with Go, Qt, and Salesforce.";
    expect(openingProductTerms(["Northstar wants to make AI part of daily work in the cloud, so its data is easy to use."], jd, ["Northstar Labs"])).toEqual([]);
    expect(openingProductTerms(["I want to go where clinics get help fast."], jd, ["Northstar Labs"])).toEqual([]);
    expect(openingProductTerms(["Your Salesforce rollout and Go services excite me."], jd, ["Northstar Labs"])).toEqual(expect.arrayContaining(["salesforce", "go"]));
  });
  it("knows when the opening adds no sentence on the company (#476)", async () => {
    const { openingAdditions } = await import("../electron/application-validation");
    expect(openingAdditions(base[0]!, base).companyLine).toBe(false);
    expect(openingAdditions("I am writing to apply for the Support Engineer role at Northstar Labs. I do my best work where I can own a problem and see it through.", base).companyLine).toBe(false);
    expect(openingAdditions("I am writing to apply for the Support Engineer role at Northstar Labs. I do my best work where I can own a problem and see it through. Northstar is making it easier for small clinics to keep their records straight.", base).companyLine).toBe(true);
  });
  it("the brief asks to keep the opening and add one sentence on the company", () => {
    const brief = buildCoverLetterBrief("Northstar Labs is hiring a Support Engineer.", { title: "Support Engineer", company: "Northstar Labs" }, null, { baseLetter: base });
    const text = brief.structure.join(" ");
    expect(text).toContain("add one sentence on why Northstar Labs draws the candidate");
    expect(text).toContain("names none of its products, tools, or technology");
    expect(text).not.toContain("Rewrite the opening");
  });
});
