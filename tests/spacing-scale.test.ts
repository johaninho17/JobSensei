import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// One scale for spacing, corners, control heights, weights and line heights (#752). tokens.css owns the values; a
// stylesheet names them. Each stylesheet's count of values typed by hand is written down here and may only fall.
const dir = join(__dirname, "..", "src", "renderer");
const sheets = readdirSync(dir).filter((name) => name.endsWith(".css") && name !== "tokens.css").sort();

/** Still typed by hand, per stylesheet. Lower a number when a sheet improves; never raise one. */
const LEFT: Record<string, number> = {
  "frame.css": 15,
  "job.css": 21,
  "jobs.css": 26,
  "layout.css": 188,
  "parts.css": 43,
  "record.css": 31,
  "styles.css": 401,
};

// The named exceptions. 0, percentages, em values and var() are never counted.
/** Small inner gaps (2, 6, 10px, as Fluent does) and a hairline's 1px. */
const INNER_GAPS = [1, 2, 6, 10];
/** Above this, a margin or padding is room kept for something placed there, not a step of the scale. */
const LARGEST_STEP = 48;
/** A height from 16 to 48px is a control's and comes from a token (28, 32 or 36px), except these, by selector. */
const NAMED_HEIGHTS: Record<string, string> = {
  // Marks, which are not pressed.
  ".wordmark-mark": "the app's letter mark",
  ".company-mark": "a company's mark",
  ".company-mark.is-l": "a company's mark, large",
  ".search-result-icon": "a result's kind mark",
  // Rows, which are as tall as what they hold.
  ".places": "the places' own row in a narrow window",
  ".round-line": "an interview round's row",
  ".agy-action-row": "an Agy action's row, which is its button",
  ".artifact-table-row.is-heading": "a table's heading row",
  // Controls kept under 28px: each stands inside a larger line or chip.
  ':where(input[type="checkbox"], input[type="radio"])': "the system's 16px box",
  ".settings-toggle-row input": "a 16px box in a settings row",
  ".row-pick": "an 18px box on a list row",
  ".job-select": "an 18px box on a card",
  ".info-tip > summary": "a 22px mark inside a line of text",
  ".chat-staged-remove": "a 20px cross inside a file chip",
  // One large control.
  ".challenge-reveal > button": "the one button that opens a practice answer",
};
/** A single glyph or number that must add no height of its own. */
const GLYPH_LINE = "1";

type Declaration = { selector: string; property: string; value: string };
function declarations(css: string): Declaration[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@(media|container|keyframes|supports)[^{]*\{/g, "");
  return [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap((rule) => rule[2]!.split(";").flatMap((line) => {
    const at = line.indexOf(":");
    return at < 0 ? [] : [{ selector: rule[1]!.trim().replace(/\s+/g, " "), property: line.slice(0, at).trim(), value: line.slice(at + 1).replace("!important", "").trim() }];
  }));
}

const pixels = (value: string) => [...value.replace(/var\([^()]*\)/g, "").matchAll(/(?<![\w.])-?(\d*\.?\d+)(px|rem)\b/g)].map((match) => Number(match[1])).filter(Boolean);

function byHand({ selector, property, value }: Declaration): number {
  if (property.startsWith("--")) return 0;
  if (/^(margin|padding|gap$|row-gap|column-gap|scroll-margin|scroll-padding)/.test(property)) return pixels(value).filter((px) => !INNER_GAPS.includes(px) && px <= LARGEST_STEP).length;
  if (/^border.*radius$/.test(property)) return pixels(value).length;
  if (property === "height" || property === "min-height") return selector in NAMED_HEIGHTS ? 0 : pixels(value).filter((px) => px >= 16 && px <= 48).length;
  if (property === "font-weight") return /^(\d+|bold|bolder|lighter)$/.test(value) ? 1 : 0;
  if (property === "line-height") return /^[\d.]+(px|em|%)?$/.test(value) && value !== GLYPH_LINE ? 1 : 0;
  if (property !== "font") return 0;
  const weight = /(^|\s)([1-9]00|[1-9]\d0|bold)\s/.test(value) ? 1 : 0;
  const line = /\/\s*([\d.]+)/.exec(value)?.[1];
  return weight + (line && line !== GLYPH_LINE ? 1 : 0);
}

const found = Object.fromEntries(sheets.map((name) => [name, declarations(readFileSync(join(dir, name), "utf8"))
  .flatMap((item) => Array.from({ length: byHand(item) }, () => `${item.selector} { ${item.property}: ${item.value} }`))]));

describe("one spacing scale (#752)", () => {
  it("counts what it says it counts", () => {
    const count = (property: string, value: string) => byHand({ selector: ".x", property, value });
    expect(count("padding", "9px var(--space-4) 6px 18px")).toBe(2);
    expect(count("margin", "-14px 0 0 140px")).toBe(1);
    expect(count("border-radius", "0 var(--radius-s) 5px 50%")).toBe(1);
    expect(count("min-height", "34px")).toBe(1);
    expect(count("height", "8px")).toBe(0);
    expect(count("font", "650 var(--fs-13)/1.4 var(--font-ui)")).toBe(2);
    expect(count("font", "var(--fw-strong) var(--fs-13)/1 var(--font-ui)")).toBe(0);
    expect(count("line-height", "var(--lh-body)")).toBe(0);
  });
  it.each(sheets)("%s types no new value by hand", (name) => {
    const left = LEFT[name] ?? 0;
    const now = found[name]!.length;
    expect(now, now > left ? `use a token from tokens.css:\n${found[name]!.join("\n")}` : `fewer than before: lower LEFT["${name}"] to ${now}`).toBe(left);
  });
});
