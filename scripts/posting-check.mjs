// Builder tool: `npm run posting:check -- [--workspace data] [--save <file>] [--against <file>] [--headings [--limit N]]`.
// Re-reads every job's posting with the current reader and prints what changed. Read-only.
// It lives in scripts/ (not `node dist-electron/electron/*.js`), so write-pipeline-scripts.mjs never gives it to Agy.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { relative, resolve, isAbsolute } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { workspace: { type: "string", default: "data" }, save: { type: "string" }, against: { type: "string" }, headings: { type: "boolean", default: false }, limit: { type: "string", default: "60" } } });
const check = createRequire(import.meta.url)("../dist-electron/electron/posting-check.js");
const workspace = resolve(values.workspace);

function insideWorkspace(path) {
  const rel = relative(workspace, resolve(path));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

if (values.headings) {
  console.log(check.formatUnreadHeadings(await check.unreadHeadings(workspace), Number(values.limit) || 60));
  process.exit(0);
}

const now = await check.currentReadings(workspace);
let before;
let label;
if (values.against) {
  before = JSON.parse(readFileSync(values.against, "utf8")).postings ?? {};
  label = values.against;
} else {
  before = await check.savedReadings(workspace);
  label = "each job's saved .sensei/posting.json";
}
console.log(check.formatCheck(check.compareReadings(before, now), label));

if (values.save) {
  if (insideWorkspace(values.save)) {
    console.error(`Not saved: ${values.save} is inside the workspace. Save outside it, e.g. a scratch folder.`);
    process.exit(1);
  }
  writeFileSync(values.save, `${JSON.stringify(check.savedFile(now), null, 2)}\n`);
  console.log(`Saved ${Object.keys(now).length} readings to ${values.save}.`);
}
