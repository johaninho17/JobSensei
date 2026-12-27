import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The colors that say who a thing comes from (U233): each reads as text at 4.5:1 on the page, on a card and on its own tint.
const tokens = readFileSync("src/renderer/tokens.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const block = (opening: string) => {
  const start = tokens.indexOf(`\n${opening} {`);
  return Object.fromEntries([...tokens.slice(start, tokens.indexOf("\n}", start)).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1]!, match[2]!]));
};
const dark = block(":root"), light = { ...dark, ...block(':root[data-theme="light"]') };
type Rgb = number[];
const hex = (value: string): Rgb => [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16));
const luminance = (rgb: Rgb) => rgb.map((channel) => channel / 255).map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((sum, c, at) => sum + c * [0.2126, 0.7152, 0.0722][at]!, 0);
const contrast = (a: Rgb, b: Rgb) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

describe.each([["light", light], ["dark", dark]])("source colors, %s theme (U233)", (_name, theme) => {
  it.each([["--posting", "--posting-tint"], ["--agy", "--agy-tint"], ["--accent", "--own-tint"]])("%s is readable", (color, tint) => {
    const text = hex(theme[color]!), share = Number(/(\d+)%/.exec(theme[tint]!)![1]) / 100;
    for (const under of ["--canvas", "--raised"].map((name) => hex(theme[name]!))) for (const back of [under, under.map((channel, at) => text[at]! * share + channel * (1 - share))]) expect(contrast(text, back)).toBeGreaterThanOrEqual(4.5);
  });
  it("the heading of Interviews is readable", () => {
    const own = hex(theme["--accent"]!), share = Number(/(\d+)%/.exec(theme["--own-strong"]!)![1]) / 100;
    expect(contrast(hex(theme["--ink"]!), hex(theme["--raised"]!).map((channel, at) => own[at]! * share + channel * (1 - share)))).toBeGreaterThanOrEqual(4.5);
  });
});
