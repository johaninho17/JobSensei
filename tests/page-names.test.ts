// Texts name the pages the app has today (#718): "Your facts" and its lists, Interviews, and Settings. Setup, Sources and Profile
// were pages once, and so was a job's Overview (#779).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
  const path = join(folder, entry.name);
  return entry.isDirectory() ? files(path) : /\.(tsx?|md)$/.test(entry.name) ? [path] : [];
});
const OLD = /\b(?:in|on|from|then|Open|see) About you\b|\bAbout you →|\*\*About you\*\*|\b(?:in|then|Open) (?:Setup|Sources|Profile)\b|\bSetup →|\(Setup\b|\bSetup (?:lists|changes)\b|\*\*Profile\*\*|\bProfile (?:questions?|answers)\b|label="Setup"|\bon Overview\b|\bjob's Overview\b/;

describe("page names in texts", () => {
  it("names no page that is gone", () => {
    const found = ["src", "electron", "docs/app", ".agents"].flatMap(files).flatMap((path) => readFileSync(path, "utf8").split("\n")
      .filter((line) => !/^\s*(?:\/\/|\/\*|\*\s|\{\/\*)/.test(line) && OLD.test(line.replace(/(^|\s)\/\/\s.*$|\/\*.*?\*\//g, "")))
      .map((line) => `${path}: ${line.trim().slice(0, 100)}`));
    expect(found).toEqual([]);
  });
});
