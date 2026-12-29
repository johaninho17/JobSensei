// #309 (ledger U140): a line Agy can't support stays empty (filler fails every schema), the page shows an Add control,
// and the user's text is saved beside Agy's JSON so a new run never replaces it. Fictional candidate only.
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readFieldEdits, saveFieldEdit } from "../electron/field-edits";
import { agyEvaluationSchema } from "../src/shared/evaluation";
import { FIELD_EDITS_FILE, NO_FIELD_EDITS, applyFieldEdit, shownField } from "../src/shared/field-edits";
import { debriefAnalysisSchema, researchSchema } from "../src/shared/interview-docs";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });
const JOB = "northstar-support-analyst";

describe("filler fails wherever a line can be unknown", () => {
  const evaluation = { requirements: [{ id: "req:1", category: "core", classification: "direct" }] };
  const research = { schemaVersion: 1, roleDecoded: [{ text: "Answers customer questions", source: "original_jd.md" }], requirementMatch: [{ requirement: "SQL", fit: "gap", cue: "learning it" }], pay: "Not posted" };
  const debrief = { schemaVersion: 1, sources: ["debrief/northstar.md"] };
  it.each(["TBD", "N/A", "unknown", "Not available", "—".replace("—", "-")])("rejects %s", (filler) => {
    expect(agyEvaluationSchema.safeParse({ ...evaluation, mainGap: filler }).success).toBe(false);
    expect(researchSchema.safeParse({ ...research, competitors: filler }).success).toBe(false);
    expect(debriefAnalysisSchema.safeParse({ ...debrief, nextSteps: filler }).success).toBe(false);
  });
  it("accepts the line left empty", () => {
    expect(agyEvaluationSchema.parse({ ...evaluation, mainGap: null }).mainGap).toBeNull();
    expect(researchSchema.parse(research).competitors).toBeUndefined();
    expect(debriefAnalysisSchema.parse(debrief).nextSteps).toBeNull();
  });
});

describe("field edits", () => {
  it("the user's text wins over Agy's, including after a new run, and clearing goes back", () => {
    const edits = applyFieldEdit(NO_FIELD_EDITS, "evaluation.mainGap", "  No retail  experience ");
    expect(shownField(edits, "evaluation.mainGap", null)).toEqual({ text: "No retail experience", edited: true });
    expect(shownField(edits, "evaluation.mainGap", "A new line from a later run")).toEqual({ text: "No retail experience", edited: true });
    expect(shownField(applyFieldEdit(edits, "evaluation.mainGap", ""), "evaluation.mainGap", "Agy's line")).toEqual({ text: "Agy's line", edited: false });
    expect(shownField(NO_FIELD_EDITS, "research.competitors", undefined)).toEqual({ text: null, edited: false });
  });

  it("only known lines can be edited", () => {
    expect(() => applyFieldEdit(NO_FIELD_EDITS, "evaluation.score", "5")).toThrow();
    expect(() => applyFieldEdit(NO_FIELD_EDITS, "debrief.../x.nextSteps", "x")).toThrow();
    expect(() => applyFieldEdit(NO_FIELD_EDITS, "debrief.02-hiring-manager.nextSteps", "Panel next week")).not.toThrow();
  });

  it("saves beside the job's JSON and reads back", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-edits-"));
    temps.push(root);
    await mkdir(join(root, "jobs", JOB, ".sensei"), { recursive: true });
    await saveFieldEdit(root, JOB, "research.competitors", "Two larger analytics companies");
    expect(JSON.parse(await readFile(join(root, "jobs", JOB, FIELD_EDITS_FILE), "utf8")).fields).toEqual({ "research.competitors": "Two larger analytics companies" });
    expect((await readFieldEdits(root, JOB)).fields["research.competitors"]).toBe("Two larger analytics companies");
    await expect(saveFieldEdit(root, "../escape", "research.pay", "x")).rejects.toThrow();
  });
});

describe("pages use the shared edit control", () => {
  const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
  it("evaluation, research, and debrief lines are EditableLine", () => {
    expect(read("src/renderer/JobWorkspace.tsx")).toMatch(/fieldKey={`evaluation\.\$\{key\}`}/);
    const docs = read("src/renderer/InterviewDocs.tsx");
    expect(docs).toContain('fieldKey="research.competitors"');
    expect(docs).toContain('fieldKey="research.pay"');
    expect(docs).toMatch(/fieldKey={`debrief\.\$\{roundId\}\.nextSteps`}/);
  });
});

describe("Agy's rule", () => {
  it("AGENTS.md owns unknown-stays-null", () => {
    expect(readFileSync(join(__dirname, "..", "AGENTS.md"), "utf8")).toMatch(/a text field you can't support stays `null`.*never ask/);
  });
});
