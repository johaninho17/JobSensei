import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { singleKeysOn } from "../src/renderer/single-keys";
import { entryForEnter, type PaletteEntry } from "../src/renderer/SearchPalette";

const RENDERER = "src/renderer";
const files = (extension: string) => readdirSync(RENDERER).filter((name) => name.endsWith(extension)).map((name) => ({ name, text: readFileSync(`${RENDERER}/${name}`, "utf8") }));

// The rules of the redesign (U229), as checks instead of notes.
describe("brass means: do this next", () => {
  it("only the next step uses it", () => {
    const uses = files(".css").filter(({ name }) => name !== "tokens.css").flatMap(({ name, text }) => [...text.matchAll(/([^{}]*)\{([^{}]*var\(--brass[^{}]*)\}/g)].map((match) => `${name}: ${match[1]!.trim().split("\n").at(-1)}`));
    expect(uses.filter((use) => !/: \.next[ -]/.test(use) && !use.endsWith(": .next"))).toEqual([]);
    expect(files(".tsx").filter(({ text }) => text.includes("--brass")).map(({ name }) => name)).toEqual([]);
  });
});

describe("no shortcut of one letter unless the person turned them on", () => {
  it("they start off, and every listener that takes one asks first", () => {
    expect(singleKeysOn()).toBe(false);
    const lone = /(?:event|e)\.key(?:\.toLowerCase\(\))? === "[a-z0-9/?[\]]"/;
    const open: string[] = [];
    for (const { name, text } of files(".tsx")) {
      // Within one handler, a line `if (!singleKeysOn() …) return;` guards every line after it.
      let guarded = false;
      for (const line of text.split("\n")) {
        if (/=> \{\s*$/.test(line) && /[Kk]ey/.test(line)) guarded = false;
        if (/if \(!singleKeysOn\(\).*return;/.test(line)) guarded = true;
        if (lone.test(line) && !guarded && !/singleKeysOn\(\)|\bmod &&|metaKey|ctrlKey/.test(line)) open.push(`${name}: ${line.trim().slice(0, 90)}`);
      }
    }
    expect(open).toEqual([]);
  });
});

describe("Enter in the search opens only what was named or chosen", () => {
  const job = (company: string, title = "Analyst"): PaletteEntry => ({ type: "result", result: { id: `${company}-${title}`, kind: "job", title: company, subtitle: title, company, relativePath: null, jobId: company, excerpt: null, score: 1 } }) as PaletteEntry;
  it("an exact company or title opens, in any case", () => {
    expect(entryForEnter("northwind ", [job("Harbor"), job("Northwind")], -1)).toBe(1);
    expect(entryForEnter("Data lead", [job("Harbor", "Data lead")], -1)).toBe(0);
  });
  it("a similar name opens nothing, nor does a name two jobs share", () => {
    expect(entryForEnter("north", [job("Northwind")], -1)).toBe(-1);
    expect(entryForEnter("Northwind", [job("Northwind"), job("Northwind", "Lead")], -1)).toBe(-1);
    expect(entryForEnter("", [job("Northwind")], -1)).toBe(-1);
  });
  it("what the arrow keys moved to opens", () => expect(entryForEnter("north", [job("Northwind"), job("Northgate")], 1)).toBe(1));
});
