// Gets Agy with the app's own code (electron/agy-install.ts) into an empty home folder and asks it for its version.
// Used by the release workflow on macOS and Windows. It never signs in. Usage: node scripts/smoke-get-agy.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "jobsensei-agy-"));
const local = join(home, "AppData", "Local");
mkdirSync(local, { recursive: true });
Object.assign(process.env, { HOME: home, USERPROFILE: home, LOCALAPPDATA: local });
const require = createRequire(import.meta.url);
const { installAgy } = require("../dist-electron/electron/agy-install.js");
const { resolveAgyExecutable } = require("../dist-electron/electron/terminal.js");
if (resolveAgyExecutable()) { console.error(`Agy is already here (${resolveAgyExecutable()}), so this proves nothing.`); process.exit(1); }
await installAgy();
const agy = resolveAgyExecutable();
console.log(`${agy}: ${execFileSync(agy, ["--version"], { encoding: "utf8", timeout: 60_000 }).trim()}`);
