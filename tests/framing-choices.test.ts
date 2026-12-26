// #97: which lines the framing setting flags, and what putting a line back gives. Fictional candidate only (examples/demo-workspace).
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { baseBulletInPlace, loadCanonicalResumeBaseline } from "../electron/canonical-resume";
import { linesPastFraming } from "../electron/application-validation";
import { lineKey, type RatedLine } from "../electron/stretch-score";

const made: string[] = [];
afterEach(async () => { vi.restoreAllMocks(); vi.resetModules(); await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });

const BASE = "resumes/Alex_Morgan_Resume.md";
const BASE_BULLET = "Implemented a centralized Redis caching layer and connection pooling strategy, reducing core PostgreSQL database read latency by 42% during peak traffic bursts.";
const DRAFTED = "Owned the enterprise-wide caching strategy across every platform domain.";

async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "sensei-framing-"));
  made.push(root);
  await mkdir(join(root, "resumes"), { recursive: true });
  await cp(join("examples/demo-workspace", BASE), join(root, BASE));
  return root;
}

describe("what Revert puts back (#97)", () => {
  it("is the base resume's bullet in the same role and position", async () => {
    const root = await workspace();
    const baseline = await loadCanonicalResumeBaseline(root, BASE);
    const base = await readFile(join(root, BASE), "utf8");
    const drafted = base.replace(BASE_BULLET, DRAFTED);
    expect(baseBulletInPlace(drafted, baseline, DRAFTED, lineKey)).toBe(BASE_BULLET);
    // A line the base resume already has, or one that isn't a role bullet, has nothing to go back to.
    expect(baseBulletInPlace(base, baseline, BASE_BULLET, lineKey)).toBeNull();
    expect(baseBulletInPlace(drafted, baseline, "A sentence that is nowhere in the resume.", lineKey)).toBeNull();
    // When the role gained a bullet, positions no longer line up, so nothing is offered.
    const added = drafted.replace(`- ${DRAFTED}`, `- Ran a brand new program for all partners.\n- ${DRAFTED}`);
    expect(baseBulletInPlace(added, baseline, DRAFTED, lineKey)).toBeNull();
  });

  it("flags the lines past the setting, and only unsupported ones at beyond", () => {
    const lines: RatedLine[] = [0, 1, 2, 3].map((level) => ({ text: `line ${level}`, artifact: "resume", level: level as RatedLine["level"], reason: "" }));
    expect(linesPastFraming(lines, "framed").map((line) => line.level)).toEqual([3]);
    expect(linesPastFraming(lines, "reworded").map((line) => line.level)).toEqual([2, 3]);
    expect(linesPastFraming(lines, "beyond").map((line) => line.level)).toEqual([3]);
  });
});
