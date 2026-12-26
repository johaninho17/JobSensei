import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CheckIssues, issueKind, validatedCopy } from "../src/renderer/JobChecks";
import { BUILDER_WORDS, findingWords, hasOwnWords } from "../src/shared/check-wording";
import { validationIssueSchema } from "../src/shared/schemas";

const issue = (code: string, message: string, severity: "error" | "warning" = "warning") => validationIssueSchema.parse({ code, artifact: "cover_letter.md", message, repairHint: "Stop and leave the drafts pending review; do not patch identifiers.", severity });

// #581: findings read like internal rules, and the summary said ready while items were open.
describe("the application check in plain words", () => {
  it("rewrites the two reported sentences and says what to do for a warning", () => {
    const html = renderToStaticMarkup(createElement(CheckIssues, { issues: [
      issue("COVER_GROUNDING_INVALID", "The cover-letter JSON audit must connect prior work to a documented transition or current stage."),
      issue("RESUME_GROUNDING_INVALID", "A current responsibility requires explicitly ongoing evidence; a completed current-year activity is only recent."),
    ] }));
    expect(html).toContain("how your earlier work led to what you do now");
    expect(html).toContain("your career files show it only as past work");
    expect(html).toContain("Read it through, and reword anything");
  });

  it("no code the check can give shows a builder's word", () => {
    const source = readFileSync("electron/application-validation.ts", "utf8");
    const codes = [...new Set(source.match(/"[A-Z]+(?:_[A-Z]+)+"/g)!.map((code) => code.slice(1, -1)))];
    expect(codes.length).toBeGreaterThan(30);
    for (const code of codes) for (const severity of ["error", "warning"] as const) {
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
    const past = findingWords(issue("LINE_PAST_FRAMING_SETTING", '"Led the rollout for every client" reaches further than your framing setting (balanced): it was one client.'));
    expect(past.what).toBe("This goes further than your career files show: “Led the rollout for every client”");
    const several = findingWords(issue("LINES_BEYOND_EVIDENCE", '2 lines go past the evidence, as your framing setting allows: "Led the rollout"; "Owned the roadmap".'));
    expect(several.what).toBe("These go further than your career files show: “Led the rollout”, “Owned the roadmap”");
    const words = findingWords(issue("COVER_GROUNDING_INVALID", "Every factual claim needs evidence IDs and source paths."));
    expect(words.what).toBe("The app couldn't match a line here to your career files.");
    expect(words.todo).not.toMatch(/^Read the line/);
    expect(findingWords(issue("RESUME_GROUNDING_INVALID", "Corroboration-required evidence for `Led onboarding for partners` is missing.")).what).toContain("“Led onboarding for partners”");
    expect(findingWords(issue("COVER_GROUNDING_INVALID", "The cover-letter JSON audit must connect prior work to a documented transition or current stage.")).todo).toMatch(/^Add a sentence/);
    expect(findingWords(issue("COVER_LETTER_INVALID", "The cover letter has 512 words; the hard limit is 450.")).what).toBe("The cover letter is too long: 512 words, and the limit is 450.");
  });

  it("the summary never says ready while something is open, and gives the same count", () => {
    const open = [issue("COVER_LETTER_CONCISE", "Short."), issue("ATS_PDF_STALE", "Old.")];
    expect(validatedCopy([])).toBe("Checked. The check found nothing to look at.");
    expect(validatedCopy(open)).toBe("Checked, with 2 to check before you send it.");
    expect(validatedCopy([...open, issue("RESUME_KEYWORD_REWORDED", "Matched.")])).toBe("Checked, with 3 to check before you send it, first the 1 skill Agy matched in other words.");
  });
});
