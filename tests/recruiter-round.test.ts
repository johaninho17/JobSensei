// The last test round of the Recruiter Edition (#718). Made-up candidates only.
import { readFileSync } from "node:fs";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readRecruiterSettings, readRoster } from "../electron/candidates";
import { addCandidateWithIntake } from "../electron/candidate-intake";
import { profileInstructionLines } from "../electron/evidence-snapshot";
import { clearSession, typedDraftNames, useTypedDraft } from "../src/renderer/ui-state";
import { findingWords } from "../src/shared/check-wording";
import { unseenWords } from "../src/shared/job-lines";
import { setWritesForOthers, theirWords } from "../src/shared/whose";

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

describe("leaving a candidate names what is unsaved", () => {
  const box = (key: string, name: string) => {
    let set!: (next: string) => void;
    renderToStaticMarkup(createElement(() => { [, set] = useTypedDraft(key, name); return null; }));
    return set;
  };
  beforeEach(() => clearSession());

  it("names the box that holds the text", () => {
    box("jobs:add-input", "the text in Add jobs");
    const line = box("job:a:line:3", "the new words for a line");
    line("Led onboarding calls");
    expect(typedDraftNames()).toEqual(["the new words for a line"]);
    expect(readFileSync("src/renderer/switch-candidate.ts", "utf8")).not.toContain('"the text in Add jobs"');
  });

  it("forgets text cleared after its box left the screen", () => {
    const line = box("job:a:line:3", "the new words for a line");
    // A server render never updates again, as an unmounted card does not: saving must still clear what is kept.
    line("Led onboarding calls");
    line("");
    expect(typedDraftNames()).toEqual([]);
  });
});

describe("the recruiter is not the applicant", () => {
  afterEach(() => setWritesForOthers(false));

  it("says their, and leaves quoted lines and the regular app's words alone", () => {
    expect(theirWords("Your files")).toBe("Your files");
    setWritesForOthers(true);
    expect(theirWords("Your files")).toBe("Their files");
    expect(theirWords("Compare with your base resume")).toBe("Compare with their base resume");
    expect(theirWords("A line with no mark is in your own resume, word for word.")).toBe("A line with no mark is in their own resume, word for word.");
    expect(theirWords("Close to something in your files")).toBe("Close to something in their files");
    expect(theirWords("This goes further than your career files show: “Ran your files desk”")).toBe("This goes further than their career files show: “Ran your files desk”");
    expect(theirWords("Keep it, or draft again to replace your change.")).toBe("Keep it, or draft again to replace your change.");
    expect(unseenWords(["Kafka"])).toBe("Their files don't show Kafka.");
    expect(findingWords({ code: "RESUME_DENSITY_HIGH", message: "", repairHint: "", severity: "warning" }).what).toBe("The resume is longer than their base resume.");
  });

  it("every shared page asks the one helper", () => {
    // Each use site, so a new sentence about "your files" there is noticed.
    const sites = ["src/renderer/LineCard.tsx", "src/renderer/TwoTexts.tsx", "src/renderer/JobWorkspace.tsx", "src/renderer/JobDocument.tsx", "src/renderer/SettingsView.tsx", "src/renderer/AgyBehaviorSettings.tsx", "src/renderer/JobChecks.tsx", "src/renderer/job-step.ts", "src/renderer/SearchPalette.tsx", "src/renderer/ProfileFields.tsx"];
    for (const path of sites) {
      const bare = readFileSync(path, "utf8").split("\n").filter((line) => !/^\s*(?:\/\/|\/?\*|\{\/\*)/.test(line)
        && /\b[Yy]our (?:(?:base|career) )?(?:resume|files|evidence)\b|FILES_LABEL,|REQUEST_WORDS\[|FRAMING_LABELS\[|"Your files"/.test(line)
        && !line.includes("theirWords(") && !/^\s*(?:\{ id: "[\w-]+", title: |\[\/.*\/, |\["career", |\{ key: "\w+", )/.test(line));
      if (path.endsWith("ProfileFields.tsx")) expect(readFileSync(path, "utf8")).toContain("theirWords(field.hint)");
      if (path.endsWith("AgyBehaviorSettings.tsx")) expect(readFileSync(path, "utf8")).toContain("theirWords(`${row.value(behavior)}. ${row.help}`)");
      expect(bare, path).toEqual([]);
    }
  });
});

describe("Postings takes what Add jobs takes", () => {
  it("asks the one shared rule for a pasted posting", () => {
    const source = readFileSync("src/renderer/Postings.tsx", "utf8");
    expect(source).toContain("!allLinks && !looksLikePastedPosting(value)");
    expect(source).not.toMatch(/value\.length < \d+/);
  });
});

describe("Jobs says whose application it is (#756)", () => {
  it("never calls the candidate's application, resume or interview the recruiter's", () => {
    const said = ["Finish your application to Northstar.", "Send your application to Northstar.", "Check 2 lines before you apply to Northstar.", "Prepare for your interview with Northstar.", "In your resume", "In your letter, 1 of 2 to check"];
    expect(said.map(theirWords)).toEqual(said);
    setWritesForOthers(true);
    try {
      expect(said.map(theirWords)).toEqual(["Finish their application to Northstar.", "Send their application to Northstar.", "Check 2 lines before they apply to Northstar.", "Prepare for their interview with Northstar.", "In their resume", "In their letter, 1 of 2 to check"]);
    } finally { setWritesForOthers(false); }
    expect(readFileSync("src/renderer/jobs-list.ts", "utf8")).not.toMatch(/[^(]`(?:Check|Finish|Send|Prepare)[^`]*\byour?\b/);
  });
});
