import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// A field is known only by its border, so that border reaches 3:1 against what is around it in both themes (#752).
// Dividing lines keep their own lighter tokens.
const tokens = readFileSync("src/renderer/tokens.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const block = (opening: string) => {
  const start = tokens.indexOf(`\n${opening} {`);
  const body = tokens.slice(start, tokens.indexOf("\n}", start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1]!, match[2]!]));
};
const dark = block(":root");
const light = { ...dark, ...block(':root[data-theme="light"]') };

type Rgb = [number, number, number];
const hex = (value: string): Rgb => [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16)) as Rgb;
const mix = (top: Rgb, share: number, bottom: Rgb): Rgb => top.map((channel, at) => channel * share + bottom[at]! * (1 - share)) as Rgb;
const luminance = (rgb: Rgb) => rgb.map((channel) => channel / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, at) => sum + c * [0.2126, 0.7152, 0.0722][at]!, 0);
const contrast = (a: Rgb, b: Rgb) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

describe.each([["light", light], ["dark", dark]])("field borders, %s theme (#752)", (_name, theme) => {
  const share = Number(/color-mix\(in srgb, var\(--ink\) (\d+)%, transparent\)/.exec(theme["--line-control"] ?? "")?.[1]) / 100;
  const ink = hex(theme["--ink"]!);
  const canvas = hex(theme["--canvas"]!);
  // The wells are derived: canvas with a share of black (dark) or of ink (light).
  const well = /color-mix\(in srgb, var\(--canvas\) (\d+)%, (#000|var\(--ink\))\)/.exec(theme["--sunken"]!)!;
  const sunken = mix(canvas, Number(well[1]) / 100, well[2] === "#000" ? [0, 0, 0] : ink);

  it.each([["--canvas", canvas], ["--raised", hex(theme["--raised"]!)], ["--sunken", sunken]] as [string, Rgb][])("reaches 3:1 on %s", (_token, background) => {
    expect(contrast(mix(ink, share, background), background)).toBeGreaterThanOrEqual(3);
  });
});

describe("fields use the control border (#752)", () => {
  const sheets = ["frame", "parts", "layout", "styles", "record", "jobs", "job"].map((name) => readFileSync(`src/renderer/${name}.css`, "utf8")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
  it("no field draws its edge with a dividing line", () => {
    const rules = [...sheets.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((rule) => ({ selector: rule[1]!.trim(), body: rule[2]! }));
    const field = /(\binput\b|\bselect\b(?!-)|textarea|\.search-trigger|\.edit-line-input)[^ >]*$/;
    const faint = rules.filter((rule) => rule.selector.split(/,(?![^()]*\))/).some((part) => field.test(part.trim())) && /border(-color)?:[^;]*var\(--line(-strong)?\)/.test(rule.body));
    expect(faint.map((rule) => rule.selector)).toEqual([]);
  });
});
