import { cp, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const demoPath = join(root, "examples", "demo-workspace");
const dataPath = join(root, "data");

if (!existsSync(demoPath)) {
  console.error(`Demo workspace directory not found at: ${demoPath}`);
  process.exit(1);
}

// Safety check: anything in data/ that isn't the demo's stops this script (#702). It used to look at Markdown resumes and
// the profile's name only, so a Word or PDF resume, or career files without a profile, were deleted or mixed with the demo.
async function filesIn(folder) {
  if (!existsSync(folder)) return [];
  return (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
    .map((entry) => relative(folder, join(entry.parentPath ?? entry.path, entry.name)));
}
async function candidateName() {
  try { return JSON.parse(await readFile(join(dataPath, "profile", "candidate.json"), "utf8")).identity?.fullName || null; } catch { return null; }
}
const name = await candidateName();
const extra = [];
for (const folder of ["resumes", "context", "profile"]) {
  const demo = new Set(await filesIn(join(demoPath, folder)));
  if (folder !== "profile" || name !== "Alex Morgan") extra.push(...(await filesIn(join(dataPath, folder))).filter((file) => !demo.has(file)));
}
// Without the demo's profile, jobs and interviews in the folder are somebody's own.
if (name !== "Alex Morgan") extra.push(...(await filesIn(join(dataPath, "jobs"))), ...(await filesIn(join(dataPath, "debrief"))));
const isRealCandidate = (name !== null && name !== "Alex Morgan") || extra.length > 0;
if (isRealCandidate && !process.argv.includes("--allow-overwrite-personal-data")) {
  console.error("Safety guard: Refusing to seed demo data into data/. Real candidate data detected.");
  console.error("To test the demo workspace, point JobSensei directly to examples/demo-workspace/ or run in an isolated directory.");
  process.exit(1);
}

if (process.argv.includes("--clean") && existsSync(dataPath)) {
  await rm(dataPath, { recursive: true, force: true });
}

await mkdir(dataPath, { recursive: true });
await cp(demoPath, dataPath, { recursive: true });
console.log("JobSensei: Successfully seeded data/ from examples/demo-workspace/.");
