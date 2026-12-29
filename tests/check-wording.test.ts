import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CheckIssues, issueKind, validatedCopy } from "../src/renderer/JobWorkspace";
import { BUILDER_WORDS, findingWords, hasOwnWords, LINES_DROPPED, shownToPerson } from "../src/shared/check-wording";
import { validationIssueSchema } from "../src/shared/schemas";

const issue = (code: string, message: string, severity: "error" | "warning" = "warning") => validationIssueSchema.parse({ code, artifact: "cover_letter.md", message, repairHint: "Stop and leave the drafts pending review; do not patch identifiers.", severity });

// #581: findings read like internal rules, and the summary said ready while items were open.
describe("the application check in plain words", () => {
  it.each([
    ["RESUME_GROUNDING_INVALID", "number"], ["RESUME_GROUNDING_INVALID", "tool"], ["COVER_GROUNDING_INVALID", "title"], ["COVER_GROUNDING_INVALID", "lead"], ["RESUME_GROUNDING_INVALID", "denylist"],
    ["CONFIDENTIAL_NAME_PUBLIC", null], ["OLD_CONTACT_DETAILS", "contact"], ["EMPLOYMENT_DATE_DRIFT", null], ["RESUME_EDITED_BY_USER", null], ["COVER_COMPANY_LINE_MISSING", null],
    ["RESUME_BULLET_PLAN_MISMATCH", LINES_DROPPED], ["RESUME_KEYWORDS_MISSING", null], ["RESUME_DENSITY_HIGH", "wordCount"], ["FIT_SCORING_INVALID", null],
  ])("the person sees %s (%s)", (code, field) => expect(shownToPerson({ code, field, severity: "warning" })).toBe(true));

  it.each([
    ["RESUME_GROUNDING_INVALID", "wording"], ["COVER_GROUNDING_INVALID", null], ["LINE_PAST_FRAMING_SETTING", null], ["LINES_BEYOND_EVIDENCE", null], ["RESUME_KEYWORD_REWORDED", null],
    ["RESUME_BULLET_PLAN_MISMATCH", "bulletCount"], ["RESUME_DENSITY_LOW", null], ["RESUME_EXPERIENCE_DENSITY_LOW", null], ["COVER_LETTER_CONCISE", null], ["COVER_LETTER_STRUCTURE", null],
    ["FIT_SCORING_UNVERIFIED", null], ["FIT_CLASSIFICATION_INFLATED", null], ["FIT_EVIDENCE_REMAPPED", null],
  ])("only Agy reads %s (%s), unless it is an error", (code, field) => {
    expect(shownToPerson({ code, field, severity: "warning" })).toBe(false);
    expect(shownToPerson({ code, field, severity: "error" })).toBe(true);
  });

  it("no code the check can give shows a builder's word", () => {
    const source = readFileSync("electron/application-validation.ts", "utf8");
    const codes = [...new Set(source.match(/"[A-Z]+(?:_[A-Z]+)+"/g)!.map((code) => code.slice(1, -1)))];
    expect(codes.length).toBeGreaterThan(30);
    const shown = codes.filter((code) => /GROUNDING|PLAN_MISMATCH/.test(code) || shownToPerson({ code, severity: "warning" }));
    expect(shown.length).toBeGreaterThan(25);
    for (const code of shown) for (const severity of ["error", "warning"] as const) {
      const words = findingWords(issue(code, "The JSON audit references a stale evidence snapshot.", severity));
      expect(`${words.what} ${words.todo}`, code).not.toMatch(BUILDER_WORDS);
      expect(words.todo.length, code).toBeGreaterThan(5);
      // Its own words, not the check's message for Agy, and a group title that is not the code (#581).
      expect(hasOwnWords(code), code).toBe(true);
      expect(`${words.what} ${words.todo}`, code).not.toMatch(/\bcandidate|grounded|this run|next run|planned|couldn't check this part/i);
      expect(issueKind(code), code).not.toBe("Other things to check");
    }
  });

  it("keeps the skills and the user's own line, and a message that is already plain", () => {
    expect(findingWords(issue("RESUME_KEYWORDS_MISSING", "The posting asks for Excel, Node.js. The candidate's evidence shows them, but the resume doesn't say so.")).what).toBe("Your career files show Excel, Node.js, but the resume doesn't say so.");
    expect(findingWords(issue("COVER_LETTER_RESTATES_REQUIREMENT", "A letter sentence restates a requirement instead of telling your work: “I design database schemas.”.")).what).toBe("This sentence repeats what the posting asks for instead of telling your work: “I design database schemas.”");
    expect(findingWords(issue("SOMETHING_NEW", "The file is open in another app.")).what).toBe("The file is open in another app.");
  });

  it("never says to read a line it doesn't show, and says how long a long letter is", () => {
    const words = findingWords(issue("COVER_GROUNDING_INVALID", "Every factual claim needs evidence IDs and source paths."));
    expect(words.what).toBe("The app couldn't match a line here to your career files.");
    expect(words.todo).not.toMatch(/^Read the line/);
    expect(findingWords(issue("RESUME_GROUNDING_INVALID", "Corroboration-required evidence for `Led onboarding for partners` is missing.")).what).toContain("“Led onboarding for partners”");
    expect(findingWords(issue("COVER_LETTER_INVALID", "The cover letter has 512 words; the hard limit is 450.")).what).toBe("The cover letter is too long: 512 words, and the limit is 450.");
  });

  it("the summary never says ready while something is open, and gives the same count", () => {
    const open = [issue("COVER_COMPANY_LINE_MISSING", "None."), issue("ATS_PDF_STALE", "Old.")];
    expect(validatedCopy([])).toBe("Checked. The check found nothing to look at.");
    expect(validatedCopy(open)).toBe("Checked, with 2 to check before you send it.");
  });
});
