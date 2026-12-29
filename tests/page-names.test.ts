// Texts name the pages the app has today (#811): Profile with its tabs, Interviews, Overview. "About you", "What is
// missing" and "Details and notes" were pages for two versions, and "in Setup" was one before Profile (#779).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
  const path = join(folder, entry.name);
  return entry.isDirectory() ? files(path) : /\.(tsx?|md)$/.test(entry.name) ? [path] : [];
});
const OLD = /\b(?:in|on|open|then|from|→) \*{0,2}(?:About you|What is missing|Details and notes|Your numbers)\b|"About you"|\*\*(?:About you|What is missing|Details and notes)\*\*/i;

describe("page names in texts", () => {
  it("names no page that is gone", () => {
    const found = ["src", "electron", "docs/app", ".agents"].flatMap(files).flatMap((path) => readFileSync(path, "utf8").split("\n")
      .filter((line) => !/^\s*(?:\/\/|\/\*|\*\s|\{\/\*)/.test(line) && OLD.test(line.replace(/(^|\s)\/\/\s.*$|\/\*.*?\*\//g, "")))
      .map((line) => `${path}: ${line.trim().slice(0, 100)}`));
    expect(found).toEqual([]);
  });
});
