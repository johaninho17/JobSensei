// Agy's sources in one shape for every candidate (#381): every source is listed, present with a count or empty.
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildAgyInputs } from "../electron/agy-inputs";
import { createEvidenceSnapshot } from "../electron/evidence-snapshot";
import { AGY_INPUT_KEYS, agyInputLine, agyInputsSchema } from "../src/shared/agy-inputs";
import { workspace } from "./fixtures/sample-workspace";

describe("Agy's sources (#381)", () => {
  it("an empty workspace lists every source, in order, as empty", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-inputs-"));
    const inputs = await buildAgyInputs(root, null);
    expect(inputs.sources.map((source) => source.key)).toEqual([...AGY_INPUT_KEYS]);
    expect(inputs.sources.every((source) => source.status === "empty" && source.count === 0)).toBe(true);
    expect(agyInputLine(inputs.sources.find((source) => source.key === "storyBank")!)).toBe("Story bank: empty");
  });

  it("counts what is there, with the same keys and order", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-inputs-"));
    await mkdir(join(root, "profile"), { recursive: true });
    await writeFile(join(root, "profile", "answer_bank.json"), JSON.stringify({ schemaVersion: 1, answers: [{ label: "Why us?", answer: "Because.", company: null, savedAt: "2026-12-08" }] }));
    const inputs = await buildAgyInputs(root, null);
    expect(inputs.sources.map((source) => source.key)).toEqual([...AGY_INPUT_KEYS]);
    const answers = inputs.sources.find((source) => source.key === "answerBank")!;
    expect(answers).toMatchObject({ status: "present", count: 1 });
    expect(agyInputLine(answers)).toBe("Saved answers: 1 answer");
  });

  it("every job's application context carries the list and the rule for empty sources", async () => {
    const root = await workspace();
    await createEvidenceSnapshot(root, "sample-role");
    const context = JSON.parse(await readFile(join(root, "jobs", "sample-role", ".sensei", "application_context.json"), "utf8"));
    expect(agyInputsSchema.parse(context.inputs).sources.map((source) => source.key)).toEqual([...AGY_INPUT_KEYS]);
    expect(context.inputs.sources.find((source: { key: string }) => source.key === "baseResume").status).toBe("present");
    expect(context.instructions.join(" ")).toMatch(/An empty source has nothing in it: never fill it in/);
  });
});
