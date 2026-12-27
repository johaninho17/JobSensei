import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { POPOVER_BODY, leftByFocus, notBehind, popoverForEscape, popoversToClose } from "../src/renderer/menu-dismiss";

const RENDERER = join(__dirname, "../src/renderer");
const sources = readdirSync(RENDERER).filter((name) => /\.tsx?$/.test(name)).map((name) => ({ name, text: readFileSync(join(RENDERER, name), "utf8") }));

/** A stand-in element: it contains itself and the names listed. */
const box = (name: string, inside: string[] = []) => ({ name, contains: (target: unknown) => target === name || inside.includes(target as string) });

describe("menus close on a click outside and on Escape (#531)", () => {
  const pdfs = box("pdfs", ["pdf-row", "make-pdfs"]);
  const more = box("more", ["more-item"]);

  it("closes every open menu the click landed outside of", () => {
    expect(popoversToClose([pdfs, more], "page").map((menu) => menu.name)).toEqual(["pdfs", "more"]);
  });
  it("keeps a menu open when the click is inside it", () => {
    expect(popoversToClose([pdfs, more], "pdf-row").map((menu) => menu.name)).toEqual(["more"]);
  });
  it("the focus leaving a menu closes it, but not for a question asked from it (#792)", () => {
    expect(leftByFocus([pdfs, more], "more-item").map((menu) => menu.name)).toEqual(["pdfs"]);
    const dialog = { contains: () => false };
    expect(leftByFocus([pdfs], { closest: () => dialog })).toEqual([]);
  });
  it("Escape closes the innermost open menu", () => {
    expect(popoverForEscape([pdfs, more])?.name).toBe("more");
    expect(popoverForEscape([])).toBeNull();
  });

  it("a question over a menu gets Escape; a menu inside a dialog, or holding one, still does (#717)", () => {
    const question = box("question");
    const menu = { name: "menu", contains: (target: unknown) => target === own };
    const own = box("own dialog");
    const around = { name: "around", contains: (target: unknown) => target === menu };
    expect(notBehind([menu], [question])).toEqual([]);
    expect(notBehind([menu], [own, around])).toEqual([menu]);
    expect(notBehind([menu], [own, question])).toEqual([]);
    expect(notBehind([menu], [])).toEqual([menu]);
  });

  // The installed listener finds a <details> menu by a body that is its direct child. A menu whose body is nested
  // deeper, or has neither class, would never close: this fails on one.
  it("every <details> dropdown has a direct .menu or .info-tip-body the listener can find", () => {
    const missed: string[] = [];
    for (const { name, text } of sources) {
      for (const match of text.matchAll(/<details\b[^>]*>\s*<summary\b[\s\S]*?<\/summary>\s*<(\w+)\b([^>]*)>/g)) {
        const bodyClass = /className=["{`]([^"}`]*)/.exec(match[2]!)?.[1] ?? "";
        const isDropdown = /\bmenu\b|-menu\b|info-tip/.test(bodyClass) || /role="menu"/.test(match[2]!);
        if (!isDropdown) continue;
        const classes = bodyClass.split(/\s+/);
        const found = POPOVER_BODY.split(",").map((selector) => selector.trim().slice(1)).some((cls) => classes.includes(cls));
        if (!found) missed.push(`${name}: <${match[1]} className="${bodyClass}">`);
      }
    }
    expect(missed).toEqual([]);
  });

  it("finds the app's dropdowns (the scan above is not empty)", () => {
    const menus = sources.flatMap(({ text }) => [...text.matchAll(/<details\b[^>]*>\s*<summary\b[\s\S]*?<\/summary>\s*<div className="[^"]*\b(menu|info-tip-body)\b/g)]);
    expect(menus.length).toBeGreaterThanOrEqual(6);
  });

  it("no component keeps its own outside-click listener: menu-dismiss.ts is the one owner", () => {
    const own = sources.filter(({ name, text }) => name !== "menu-dismiss.ts" && /addEventListener\(\s*["'](mousedown|pointerdown)["']/.test(text)).map(({ name }) => name);
    expect(own).toEqual([]);
  });
});
