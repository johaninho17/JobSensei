import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGY_MIN, DOC_READABLE, GRIP, LIST_GAP, LIST_MIN, PAGE_MIN, listFolds, shellLayout } from "../src/renderer/shell-layout";

const at = (window: number, agyWidth = 430) => shellLayout({ window, agyOpen: true, agyWidth });
/** What the page's content gets: 32px of padding on each side, 24 in a window under 860 (frame.css). */
const content = (window: number, agyWidth = 430) => { const layout = at(window, agyWidth); return window - (layout.drawer ? 0 : layout.agy + GRIP) - (window < 860 ? 48 : 64); };

// U211 decided that the page gives way last; U229 says what the page has to keep: a readable document.
describe("the Agy panel and the document", () => {
  it.each([[1440], [1280]])("at %i the panel stands beside the document, at the person's own width", (window) => {
    expect(at(window)).toEqual({ drawer: false, agy: 430 });
    expect(content(window)).toBeGreaterThanOrEqual(DOC_READABLE);
  });

  it("at 760 it is a drawer over the page, which stays in sight beside it", () => {
    expect(at(760)).toEqual({ drawer: true, agy: 430 });
    expect(at(760, 900).agy).toBeLessThan(760);
  });

  it("changes exactly where a readable document and the narrowest panel no longer fit side by side", () => {
    const smallest = PAGE_MIN + GRIP + AGY_MIN;
    expect(at(smallest)).toEqual({ drawer: false, agy: AGY_MIN });
    expect(at(smallest - 1).drawer).toBe(true);
  });

  it("never leaves the page under its smallest width, at any width of window or panel", () => {
    for (let window = 720; window <= 1920; window += 1) for (const agyWidth of [300, 340, 430, 900]) {
      const layout = at(window, agyWidth);
      expect(layout.agy).toBeGreaterThanOrEqual(Math.min(AGY_MIN, agyWidth));
      if (!layout.drawer) expect(window - layout.agy - GRIP).toBeGreaterThanOrEqual(PAGE_MIN);
    }
  });

  it("closed, it takes nothing", () => expect(shellLayout({ window: 760, agyOpen: false, agyWidth: 430 })).toEqual({ drawer: false, agy: 0 }));

  it("the list folds before the document gets too narrow: beside the panel at 1280, not at 1440", () => {
    expect(listFolds(content(1440))).toBe(false);
    expect(listFolds(content(1280))).toBe(true);
    expect(listFolds(1280 - 64)).toBe(false);
    expect(listFolds(LIST_MIN + LIST_GAP + DOC_READABLE)).toBe(false);
    expect(listFolds(LIST_MIN + LIST_GAP + DOC_READABLE - 1)).toBe(true);
  });

  it("the styles and the window agree with these widths", () => {
    expect(readFileSync("src/renderer/layout.css", "utf8")).toContain("@container app-page (max-width: 699.98px) {\n  .peek-panel { display: none; }");
    expect(readFileSync("electron/main.ts", "utf8")).toContain("minWidth: 720");
    const frame = readFileSync("src/renderer/frame.css", "utf8");
    // A drawer lies on the page; the page is never hidden behind it.
    expect(frame).toContain(".shell.is-agy-drawer .terminal-panel { grid-area: 2 / 1 / 3 / -1; justify-self: end;");
    expect(frame).not.toMatch(/visibility: hidden/);
    // Two equal answers to "is it narrow": the page's smallest width counts the padding the narrow window really has.
    expect(PAGE_MIN - DOC_READABLE).toBe(2 * 24);
  });
});
