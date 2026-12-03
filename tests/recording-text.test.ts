import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scanRecordings } from "../electron/content-refresh";
import { importRecordings } from "../electron/recording-import";
import { RECORDING_TEXT } from "../src/shared/recordings";

// #338: a recording added as a document is saved as Markdown text, so the list, the review, and Learn read its words.
// Fictional interview (Alex Morgan, Northstar Labs).
const WORDS = Array.from({ length: 400 }, (_, n) => `word${n}`).join(" ");
const RTF = `{\\rtf1\\ansi{\\fonttbl\\f0 Helvetica;}\\f0 Interviewer: Tell me about a hard partner escalation.\\par Alex: At Northstar Labs a webhook partner kept failing. ${WORDS}\\par}`;

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "sensei-rec-"));
  const source = await mkdtemp(join(tmpdir(), "sensei-rec-src-"));
  await mkdir(join(root, "jobs"), { recursive: true });
  await writeFile(join(source, "recruiter-call.rtf"), RTF, "latin1");
  await writeFile(join(source, "scan.pdf"), "not really a pdf");
  return { root, source };
}

describe("recordings added as documents (#338)", () => {
  it("saves an RTF recording as Markdown text and leaves the original alone", async () => {
    const { root, source } = await setup();
    const result = await importRecordings(root, [join(source, "recruiter-call.rtf")], "interview", null);
    expect(result.added).toHaveLength(1);
    expect(result.added[0]).toMatch(/\.md$/);
    const saved = await readFile(join(root, result.added[0]!), "utf8");
    expect(saved).toContain("Interviewer: Tell me about a hard partner escalation.\nAlex: At Northstar Labs");
    expect(saved).not.toMatch(/\\rtf1|fonttbl/);
    expect((await readdir(join(root, result.added[0]!, ".."))).some((name) => name.endsWith(".rtf"))).toBe(false);
    expect(await readFile(join(source, "recruiter-call.rtf"), "latin1")).toBe(RTF);
  });

  it("lists it by its real word count, and says why a document with no text isn't kept", async () => {
    const { root, source } = await setup();
    const result = await importRecordings(root, [join(source, "recruiter-call.rtf"), join(source, "scan.pdf")], "interview", null);
    expect(result.skipped).toEqual([{ name: expect.stringMatching(/scan/), reason: expect.stringContaining("no text in it") }]);
    const [recording] = await scanRecordings(root);
    expect(recording!.path).toBe(result.added[0]);
    expect(recording!.words).toBeGreaterThan(400);
    expect(recording!.words).toBeLessThan(430);
  });

  it("one list of the text formats the scan and the review read", async () => {
    for (const file of ["electron/content-refresh.ts", "electron/debrief-review.ts"]) {
      const source = await readFile(file, "utf8");
      expect(source).toContain("RECORDING_TEXT.test(");
      expect(source).not.toMatch(/\(\?:md\|txt\|vtt\|srt\)/);
    }
    expect(RECORDING_TEXT.test("a.vtt") && !RECORDING_TEXT.test("a.pdf")).toBe(true);
  });
});
