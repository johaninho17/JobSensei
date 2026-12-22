import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** CLAUDE.md and the builder skills send Claude to files by path; a path that is gone sends it on a hunt (#571). */
async function builderDocs(): Promise<string[]> {
  const entries = await readdir(".claude/skills", { recursive: true });
  return ["CLAUDE.md", ...entries.filter((entry) => entry.endsWith(".md")).map((entry) => join(".claude/skills", entry))];
}

/** Paths written out in full, without placeholders or globs. */
function namedPaths(text: string): string[] {
  const inRepo = text.match(/(?<![\w/>.-])(?:\.claude|\.agents)\/[\w./-]*[\w/](?![\w*<{-])/g) ?? [];
  const source = text.match(/(?<![\w/>.-])(?:electron|src|tests|scripts)\/[\w./-]+\.(?:tsx?|mjs|css|cjs)\b/g) ?? [];
  return [...inRepo, ...source];
}

/** Agy skills named without their folder, as in `application-pipeline/SKILL.md`. */
function namedSkills(text: string): string[] {
  return [...text.matchAll(/(?<![\w/-])([a-z][a-z-]+)\/SKILL\.md/g)].map((match) => match[1]);
}

describe("builder instructions (#571)", () => {
  it("name only files, folders and skills that exist", async () => {
    const missing: string[] = [];
    let checked = 0;
    for (const doc of await builderDocs()) {
      const text = await readFile(doc, "utf8");
      for (const path of namedPaths(text)) { checked += 1; if (!existsSync(path)) missing.push(`${doc}: ${path}`); }
      for (const skill of namedSkills(text)) {
        checked += 1;
        const names = [`.agents/skills/${skill}`, `.agents/skills/jobsensei-${skill}`, `.claude/skills/${skill}`];
        if (!names.some((name) => existsSync(name))) missing.push(`${doc}: ${skill}/SKILL.md`);
      }
    }
    expect(checked).toBeGreaterThan(50);
    expect([...new Set(missing)]).toEqual([]);
  });
});
