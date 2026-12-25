// Gets Agy with the app's own code (electron/agy-install.ts) and asks it for its version. The release workflow runs it
// on macOS and Windows before smoke-packaged.mjs, which then starts Agy from the packaged app. It never signs in.
// It installs Agy for the user who runs it, so it only runs on the workflow's throwaway computers.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

if (!process.env.CI) { console.error("This installs Agy, so it only runs in the release workflow."); process.exit(1); }
const require = createRequire(import.meta.url);
const { installAgy } = require("../dist-electron/electron/agy-install.js");
const { resolveAgyExecutable } = require("../dist-electron/electron/terminal.js");
if (resolveAgyExecutable()) { console.error(`Agy is already here (${resolveAgyExecutable()}), so this proves nothing.`); process.exit(1); }
await installAgy();
const agy = resolveAgyExecutable();
console.log(`${agy}: ${execFileSync(agy, ["--version"], { encoding: "utf8", timeout: 60_000 }).trim()}`);
