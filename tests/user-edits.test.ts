// A change the user makes to a protected part of a drafted resume is named and kept; the same change from anywhere else
// is something to fix, and Review shows it (#718). The fictional demo candidate (Alex Morgan).
import { cp, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { applicationReview } from "../electron/application-review";
import { validateJobApplication } from "../electron/application-validation";
import { saveMarkdownFile } from "../electron/files";
import { resumeChangesFor } from "../electron/resume-changes";
import { clearUserEdits, USER_EDITS_FILE } from "../electron/user-edits";
import { issueKind } from "../src/renderer/JobWorkspace";
import { reviewState } from "../src/renderer/Review";
import { findingWords, hasOwnWords } from "../src/shared/check-wording";

const JOB = "parcelwren-carrier-integrations-engineer";
const RESUME = `jobs/${JOB}/Alex_Morgan_Parcelwren_Resume.md`;
const LETTER = `jobs/${JOB}/cover_letter.md`;
const ADDED = "- Dean's list, 2014";
let root = "";
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), "user-edits-")); await cp(join(__dirname, "../examples/demo-workspace"), root, { recursive: true }); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

const text = (path = RESUME) => readFile(join(root, path), "utf8");
/** Another program, or Agy, writes the file. */
const written = async (change: (value: string) => string, path = RESUME) => writeFile(join(root, path), change(await text(path)));
/** The user saves in the app's editor. */
async function saved(change: (value: string) => string, path = RESUME) {
  const before = await text(path);
  await saveMarkdownFile(root, { relativePath: path, content: change(before), expectedContent: before, expectedModifiedAt: (await stat(join(root, path))).mtime.toISOString() });
}
const addEducation = (value: string) => `${value.trimEnd()}\n${ADDED}\n`;
/** The findings about protected parts. */
const found = async () => (await validateJobApplication(root, JOB)).issues.filter((issue) => /_DRIFT$|EDITED_BY_USER/.test(issue.code));
const errors = async () => (await found()).filter((issue) => issue.severity === "error").map((issue) => issue.code);

it("the user's own change is named, kept, and doesn't stop the application", async () => {
  expect(await found()).toEqual([]);
  await saved(addEducation);
  const [issue, ...rest] = await found();
  expect(rest).toEqual([]);
  expect(issue).toMatchObject({ code: "RESUME_EDITED_BY_USER", severity: "warning" });
  expect(findingWords(issue!)).toEqual({ what: "You changed the education after the draft.", todo: "Nothing is required if it is right. Drafting again would replace your change." });
  // A later change of another line, by the user or not, leaves it theirs.
  await saved((value) => value.replace("Mentored a distributed squad", "Coached a distributed squad"));
  await written((value) => value.replace("Coached a distributed squad", "Led a distributed squad"));
  expect(await errors()).toEqual([]);
});

it("the same change from outside the editor stays something to fix, also after the user saves", async () => {
  await written(addEducation);
  const [issue] = await found();
  expect(issue).toMatchObject({ code: "EDUCATION_DRIFT", severity: "error" });
  expect(findingWords(issue!).what).toBe("The education on the resume doesn't match your base resume.");
  await saved((value) => value.replace("Mentored a distributed squad", "Coached a distributed squad"));
  expect(await errors()).toEqual(["EDUCATION_DRIFT"]);
  // Even a save in the same part doesn't take it over; putting the part back does away with it.
  await saved((value) => value.replace(ADDED, `${ADDED} and 2015`));
  expect(await errors()).toEqual(["EDUCATION_DRIFT"]);
  await saved((value) => value.replace(`${ADDED} and 2015\n`, ""));
  expect(await found()).toEqual([]);
  await saved(addEducation);
  expect(await errors()).toEqual([]);
});

it("a different change on top of the user's, by Agy, is something to fix", async () => {
  await saved(addEducation);
  await written((value) => value.replace(ADDED, "- Valedictorian"));
  expect(await errors()).toEqual(["EDUCATION_DRIFT"]);
});

