// Writes the background of the Mac download's window, build-config/disk-image/<edition>.png and <edition>@2x.png, from
// background.svg. Run it on a Mac after changing the drawing: node scripts/make-disk-image.mjs
// It uses only what macOS has (sips). The results are committed, so packaging needs no drawing tool.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const folder = join(dirname(fileURLToPath(import.meta.url)), "..", "build-config", "disk-image");
const drawing = readFileSync(join(folder, "background.svg"), "utf8");
const work = mkdtempSync(join(tmpdir(), "jobsensei-disk-"));
try {
  // The names macOS shows in its warning: productName in src/shared/edition.ts.
  for (const [edition, name] of [["solo", "JobSensei"], ["recruiter", "JobSensei Recruiter Edition"]]) {
    for (const [scale, suffix] of [[1, ""], [2, "@2x"]]) {
      const source = join(work, "source.svg");
      writeFileSync(source, drawing.replace("“NAME”", `“${name}”`).replace('width="540" height="380" viewBox', `width="${540 * scale}" height="${380 * scale}" viewBox`));
      execFileSync("sips", ["-s", "format", "png", source, "--out", join(folder, `${edition}${suffix}.png`)], { stdio: ["ignore", "ignore", "inherit"] });
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
