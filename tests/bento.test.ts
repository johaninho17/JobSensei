// Bento pilot (ledger U77, #125): the new card surfaces keep WCAG AA in both themes, the hero is the brass one,
// the grid steps by container width, and depth stays inside Today's .bento-page.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FitRing, fitRingBand } from "../src/renderer/BentoPrimitives";

const renderer = (name: string) => readFileSync(join(__dirname, "..", "src", "renderer", name), "utf8");
const tokens = renderer("tokens.css");
const layout = renderer("layout.css");

function themeHexes(block: string) {
  return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((match) => [match[1], match[2]]));
}
const darkBlock = tokens.slice(tokens.indexOf(":root {"), tokens.indexOf(":root[data-theme=\"light\"]"));
const lightBlock = tokens.slice(tokens.indexOf(":root[data-theme=\"light\"]"), tokens.indexOf("}", tokens.indexOf(":root[data-theme=\"light\"]")));
const dark = themeHexes(darkBlock);
const light = { ...dark, ...themeHexes(lightBlock) };

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("Bento tokens (#125)", () => {
  for (const [theme, values] of [["dark", dark], ["light", light]] as const) {
    it(`${theme}: text on the card and nested surfaces passes AA, rings and stripes pass 3:1`, () => {
      for (const surface of ["--raised", "--raised-nested"]) {
        expect(values[surface], `${theme} ${surface}`).toBeDefined();
        for (const text of ["--ink", "--muted", "--brass", "--accent"]) expect(contrast(values[text]!, values[surface]!), `${theme} ${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
        for (const mark of ["--leaf", "--risk", "--brass"]) expect(contrast(values[mark]!, values[surface]!), `${theme} ${mark} on ${surface}`).toBeGreaterThanOrEqual(3);
      }
      expect(contrast(values["--on-accent"]!, values["--accent"]!), `${theme} button`).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("panels are flat (#551): the card shadow tokens are defined once, as no shadow, and --canvas and --raised stay as they were", () => {
    for (const name of ["--shadow-card", "--shadow-card-hover", "--specular-edge"]) expect(darkBlock).toContain(`${name}: 0 0 #0000;`);
    for (const block of [darkBlock, lightBlock]) expect(block).toContain("--raised-nested:");
    expect(dark["--canvas"]).toBe("#181c1a");
    expect(light["--canvas"]).toBe("#f6f7f5");
    expect(light["--raised"]).toBe("#ffffff");
  });
});

describe("Shared surfaces (U78, #551)", () => {
  it("one shared surfaces block owns the card shadow tokens, and the old bento grid is gone", () => {
    const users = [...`${layout}\n${renderer("jobs.css")}\n${renderer("styles.css")}`.matchAll(/([^{}]+)\{[^}]*var\(--(?:shadow-card|specular-edge)/g)].map((match) => match[1]!.trim());
    expect(users).toHaveLength(2);
    for (const template of [".job-card", ".add-job", ".job-head", ".section", ".pipeline-table", ".document:not(.challenge-practice)"]) expect(users[0]).toContain(template);
    // Help articles sit on the canvas, not on a card (#316, U140 rule 3).
    expect(users[0]).not.toMatch(/docs-page|doc-article/);
    expect(layout).not.toMatch(/\.bento[\w-]*\s*[{,.]/);
  });
});

describe("Bento primitives (#125)", () => {
  const html = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);

  it("the fit ring uses the job bands and always says the fit in words", () => {
    expect([4.5, 3.2, 2, null].map(fitRingBand)).toEqual(["high", "mid", "low", "unrated"]);
    expect(html(createElement(FitRing, { rating: 4.2 }))).toContain('aria-label="Fit 4.2 of 5, strong fit"');
    expect(html(createElement(FitRing, { rating: null }))).toContain('aria-label="Fit not rated"');
  });
});