it("dates, an own section, a job taken out, and the letter's contact details are the user's to change; an unreadable resume is not", async () => {
  await saved((value) => value.replace("Mar 2021 - Present", "Apr 2021 - Present"));
  expect((await found()).map((issue) => findingWords(issue).what)).toEqual(["You changed the dates at Meridian Cloud Systems after the draft."]);
  await saved((value) => `${value.trimEnd()}\n\n**CERTIFICATIONS**\n\n- AWS Developer\n`);
  expect(await errors()).toEqual([]);
  await saved((value) => value.replace(/\*\*Kinetics Data Platform[\s\S]*?(?=\*\*Cascade)/, ""));
  expect(await errors()).toEqual([]);
  expect((await found()).filter((issue) => /employer /.test(issue.message))).toEqual([]);
  await saved((value) => value.replace("alex@example.test", "alex.new@example.test"), LETTER);
  expect(await errors()).toEqual([]);
  expect((await found()).map((issue) => issue.code)).toContain("COVER_LETTER_EDITED_BY_USER");
  await saved((value) => value.replace("**PROFESSIONAL EXPERIENCE**", ""));
  expect(await errors()).toContain("SECTION_STRUCTURE_DRIFT");
});

it("a new draft forgets the edits", async () => {
  await saved(addEducation);
  const state = join(root, "jobs", JOB, ".sensei");
  expect(await readFile(join(state, USER_EDITS_FILE), "utf8")).toContain("EDUCATION_DRIFT");
  await clearUserEdits(state);
  expect(await errors()).toEqual(["EDUCATION_DRIFT"]);
  expect(await readFile("electron/application-finalize.ts", "utf8")).toMatch(/writeTextAtomic\(resumePath, resumeMarkdown\),[\s\S]{0,120}clearUserEdits\(statePath\)/);
});

it("Review lists every changed line, in every section, as the resume is now", async () => {
  const lines = async () => (await applicationReview(root, JOB))!.sections.flatMap((section) => section.lines.filter((line) => line.changed).map((line) => ({ title: section.title, text: line.text, how: line.how })));
  const before = await lines();
  expect(before.filter((line) => line.how === "after")).toEqual([]);
  await saved((value) => addEducation(value).replace("(555) 019-2831", "(555) 019-9999").replace("Mar 2021 - Present", "Mar 2021 – Present").replace("- Built automated data synchronization workers that ingested partner payloads, transforming unstructured records into normalized SQL schemas.\n", ""));
  const after = await lines();
  expect(after).toContainEqual({ title: "Education", text: ADDED.slice(2), how: "after" });
  expect(after.find((line) => line.title === "Name and contact")).toMatchObject({ how: "after", text: expect.stringContaining("019-9999") });
  expect(after.find((line) => line.text.includes("Mar 2021 – Present"))).toMatchObject({ how: "after" });
  expect(after.find((line) => line.text.includes("synchronization workers"))).toMatchObject({ how: "removed" });
  expect((await resumeChangesFor(root, JOB))!.sections.find((section) => section.name === "Education")!.changes.map((change) => change.state)).toEqual(["unchanged", "added"]);
  // Still listed when a section can't be found any more.
  await saved((value) => value.replace("**PROFESSIONAL EXPERIENCE**", ""));
  expect((await lines()).map((line) => line.text).join("\n")).toContain("Dean's list, 2014");
});

it("Review says what the job page says", () => {
  const issue = { code: "EDUCATION_DRIFT", severity: "error" } as never;
  const look = { code: "RESUME_EDITED_BY_USER", severity: "warning" } as never;
  expect(reviewState("Ready to send", [issue, look])).toEqual({ label: "Not ready to send", checks: "1 to fix · 1 to check" });
  expect(reviewState("Ready to send", [look])).toEqual({ label: "Ready to send", checks: "1 to check" });
  expect(reviewState("Ready to send", [])).toEqual({ label: "Ready to send", checks: null });
  expect(reviewState("Ready to send", null).label).not.toContain("Ready");
});

it("every protected part has its own words and group", () => {
  for (const code of ["HEADER_DRIFT", "CONTACT_DRIFT", "SECTION_STRUCTURE_DRIFT", "EMPLOYMENT_TITLE_DRIFT", "EMPLOYMENT_DATE_DRIFT", "EMPLOYMENT_LOCATION_DRIFT", "EMPLOYMENT_METADATA_DRIFT", "EDUCATION_DRIFT"]) {
    expect(hasOwnWords(code), code).toBe(true);
    expect(issueKind(code), code).not.toBe("Other things to check");
  }
});
