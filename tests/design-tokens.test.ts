import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// tokens.css owns every colour, size, and font (U2). These checks keep the renderer on it.
const dir = join(__dirname, "..", "src", "renderer");
const files = readdirSync(dir).filter((name) => /\.(css|tsx)$/.test(name)).map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));
const css = files.filter((file) => file.name.endsWith(".css"));
const defined = new Set(files.flatMap((file) => [...file.text.matchAll(/(--[\w-]+)["']?\s*:/g)].map((match) => match[1])));

describe("design tokens", () => {
  it("every CSS variable the renderer uses is defined", () => {
    const missing = files.flatMap((file) => [...file.text.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1]).filter((name) => !defined.has(name)).map((name) => `${file.name}: ${name}`));
    expect([...new Set(missing)]).toEqual([]);
  });
  it("no var() hides an undefined token behind a fallback", () => {
    const fallbacks = files.flatMap((file) => [...file.text.matchAll(/var\((--[\w-]+),/g)].map((match) => `${file.name}: ${match[1]}`));
    expect(fallbacks).toEqual([]);
  });
  it("labels are sentence case, never all caps", () => {
    expect(css.filter((file) => /text-transform:\s*uppercase/.test(file.text)).map((file) => file.name)).toEqual([]);
  });
  it("overlays use the scrim token, not a hardcoded dark colour", () => {
    const overlay = css.flatMap((file) => [...file.text.matchAll(/\.(?:search|settings)-overlay\s*\{[^}]*\}/g)].map((match) => match[0]));
    expect(overlay.length).toBeGreaterThan(0);
    for (const rule of overlay.filter((text) => /background/.test(text))) expect(rule).toContain("var(--scrim)");
  });
  it("the removed jobs board leaves no styles behind", () => {
    expect(css.filter((file) => /\.board[\s.{:-]/.test(file.text)).map((file) => file.name)).toEqual([]);
  });
});

// One width rule (#520, U185): tokens.css owns how wide things get. Pages fill the window; reading text uses
// --measure; forms use --form-max. A fixed page width anywhere else is how the scattered 1180/980/860 caps came back.
describe("design tokens own width (#520)", () => {
  const maxWidths = css.flatMap((file) => {
    const text = file.text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@(media|container)[^{]*\{/g, "{");
    return [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap((rule) => [...rule[2]!.matchAll(/max-width:\s*([^;}]+)/g)].map((value) => ({ file: file.name, selector: rule[1]!.trim(), value: value[1]!.trim() })));
  });

  it("defines the reading measure and the form width", () => {
    const tokens = css.find((file) => file.name === "tokens.css")!.text;
    expect(tokens).toMatch(/--measure: 75ch;/);
    expect(tokens).toMatch(/--form-max: \d+px;/);
  });

  it("no page or block sets its own wide max-width or its own character measure", () => {
    const offenders = maxWidths.filter(({ value }) => {
      const px = /^(\d+)px$/.exec(value);
      const ch = /^(\d+)ch$/.exec(value);
      return (px && Number(px[1]) >= 600) || (ch && Number(ch[1]) >= 60);
    });
    expect(offenders.map(({ file, selector, value }) => `${file}: ${selector} → ${value}`)).toEqual([]);
  });
});

describe("one sans and one button family (#541, U193)", () => {
  it("loads no serif and points titles at the UI font", async () => {
    const { readFile } = await import("node:fs/promises");
    const tokens = await readFile("src/renderer/tokens.css", "utf8");
    const main = await readFile("src/renderer/main.tsx", "utf8");
    expect(tokens).toContain("--font-display: var(--font-ui);");
    expect(`${tokens}${main}`).not.toMatch(/newsreader/i);
  });
  it("styles buttons only with the btn-* family, never a one-off class", async () => {
    const { readFile, readdir } = await import("node:fs/promises");
    const names = (await readdir("src/renderer")).filter((name) => /\.(tsx|css)$/.test(name));
    for (const name of names) {
      const text = await readFile(`src/renderer/${name}`, "utf8");
      expect(text, name).not.toMatch(/\b(secondary-btn|primary-action-btn|mini-button)\b/);
    }
  });
});
