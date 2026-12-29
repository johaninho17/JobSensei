import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGY_MIN, PAGE_MIN, shellLayout } from "../src/renderer/shell-layout";

const at = (window: number, more: Partial<Parameters<typeof shellLayout>[0]> = {}) => shellLayout({ window, sidebarOpen: true, sidebarWidth: 236, agyOpen: true, agyWidth: 430, ...more });

// #585, U211: at 900 with Agy open the page used to get 227.
describe("a narrow window keeps the page readable", () => {
  it.each([
    [1440, { docked: true, cover: false, agy: 430 }],
    [1213, { docked: true, cover: false, agy: 430 }],
    [1212, { docked: false, cover: false, agy: 430 }],
    [977, { docked: false, cover: false, agy: 430 }],
    [976, { docked: false, cover: false, agy: 429 }],
    [900, { docked: false, cover: false, agy: 353 }],
    [887, { docked: false, cover: false, agy: 340 }],
    [886, { docked: false, cover: true, agy: 0 }],
    [720, { docked: false, cover: true, agy: 0 }],
  ])("at %i: sidebar, then Agy, then Agy alone", (window, expected) => expect(at(window)).toMatchObject(expected));

  it("never leaves the page under its smallest width, at any width of window or panels", () => {
    for (let window = 720; window <= 1920; window += 1) for (const agyWidth of [300, 340, 430, 900]) for (const sidebarWidth of [190, 236, 560]) for (const sidebarOpen of [true, false]) for (const agyOpen of [true, false]) {
      const layout = shellLayout({ window, sidebarOpen, sidebarWidth, agyOpen, agyWidth });
      if (layout.cover) continue;
      const page = window - (layout.docked ? sidebarWidth : 0) - (layout.agy ? layout.agy + 7 : 0);
      expect(page).toBeGreaterThanOrEqual(PAGE_MIN);
      if (agyOpen) expect(layout.agy).toBeGreaterThanOrEqual(Math.min(AGY_MIN, agyWidth));
    }
  });

  it("keeps a sidebar the user hid hidden, and docks it again without Agy", () => {
    expect(at(1440, { sidebarOpen: false })).toMatchObject({ docked: false, fits: true });
    expect(at(900, { agyOpen: false })).toMatchObject({ docked: true, agy: 0 });
    expect(at(720, { agyOpen: false })).toMatchObject({ docked: false, cover: false });
  });

  it("uses the same width for the click, the job tabs and the styles, and the window can reach 720", () => {
    expect(readFileSync("src/renderer/layout.css", "utf8")).toContain("@container app-page (max-width: 699.98px) {\n  .workspace-tabs-row .workspace-tabs { gap: var(--space-3); }");
    expect(readFileSync("electron/main.ts", "utf8")).toContain("minWidth: 720");
  });
});
