// Each test run gets its own empty temp folder, removed afterward (#393). Tests create temp workspaces with
// mkdtemp(tmpdir()) and never delete them; in the shared system temp folder that grew to tens of thousands of
// entries, and code that lists the folders around a workspace (Agy's deny rules) slowed past the test timeout.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default function setup(): () => void {
  const folder = mkdtempSync(join(tmpdir(), "jobsensei-tests-"));
  process.env.TMPDIR = folder;
  process.env.TMP = folder;
  process.env.TEMP = folder;
  return () => rmSync(folder, { recursive: true, force: true });
}
