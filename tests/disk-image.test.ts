import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The window of the Mac download says what to do about macOS's warning, before the person meets it (#748).
const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path));

describe("the Mac download's window", () => {
  it.each(["solo", "recruiter"])("%s has its background in both sizes", (edition) => {
    const size = (name: string) => { const png = read(`build-config/disk-image/${name}.png`); return [png.readUInt32BE(16), png.readUInt32BE(20)]; };
    expect(size(edition)).toEqual([540, 380]);
    expect(size(`${edition}@2x`)).toEqual([1080, 760]);
  });

  it("is set in the packaging of both editions, each with its own name", () => {
    expect(JSON.parse(read("package.json").toString()).build.dmg.background).toBe("build-config/disk-image/solo.png");
    expect(read("build-config/edition.cjs").toString()).toContain("dmg: { ...base.dmg, background: `build-config/disk-image/${edition}.png` }");
    expect(read("build-config/disk-image/solo.png").equals(read("build-config/disk-image/recruiter.png"))).toBe(false);
  });

  it("names the same buttons as the README", () => {
    const words = read("build-config/disk-image/background.svg").toString().replaceAll("&amp;", "&");
    const readme = read("README.md").toString();
    for (const button of ["Not Opened", "Done", "System Settings", "Privacy & Security", "Open Anyway"]) {
      expect(words).toContain(button);
      expect(readme).toContain(button);
    }
  });
});
