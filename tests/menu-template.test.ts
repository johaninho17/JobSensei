// One menu template (#318, ledger U141): every dropdown, ⋯ menu, and right-click menu is a `.menu` with `.menu-item`
// rows, and only the template block in layout.css sets menu spacing, borders, and backgrounds. Context classes only
// place a menu, so a new menu can't drift and the tab bar's button style can't reach into a dropdown tab again.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = join(__dirname, "..", "src", "renderer");
const read = (name: string) => readFileSync(join(dir, name), "utf8");
const layout = read("layout.css");
const start = layout.indexOf("/* menu template start */");
const end = layout.indexOf("/* menu template end */");
const template = layout.slice(start, end);
const outside = layout.slice(0, start) + layout.slice(end) + read("styles.css");

/** Rules as [selector, body], comments removed; @media wrappers are looked through. */
function rules(css: string): Array<[string, string]> {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{/g, "");
  return [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => [match[1]!.trim(), match[2]!]);
}

const LOOK = /(?:^|;)\s*(padding[\w-]*|min-height|height|border(?:-[\w-]+)?|background(?:-color)?|box-shadow|font(?:-size)?)\s*:/;
// A menu's trigger (summary, ⋯ button, caret) is a button, not part of the menu, so it keeps its own look.
const TRIGGER = /summary|trigger|caret|toggle/;

describe("menu template", () => {
  it("has one template block that owns the menu parts", () => {
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    for (const part of [".menu {", ".menu-item {", ".menu-label {", ".menu-note {", ".menu hr {", ".menu-group {", ".menu.menu-panel {"]) expect(template).toContain(part);
  });

  it("no other rule gives a menu or its rows their own spacing, border, or background", () => {
    const offenders = rules(outside)
      .filter(([selector]) => selector.split(",").some((part) => /menu/.test(part) && !TRIGGER.test(part)))
      .filter(([, body]) => LOOK.test(body))
      .map(([selector]) => selector);
    expect(offenders).toEqual([]);
  });

  it("tab bar styles reach tabs only, never the rows of a dropdown tab", () => {
    for (const bar of ["subtabs-list", "workspace-tabs"]) {
      expect(outside).not.toMatch(new RegExp(`\\.${bar} button`));
      expect(outside).toContain(`.${bar} [role="tab"]`);
    }
  });

  it("every menu in the app uses the template classes", () => {
    const files = readdirSync(dir).filter((name) => name.endsWith(".tsx"));
    const problems: string[] = [];
    for (const file of files) {
      const source = read(file);
      for (const match of source.matchAll(/<(\w+)([^>]*?)role="menu"([^>]*)>/g)) {
        if (!/className=(?:"|\{`)[^"`]*\bmenu\b/.test(match[0])) problems.push(`${file}: role="menu" without .menu`);
      }
      for (const match of source.matchAll(/<button([^>]*?)role="menuitem(?:radio)?"([^>]*)>/g)) {
        if (!/className=(?:"|\{`)[^"`]*\bmenu-item\b/.test(match[0])) problems.push(`${file}: menuitem without .menu-item`);
      }
      for (const match of source.matchAll(/className="([^"]*(?:jobs-more-menu|topbar-menu-list|tree-context-menu|job-actions-menu|jobs-filters-menu|tab-menu-list)[^"]*)"/g)) {
        if (!/\bmenu\b/.test(match[1]!)) problems.push(`${file}: ${match[1]} without .menu`);
      }
    }
    expect(problems).toEqual([]);
  });
});
