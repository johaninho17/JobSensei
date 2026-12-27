// Writes build-config/icons/<edition>.icns and .ico from <edition>.svg. Run it on a Mac after changing a drawing:
//   node scripts/make-icons.mjs
// It uses only what macOS has (sips, iconutil). The results are committed, so packaging needs neither.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const icons = join(dirname(fileURLToPath(import.meta.url)), "..", "build-config", "icons");
const run = (command, args) => execFileSync(command, args, { stdio: ["ignore", "ignore", "inherit"] });
/** Mac icons leave a clear edge around the tile (824 of 1024); Windows icons fill their square. */
const withMacEdge = (svg) => svg.replace('viewBox="0 0 1024 1024"', 'viewBox="-124 -124 1272 1272"');

/** An .ico holding one PNG per size: a 6-byte header, 16 bytes per picture, then the pictures. */
function ico(pictures) {
  const header = Buffer.alloc(6 + 16 * pictures.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pictures.length, 4);
  let offset = header.length;
  pictures.forEach(({ size, png }, index) => {
    const at = 6 + 16 * index;
    header.writeUInt8(size === 256 ? 0 : size, at);
    header.writeUInt8(size === 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...pictures.map(({ png }) => png)]);
}

for (const edition of ["solo", "recruiter"]) {
  const work = mkdtempSync(join(tmpdir(), "jobsensei-icon-"));
  try {
    const draw = (svg, size, out) => {
      const source = join(work, "source.svg");
      writeFileSync(source, svg.replace('width="1024" height="1024" viewBox', `width="${size}" height="${size}" viewBox`));
      run("sips", ["-s", "format", "png", source, "--out", out]);
    };
    const svg = readFileSync(join(icons, `${edition}.svg`), "utf8");
    const set = join(work, "icon.iconset");
    mkdirSync(set);
    for (const size of [16, 32, 128, 256, 512]) {
      draw(withMacEdge(svg), size, join(set, `icon_${size}x${size}.png`));
      draw(withMacEdge(svg), size * 2, join(set, `icon_${size}x${size}@2x.png`));
    }
    run("iconutil", ["-c", "icns", set, "-o", join(icons, `${edition}.icns`)]);
    const pictures = [16, 24, 32, 48, 64, 128, 256].map((size) => {
      const out = join(work, `${size}.png`);
      draw(svg, size, out);
      return { size, png: readFileSync(out) };
    });
    writeFileSync(join(icons, `${edition}.ico`), ico(pictures));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
