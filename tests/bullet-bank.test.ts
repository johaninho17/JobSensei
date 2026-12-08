import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bulletBankRelativePath, readBulletBank } from "../electron/bullet-bank";

// #368: the bullet bank is candidate-neutral. It starts empty and never adds themes of its own.
describe("bullet bank", () => {
  it("starts a new workspace with no themes and no bullets", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "bank-"));
    const bank = await readBulletBank(workspace);
    expect(bank.themes).toEqual([]);
    expect(bank.bullets).toEqual([]);
    const saved = JSON.parse(await readFile(join(workspace, bulletBankRelativePath), "utf8"));
    expect(saved.themes).toEqual([]);
  });

  it("returns a saved bank as it is", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "bank-"));
    await mkdir(join(workspace, "profile"), { recursive: true });
    const stored = {
      schemaVersion: 1,
      themes: [{ id: "own-theme", label: "My theme", description: "Set by the user.", keywords: [] }],
      bullets: [{ id: "b1", themeId: "own-theme", employerName: "Northstar Labs", text: "Ran onboarding for new customers.", evidenceIds: ["E1"], metrics: [], tags: [], updatedAt: "2026-01-01T00:00:00.000Z" }],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    await writeFile(join(workspace, bulletBankRelativePath), JSON.stringify(stored));
    expect(await readBulletBank(workspace)).toEqual(stored);
  });

  it("no tracked file seeds the old field-specific themes", () => {
    let hits = "";
    try {
      hits = execFileSync("git", ["grep", "-l", "-E", "solutions_partner_engineering|ai_systems_agentic|cloud_data_infrastructure|fullstack_software_engineering", "--", ".", ":!tests/bullet-bank.test.ts"], { encoding: "utf8" }).trim();
    } catch {
      // git grep exits 1 when nothing matches.
    }
    expect(hits).toBe("");
  });
});
