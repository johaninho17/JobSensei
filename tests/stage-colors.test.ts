import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STAGE_CLASS, StagePill, StageSelect } from "../src/renderer/StagePill";
import { STATUS_GROUPS, statusGroupLabel } from "../src/shared/tracker";
import type { JobFolderSummary } from "../src/shared/schemas";

// One fixed color per stage, from the tokens, with its word, readable in both themes (#817).
const tokens = readFileSync("src/renderer/tokens.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const layout = readFileSync("src/renderer/layout.css", "utf8");
const block = (opening: string) => {
  const start = tokens.indexOf(`\n${opening} {`);
  return Object.fromEntries([...tokens.slice(start, tokens.indexOf("\n}", start)).matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6});/g)].map((match) => [match[1]!, match[2]!]));
};
const dark = block(":root");
const light = block(':root[data-theme="light"]');
const luminance = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((sum, c, at) => sum + c * [0.2126, 0.7152, 0.0722][at]!, 0);
const contrast = (a: string, b: string) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
const hue = (hex: string) => { const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as [number, number, number]; const max = Math.max(r, g, b); const d = max - Math.min(r, g, b); return d < 0.12 ? null : 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4); };

describe.each([["light", light], ["dark", dark]] as const)("stage colors, %s theme", (_name, theme) => {
  it.each(STATUS_GROUPS)("%s reads at 4.5:1 as a pill, and as a count on the page and on a panel", (stage) => {
    const color = theme[`--stage-${stage}`]!;
    const ink = theme[`--stage-${stage}-ink`] ?? color;
    expect(contrast(ink, theme[`--stage-${stage}-bg`]!)).toBeGreaterThanOrEqual(4.5);
    for (const ground of ["--canvas", "--raised"]) expect(contrast(color, theme[ground]!)).toBeGreaterThanOrEqual(4.5);
  });
  it("gives every stage its own color, none of them yellow or gold", () => {
    expect(new Set(STATUS_GROUPS.map((stage) => `${theme[`--stage-${stage}`]}${theme[`--stage-${stage}-bg`]}`)).size).toBe(STATUS_GROUPS.length);
    for (const stage of STATUS_GROUPS) { const at = hue(theme[`--stage-${stage}`]!); expect(at !== null && at > 25 && at < 90).toBe(false); }
  });
});

it("a company's letter reads on its mark in both themes", () => {
  for (let at = 0; at < 6; at++) expect(contrast(dark["--on-mark"]!, dark[`--mark-${at}`]!)).toBeGreaterThanOrEqual(4.5);
  expect(light["--on-mark"]).toBeUndefined();
});

describe("one owner for the stage colors", () => {
  const job = (status: string, drafts = false) => ({ id: "a", name: "a", hasApplicationMaterials: drafts, interviewRoundLabel: null, tracker: { status, history: [], interviews: [] } }) as unknown as JobFolderSummary;
  const options = (value: JobFolderSummary) => [...renderToStaticMarkup(createElement(StageSelect, { job: value, label: "Status", onChange: () => undefined })).matchAll(/<option[^>]*>([^<]+)/g)].map((match) => match[1]);
  it("maps every stage to its class, and the class to its tokens", () => {
    expect(Object.keys(STAGE_CLASS).sort()).toEqual([...STATUS_GROUPS].sort());
    for (const stage of STATUS_GROUPS) {
      expect(layout).toContain(`.${STAGE_CLASS[stage]} { --stage: var(--stage-${stage}); --stage-bg: var(--stage-${stage}-bg);`);
      expect(renderToStaticMarkup(createElement(StagePill, { stage }))).toBe(`<span class="stage-pill ${STAGE_CLASS[stage]}">${statusGroupLabel(stage)}</span>`);
    }
  });
  it("no other file writes a stage's class or an older status color", () => {
    for (const file of readdirSync("src/renderer").filter((name) => name.endsWith(".tsx") && name !== "StagePill.tsx")) expect(readFileSync(`src/renderer/${file}`, "utf8"), file).not.toMatch(/tracker-pill|tracker-select|["` ]stage-(saved|drafted|applied|interviewing|offer|rejected|withdrawn)\b/);
  });
  it("offers Rejected and Withdrawn only for a job that was applied to, as the menu and the board do", () => {
    expect(options(job("saved"))).toEqual(["Saved", "Applied", "Interviewing", "Offer"]);
    expect(options(job("saved", true))).toEqual(["Drafted", "Applied", "Interviewing", "Offer"]);
    expect(options(job("applied", true))).toEqual(["Drafted", "Applied", "Interviewing", "Offer", "Rejected", "Withdrawn"]);
    expect(options(job("rejected"))).toContain("Rejected");
  });
});
