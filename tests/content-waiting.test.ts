import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { contentWaiting } from "../electron/content-waiting";
import { contentWaitingLine, NO_CONTENT_WAITING } from "../src/shared/content-waiting";

describe("content waiting to be read (#424)", () => {
  const roots: string[] = [];
  afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

  it("names what waits in one line, or nothing", () => {
    expect(contentWaitingLine(NO_CONTENT_WAITING)).toBeNull();
    expect(contentWaitingLine({ ...NO_CONTENT_WAITING, careerFiles: 1 })).toBe("1 career file");
    expect(contentWaitingLine({ ...NO_CONTENT_WAITING, careerFiles: 2, findings: 1 })).toBe("2 career files and 1 mock finding to approve");
  });

  it("counts career files without evidence rows, and never recordings: the app reads those on its own (U203)", async () => {
    const root = await mkdtemp(join(tmpdir(), "content-waiting-"));
    roots.push(root);
    await mkdir(join(root, "debrief"), { recursive: true });
    await mkdir(join(root, "context/structured"), { recursive: true });
    const long = Array.from({ length: 320 }, (_, index) => `word${index}`).join(" ");
    await writeFile(join(root, "debrief/northstar-recruiter.md"), `Recruiter call with Northstar Labs.\n\n${long}`);
    await writeFile(join(root, "debrief/northstar-manager.md"), `Hiring manager call.\n\n${long} more`);
    await writeFile(join(root, "debrief/short-note.md"), "A quick note.");
    await writeFile(join(root, "context/structured/side-project.md"), "Alex Morgan built a scheduling tool for a community clinic.");
    await writeFile(join(root, "context/structured/records.md"), "| Evidence ID | Claim |\n| --- | --- |\n| context:a:b | Did a thing |\n");
    const waiting = await contentWaiting(root);
    expect(waiting).toEqual({ careerFiles: 1, findings: 0 });
  });
});
