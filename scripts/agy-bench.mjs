// Builder tool: `npm run agy:bench -- <model> [<model> …] [--job <demo-job-id>] [--out <dir>] [--dry-run]`.
// Drafts one demo job (fictional candidate) once per model, each on its own copy of the demo workspace, and prints
// time, tokens, and the validator's verdict per model. "default" runs the account's default model.
// It lives in scripts/ (not `node dist-electron/electron/*.js`), so write-pipeline-scripts.mjs never gives it to Agy.
import { createRequire } from "node:module";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const require = createRequire(import.meta.url);
const run = require("../dist-electron/electron/draft-run.js");
const { resolveAgyExecutable } = require("../dist-electron/electron/terminal.js");
const { MODEL_ID } = require("../dist-electron/src/shared/agy-models.js");
const { values, positionals: models } = parseArgs({ allowPositionals: true, options: {
  job: { type: "string" }, out: { type: "string" }, "builder-home": { type: "string" }, "dry-run": { type: "boolean", default: false },
} });
if (!models.length) { console.error("Name at least one model: npm run agy:bench -- <model> [<model> …] (or default)"); process.exit(1); }
for (const model of models) if (model !== "default" && !MODEL_ID.test(model)) { console.error(`Not a model ID: ${model}`); process.exit(1); }
const appRoot = resolve(import.meta.dirname, "..");
const demo = join(appRoot, "examples", "demo-workspace");
const jobId = values.job ?? readdirSync(join(demo, "jobs"))[0];
const builderData = resolve(values["builder-home"] ?? join(homedir(), ".jobsensei-builder"));
const out = resolve(values.out ?? join(tmpdir(), `jobsensei-bench-${new Date().toISOString().replace(/[:.]/g, "-")}`));
const agyPath = resolveAgyExecutable();
if (!agyPath && !values["dry-run"]) { console.error("Agy isn't installed where JobSensei looks for it."); process.exit(1); }
mkdirSync(out, { recursive: true });

const runs = [];
for (const model of models) {
  const copy = join(out, model.replace(/[^\w.-]/g, "_"));
  await run.prepareDraftCopy(demo, jobId, copy);
  const agyHome = await run.prepareBuilderHome(builderData, copy, appRoot);
  if (values["dry-run"]) { console.log(`${model}: copy ready at ${copy}; not run.`); continue; }
  console.log(`Drafting ${jobId} on ${model}…`);
  runs.push(await run.runDraft({ agyPath, agyHome, copy, jobId, model: model === "default" ? null : model }));
}
if (runs.length) console.log(`\n${run.formatBench(runs)}`);
writeFileSync(join(out, "bench.json"), `${JSON.stringify({ jobId, at: new Date().toISOString(), runs }, null, 2)}\n`);
console.log(`Copies and bench.json in ${out}`);
