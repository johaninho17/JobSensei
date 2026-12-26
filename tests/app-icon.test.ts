import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Without these the installed app shows Electron's own icon (#767).
const root = join(__dirname, "..");
const icon = (name: string) => readFileSync(join(root, "build-config", "icons", name));

/** The sizes in an .ico, with the picture data each entry points to. */
function pictures(ico: Buffer): { size: number; png: boolean }[] {
  return Array.from({ length: ico.readUInt16LE(4) }, (_, index) => {
    const at = 6 + 16 * index;
    const start = ico.readUInt32LE(at + 12);
    const png = ico.subarray(start, start + ico.readUInt32LE(at + 8));
    return { size: ico.readUInt8(at) || 256, png: png.subarray(1, 4).toString() === "PNG" && png.readUInt32BE(16) === (ico.readUInt8(at) || 256) };
  });
}

describe("app icon", () => {
  it.each(["solo", "recruiter"])("%s has a Windows icon in every size and a Mac icon", (edition) => {
    expect(pictures(icon(`${edition}.ico`))).toEqual([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, png: true })));
    expect(icon(`${edition}.icns`).subarray(0, 4).toString()).toBe("icns");
  });

  it("tells the two editions apart", () => {
    expect(icon("solo.ico").equals(icon("recruiter.ico"))).toBe(false);
  });

  it("is set in the packaging of both editions", () => {
    const { build } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    expect([build.mac.icon, build.win.icon]).toEqual(["build-config/icons/solo.icns", "build-config/icons/solo.ico"]);
    for (const path of [build.mac.icon, build.win.icon]) expect(existsSync(join(root, path))).toBe(true);
    const editions = readFileSync(join(root, "build-config", "edition.cjs"), "utf8");
    expect(editions).toContain("mac: { ...base.mac, icon: `build-config/icons/${edition}.icns` }");
    expect(editions).toContain("win: { ...base.win, icon: `build-config/icons/${edition}.ico` }");
  });
});
