// A picture of the whole screen, with dialogs of the system and of other apps that a page's own screenshot can't show.
// Used only on GitHub's computers (.github/workflows/installed-app.yml). Usage: node scripts/screen.mjs <file.png>
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const WINDOWS = `Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$i.Save($env:SCREEN_FILE, [System.Drawing.Imaging.ImageFormat]::Png)`;

export function screenPicture(file) {
  if (process.env.GITHUB_ACTIONS !== "true") throw new Error("Pictures of the whole screen are taken only on GitHub's computers.");
  const path = resolve(file);
  mkdirSync(dirname(path), { recursive: true });
  const run = process.platform === "win32"
    ? spawnSync("powershell", ["-NoProfile", "-Command", WINDOWS], { env: { ...process.env, SCREEN_FILE: path }, encoding: "utf8" })
    : spawnSync("screencapture", ["-x", path], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`No picture of the screen: ${run.stderr || run.error?.message}`);
  return path;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(`saved ${screenPicture(process.argv[2] ?? "screen.png")}`);
