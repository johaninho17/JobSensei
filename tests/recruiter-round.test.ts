// The last test round of the Recruiter Edition (#718). Made-up candidates only.
import { readFileSync } from "node:fs";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readRecruiterSettings, readRoster } from "../electron/candidates";
import { addCandidateWithIntake } from "../electron/candidate-intake";
import { profileInstructionLines } from "../electron/evidence-snapshot";

const temps: string[] = [];
async function temp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "sensei-round-"));
  temps.push(dir);
  return dir;
}
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

describe("a refused Add candidate creates nobody", () => {
  const folders = (root: string) => readdir(join(root, "candidates")).catch(() => [] as string[]);
  const open = async () => undefined;

  it("refuses the resume before anything is made", async () => {
    const root = await temp();
    const resumePath = join(await temp(), "resume.txt");
    await writeFile(resumePath, "Priya Nandakumar");
    await expect(addCandidateWithIntake(root, "Priya Nandakumar", { resumePath }, open)).rejects.toThrow(/Word/);
    expect((await readRoster(root)).candidates).toEqual([]);
    expect(await folders(root)).toEqual([]);
  });

  it("takes this attempt back when a later step fails, and nothing else", async () => {
    const root = await temp();
    const first = await addCandidateWithIntake(root, "Marcus Bell", {}, open);
    await expect(addCandidateWithIntake(root, "Priya Nandakumar", { notes: "- Runs onboarding calls." }, async () => { throw new Error("no window"); })).rejects.toThrow("no window");
    expect((await readRoster(root)).candidates.map((entry) => entry.id)).toEqual([first.entry.id]);
    expect(await folders(root)).toEqual([first.entry.id]);
    expect((await readRecruiterSettings(root)).activeCandidateId).toBeNull();
  });
});

describe("no cover letter where letters are left out", () => {
  const source = (path: string) => readFileSync(path, "utf8");

  it("switches every offer off with the edition", () => {
    expect(source("src/renderer/job-actions.ts")).toContain('if (FEATURES.coverLetters) add("review-cover-letter"');
    expect(source("src/renderer/AgyModels.tsx")).toContain('FEATURES.coverLetters ? "Queued drafts: evaluation, resume, cover letter" : "Queued drafts: evaluation, resume"');
    expect(source("electron/main.ts")).toContain("profileInstructionLines(profile, features.coverLetters,");
  });

  it("What Agy sees names no letter length or style without letters", () => {
    const profile = { truth: {}, preferences: { coverLetter: { length: { min: 200, max: 280 } } } } as never;
    expect(profileInstructionLines(profile, false).join("\n")).not.toContain("Cover letters:");
  });
});
