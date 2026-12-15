// Builder tool: `npm run redraft -- <job-id> [<job-id> …] [--workspace data] [--model <id>] [--out <dir>] [--dry-run]`.
// Drafts each named job again on a copy of the workspace (never in its own folder), then prints the redraft beside
// what was sent. Stops at the first quota notice. Run only on jobs the user named.
// It lives in scripts/ (not `node dist-electron/electron/*.js`), so write-pipeline-scripts.mjs never gives it to Agy.
import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const require = createRequire(import.meta.url);
const run = require("../dist-electron/electron/draft-run.js");
const { resolveAgyExecutable } = require("../dist-electron/electron/terminal.js");
const { values, positionals: ids } = parseArgs({ allowPositionals: true, options: {
  workspace: { type: "string", default: "data" }, model: { type: "string" }, out: { type: "string" }, "builder-home": { type: "string" }, "dry-run": { type: "boolean", default: false },
} });
if (!ids.length) { console.error("Name at least one job ID: npm run redraft -- <job-id>"); process.exit(1); }
const workspace = resolve(values.workspace);
const appRoot = resolve(import.meta.dirname, "..");
const builderData = resolve(values["builder-home"] ?? join(homedir(), ".jobsensei-builder"));
const out = resolve(values.out ?? join(tmpdir(), `jobsensei-redraft-${new Date().toISOString().replace(/[:.]/g, "-")}`));
const agyPath = resolveAgyExecutable();
if (!agyPath && !values["dry-run"]) { console.error("Agy isn't installed where JobSensei looks for it."); process.exit(1); }
for (const id of ids) if (!existsSync(join(workspace, "jobs", id, "original_jd.md")) && !existsSync(join(workspace, "jobs", id, "original_jd.txt"))) { console.error(`No posting for job ${id} in ${workspace}.`); process.exit(1); }
mkdirSync(out, { recursive: true });

const results = [];
for (const jobId of ids) {
  const copy = join(out, jobId);
  await run.prepareDraftCopy(workspace, jobId, copy);
  const agyHome = await run.prepareBuilderHome(builderData, copy, appRoot);
  if (values["dry-run"]) { console.log(`${jobId}: copy ready at ${copy} (Agy home ${agyHome}); not run.`); continue; }
  console.log(`Drafting ${jobId}…`);
  const draft = await run.runDraft({ agyPath, agyHome, copy, jobId, model: values.model ?? null });
  const comparison = await run.compareWithSent(join(workspace, "jobs", jobId), join(copy, "jobs", jobId), jobId);
  results.push({ draft, comparison });
  console.log(run.formatComparison(comparison, draft));
  if (draft.status === "failed" && /sign.?in|log.?in|auth/i.test(draft.error ?? "")) console.log(`  Agy isn't signed in for builder runs. Sign in once: HOME="${agyHome}" "${agyPath}"`);
  if (draft.status === "quota") { console.log("Stopped: Agy reported a quota limit."); break; }
}
writeFileSync(join(out, "redraft.json"), `${JSON.stringify(results, null, 2)}\n`);
console.log(`Copies and redraft.json in ${out}`);
