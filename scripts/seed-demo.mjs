// Fills data/ with the made-up candidate of examples/demo-workspace/. It never deletes or overwrites a file (#702):
//   demo:seed   needs an empty data/
//   demo:reset  first moves what is there to data-backups/<time>/ (ignored by Git, like data/)
// A workspace whose profile names somebody else is left where it is.
import { cp, mkdir, readFile, readdir, rename } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const demoPath = join(root, "examples", "demo-workspace");
const dataPath = join(root, "data");
const stop = (...lines) => { for (const line of lines) console.error(line); process.exit(1); };

if (!existsSync(demoPath)) stop(`Demo workspace directory not found at: ${demoPath}`);

let name = null;
try { name = JSON.parse(await readFile(join(dataPath, "profile", "candidate.json"), "utf8")).identity?.fullName || null; } catch { /* no profile, or a broken one */ }
if (name && name !== "Alex Morgan") {
  stop("data/ holds someone's own workspace, so nothing was changed.", "To try the demo, open examples/demo-workspace/ in JobSensei or run this in another copy of the repository.");
}

const hasFiles = existsSync(dataPath) && (await readdir(dataPath, { recursive: true, withFileTypes: true })).some((entry) => !entry.isDirectory());
if (hasFiles) {
  if (!process.argv.includes("--clean")) stop("data/ isn't empty, so nothing was changed. `npm run demo:reset` puts it aside and starts a fresh demo.");
  const aside = join(root, "data-backups");
  await mkdir(aside, { recursive: true });
  const time = new Date().toISOString().replace(/[:.]/g, "-");
  await rename(dataPath, join(aside, time));
  console.log(`JobSensei: what was in data/ is now in data-backups/${time}/.`);
}

await cp(demoPath, dataPath, { recursive: true, force: false, errorOnExist: true });
console.log("JobSensei: data/ now holds the demo from examples/demo-workspace/.");
